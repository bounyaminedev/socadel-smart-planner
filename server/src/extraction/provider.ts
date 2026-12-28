import type { ExtractionAsset, ExtractionProvider } from './contracts.js';
import { normalizeExtraction } from './normalize.js';

export interface ExtractionResult {
  provider: string;
  entries: ReturnType<typeof normalizeExtraction>['entries'];
  documentWarnings: string[];
}

/**
 * Provider-agnostic boundary for OCR/vision services.
 * The concrete provider is intentionally injected by the application layer;
 * credentials and vendor SDKs must remain server-side.
 */
export async function extractSchedule(
  provider: ExtractionProvider,
  asset: ExtractionAsset
): Promise<ExtractionResult> {
  const raw = await provider.extract(asset);
  const normalized = normalizeExtraction(raw);

  return {
    provider: provider.name,
    entries: normalized.entries,
    documentWarnings: normalized.documentWarnings
  };
}
