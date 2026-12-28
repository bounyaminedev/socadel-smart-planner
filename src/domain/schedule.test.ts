import { describe, expect, it } from 'vitest';
import {
  canValidateProgram,
  createTimeRange,
  isValidIsoDate,
  timeToMinutes,
  type ExtractedField,
  type ScheduleProgram,
  type SourceLocation,
  type TimeRange
} from './schedule';

const source: SourceLocation = { sourceAssetId: 'source-1', row: 1, column: 1 };

function field<T>(value: T | null, status: ExtractedField<T>['reviewStatus'] = 'validated'): ExtractedField<T> {
  return { value, rawText: value === null ? '' : String(value), confidence: 0.99, reviewStatus: status, source };
}

function program(overrides: Partial<ScheduleProgram> = {}): ScheduleProgram {
  const range: TimeRange = { start: '08:00', end: '16:00', endsNextDay: false, rawText: '08h-16h' };
  return {
    id: 'program-1',
    title: 'Programme officiel',
    status: 'review',
    sourceAssets: [{
      id: 'source-1',
      originalName: 'programme.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 1200,
      importedAt: '2026-12-28T08:00:00.000Z'
    }],
    entries: [{
      id: 'entry-1',
      region: field('Extrême-Nord'),
      city: field('Maroua'),
      sector: field(null),
      date: field('2026-12-28'),
      timeRange: field(range)
    }],
    createdAt: '2026-12-28T08:00:00.000Z',
    updatedAt: '2026-12-28T08:00:00.000Z',
    ...overrides
  };
}

describe('timeToMinutes', () => {
  it('converts a valid 24-hour time', () => {
    expect(timeToMinutes('23:59')).toBe(1439);
    expect(timeToMinutes('00:00')).toBe(0);
  });

  it('rejects malformed or out-of-range times', () => {
    expect(timeToMinutes('24:00')).toBeNull();
    expect(timeToMinutes('8:00')).toBeNull();
    expect(timeToMinutes('12:60')).toBeNull();
  });
});

describe('isValidIsoDate', () => {
  it('accepts real calendar dates in ISO format', () => {
    expect(isValidIsoDate('2026-12-28')).toBe(true);
    expect(isValidIsoDate('2024-02-29')).toBe(true);
  });

  it('rejects impossible dates and non-ISO formats', () => {
    expect(isValidIsoDate('2025-02-29')).toBe(false);
    expect(isValidIsoDate('2026-13-01')).toBe(false);
    expect(isValidIsoDate('28/12/2026')).toBe(false);
  });
});

describe('createTimeRange', () => {
  it('recognizes a normal time range', () => {
    expect(createTimeRange('08:00', '16:00')).toMatchObject({
      valid: true,
      value: { endsNextDay: false }
    });
  });

  it('recognizes a range crossing midnight', () => {
    expect(createTimeRange('23:00', '08:00')).toMatchObject({
      valid: true,
      value: { endsNextDay: true }
    });
  });

  it('rejects equal times because full-day intent is ambiguous', () => {
    expect(createTimeRange('08:00', '08:00')).toEqual({
      valid: false,
      reason: 'ambiguous_full_day'
    });
  });

  it('rejects invalid clock values', () => {
    expect(createTimeRange('25:00', '08:00')).toEqual({ valid: false, reason: 'invalid_start' });
    expect(createTimeRange('08:00', '25:00')).toEqual({ valid: false, reason: 'invalid_end' });
  });
});

describe('canValidateProgram', () => {
  it('allows a program when every required field is validated', () => {
    expect(canValidateProgram(program())).toBe(true);
  });

  it('blocks an empty program', () => {
    expect(canValidateProgram(program({ entries: [] }))).toBe(false);
  });

  it('blocks entries with fields awaiting human review', () => {
    const candidate = program();
    candidate.entries[0].city = field('Maroua', 'needs_review');
    expect(canValidateProgram(candidate)).toBe(false);
  });

  it('blocks invalid dates and ambiguous time ranges', () => {
    const invalidDate = program();
    invalidDate.entries[0].date = field('2026-02-30');
    expect(canValidateProgram(invalidDate)).toBe(false);

    const ambiguousTime = program();
    ambiguousTime.entries[0].timeRange = field({
      start: '08:00',
      end: '08:00',
      endsNextDay: false,
      rawText: '08h-08h'
    });
    expect(canValidateProgram(ambiguousTime)).toBe(false);
  });
});
