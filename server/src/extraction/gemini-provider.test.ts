import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { GeminiVisionProvider } from './gemini-provider.js';

test('requires a non-empty Gemini API key', () => {
  assert.throws(() => new GeminiVisionProvider('  '), /clé Gemini API/);
});

test('sends image bytes to Gemini and parses its JSON response', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'socadel-gemini-'));
  const imagePath = path.join(directory, 'source.png');
  await writeFile(imagePath, Buffer.from([137, 80, 78, 71]));

  const originalFetch = globalThis.fetch;
  let requestUrl = '';
  let requestHeaders: HeadersInit | undefined;
  let requestBody = '';

  globalThis.fetch = (async (input: URL | RequestInfo, init?: RequestInit) => {
    requestUrl = String(input);
    requestHeaders = init?.headers;
    requestBody = String(init?.body ?? '');
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify({ entries: [], documentWarnings: ['Date illisible'] }) }] } }]
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;

  try {
    const provider = new GeminiVisionProvider('test-secret');
    const result = await provider.extract({
      id: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
      path: imagePath,
      mimeType: 'image/png',
      originalName: 'planning.png'
    }) as { entries: unknown[]; documentWarnings: string[] };

    assert.equal(result.entries.length, 0);
    assert.deepEqual(result.documentWarnings, ['Date illisible']);
    assert.equal(requestUrl.includes('test-secret'), false);
    assert.equal(new Headers(requestHeaders).get('x-goog-api-key'), 'test-secret');
    const body = JSON.parse(requestBody);
    assert.equal(body.contents[0].parts[1].inline_data.mime_type, 'image/png');
    assert.equal(body.contents[0].parts[1].inline_data.data, Buffer.from([137, 80, 78, 71]).toString('base64'));
  } finally {
    globalThis.fetch = originalFetch;
    await rm(directory, { recursive: true, force: true });
  }
});

test('retries temporary Gemini high-demand errors', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'socadel-gemini-'));
  const imagePath = path.join(directory, 'source.png');
  await writeFile(imagePath, Buffer.from([137, 80, 78, 71]));

  const originalFetch = globalThis.fetch;
  let requestCount = 0;

  globalThis.fetch = (async () => {
    requestCount += 1;
    if (requestCount === 1) {
      return new Response(JSON.stringify({
        error: { message: 'This model is currently experiencing high demand.' }
      }), { status: 503, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify({ entries: [], documentWarnings: [] }) }] } }]
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;

  try {
    const provider = new GeminiVisionProvider('test-secret', 'gemini-2.5-flash', {
      maxAttempts: 3,
      retryDelayMs: 0
    });
    const result = await provider.extract({
      id: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
      path: imagePath,
      mimeType: 'image/png',
      originalName: 'planning.png'
    }) as { entries: unknown[] };

    assert.equal(result.entries.length, 0);
    assert.equal(requestCount, 2);
  } finally {
    globalThis.fetch = originalFetch;
    await rm(directory, { recursive: true, force: true });
  }
});

test('rechecks missing sectors in a second visual pass and matches exact table coordinates', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'socadel-gemini-sector-'));
  const imagePath = path.join(directory, 'source.png');
  await writeFile(imagePath, Buffer.from([137, 80, 78, 71]));

  const originalFetch = globalThis.fetch;
  let requestCount = 0;
  globalThis.fetch = (async (_input: URL | RequestInfo, init?: RequestInit) => {
    requestCount += 1;
    const body = JSON.parse(String(init?.body ?? ''));
    const prompt = body.contents[0].parts[0].text as string;
    const result = requestCount === 1
      ? {
          entries: [{
            programDate: '2026-12-28',
            region: 'Extrême-Nord',
            city: 'Maroua',
            sector: null,
            startTime: '08:00',
            endTime: '12:00',
            endsNextDay: false,
            rawText: 'Maroua | 08h-12h',
            confidence: 0.88,
            source: { assetId: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d', page: 1, row: 4, column: 2 },
            warnings: []
          }],
          documentWarnings: []
        }
      : { sectors: [{ row: 4, column: 2, sector: 'Domayo', confidence: 0.96 }] };
    if (requestCount === 2) {
      assert.match(prompt, /DEUXIÈME LECTURE VISUELLE/);
      assert.match(prompt, /"row":4/);
    }
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(result) }] } }]
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;

  try {
    const provider = new GeminiVisionProvider('test-secret', 'gemini-2.5-flash', { retryDelayMs: 0 });
    const result = await provider.extract({
      id: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
      path: imagePath,
      mimeType: 'image/png',
      originalName: 'planning.png'
    }) as { entries: Array<{ sector: string | null; warnings: string[] }> };

    assert.equal(requestCount, 2);
    assert.equal(result.entries[0].sector, 'Domayo');
    assert.ok(result.entries[0].warnings.some((warning) => warning.includes('seconde lecture')));
  } finally {
    globalThis.fetch = originalFetch;
    await rm(directory, { recursive: true, force: true });
  }
});

test('does not recover a sector when the second-pass coordinates do not match', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'socadel-gemini-sector-mismatch-'));
  const imagePath = path.join(directory, 'source.png');
  await writeFile(imagePath, Buffer.from([137, 80, 78, 71]));

  const originalFetch = globalThis.fetch;
  let requestCount = 0;
  globalThis.fetch = (async () => {
    requestCount += 1;
    const result = requestCount === 1
      ? {
          entries: [{
            programDate: '2026-12-28',
            region: 'Extrême-Nord',
            city: 'Maroua',
            sector: null,
            startTime: '08:00',
            endTime: '12:00',
            endsNextDay: false,
            rawText: null,
            confidence: 0.7,
            source: { assetId: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d', page: 1, row: 4, column: 2 },
            warnings: []
          }],
          documentWarnings: []
        }
      : { sectors: [{ row: 99, column: 2, sector: 'Domayo', confidence: 0.99 }] };
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify(result) }] } }]
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;

  try {
    const provider = new GeminiVisionProvider('test-secret', 'gemini-2.5-flash', { retryDelayMs: 0 });
    const result = await provider.extract({
      id: '9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d',
      path: imagePath,
      mimeType: 'image/png',
      originalName: 'planning.png'
    }) as { entries: Array<{ sector: string | null }> };

    assert.equal(result.entries[0].sector, null);
  } finally {
    globalThis.fetch = originalFetch;
    await rm(directory, { recursive: true, force: true });
  }
});
