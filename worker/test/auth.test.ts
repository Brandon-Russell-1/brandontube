import { expect, test } from 'vitest';
import { checkAccess } from '../src/index';

const env = { ALLOWED_ORIGINS: 'https://brandonrussell.io, http://localhost:8000', ACCESS_CODE: 's3cret' };

function req(opts: { origin?: string; code?: string }): Request {
  const headers: Record<string, string> = {};
  if (opts.origin !== undefined) headers.origin = opts.origin;
  if (opts.code !== undefined) headers['x-access-code'] = opts.code;
  return new Request('https://w.example/search', { method: 'POST', headers });
}

test('a request from another site is refused', () => {
  expect(checkAccess(req({ origin: 'https://evil.example', code: 's3cret' }), env)).toBe('origin');
  expect(checkAccess(req({ code: 's3cret' }), env)).toBe('origin');
});

test('a wrong or missing passcode is refused', () => {
  expect(checkAccess(req({ origin: 'https://brandonrussell.io', code: 'nope' }), env)).toBe('code');
  expect(checkAccess(req({ origin: 'https://brandonrussell.io' }), env)).toBe('code');
  expect(checkAccess(req({ origin: 'https://brandonrussell.io', code: 's3cretX' }), env)).toBe('code');
});

test('the right passcode from an allowed site gets in', () => {
  expect(checkAccess(req({ origin: 'https://brandonrussell.io', code: 's3cret' }), env)).toBe('ok');
  expect(checkAccess(req({ origin: 'http://localhost:8000', code: 's3cret' }), env)).toBe('ok');
});

test('with no passcode set on the Worker, nobody gets in', () => {
  const open = { ...env, ACCESS_CODE: '' };
  expect(checkAccess(req({ origin: 'https://brandonrussell.io', code: '' }), open)).toBe('code');
  expect(checkAccess(req({ origin: 'https://brandonrussell.io' }), open)).toBe('code');
});
