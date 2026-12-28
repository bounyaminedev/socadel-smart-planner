/**
 * Domain model for official SOCADEL load-shedding schedules.
 *
 * Keep extracted text and normalized values side by side so every correction
 * remains traceable to its source. Uncertain values must be reviewed, never guessed.
 */

export type RegionName = string;
export type CityName = string;
export type SectorName = string;

export type ReviewStatus = 'pending' | 'needs_review' | 'validated' | 'rejected';
export type ProgramStatus = 'imported' | 'extracting' | 'review' | 'validated' | 'published';

export interface SourceAsset {
  id: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  importedAt: string;
  /** SHA-256 when calculated by the trusted server. */
  sha256?: string;
}

export interface SourceLocation {
  sourceAssetId: string;
  page?: number;
  row?: number;
  column?: number;
  /** Optional coordinates relative to the original image, from 0 to 1. */
  bounds?: { x: number; y: number; width: number; height: number };
}

export interface ExtractedField<T> {
  value: T | null;
  rawText: string;
  confidence: number | null;
  reviewStatus: ReviewStatus;
  source: SourceLocation;
}

export interface TimeRange {
  start: string;
  end: string;
  /** True when the end time belongs to the following calendar day. */
  endsNextDay: boolean;
  rawText: string;
}

export interface ScheduleEntry {
  id: string;
  region: ExtractedField<RegionName>;
  city: ExtractedField<CityName>;
  sector: ExtractedField<SectorName | null>;
  date: ExtractedField<string>;
  timeRange: ExtractedField<TimeRange>;
  notes?: ExtractedField<string>;
}

export interface ScheduleProgram {
  id: string;
  title: string;
  status: ProgramStatus;
  sourceAssets: SourceAsset[];
  entries: ScheduleEntry[];
  createdAt: string;
  updatedAt: string;
  validatedAt?: string;
}

export type TimeRangeValidation =
  | { valid: true; value: TimeRange }
  | { valid: false; reason: 'invalid_start' | 'invalid_end' | 'ambiguous_full_day' };

export function timeToMinutes(value: string): number | null {
  if (!/^([01]\\d|2[0-3]):[0-5]\\d$/.test(value)) return null;
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

/**
 * Infers a midnight crossing only when the end clock time is earlier.
 * Equal start/end values are rejected because they could mean either zero
 * minutes or a full day and must be clarified from the official source.
 */
export function createTimeRange(
  start: string,
  end: string,
  rawText = `${start} - ${end}`
): TimeRangeValidation {
  const startMinutes = timeToMinutes(start);
  if (startMinutes === null) return { valid: false, reason: 'invalid_start' };

  const endMinutes = timeToMinutes(end);
  if (endMinutes === null) return { valid: false, reason: 'invalid_end' };
  if (startMinutes === endMinutes) {
    return { valid: false, reason: 'ambiguous_full_day' };
  }

  return {
    valid: true,
    value: {
      start,
      end,
      endsNextDay: endMinutes < startMinutes,
      rawText
    }
  };
}

export function isExtractedFieldReady<T>(field: ExtractedField<T>): boolean {
  return field.value !== null && field.reviewStatus === 'validated';
}

export function canValidateProgram(program: ScheduleProgram): boolean {
  return program.entries.length > 0 && program.entries.every((entry) =>
    isExtractedFieldReady(entry.region)
    && isExtractedFieldReady(entry.city)
    && isExtractedFieldReady(entry.date)
    && isValidIsoDate(entry.date.value as string)
    && isExtractedFieldReady(entry.timeRange)
    && createTimeRange(
      (entry.timeRange.value as TimeRange).start,
      (entry.timeRange.value as TimeRange).end,
      (entry.timeRange.value as TimeRange).rawText
    ).valid
    && (entry.sector.value === null || entry.sector.reviewStatus === 'validated')
  );
}
