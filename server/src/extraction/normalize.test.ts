import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeExtraction } from './normalize.js';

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
  source: {
    assetId: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
    page: 1,
    row: 4,
    column: 2
  },
  warnings: []
};

test('keeps every extracted row pending human validation', () => {
  const result = normalizeExtraction({ entries: [validEntry] });
  assert.equal(result.entries[0].reviewStatus, 'PENDING');
  assert.equal(result.entries[0].requiresReview, true);
  assert.deepEqual(result.entries[0].reviewReasons, []);
});

test('flags low confidence and missing sector for review', () => {
  const result = normalizeExtraction({
    entries: [{ ...validEntry, sector: null, confidence: 0.62 }]
  });
  assert.equal(result.entries[0].reviewReasons.length, 2);
});

test('corrects inconsistent overnight marker and flags it for review', () => {
  const result = normalizeExtraction({
    entries: [{ ...validEntry, endsNextDay: false }]
  });
  assert.equal(result.entries[0].endsNextDay, true);
  assert.equal(result.entries[0].reviewReasons.includes('Marqueur de passage au jour suivant corrigé à partir des heures.'), true);
});

test('drops an overlong sector and flags it for review', () => {
  const result = normalizeExtraction({
    entries: [{ ...validEntry, sector: 'A'.repeat(161) }]
  });
  assert.equal(result.entries[0].sector, null);
  assert.equal(result.entries[0].reviewReasons.includes('Secteur trop long pour être exploité sans contrôle.'), true);
});

test('rejects invalid time values', () => {
  assert.throws(() => normalizeExtraction({
    entries: [{ ...validEntry, startTime: '25:70' }]
  }));
});
