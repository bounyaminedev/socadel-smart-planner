import { readFile } from 'node:fs/promises';
import type { ExtractionAsset, ExtractionProvider } from './contracts.js';

const DEFAULT_MODEL = 'gemini-2.5-flash';
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_RETRY_DELAY_MS = 1_000;
const SECTOR_RECOVERY_CONFIDENCE = 0.85;

interface GeminiProviderOptions {
  maxAttempts?: number;
  retryDelayMs?: number;
}

interface GeminiResponse {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  error?: { message?: string };
}

const extractionPrompt = `
Tu es un moteur OCR expert des tableaux officiels SOCADEL de rationnement électrique au Cameroun.
Analyse l'image comme un tableau structuré, ligne par ligne et colonne par colonne, et non comme un simple texte.

OBJECTIF PRIORITAIRE : EXTRAIRE LES QUARTIERS / SECTEURS.
- Identifie d'abord les en-têtes de colonnes, puis les limites de chaque ligne et de chaque cellule.
- Pour chaque ligne d'horaire, lis la cellule de quartier/secteur correspondante.
- IMPORTANT : si un nom de quartier apparaît dans une cellule verticalement fusionnée couvrant plusieurs lignes, répète exactement ce nom dans sector pour CHAQUE ligne couverte.
- Ne laisse PAS sector à null uniquement parce que la cellule semble vide sur une ligne : vérifie si elle est couverte par une cellule fusionnée commencée au-dessus.
- Suis les bordures, alignements et limites des cellules. Ne propage jamais un quartier au-delà de la zone réellement fusionnée.
- Si une cellule est réellement vide, illisible ou si les limites de fusion ne permettent pas de trancher, utilise null et explique le doute dans warnings.
- Ne transforme jamais le nom d'une ville, d'une région ou d'une autre colonne en quartier.
- Préserve fidèlement l'orthographe et les accents visibles.

Retourne exclusivement un JSON :
{
  "entries": [{
    "programDate": "YYYY-MM-DD",
    "region": "nom exact de la région",
    "city": "nom exact de la ville",
    "sector": "quartier/secteur visible ou répété depuis une cellule fusionnée, ou null",
    "startTime": "HH:mm",
    "endTime": "HH:mm",
    "endsNextDay": true,
    "rawText": "texte réellement visible sur la ligne",
    "confidence": 0.0,
    "source": { "assetId": "ASSET_ID", "page": 1, "row": 0, "column": 0 },
    "warnings": []
  }],
  "documentWarnings": []
}
Règles :
- Remplace ASSET_ID par l'identifiant fourni.
- Les heures sont au format 24 h. endsNextDay vaut true uniquement si l'heure de fin est après minuit.
- confidence est entre 0 et 1. Diminue-la si une cellule, une fusion ou une association est ambiguë.
- row et column sont les indices du tableau à partir de 0, hors en-tête si possible. Conserve la coordonnée de la cellule de quartier pour les cellules fusionnées.
- Si une date ou une plage horaire est illisible, n'invente rien : ajoute un documentWarning et omets uniquement la ligne concernée.
- Extrais toutes les lignes d'horaire lisibles, sans doublon et sans donnée inventée.
`.trim();

function responseText(payload: GeminiResponse): string {
  return payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? '').join('').trim() ?? '';
}

async function callGemini(
  apiKey: string,
  model: string,
  image: Buffer,
  asset: ExtractionAsset,
  prompt: string,
  options: Required<GeminiProviderOptions>
): Promise<GeminiResponse> {
  let response: Response | undefined;
  let payload: GeminiResponse | undefined;

  for (let attempt = 1; attempt <= options.maxAttempts; attempt += 1) {
    response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          contents: [{
            role: 'user',
            parts: [
              { text: `${prompt}\n\nIdentifiant de l'image source : ${asset.id}` },
              { inline_data: { mime_type: asset.mimeType, data: image.toString('base64') } }
            ]
          }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.1 }
        }),
        signal: AbortSignal.timeout(90_000)
      }
    );

    payload = await response.json() as GeminiResponse;
    if (response.ok) break;

    const retryable = response.status === 429 || response.status === 503;
    if (!retryable || attempt === options.maxAttempts) {
      throw new Error(`Échec du service Gemini : ${payload.error?.message ?? `HTTP ${response.status}`}`);
    }
    await new Promise((resolve) => setTimeout(resolve, options.retryDelayMs * 2 ** (attempt - 1)));
  }

  if (!response?.ok || !payload) throw new Error('Échec du service Gemini : réponse introuvable.');
  return payload;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A second, targeted visual pass is made only for rows whose sector is missing
 * and whose exact source row/column coordinates are available. It may fill a
 * sector only when Gemini returns the exact same coordinates with high
 * confidence; otherwise the value stays null for human review.
 */
async function recoverMissingSectors(
  result: unknown,
  apiKey: string,
  model: string,
  image: Buffer,
  asset: ExtractionAsset,
  options: Required<GeminiProviderOptions>
): Promise<unknown> {
  if (!isRecord(result) || !Array.isArray(result.entries)) return result;

  const entries = result.entries.filter(isRecord);
  const unresolved = entries.flatMap((entry) => {
    const source = isRecord(entry.source) ? entry.source : null;
    if (entry.sector !== null || !source || !Number.isInteger(source.row) || !Number.isInteger(source.column)) return [];
    return [{
      row: source.row,
      column: source.column,
      region: entry.region,
      city: entry.city,
      startTime: entry.startTime,
      endTime: entry.endTime,
      rawText: entry.rawText
    }];
  });

  if (unresolved.length === 0) return result;

  const auditPrompt = `
Effectue une DEUXIÈME LECTURE VISUELLE ciblée de l'image SOCADEL jointe. La première extraction a laissé certains quartiers/secteurs vides.
Pour chaque cible ci-dessous, inspecte les cellules, bordures et éventuelles cellules verticalement fusionnées. Si la cellule de quartier est fusionnée depuis une ligne précédente, reporte le nom exact sur cette ligne.
Ne déduis jamais un quartier à partir de la ville. Si le texte ou la fusion ne sont pas clairement visibles, retourne null.
Réponds uniquement en JSON sous cette forme :
{"sectors":[{"row":0,"column":0,"sector":"nom exact ou null","confidence":0.0}]}
Les coordonnées row et column doivent correspondre exactement à la cible. Ne retourne aucune autre ligne.
Cibles à vérifier : ${JSON.stringify(unresolved)}
`.trim();

  try {
    const auditResponse = await callGemini(apiKey, model, image, asset, auditPrompt, options);
    const auditText = responseText(auditResponse);
    if (!auditText) return result;
    const audit = JSON.parse(auditText) as unknown;
    if (!isRecord(audit) || !Array.isArray(audit.sectors)) return result;

    const recovered = new Map<string, string>();
    for (const item of audit.sectors) {
      if (!isRecord(item) || !Number.isInteger(item.row) || !Number.isInteger(item.column)) continue;
      if (typeof item.sector !== 'string' || !item.sector.trim() || item.sector.trim().length > 160) continue;
      if (typeof item.confidence !== 'number' || item.confidence < SECTOR_RECOVERY_CONFIDENCE || item.confidence > 1) continue;
      const key = `${item.row}:${item.column}`;
      if (recovered.has(key)) {
        recovered.delete(key);
        continue;
      }
      recovered.set(key, item.sector.trim());
    }

    const updatedEntries = entries.map((entry) => {
      if (entry.sector !== null || !isRecord(entry.source)) return entry;
      const { row, column } = entry.source;
      if (!Number.isInteger(row) || !Number.isInteger(column)) return entry;
      const sector = recovered.get(`${row}:${column}`);
      if (!sector) return entry;
      const warnings = Array.isArray(entry.warnings) ? entry.warnings : [];
      return {
        ...entry,
        sector,
        warnings: [...warnings, 'Quartier retrouvé lors d’une seconde lecture visuelle ciblée.']
      };
    });

    return { ...result, entries: updatedEntries };
  } catch {
    // The primary extraction remains usable. Missing values stay explicit
    // rather than being guessed when the optional recovery pass fails.
    return result;
  }
}

/**
 * Google Gemini image-to-JSON adapter. Credentials remain server-side.
 */
export class GeminiVisionProvider implements ExtractionProvider {
  readonly name = 'google-gemini-vision';

  constructor(
    private readonly apiKey: string,
    private readonly model = DEFAULT_MODEL,
    private readonly options: GeminiProviderOptions = {}
  ) {
    if (!apiKey.trim()) throw new Error('La clé Gemini API est absente.');
  }

  async extract(asset: ExtractionAsset): Promise<unknown> {
    const image = await readFile(asset.path);
    const options = {
      maxAttempts: Math.max(1, this.options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS),
      retryDelayMs: Math.max(0, this.options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS)
    };
    const payload = await callGemini(this.apiKey, this.model, image, asset, extractionPrompt, options);
    const text = responseText(payload);
    if (!text) throw new Error('Gemini n’a retourné aucun contenu exploitable.');
    let result: unknown;
    try {
      result = JSON.parse(text) as unknown;
    } catch {
      throw new Error('La réponse Gemini ne contient pas un JSON valide.');
    }
    return recoverMissingSectors(result, this.apiKey, this.model, image, asset, options);
  }
}
