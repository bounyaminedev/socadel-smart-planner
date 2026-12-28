import { readFile } from 'node:fs/promises';
import type { ExtractionAsset, ExtractionProvider } from './contracts.js';

const DEFAULT_MODEL = 'gemini-2.5-flash';
const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_RETRY_DELAY_MS = 1_000;

interface GeminiProviderOptions {
  maxAttempts?: number;
  retryDelayMs?: number;
}

const extractionPrompt = `
Tu es un moteur OCR expert des tableaux officiels SOCADEL de rationnement électrique au Cameroun.
Analyse l'image comme un tableau structuré, ligne par ligne et colonne par colonne, et non comme un simple texte.

OBJECTIF PRIORITAIRE : EXTRAIRE LES QUARTIERS / SECTEURS.
- Identifie d'abord les en-têtes de colonnes, puis les limites de chaque ligne et de chaque cellule.
- Pour chaque ligne d'horaire, lis la cellule de quartier/secteur correspondante.
- IMPORTANT : les tableaux utilisent parfois des cellules verticalement fusionnées. Si un nom de quartier est écrit une seule fois dans une cellule fusionnée qui couvre plusieurs lignes, répète exactement ce même nom dans le champ sector de CHAQUE ligne couverte par cette cellule.
- Ne laisse donc PAS sector à null simplement parce que la cellule est visuellement vide sur une ligne : vérifie si elle est couverte par une cellule fusionnée commencée au-dessus.
- Suis les bordures, alignements et limites de cellules pour déterminer précisément quelles lignes sont couvertes par une fusion. Ne propage jamais un quartier au-delà de la zone réellement fusionnée.
- Si une cellule est réellement vide, illisible ou si les limites de fusion ne permettent pas de trancher, utilise null et explique le doute dans warnings.
- Ne transforme jamais le nom d'une ville, d'une région ou d'une autre colonne en quartier.
- Préserve fidèlement l'orthographe et les accents visibles. Ne normalise pas les noms propres.

Retourne exclusivement un objet JSON conforme à ce format :
{
  "entries": [{
    "programDate": "YYYY-MM-DD",
    "region": "nom exact de la région",
    "city": "nom exact de la ville",
    "sector": "quartier/secteur visible, y compris valeur héritée d'une cellule fusionnée, ou null",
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
Règles complémentaires :
- Remplace ASSET_ID par l'identifiant fourni ci-dessous.
- Les heures sont au format 24 h. endsNextDay vaut true uniquement si l'heure de fin est après minuit.
- confidence est un nombre entre 0 et 1. Diminue-le si une cellule, une fusion ou une association est ambiguë.
- row et column sont les indices de la ligne et de la colonne du tableau à partir de 0, hors en-tête si possible. Conserve la même coordonnée de colonne pour une cellule fusionnée.
- Si une date ou une plage horaire est illisible, n'invente rien : ajoute un documentWarning et omets uniquement la ligne concernée.
- Une image peut contenir plusieurs villes et plusieurs tableaux. Extrais toutes les lignes d'horaire lisibles, sans doublon.
- N'ajoute aucune donnée qui ne soit pas appuyée par l'image.
`.trim();;

interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
  }>;
  error?: { message?: string };
}

/**
 * Google Gemini image-to-JSON adapter. The API key is supplied by the server
 * and is never included in the prompt, logs, or client response.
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
    const maxAttempts = Math.max(1, this.options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);
    const retryDelayMs = Math.max(0, this.options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS);

    let response: Response | undefined;
    let payload: GeminiResponse | undefined;

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
          body: JSON.stringify({
            contents: [{
              role: 'user',
              parts: [
                { text: `${extractionPrompt}\n\nIdentifiant de l'image source : ${asset.id}` },
                { inline_data: { mime_type: asset.mimeType, data: image.toString('base64') } }
              ]
            }],
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.1
            }
          }),
          signal: AbortSignal.timeout(90_000)
        }
      );

      payload = await response.json() as GeminiResponse;
      if (response.ok) break;

      const retryable = response.status === 429 || response.status === 503;
      if (!retryable || attempt === maxAttempts) {
        const detail = payload.error?.message ?? `HTTP ${response.status}`;
        throw new Error(`Échec du service Gemini : ${detail}`);
      }

      await new Promise((resolve) => setTimeout(resolve, retryDelayMs * 2 ** (attempt - 1)));
    }

    if (!response?.ok || !payload) {
      throw new Error('Échec du service Gemini : réponse introuvable.');
    }

    const text = payload.candidates?.[0]?.content?.parts
      ?.map((part) => part.text ?? '')
      .join('')
      .trim();

    if (!text) throw new Error('Gemini n’a retourné aucun contenu exploitable.');
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new Error('La réponse Gemini ne contient pas un JSON valide.');
    }
  }
}
