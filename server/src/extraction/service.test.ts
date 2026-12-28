import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeExtraction } from './normalize.js';
process.env.DATABASE_URL ??= 'postgresql://test:test@localhost:5432/socadel_test?schema=public';
const { prepareProgramDraft } = await import('./service.js');

const assetId = '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d';
const validEntry = {
  programDate: '2026-12-28',
  region: 'Extrême-Nord',
  city: 'Maroua',
  sector: 'Domayo',
  startTime: '23:00',
  endTime: '08:00',
  endsNextDay: true,
  rawText: 'Maroua - Domayo | 23h-08h',
  confidence: 0.97,
  source: { assetId, page: 1, row: 4, column: 2 },
  warnings: []
};

function candidates(entries: unknown[]) {
  return normalizeExtraction({ entries });
}

test('prepares one program with source provenance and pending review rows', () => {
  const normalized = candidates([validEntry]);
  const draft = prepareProgramDraft(normalized.entries, normalized.documentWarnings, new Set([assetId]));

  assert.equal(draft.programDate.toISOString(), '2026-12-28T00:00:00.000Z');
  assert.equal(draft.entries.length, 1);
  assert.equal(draft.entries[0].reviewStatus, 'PENDING');
  assert.equal(draft.entries[0].sourceAssetId, assetId);
  assert.equal(draft.entries[0].sourceRow, 4);
  assert.equal(draft.entries[0].endsNextDay, true);
});

test('rejects a batch containing multiple program dates', () => {
  const normalized = candidates([
    validEntry,
    { ...validEntry, programDate: '2026-12-29', city: 'Kaélé' }
  ]);

  assert.throws(
    () => prepareProgramDraft(normalized.entries, normalized.documentWarnings, new Set([assetId])),
    /Plusieurs dates/
  );
});

test('rejects entries whose source image is not in the uploaded batch', () => {
  const normalized = candidates([validEntry]);
  assert.throws(
    () => prepareProgramDraft(normalized.entries, normalized.documentWarnings, new Set()),
    /ne fait pas partie/
  );
});

test('rejects an empty extraction instead of creating an empty program', () => {
  assert.throws(
    () => prepareProgramDraft([], [], new Set([assetId])),
    /Aucune ligne/
  );
});
