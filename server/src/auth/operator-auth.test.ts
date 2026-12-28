import assert from 'node:assert/strict';
import test from 'node:test';
import { isValidOperatorToken } from './operator-auth.js';

test('accepts only the exact configured bearer token', () => {
  assert.equal(isValidOperatorToken('Bearer abcdefghijklmnopqrstuvwxyz123456', 'abcdefghijklmnopqrstuvwxyz123456'), true);
  assert.equal(isValidOperatorToken('Bearer wrong-token-which-is-long-enough-123', 'abcdefghijklmnopqrstuvwxyz123456'), false);
});

test('rejects missing, malformed and unconfigured credentials', () => {
  const token = 'abcdefghijklmnopqrstuvwxyz123456';
  assert.equal(isValidOperatorToken(undefined, token), false);
  assert.equal(isValidOperatorToken('Basic abcdefghijklmnopqrstuvwxyz123456', token), false);
  assert.equal(isValidOperatorToken('Bearer short', token), false);
  assert.equal(isValidOperatorToken('Bearer abcdefghijklmnopqrstuvwxyz123456', undefined), false);
});
