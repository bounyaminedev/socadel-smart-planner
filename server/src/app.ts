import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import helmet from 'helmet';
import multer from 'multer';
import { z } from 'zod';
import { fileTypeFromFile } from 'file-type';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';
import { prisma } from './db.js';
import { createOperatorAuth } from './auth/operator-auth.js';
import { clearSessionCookie, createSessionCookie, isValidPassword } from './auth/operator-session.js';
import { GeminiVisionProvider } from './extraction/gemini-provider.js';
import { extractUploadedBatch } from './extraction/service.js';
import { generateProgramPdf } from './export/program-pdf.js';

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
    credentials: true,
    origin(origin, callback) {
      if (!origin || config.corsOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error('ORIGINE_NON_AUTORISEE'));
    }
  }));
  app.use(express.json({ limit: '32kb' }));


  const operatorAuth = createOperatorAuth(config.REVIEW_API_TOKEN, config.REVIEW_SESSION_SECRET);
  const loginAttempts = new Map<string, { count: number; resetAt: number }>();

  app.post('/api/v1/auth/login', (req, res) => {
    if (!config.REVIEW_LOGIN_PASSWORD || !config.REVIEW_SESSION_SECRET) {
      res.status(503).json({ error: 'La connexion opérateur n’est pas configurée.', code: 'LOGIN_NOT_CONFIGURED' });
      return;
    }
    const now = Date.now();
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const attempt = loginAttempts.get(ip);
    if (attempt && attempt.resetAt > now && attempt.count >= 5) {
      res.setHeader('Retry-After', String(Math.ceil((attempt.resetAt - now) / 1000)));
      res.status(429).json({ error: 'Trop de tentatives. Réessayez plus tard.', code: 'LOGIN_RATE_LIMITED' });
      return;
    }
    const body = z.object({ password: z.string().min(1).max(256) }).strict().safeParse(req.body);
    if (!body.success || !isValidPassword(body.data.password, config.REVIEW_LOGIN_PASSWORD)) {
      const nextAttempt = !attempt || attempt.resetAt <= now
        ? { count: 1, resetAt: now + 15 * 60 * 1000 }
        : { ...attempt, count: attempt.count + 1 };
      loginAttempts.set(ip, nextAttempt);
      res.status(401).json({ error: 'Mot de passe incorrect.', code: 'INVALID_CREDENTIALS' });
      return;
    }
    loginAttempts.delete(ip);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Set-Cookie', createSessionCookie(config.REVIEW_SESSION_SECRET, config.NODE_ENV === 'production'));
    res.json({ authenticated: true, expiresIn: 28800 });
  });

  app.get('/api/v1/auth/session', operatorAuth, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ authenticated: true });
  });

  app.post('/api/v1/auth/logout', operatorAuth, (_req, res) => {
    res.setHeader('Set-Cookie', clearSessionCookie(config.NODE_ENV === 'production'));
    res.json({ authenticated: false });
  });

  const uuidParam = z.string().uuid();
  const dateParam = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  });
  const entryUpdateSchema = z.object({
    region: z.string().trim().min(2).max(100),
    city: z.string().trim().min(2).max(120),
    sector: z.string().trim().min(1).max(160).nullable(),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    endsNextDay: z.boolean(),
    rawText: z.string().max(2000).nullable()
  }).strict().superRefine((entry, context) => {
    const start = Number(entry.startTime.slice(0, 2)) * 60 + Number(entry.startTime.slice(3));
    const end = Number(entry.endTime.slice(0, 2)) * 60 + Number(entry.endTime.slice(3));
    if (start === end || entry.endsNextDay !== (end < start)) {
      context.addIssue({ code: z.ZodIssueCode.custom, path: ['endsNextDay'], message: 'La plage horaire ou son passage au jour suivant est incohérent.' });
    }
  });

  // All source uploads and program-review operations require the operator token.
  app.get('/api/v1/programs', operatorAuth, async (_req, res, next) => {
    try {
      const programs = await prisma.scheduleProgram.findMany({
        orderBy: [{ programDate: 'desc' }, { createdAt: 'desc' }],
        take: 50,
        select: {
          id: true, programDate: true, status: true, createdAt: true,
          _count: { select: { entries: true } }
        }
      });
      res.setHeader('Cache-Control', 'no-store');
      res.json({ programs });
    } catch (error) { next(error); }
  });

  app.get('/api/v1/programs/:programId', operatorAuth, async (req, res, next) => {
    try {
      const id = uuidParam.safeParse(req.params.programId);
      if (!id.success) { res.status(400).json({ error: 'Identifiant de programme invalide.', code: 'INVALID_ID' }); return; }
      const program = await prisma.scheduleProgram.findUnique({
        where: { id: id.data },
        include: {
          batch: { select: { id: true, status: true, sources: { select: {
            id: true, originalName: true, mimeType: true, size: true, sha256: true, createdAt: true
          } } } },
          entries: { orderBy: [{ region: 'asc' }, { city: 'asc' }, { sector: 'asc' }, { startTime: 'asc' }] }
        }
      });
      if (!program) { res.status(404).json({ error: 'Programme introuvable.', code: 'PROGRAM_NOT_FOUND' }); return; }
      res.setHeader('Cache-Control', 'no-store');
      res.json({ program });
    } catch (error) { next(error); }
  });

  app.delete('/api/v1/programs/:programId', operatorAuth, async (req, res, next) => {
    try {
      const id = uuidParam.safeParse(req.params.programId);
      if (!id.success) {
        res.status(400).json({ error: 'Identifiant de programme invalide.', code: 'INVALID_ID' });
        return;
      }

      const result = await prisma.$transaction(async (tx) => {
        const program = await tx.scheduleProgram.findUnique({
          where: { id: id.data },
          select: {
            id: true,
            batchId: true,
            batch: { select: { status: true, sources: { select: { storageKey: true } } } }
          }
        });
        if (!program) return { kind: 'missing' as const };
        if (program.batch.status === 'EXTRACTING') return { kind: 'extracting' as const };

        // Entries are cascade-deleted with the program; source metadata with its batch.
        await tx.scheduleProgram.delete({ where: { id: program.id } });
        await tx.uploadBatch.delete({ where: { id: program.batchId } });
        return { kind: 'deleted' as const, storageKeys: program.batch.sources.map((source) => source.storageKey) };
      });

      if (result.kind === 'missing') {
        res.status(404).json({ error: 'Programme introuvable.', code: 'PROGRAM_NOT_FOUND' });
        return;
      }
      if (result.kind === 'extracting') {
        res.status(409).json({ error: 'Impossible de supprimer un programme pendant son analyse.', code: 'PROGRAM_EXTRACTING' });
        return;
      }

      // Database deletion is authoritative. Remove the now-unreferenced private files afterwards.
      const cleanup = await Promise.allSettled(
        result.storageKeys.map((storageKey) => unlink(path.resolve(uploadDirectory, storageKey)))
      );
      const filesPendingCleanup = cleanup.filter((item) => item.status === 'rejected').length;
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        deleted: true,
        filesPendingCleanup,
        message: filesPendingCleanup
          ? 'Programme supprimé. Certains fichiers sources nécessitent un nettoyage serveur.'
          : 'Programme, lignes et images sources supprimés.'
      });
    } catch (error) { next(error); }
  });

  app.get('/api/v1/programs/:programId/pdf', operatorAuth, async (req, res, next) => {
    try {
      const id = uuidParam.safeParse(req.params.programId);
      if (!id.success) {
        res.status(400).json({ error: 'Identifiant de programme invalide.', code: 'INVALID_ID' });
        return;
      }
      const program = await prisma.scheduleProgram.findUnique({
        where: { id: id.data },
        select: {
          programDate: true,
          status: true,
          entries: {
            select: { region: true, city: true, sector: true, startTime: true, endTime: true, endsNextDay: true }
          }
        }
      });
      if (!program) {
        res.status(404).json({ error: 'Programme introuvable.', code: 'PROGRAM_NOT_FOUND' });
        return;
      }
      if (program.status !== 'VALIDATED') {
        res.status(409).json({ error: 'Le PDF est disponible uniquement après validation complète du programme.', code: 'PROGRAM_NOT_VALIDATED' });
        return;
      }
      if (program.entries.length === 0) {
        res.status(409).json({ error: 'Ce programme ne contient aucune ligne à exporter.', code: 'EMPTY_PROGRAM' });
        return;
      }
      const pdf = generateProgramPdf(program);
      const date = program.programDate.toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="socadel-programme-${date}.pdf"`);
      res.setHeader('Content-Length', String(pdf.length));
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(pdf);
    } catch (error) { next(error); }
  });

  app.patch('/api/v1/programs/:programId', operatorAuth, async (req, res, next) => {
    try {
      const id = uuidParam.safeParse(req.params.programId);
      const body = z.object({ programDate: dateParam }).strict().safeParse(req.body);
      if (!id.success || !body.success) {
        res.status(400).json({ error: 'Identifiant ou date de programme invalide.', code: 'INVALID_INPUT' }); return;
      }
      const updated = await prisma.scheduleProgram.updateMany({
        where: { id: id.data, status: 'REVIEW_REQUIRED' },
        data: { programDate: new Date(`${body.data.programDate}T00:00:00.000Z`) }
      });
      if (updated.count === 0) {
        const exists = await prisma.scheduleProgram.findUnique({ where: { id: id.data }, select: { id: true } });
        res.status(exists ? 409 : 404).json({ error: exists ? 'Ce programme ne peut plus être modifié.' : 'Programme introuvable.', code: exists ? 'PROGRAM_LOCKED' : 'PROGRAM_NOT_FOUND' });
        return;
      }
      res.json({ message: 'Date du programme mise à jour.', programDate: body.data.programDate });
    } catch (error) { next(error); }
  });

  app.patch('/api/v1/entries/:entryId', operatorAuth, async (req, res, next) => {
    try {
      const id = uuidParam.safeParse(req.params.entryId);
      const body = entryUpdateSchema.safeParse(req.body);
      if (!id.success || !body.success) {
        res.status(400).json({ error: 'Données de ligne invalides.', code: 'INVALID_ENTRY' }); return;
      }
      const existing = await prisma.scheduleEntry.findUnique({
        where: { id: id.data },
        select: { id: true, program: { select: { status: true } } }
      });
      if (!existing) { res.status(404).json({ error: 'Ligne introuvable.', code: 'ENTRY_NOT_FOUND' }); return; }
      if (existing.program.status !== 'REVIEW_REQUIRED') {
        res.status(409).json({ error: 'Ce programme est verrouillé.', code: 'PROGRAM_LOCKED' }); return;
      }
      const entry = await prisma.scheduleEntry.update({
        where: { id: id.data },
        data: { ...body.data, reviewStatus: 'PENDING' }
      });
      res.json({ entry, message: 'Ligne corrigée. Elle doit être validée à nouveau.' });
    } catch (error) { next(error); }
  });

  app.patch('/api/v1/entries/:entryId/review', operatorAuth, async (req, res, next) => {
    try {
      const id = uuidParam.safeParse(req.params.entryId);
      const body = z.object({ reviewStatus: z.enum(['VALIDATED', 'REJECTED']) }).strict().safeParse(req.body);
      if (!id.success || !body.success) {
        res.status(400).json({ error: 'Statut de revue invalide.', code: 'INVALID_REVIEW_STATUS' }); return;
      }
      const existing = await prisma.scheduleEntry.findUnique({
        where: { id: id.data },
        select: { id: true, program: { select: { status: true } } }
      });
      if (!existing) { res.status(404).json({ error: 'Ligne introuvable.', code: 'ENTRY_NOT_FOUND' }); return; }
      if (existing.program.status !== 'REVIEW_REQUIRED') {
        res.status(409).json({ error: 'Ce programme est verrouillé.', code: 'PROGRAM_LOCKED' }); return;
      }
      const entry = await prisma.scheduleEntry.update({ where: { id: id.data }, data: { reviewStatus: body.data.reviewStatus } });
      res.json({ entry });
    } catch (error) { next(error); }
  });

  app.post('/api/v1/programs/:programId/validate', operatorAuth, async (req, res, next) => {
    try {
      const id = uuidParam.safeParse(req.params.programId);
      if (!id.success) { res.status(400).json({ error: 'Identifiant de programme invalide.', code: 'INVALID_ID' }); return; }
      const result = await prisma.$transaction(async (tx) => {
        const program = await tx.scheduleProgram.findUnique({
          where: { id: id.data }, include: { entries: { select: { reviewStatus: true } } }
        });
        if (!program) return { kind: 'missing' as const };
        if (program.status !== 'REVIEW_REQUIRED') return { kind: 'locked' as const };
        const pending = program.entries.filter((entry) => entry.reviewStatus !== 'VALIDATED').length;
        if (program.entries.length === 0 || pending > 0) return { kind: 'incomplete' as const, pending, total: program.entries.length };
        await tx.scheduleProgram.update({ where: { id: id.data }, data: { status: 'VALIDATED' } });
        await tx.uploadBatch.update({ where: { id: program.batchId }, data: { status: 'VALIDATED' } });
        return { kind: 'validated' as const, total: program.entries.length };
      });
      if (result.kind === 'missing') { res.status(404).json({ error: 'Programme introuvable.', code: 'PROGRAM_NOT_FOUND' }); return; }
      if (result.kind === 'locked') { res.status(409).json({ error: 'Ce programme est déjà verrouillé.', code: 'PROGRAM_LOCKED' }); return; }
      if (result.kind === 'incomplete') { res.status(409).json({ error: 'Toutes les lignes doivent être contrôlées et validées.', code: 'REVIEW_INCOMPLETE', pending: result.pending, total: result.total }); return; }
      res.json({ status: 'VALIDATED', entriesValidated: result.total });
    } catch (error) { next(error); }
  });

  app.get('/api/v1/sources/:sourceId/content', operatorAuth, async (req, res, next) => {
    try {
      const id = uuidParam.safeParse(req.params.sourceId);
      if (!id.success) { res.status(400).json({ error: 'Identifiant de source invalide.', code: 'INVALID_ID' }); return; }
      const source = await prisma.sourceAsset.findUnique({ where: { id: id.data }, select: { storageKey: true, mimeType: true, originalName: true } });
      if (!source) { res.status(404).json({ error: 'Image source introuvable.', code: 'SOURCE_NOT_FOUND' }); return; }
      const filePath = path.resolve(uploadDirectory, source.storageKey);
      res.setHeader('Content-Type', source.mimeType);
      res.setHeader('Content-Disposition', `inline; filename="${source.originalName.replace(/[^a-zA-Z0-9._-]/g, '_')}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      const stream = createReadStream(filePath);
      stream.on('error', next);
      stream.pipe(res);
    } catch (error) { next(error); }
  });

  app.get('/health', async (_req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.status(200).json({ status: 'ok', database: 'connected', service: 'socadel-smart-planner-api' });
    } catch {
      res.status(503).json({ status: 'degraded', database: 'unavailable', service: 'socadel-smart-planner-api' });
    }
  });

  app.post('/api/v1/sources', operatorAuth, upload.array('images', config.MAX_UPLOAD_FILES), async (req, res, next) => {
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


  app.post('/api/v1/batches/:batchId/extract', operatorAuth, async (req, res, next) => {
    const id = uuidParam.safeParse(req.params.batchId);
    if (!id.success) {
      res.status(400).json({ error: 'Identifiant de lot invalide.', code: 'INVALID_BATCH_ID' });
      return;
    }
    if (!config.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Le moteur OCR n’est pas configuré. Ajoutez GEMINI_API_KEY dans les variables privées du serveur.',
        code: 'OCR_NOT_CONFIGURED'
      });
      return;
    }
    try {
      const provider = new GeminiVisionProvider(config.GEMINI_API_KEY, config.GEMINI_MODEL);
      const result = await extractUploadedBatch(id.data, provider, prisma, uploadDirectory);
      res.status(201).json(result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Échec de l’extraction.';
      const notFound = message === 'Lot d’images introuvable.';
      const conflict = message.includes('déjà en cours') || message.includes('déjà extrait') || message.includes('déjà validé');
      const providerFailure = message.includes('Gemini') || message.includes('réponse') || message.includes('JSON valide');
      res.status(notFound ? 404 : conflict ? 409 : providerFailure ? 502 : 422).json({
        error: message,
        code: notFound ? 'BATCH_NOT_FOUND' : conflict ? 'BATCH_NOT_EXTRACTABLE' : providerFailure ? 'OCR_PROVIDER_ERROR' : 'EXTRACTION_FAILED'
      });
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
