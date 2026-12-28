import { timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import { isValidSessionCookie } from './operator-session.js';

export function isValidOperatorToken(authorization: string | undefined, expectedToken: string | undefined): boolean {
  if (!expectedToken || !authorization?.startsWith('Bearer ')) return false;
  const supplied = Buffer.from(authorization.slice(7));
  const expected = Buffer.from(expectedToken);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export function createOperatorAuth(
  expectedToken: string | undefined,
  sessionSecret?: string,
): RequestHandler {
  return (req, res, next) => {
    if (!expectedToken && !sessionSecret) {
      res.status(503).json({ error: 'Accès opérateur non configuré sur le serveur.', code: 'OPERATOR_AUTH_NOT_CONFIGURED' });
      return;
    }
    if (
      isValidOperatorToken(req.header('authorization'), expectedToken) ||
      isValidSessionCookie(req.header('cookie'), sessionSecret)
    ) {
      next();
      return;
    }
    res.setHeader('WWW-Authenticate', 'Bearer');
    res.status(401).json({ error: 'Authentification opérateur requise.', code: 'UNAUTHORIZED' });
  };
}
