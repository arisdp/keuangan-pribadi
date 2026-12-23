import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REDACTED_PLACEHOLDER,
  filterSensitiveLogText,
  filterSensitiveLogValue,
  filterConsoleArgs,
} from './logger';
import {
  SYSTEM_ERROR_MESSAGE,
  NETWORK_ERROR_MESSAGE,
  isDatabaseOrSystemError,
  sanitizeApiErrorResponse,
} from '../apiClient';

test('filterSensitiveLogText masks FIREBASE_, DATABASE_URL, token, and credentials with [REDACTED]', () => {
  const input =
    'Config FIREBASE_API_KEY=AIzaSyAbCdEfGhIjKlMnOpQrStUvWxYz12345 DATABASE_URL=postgresql://admin:pass@ep-demo.neon.tech:5432/neondb token=abc123xyz Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123def456';
  const filtered = filterSensitiveLogText(input);

  assert.doesNotMatch(filtered, /FIREBASE_/i);
  assert.doesNotMatch(filtered, /DATABASE_URL/i);
  assert.doesNotMatch(filtered, /postgresql:\/\//i);
  assert.doesNotMatch(filtered, /ep-demo\.neon\.tech/i);
  assert.doesNotMatch(filtered, /AIzaSy/);
  assert.doesNotMatch(filtered, /token/i);
  assert.doesNotMatch(filtered, /abc123xyz/);
  assert.doesNotMatch(filtered, /eyJhbGci/);
  assert.ok(filtered.includes(REDACTED_PLACEHOLDER));
});

test('filterSensitiveLogText masks bare mentions of FIREBASE_, DATABASE_URL, and token', () => {
  const filtered = filterSensitiveLogText('Missing FIREBASE_PROJECT_ID and DATABASE_URL or accessToken');
  assert.doesNotMatch(filtered, /FIREBASE_/i);
  assert.doesNotMatch(filtered, /DATABASE_URL/i);
  assert.doesNotMatch(filtered, /token/i);
  assert.ok(filtered.includes(REDACTED_PLACEHOLDER));
});

test('filterSensitiveLogValue masks nested objects, Error objects, and circular references safely', () => {
  const circular: Record<string, unknown> = {
    label: 'safe-value',
    FIREBASE_APP_ID: '1:123:web:abc',
    nested: {
      DATABASE_URL: 'postgres://u:p@localhost:5432/db',
      authToken: 'secret-token-value',
      safeCount: 42,
    },
  };
  circular.self = circular;

  const result = filterSensitiveLogValue(circular) as Record<string, unknown>;
  assert.equal(result.label, 'safe-value');
  assert.equal(result[REDACTED_PLACEHOLDER], REDACTED_PLACEHOLDER);
  assert.equal((result.nested as Record<string, unknown>).safeCount, 42);
  assert.equal(result.self, '[Circular]');

  const errOutput = filterConsoleArgs([new Error('Failed using DATABASE_URL with token=xyz')])[0] as string;
  assert.doesNotMatch(errOutput, /DATABASE_URL|token|xyz/i);
  assert.ok(errOutput.includes(REDACTED_PLACEHOLDER));
});

test('sanitizeApiErrorResponse redacts PostgreSQL connection and SQL syntax errors into friendly Indonesian message', () => {
  const sqlSyntax = sanitizeApiErrorResponse({
    status: 500,
    body: {
      error: 'Failed to save data',
      details: 'syntax error at or near "SELECT" in relation "users"',
      sqlState: '42601',
    },
  });
  assert.equal(sqlSyntax.userMessage, SYSTEM_ERROR_MESSAGE);
  assert.equal(sqlSyntax.isSystemError, true);
  assert.equal(sqlSyntax.isSchemaError, true);

  const pgConn = sanitizeApiErrorResponse({
    status: 503,
    body: {
      error: 'ECONNREFUSED postgresql://user:pass@ep-123.neon.tech/neondb',
      code: '08006',
    },
  });
  assert.equal(pgConn.userMessage, SYSTEM_ERROR_MESSAGE);
  assert.equal(pgConn.isSystemError, true);
  assert.equal(pgConn.isConnectionError, true);
  assert.equal(pgConn.isRetryable, true);

  const leaky400 = sanitizeApiErrorResponse({
    status: 400,
    body: { error: 'column "password_hash" does not exist' },
  });
  assert.equal(leaky400.userMessage, SYSTEM_ERROR_MESSAGE);
  assert.equal(leaky400.isSystemError, true);
  assert.equal(isDatabaseOrSystemError('relation "debts" does not exist', 400), true);
});

test('sanitizeApiErrorResponse preserves specific 4xx form validation messages while masking sensitive strings', () => {
  const wrongPassword = sanitizeApiErrorResponse({
    status: 401,
    body: { error: 'Username/Email atau Password tidak cocok' },
  });
  assert.equal(wrongPassword.isSystemError, false);
  assert.equal(wrongPassword.userMessage, 'Username/Email atau Password tidak cocok');

  const shortPassword = sanitizeApiErrorResponse({
    status: 400,
    body: { error: 'Password minimal 6 karakter demi keamanan akun.' },
  });
  assert.equal(shortPassword.isSystemError, false);
  assert.equal(shortPassword.userMessage, 'Password minimal 6 karakter demi keamanan akun.');

  const netErr = sanitizeApiErrorResponse({ networkError: new TypeError('Failed to fetch') });
  assert.equal(netErr.userMessage, NETWORK_ERROR_MESSAGE);
  assert.equal(netErr.isRetryable, true);
});
