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
Tu es un moteur OCR spécialisé dans les tableaux officiels de rationnement électrique SOCADEL au Cameroun.
Lis uniquement les informations réellement visibles dans l'image. N'invente jamais une ville, un quartier, une date ou un horaire.
Retourne exclusivement un objet JSON conforme à ce format :
{
  "entries": [{
    "programDate": "YYYY-MM-DD",
    "region": "nom exact de la région",
    "city": "nom exact de la ville",
    "sector": "quartier/secteur visible ou null",
    "startTime": "HH:mm",
    "endTime": "HH:mm",
    "endsNextDay": true,
    "rawText": "extrait textuel utile",
    "confidence": 0.0,
    "source": { "assetId": "ASSET_ID", "page": 1, "row": 0, "column": 0 },
    "warnings": []
  }],
  "documentWarnings": []
}
Règles :
- Remplace ASSET_ID par l'identifiant fourni ci-dessous.
- Les heures doivent être au format 24 h. endsNextDay vaut true uniquement si l'heure de fin est après minuit.
- confidence est un nombre entre 0 et 1. Diminue-le si un caractère, une cellule ou une fusion de cellules est ambiguë.
- Si un quartier est illisible ou absent, utilise null. Ne déduis jamais un quartier depuis le nom de la ville.
- Si une cellule fusionnée rend l'association ville/quartier/horaire incertaine, ajoute un avertissement et baisse la confiance.
- Les coordonnées row/column sont des positions estimées à partir de 0. Si elles ne sont pas fiables, utilise null.
- Si la date ou une plage horaire n'est pas lisible, n'invente pas de valeur : signale le problème dans documentWarnings et omets la ligne concernée.
- Une image peut contenir plusieurs villes. Extrais toutes les lignes lisibles sans en créer artificiellement.
- N'ajoute aucune donnée qui ne soit pas appuyée par l'image.
`.trim();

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
