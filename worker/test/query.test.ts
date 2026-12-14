import { expect, test } from 'vitest';
import { normalizeQuery } from '../src/query';

test('case and spacing do not matter, so repeats share one cache entry', () => {
  expect(normalizeQuery('  GDB   Tutorial ')).toBe('gdb tutorial');
  expect(normalizeQuery('gdb\ttutorial\n')).toBe('gdb tutorial');
});

test('an empty or blank query normalizes to nothing', () => {
  expect(normalizeQuery('   ')).toBe('');
  expect(normalizeQuery('')).toBe('');
});

test('a very long query is cut to 200 characters', () => {
  expect(normalizeQuery('a'.repeat(300))).toHaveLength(200);
});

test('anything that is not text normalizes to nothing', () => {
  expect(normalizeQuery(undefined)).toBe('');
  expect(normalizeQuery(42)).toBe('');
  expect(normalizeQuery({ q: 'x' })).toBe('');
});
