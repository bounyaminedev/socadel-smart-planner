import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { fileTypeFromFile } from 'file-type';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';
import { prisma } from './db.js';

const allowedMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);

const uploadDirectory = path.resolve(config.UPLOAD_DIR);
const storage = multer.diskStorage({
  destination: (_req, _file, callback) => callback(null, uploadDirectory),
  filename: (_req, _file, callback) => callback(null, randomUUID())
});

const upload = multer({
  storage,
  limits: {
    files: config.MAX_UPLOAD_FILES,
    fileSize: config.MAX_UPLOAD_BYTES,
    fields: 0,
    parts: config.MAX_UPLOAD_FILES
  },
  fileFilter: (_req, file, callback) => {
    if (!allowedMimeTypes.has(file.mimetype)) {
      callback(new Error('FORMAT_NON_AUTORISE'));
      return;
    }
    callback(null, true);
  }
});

async function sha256File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({
    origin(origin, callback) {
      if (!origin || config.corsOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error('ORIGINE_NON_AUTORISEE'));
    }
  }));
  app.use(express.json({ limit: '32kb' }));

  app.get('/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.status(200).json({ status: 'ok', database: 'connected', service: 'socadel-smart-planner-api' });
    } catch {
      res.status(503).json({ status: 'degraded', database: 'unavailable', service: 'socadel-smart-planner-api' });
    }
  });

  app.post('/api/v1/sources', upload.array('images', config.MAX_UPLOAD_FILES), async (req, res, next) => {
    const files = (req.files ?? []) as Express.Multer.File[];
    if (files.length === 0) {
      res.status(400).json({ error: 'Aucune image reçue.', code: 'NO_FILES' });
      return;
    }

    const accepted: {
      file: Express.Multer.File;
      originalName: string;
      mimeType: string;
      sha256: string;
    }[] = [];
    const rejected: { name: string; reason: string }[] = [];

    for (const file of files) {
      try {
        const detected = await fileTypeFromFile(file.path);
        if (!detected || !allowedMimeTypes.has(detected.mime) || detected.mime !== file.mimetype) {
          await unlink(file.path);
          rejected.push({ name: path.basename(file.originalname), reason: 'Le contenu réel du fichier ne correspond pas à une image autorisée.' });
          continue;
        }

        accepted.push({
          file,
          originalName: path.basename(file.originalname).slice(0, 180),
          mimeType: detected.mime,
          sha256: await sha256File(file.path)
        });
      } catch (error) {
        await unlink(file.path).catch(() => undefined);
        await Promise.all(accepted.map(({ file: acceptedFile }) => unlink(acceptedFile.path).catch(() => undefined)));
        next(error);
        return;
      }
    }

    if (accepted.length === 0) {
      res.status(422).json({ accepted: [], rejected, error: 'Aucune image valide dans ce lot.', code: 'NO_VALID_IMAGES' });
      return;
    }

    try {
      const batch = await prisma.uploadBatch.create({
        data: {
          sources: {
            create: accepted.map(({ file, originalName, mimeType, sha256 }) => ({
              originalName,
              storageKey: file.filename,
              mimeType,
              size: file.size,
              sha256
            }))
          }
        },
        include: { sources: true }
      });

      res.status(201).json({
        batchId: batch.id,
        status: batch.status,
        accepted: batch.sources.map((source) => ({
          id: source.id,
          originalName: source.originalName,
          mimeType: source.mimeType,
          size: source.size,
          sha256: source.sha256,
          createdAt: source.createdAt.toISOString()
        })),
        rejected,
        message: 'Images originales conservées et lot enregistré.'
      });
    } catch (error) {
      await Promise.all(accepted.map(({ file }) => unlink(file.path).catch(() => undefined)));
      next(error);
    }
  });

  const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof multer.MulterError) {
      const tooLarge = error.code === 'LIMIT_FILE_SIZE';
      res.status(tooLarge ? 413 : 400).json({
        error: tooLarge ? 'Une image dépasse la taille maximale autorisée.' : 'Lot de fichiers invalide.',
        code: error.code
      });
      return;
    }
    if (error instanceof Error && error.message === 'FORMAT_NON_AUTORISE') {
      res.status(415).json({ error: 'Formats acceptés : JPEG, PNG et WebP.', code: 'UNSUPPORTED_MEDIA_TYPE' });
      return;
    }
    if (error instanceof Error && error.message === 'ORIGINE_NON_AUTORISEE') {
      res.status(403).json({ error: 'Origine non autorisée.', code: 'CORS_ORIGIN_DENIED' });
      return;
    }
    console.error('Erreur API:', error);
    res.status(500).json({ error: 'Une erreur interne est survenue.', code: 'INTERNAL_ERROR' });
  };
  app.use(errorHandler);

  return {
    app,
    prepare: async () => {
      await mkdir(uploadDirectory, { recursive: true });
      await prisma.$connect();
    }
  };
}
