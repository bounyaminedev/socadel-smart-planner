import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  HOST: z.string().default('0.0.0.0'),
  UPLOAD_DIR: z.string().default('./private-uploads'),
  MAX_UPLOAD_FILES: z.coerce.number().int().min(1).max(20).default(20),
  MAX_UPLOAD_BYTES: z.coerce.number().int().min(1024).max(15 * 1024 * 1024).default(15 * 1024 * 1024),
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
  REVIEW_API_TOKEN: z.preprocess((value) => value === '' ? undefined : value, z.string().min(32).optional()),
  REVIEW_LOGIN_PASSWORD: z.preprocess((value) => value === '' ? undefined : value, z.string().min(12).optional()),
  REVIEW_SESSION_SECRET: z.preprocess((value) => value === '' ? undefined : value, z.string().min(32).optional()),
  DATABASE_URL: z.string().url()
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Configuration serveur invalide:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const config = {
  ...parsed.data,
  corsOrigins: parsed.data.CORS_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean)
};
