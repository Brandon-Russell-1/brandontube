// BrandonTube search: takes a query from the site, asks YouTube, and has Claude
// drop the junk. It holds the API keys so the site never sees them.

import {
  CACHE_SECONDS, COUNTER_SECONDS, DEFAULT_DAILY_CAP, MAX_WRONG_CODES, SEARCH_RESULTS,
  SITE_DATA_SECONDS,
} from './config';
import { hardFilter, normalizeVideo, type Video } from './filters';
import { judge } from './judge';
import { normalizeQuery } from './query';

export interface Env {
  CACHE: KVNamespace;
  YOUTUBE_API_KEY: string;
  ANTHROPIC_API_KEY: string;
  ACCESS_CODE: string;
  ALLOWED_ORIGINS: string;
  DAILY_SEARCH_CAP?: string;
  SITE_DATA_URL?: string;
}

interface Result {
  id: string;
  title: string;
  channel_id: string;
  channel_title: string;
  duration_seconds: number;
  published_at: string;
  thumbnail: string;
  score: number;
  topics: string[];
  reason: string;
}

interface SearchResponse {
  query: string;
  cached: boolean;
  filtered: boolean;
  found: number;
  results: Result[];
}

class YouTubeFailure extends Error {
  constructor(public quota: boolean) {
    super(quota ? 'YouTube quota is used up' : 'YouTube request failed');
  }
}

function allowedOrigins(env: Pick<Env, 'ALLOWED_ORIGINS'>): string[] {
  return (env.ALLOWED_ORIGINS ?? '').split(',').map((o) => o.trim()).filter(Boolean);
}

// Compares every character whatever the input, so timing says nothing about the passcode.
function sameText(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/** Who may search: a request from the site itself, carrying the passcode. */
export function checkAccess(request: Request, env: Pick<Env, 'ALLOWED_ORIGINS' | 'ACCESS_CODE'>):
    'ok' | 'origin' | 'code' {
  const origin = request.headers.get('origin') ?? '';
  if (!origin || !allowedOrigins(env).includes(origin)) return 'origin';
  const code = request.headers.get('x-access-code') ?? '';
  if (!env.ACCESS_CODE || !sameText(code, env.ACCESS_CODE)) return 'code';
  return 'ok';
}

function json(body: unknown, status: number, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors },
  });
}

async function youtube(env: Env, resource: string, params: Record<string, string>): Promise<any> {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${resource}`);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
  url.searchParams.set('key', env.YOUTUBE_API_KEY);
  const response = await fetch(url);
  if (response.ok) return response.json();
  let reason = '';
  try {
    const body = (await response.json()) as { error?: { errors?: { reason?: string }[] } };
    reason = body.error?.errors?.[0]?.reason ?? '';
  } catch {
    // An unreadable error body is still a failure; the reason just stays unknown.
  }
  throw new YouTubeFailure(reason === 'quotaExceeded' || reason === 'dailyLimitExceeded');
}

async function interestsBrief(env: Env): Promise<string> {
  const saved = await env.CACHE.get('site');
  if (saved !== null) return saved;
  let brief = '';
  try {
    if (env.SITE_DATA_URL) {
      const response = await fetch(env.SITE_DATA_URL);
      if (response.ok) {
        const data = (await response.json()) as { interests_brief?: unknown };
        if (typeof data.interests_brief === 'string') brief = data.interests_brief.slice(0, 6000);
      }
    }
  } catch {
    // The site may not be published yet. Search still works, judged on the query alone.
  }
  // An empty answer is remembered only briefly, so a later publish is picked up soon.
  await env.CACHE.put('site', brief, { expirationTtl: brief ? SITE_DATA_SECONDS : 300 });
  return brief;
}

function toResult(v: Video, score: number, topics: string[], reason: string): Result {
  return {
    id: v.id, title: v.title, channel_id: v.channel_id, channel_title: v.channel_title,
    duration_seconds: v.duration_seconds, published_at: v.published_at, thumbnail: v.thumbnail,
    score, topics, reason,
  };
}

async function search(query: string, env: Env): Promise<SearchResponse> {
  const found = await youtube(env, 'search', {
    part: 'id', q: query, type: 'video', maxResults: String(SEARCH_RESULTS), safeSearch: 'none',
  });
  const ids: string[] = (found.items ?? [])
    .map((item: any) => item?.id?.videoId)
    .filter((id: unknown): id is string => typeof id === 'string');
  if (ids.length === 0) return { query, cached: false, filtered: true, found: 0, results: [] };

  const details = await youtube(env, 'videos', {
    part: 'snippet,contentDetails,status,liveStreamingDetails', id: ids.join(','), maxResults: '50',
  });
  const byId = new Map<string, Video>();
  for (const item of details.items ?? []) {
    const video = normalizeVideo(item);
    if (video.id) byId.set(video.id, video);
  }
  // YouTube's own order is kept, so unfiltered results still come best-first.
  const survivors = ids.map((id) => byId.get(id))
    .filter((v): v is Video => v !== undefined && hardFilter(v) === null);
  if (survivors.length === 0) {
    return { query, cached: false, filtered: true, found: ids.length, results: [] };
  }

  let verdicts = new Map<string, { keep: boolean; score: number; topics: string[]; reason: string }>();
  try {
    verdicts = await judge(env.ANTHROPIC_API_KEY, query, await interestsBrief(env), survivors);
  } catch {
    // Handled below: with no verdicts the results go back marked unfiltered.
  }
  if (verdicts.size === 0) {
    return {
      query, cached: false, filtered: false, found: ids.length,
      results: survivors.map((v) => toResult(v, 0, [], '')),
    };
  }
  const results = survivors
    .flatMap((v) => {
      const verdict = verdicts.get(v.id);
      return verdict?.keep ? [toResult(v, verdict.score, verdict.topics, verdict.reason)] : [];
    })
    .sort((a, b) => b.score - a.score);
  return { query, cached: false, filtered: true, found: ids.length, results };
}

async function handleSearch(request: Request, env: Env, cors: Record<string, string>):
    Promise<Response> {
  const access = checkAccess(request, env);
  if (access === 'origin') return json({ error: 'origin' }, 403, cors);

  // Guessing the passcode is limited per network address, so a short passcode
  // cannot be found by trying them all. His own typos stay well under the limit.
  const today = new Date().toISOString().slice(0, 10);
  const address = (request.headers.get('cf-connecting-ip') ?? 'unknown').slice(0, 64);
  const wrongKey = `f:${today}:${address}`;
  const wrong = Number(await env.CACHE.get(wrongKey)) || 0;
  if (wrong >= MAX_WRONG_CODES) return json({ error: 'locked' }, 429, cors);
  if (access === 'code') {
    await env.CACHE.put(wrongKey, String(wrong + 1), { expirationTtl: COUNTER_SECONDS });
    return json({ error: 'code' }, 401, cors);
  }

  let body: unknown = null;
  try {
    body = await request.json();
  } catch {
    // Not JSON: treated as an empty query below.
  }
  const query = normalizeQuery((body as { q?: unknown } | null)?.q);
  if (!query) return json({ error: 'empty' }, 400, cors);

  const cacheKey = `q:${query}`;
  const cached = await env.CACHE.get(cacheKey);
  if (cached !== null) {
    try {
      return json({ ...(JSON.parse(cached) as SearchResponse), cached: true }, 200, cors);
    } catch {
      // A damaged cache entry is ignored and the search runs again.
    }
  }

  const cap = Number(env.DAILY_SEARCH_CAP) > 0 ? Number(env.DAILY_SEARCH_CAP) : DEFAULT_DAILY_CAP;
  const counterKey = `n:${today}`;
  const used = Number(await env.CACHE.get(counterKey)) || 0;
  if (used >= cap) return json({ error: 'cap' }, 429, cors);
  // Counted before the search, because YouTube charges for it even if a later step fails.
  await env.CACHE.put(counterKey, String(used + 1), { expirationTtl: COUNTER_SECONDS });

  let result: SearchResponse;
  try {
    result = await search(query, env);
  } catch (error) {
    if (error instanceof YouTubeFailure && error.quota) return json({ error: 'quota' }, 429, cors);
    return json({ error: 'youtube' }, 502, cors);
  }
  // Unfiltered results are not kept, so the next try gets a proper answer.
  if (result.filtered) {
    await env.CACHE.put(cacheKey, JSON.stringify(result), { expirationTtl: CACHE_SECONDS });
  }
  return json(result, 200, cors);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get('origin') ?? '';
    const cors: Record<string, string> = allowedOrigins(env).includes(origin)
      ? {
          'access-control-allow-origin': origin,
          'access-control-allow-headers': 'content-type, x-access-code',
          'access-control-allow-methods': 'POST, OPTIONS',
          'access-control-max-age': '86400',
          vary: 'origin',
        }
      : {};
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method === 'GET' && url.pathname === '/health') return json({ ok: true }, 200, cors);
    if (request.method === 'POST' && url.pathname === '/search') {
      try {
        return await handleSearch(request, env, cors);
      } catch {
        // Nothing about the request is logged: it carries the passcode.
        return json({ error: 'server' }, 500, cors);
      }
    }
    return json({ error: 'not found' }, 404, cors);
  },
};
