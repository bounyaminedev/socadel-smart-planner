import path from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { prisma } from '../db.js';
import type { ExtractionAsset, ExtractionProvider, ReviewCandidate } from './contracts.js';
import { extractSchedule } from './provider.js';

export interface BatchSource {
  id: string;
  storageKey: string;
  mimeType: string;
  originalName: string;
}

export interface ExtractionBatchSnapshot {
  id: string;
  status: string;
  sources: BatchSource[];
}

export interface PreparedProgram {
  programDate: Date;
  entries: {
    region: string;
    city: string;
    sector: string | null;
    startTime: string;
    endTime: string;
    endsNextDay: boolean;
    rawText: string | null;
    reviewStatus: 'PENDING';
    sourceAssetId: string;
    sourcePage: number;
    sourceRow: number | null;
    sourceColumn: number | null;
    confidence: number;
  }[];
  documentWarnings: string[];
}

/**
 * Converts provider output into database-ready data. It deliberately rejects
 * mixed dates and references to assets outside the uploaded batch.
 */
export function prepareProgramDraft(
  entries: ReviewCandidate[],
  documentWarnings: string[],
  sourceIds: ReadonlySet<string>
): PreparedProgram {
  if (entries.length === 0) {
    throw new Error('Aucune ligne exploitable détectée dans les images.');
  }

  const dates = [...new Set(entries.map((entry) => entry.programDate))];
  if (dates.length !== 1) {
    throw new Error('Plusieurs dates de programme détectées. Séparez les images par date avant extraction.');
  }

  for (const entry of entries) {
    if (!sourceIds.has(entry.source.assetId)) {
      throw new Error('Une ligne fait référence à une image qui ne fait pas partie de ce lot.');
    }
  }

  return {
    programDate: new Date(`${dates[0]}T00:00:00.000Z`),
    documentWarnings: [...new Set(documentWarnings)],
    entries: entries.map((entry) => ({
      region: entry.region,
      city: entry.city,
      sector: entry.sector,
      startTime: entry.startTime,
      endTime: entry.endTime,
      endsNextDay: entry.endsNextDay,
      rawText: entry.rawText,
      reviewStatus: 'PENDING',
      sourceAssetId: entry.source.assetId,
      sourcePage: entry.source.page,
      sourceRow: entry.source.row,
      sourceColumn: entry.source.column,
      confidence: entry.confidence
    }))
  };
}

type ExtractionDatabase = Pick<PrismaClient, 'uploadBatch' | 'scheduleProgram' | '$transaction'>;

const supportedMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Internal orchestration service. It is intentionally not exposed as a public
 * HTTP route until authentication and operator authorization are implemented.
 */
export async function extractUploadedBatch(
  batchId: string,
  provider: ExtractionProvider,
  database: ExtractionDatabase = prisma,
  uploadDirectory = process.env.UPLOAD_DIR ?? './private-uploads'
): Promise<{ programId: string; programDate: string; entriesCreated: number; warnings: string[] }> {
  const batch = await database.uploadBatch.findUnique({
    where: { id: batchId },
    include: { sources: true }
  }) as ExtractionBatchSnapshot | null;

  if (!batch) throw new Error('Lot d’images introuvable.');
  if (batch.sources.length === 0) throw new Error('Ce lot ne contient aucune image.');
  if (batch.status === 'EXTRACTING') throw new Error('Une extraction est déjà en cours pour ce lot.');
  if (batch.status === 'VALIDATED') throw new Error('Un lot déjà validé ne peut pas être réextrait.');
  if (batch.status === 'REVIEW_REQUIRED') throw new Error('Ce lot a déjà été extrait. Ouvrez son programme pour le contrôler.');

  await database.uploadBatch.update({
    where: { id: batchId },
    data: { status: 'EXTRACTING' }
  });

  try {
    const results = await Promise.all(batch.sources.map((source) => {
      if (!supportedMimeTypes.has(source.mimeType)) {
        throw new Error(`Format source non pris en charge : ${source.originalName}`);
      }
      const asset: ExtractionAsset = {
        id: source.id,
        path: path.resolve(uploadDirectory, source.storageKey),
        mimeType: source.mimeType as ExtractionAsset['mimeType'],
        originalName: source.originalName
      };
      return extractSchedule(provider, asset);
    }));

    const entries = results.flatMap((result) => result.entries);
    const warnings = results.flatMap((result) => result.documentWarnings);
    const draft = prepareProgramDraft(entries, warnings, new Set(batch.sources.map((source) => source.id)));

    const program = await database.$transaction(async (tx) => {
      const created = await tx.scheduleProgram.create({
        data: {
          batchId,
          programDate: draft.programDate,
          status: 'REVIEW_REQUIRED',
          entries: { create: draft.entries }
        },
        select: { id: true, programDate: true, _count: { select: { entries: true } } }
      });

      await tx.uploadBatch.update({
        where: { id: batchId },
        data: { status: 'REVIEW_REQUIRED' }
      });
      return created;
    });

    return {
      programId: program.id,
      programDate: program.programDate.toISOString().slice(0, 10),
      entriesCreated: program._count.entries,
      warnings: draft.documentWarnings
    };
  } catch (error) {
    await database.uploadBatch.update({
      where: { id: batchId },
      data: { status: 'FAILED' }
    }).catch(() => undefined);
    throw error;
  }
}
