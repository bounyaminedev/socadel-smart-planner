import { createHmac, timingSafeEqual } from 'node:crypto';

const COOKIE_NAME = 'socadel_session';
const SESSION_DURATION_SECONDS = 8 * 60 * 60;

function signature(expiresAt: string, secret: string): string {
  return createHmac('sha256', secret).update(`socadel-operator-session:${expiresAt}`).digest('base64url');
}

export function createSessionCookie(secret: string, secure: boolean, now = Date.now()): string {
  const expiresAt = String(Math.floor(now / 1000) + SESSION_DURATION_SECONDS);
  return `${COOKIE_NAME}=${expiresAt}.${signature(expiresAt, secret)}; Path=/; HttpOnly; ${secure ? 'Secure; ' : ''}SameSite=Strict; Max-Age=${SESSION_DURATION_SECONDS}`;
}

export function clearSessionCookie(secure: boolean): string {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; ${secure ? 'Secure; ' : ''}SameSite=Strict; Max-Age=0`;
}

export function isValidSessionCookie(cookieHeader: string | undefined, secret: string | undefined, now = Date.now()): boolean {
  if (!secret || !cookieHeader) return false;
  const cookie = cookieHeader.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE_NAME}=`));
  if (!cookie) return false;
  const value = cookie.slice(COOKIE_NAME.length + 1);
  const separator = value.indexOf('.');
  if (separator < 1) return false;
  const expiresAt = value.slice(0, separator);
  const supplied = Buffer.from(value.slice(separator + 1));
  const expected = Buffer.from(signature(expiresAt, secret));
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
