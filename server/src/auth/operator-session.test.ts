import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearSessionCookie,
  createSessionCookie,
  isValidPassword,
  isValidSessionCookie
} from './operator-session.js';

const secret = 'session-secret-for-tests-at-least-32';

test('creates an HttpOnly SameSite Strict browser session cookie', () => {
  const cookie = createSessionCookie(secret, true, 1_700_000_000_000);
  const secondCookie = createSessionCookie(secret, true, 1_700_000_000_000);
  assert.notEqual(cookie.split(';')[0], secondCookie.split(';')[0]);
  assert.match(cookie, /^socadel_session=/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Max-Age=28800/);
  assert.equal(isValidSessionCookie(cookie.split(';')[0], secret, 1_700_000_001_000), true);
});

test('rejects missing, altered, expired and incorrectly signed sessions', () => {
  const cookie = createSessionCookie(secret, false, 1_700_000_000_000).split(';')[0];
  assert.equal(isValidSessionCookie(undefined, secret, 1_700_000_001_000), false);
  assert.equal(isValidSessionCookie(cookie, undefined, 1_700_000_001_000), false);
  assert.equal(isValidSessionCookie(cookie.replace(/.$/, 'x'), secret, 1_700_000_001_000), false);
  assert.equal(isValidSessionCookie(cookie, secret, 1_700_030_000_000), false);
  assert.equal(isValidSessionCookie(cookie, 'another-session-secret-with-32chars', 1_700_000_001_000), false);
});

test('creates a clearing cookie and compares passwords exactly', () => {
  assert.match(clearSessionCookie(true), /Max-Age=0/);
  assert.match(clearSessionCookie(true), /Secure/);
  assert.equal(isValidPassword('correct-password-123', 'correct-password-123'), true);
  assert.equal(isValidPassword('wrong-password-123', 'correct-password-123'), false);
  assert.equal(isValidPassword('correct-password-123', undefined), false);
});
