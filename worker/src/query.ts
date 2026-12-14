import { QUERY_MAX_CHARS } from './config';

/** Lowercase, single-spaced and cut to length, so repeats of a search share a cache entry. */
export function normalizeQuery(q: unknown): string {
  if (typeof q !== 'string') return '';
  return q.toLowerCase().split(/\s+/).filter(Boolean).join(' ').slice(0, QUERY_MAX_CHARS).trim();
}
