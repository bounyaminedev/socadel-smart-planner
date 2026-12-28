import assert from 'node:assert/strict';
import test from 'node:test';
import { generateProgramPdf } from './program-pdf.js';

test('generates a readable PDF with French accents and overnight ranges', () => {
  const pdf = generateProgramPdf({
    programDate: new Date('2026-12-28T00:00:00.000Z'),
    entries: [
      { region: 'Extrême-Nord', city: 'Maroua', sector: 'Domayo', startTime: '23:00', endTime: '08:00', endsNextDay: true },
      { region: 'Nord', city: 'Garoua', sector: null, startTime: '08:00', endTime: '12:00', endsNextDay: false }
    ]
  });
  const content = pdf.toString('ascii');
  assert.ok(content.startsWith('%PDF-1.4'));
  assert.match(content, /\/Count 1/);
  assert.match(content, /<534F434144454C/);
  assert.match(content, /286C656E64656D61696E29/);
  assert.match(content, /startxref/);
  assert.match(content, /%%EOF$/);
});

test('creates a valid empty-state PDF rather than crashing', () => {
  const pdf = generateProgramPdf({ programDate: new Date('2026-12-28T00:00:00.000Z'), entries: [] });
  assert.ok(pdf.length > 200);
  assert.ok(pdf.toString('ascii').includes('417563756E65206C69676E6520646973706F6E69626C652E'));
});

test('splits long programs into multiple PDF pages with distinct page objects', () => {
  const entries = Array.from({ length: 90 }, (_, index) => ({
    region: index < 45 ? 'Extrême-Nord' : 'Nord',
    city: index < 45 ? 'Maroua' : 'Garoua',
    sector: `Secteur ${index + 1}`,
    startTime: '06:00',
    endTime: '12:00',
    endsNextDay: false
  }));
  const content = generateProgramPdf({
    programDate: new Date('2026-12-28T00:00:00.000Z'),
    entries
  }).toString('ascii');
  assert.match(content, /\/Count [2-9]/);
  assert.match(content, /\/Kids \[5 0 R 7 0 R/);
  assert.match(content, /\/F2 4 0 R/);
});
