import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const COOKIE_NAME = 'socadel_session';
const SESSION_DURATION_SECONDS = 8 * 60 * 60;

function signature(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(`socadel-operator-session:${payload}`).digest('base64url');
}

export function createSessionCookie(secret: string, secure: boolean, now = Date.now()): string {
  const expiresAt = String(Math.floor(now / 1000) + SESSION_DURATION_SECONDS);
  const payload = `${expiresAt}.${randomBytes(24).toString('base64url')}`;
  return `${COOKIE_NAME}=${payload}.${signature(payload, secret)}; Path=/; HttpOnly; ${secure ? 'Secure; ' : ''}SameSite=Strict; Max-Age=${SESSION_DURATION_SECONDS}`;
}

export function clearSessionCookie(secure: boolean): string {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; ${secure ? 'Secure; ' : ''}SameSite=Strict; Max-Age=0`;
}

export function isValidSessionCookie(cookieHeader: string | undefined, secret: string | undefined, now = Date.now()): boolean {
  if (!secret || !cookieHeader) return false;
  const cookie = cookieHeader.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE_NAME}=`));
  if (!cookie) return false;
  const value = cookie.slice(COOKIE_NAME.length + 1);
  const parts = value.split('.');
  if (parts.length !== 3) return false;
  const [expiresAt, nonce, suppliedSignature] = parts;
  if (!/^\\d+$/.test(expiresAt) || !/^[A-Za-z0-9_-]{32}$/.test(nonce) || !suppliedSignature) return false;
  const payload = `${expiresAt}.${nonce}`;
  const supplied = Buffer.from(suppliedSignature);
  const expected = Buffer.from(signature(payload, secret));
  const expiry = Number(expiresAt);
  if (!Number.isSafeInteger(expiry) || expiry <= Math.floor(now / 1000) || supplied.length !== expected.length) return false;
  return timingSafeEqual(supplied, expected);
}

export function isValidPassword(suppliedPassword: string, expectedPassword: string | undefined): boolean {
  if (!expectedPassword) return false;
  const supplied = Buffer.from(suppliedPassword);
  const expected = Buffer.from(expectedPassword);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}
