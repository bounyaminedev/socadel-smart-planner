import { extractionPayloadSchema, type ExtractedEntry, type ReviewCandidate } from './contracts.js';

const AUTO_REVIEW_CONFIDENCE = 0.9;

/**
 * Validates untrusted OCR/AI output and converts every accepted row into a
 * review candidate. No extraction is considered validated automatically.
 */
export function normalizeExtraction(input: unknown): {
  entries: ReviewCandidate[];
  documentWarnings: string[];
} {
  const parsed = extractionPayloadSchema.parse(input);

  const entries = parsed.entries.map((entry: ExtractedEntry): ReviewCandidate => {
    const reviewReasons = [...entry.warnings];

    if (entry.confidence < AUTO_REVIEW_CONFIDENCE) {
      reviewReasons.push('Confiance inférieure au seuil de contrôle.');
    }
    if (entry.sector === null) {
      reviewReasons.push('Quartier ou secteur non identifié.');
    }
    if (entry.source.row === null || entry.source.column === null) {
      reviewReasons.push('Position exacte dans le tableau non déterminée.');
    }

    return {
      ...entry,
      reviewStatus: 'PENDING',
      requiresReview: true,
      reviewReasons: [...new Set(reviewReasons)]
    };
  });

  return { entries, documentWarnings: parsed.documentWarnings };
}
