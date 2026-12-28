import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const LONG_SECTOR_WARNING = 'Secteur trop long pour être exploité sans contrôle.';
const OVERNIGHT_MARKER_WARNING = 'Marqueur de passage au jour suivant corrigé à partir des heures.';

function normalizeExtractedEntryInput(input: unknown): unknown {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return input;

  const candidate = input as Record<string, unknown>;
  const warnings = Array.isArray(candidate.warnings) ? [...candidate.warnings] : candidate.warnings;
  let normalized = { ...candidate };

  if (typeof candidate.sector === 'string' && candidate.sector.trim().length > 160) {
    normalized = {
      ...normalized,
      sector: null,
      warnings: Array.isArray(warnings) ? [...warnings, LONG_SECTOR_WARNING] : warnings
    };
  }

  if (
    typeof candidate.startTime === 'string'
    && typeof candidate.endTime === 'string'
    && /^([01]\d|2[0-3]):[0-5]\d$/.test(candidate.startTime)
    && /^([01]\d|2[0-3]):[0-5]\d$/.test(candidate.endTime)
  ) {
    const start = Number(candidate.startTime.slice(0, 2)) * 60 + Number(candidate.startTime.slice(3));
    const end = Number(candidate.endTime.slice(0, 2)) * 60 + Number(candidate.endTime.slice(3));
    const inferredEndsNextDay = end < start;
    if (candidate.endsNextDay !== inferredEndsNextDay) {
      normalized = {
        ...normalized,
        endsNextDay: inferredEndsNextDay,
        warnings: Array.isArray(normalized.warnings)
          ? [...normalized.warnings, OVERNIGHT_MARKER_WARNING]
          : normalized.warnings
      };
    }
  }

  return normalized;
}

export const sourceLocationSchema = z.object({
  assetId: z.string().uuid(),
  page: z.number().int().positive().default(1),
  row: z.number().int().nonnegative().nullable().default(null),
  column: z.number().int().nonnegative().nullable().default(null)
});

const extractedEntryFields = z.object({
  programDate: isoDate,
  region: z.string().trim().min(2).max(100),
  city: z.string().trim().min(2).max(120),
  sector: z.string().trim().min(1).max(160).nullable(),
  startTime: clockTime,
  endTime: clockTime,
  endsNextDay: z.boolean(),
  rawText: z.string().max(2000).nullable(),
  confidence: z.number().min(0).max(1),
  source: sourceLocationSchema,
  warnings: z.array(z.string().trim().min(1).max(240)).max(20).default([])
}).superRefine((entry, context) => {
  if (entry.startTime === entry.endTime) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['endTime'],
      message: 'Une plage avec deux heures identiques est ambiguë.'
    });
  }
  const start = Number(entry.startTime.slice(0, 2)) * 60 + Number(entry.startTime.slice(3));
  const end = Number(entry.endTime.slice(0, 2)) * 60 + Number(entry.endTime.slice(3));
  if (entry.endsNextDay !== (end < start)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['endsNextDay'],
      message: 'Le marqueur de passage au jour suivant ne correspond pas aux heures.'
    });
  }
});

export const extractedEntrySchema = z.preprocess(normalizeExtractedEntryInput, extractedEntryFields);

export const extractionPayloadSchema = z.object({
  entries: z.array(extractedEntrySchema).max(2000),
  documentWarnings: z.array(z.string().trim().min(1).max(300)).max(50).default([])
});

export type ExtractedEntry = z.infer<typeof extractedEntrySchema>;
export type ExtractionPayload = z.infer<typeof extractionPayloadSchema>;

export interface ExtractionAsset {
  id: string;
  path: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  originalName: string;
}

export interface ExtractionProvider {
  readonly name: string;
  extract(asset: ExtractionAsset): Promise<unknown>;
}

export type ReviewCandidate = ExtractedEntry & {
  reviewStatus: 'PENDING';
  requiresReview: true;
  reviewReasons: string[];
};
