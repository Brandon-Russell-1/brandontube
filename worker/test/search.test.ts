import { afterEach, expect, test, vi } from 'vitest';
import worker, { type Env } from '../src/index';

class FakeKV {
  data = new Map<string, string>();
  async get(key: string) { return this.data.get(key) ?? null; }
  async put(key: string, value: string) { this.data.set(key, value); }
}

function makeEnv(kv = new FakeKV()): Env {
  return {
    CACHE: kv as unknown as KVNamespace,
    YOUTUBE_API_KEY: 'yt-key', ANTHROPIC_API_KEY: 'ai-key', ACCESS_CODE: 's3cret',
    ALLOWED_ORIGINS: 'https://brandonrussell.io', DAILY_SEARCH_CAP: '2',
    SITE_DATA_URL: 'https://site.example/site.json',
  };
}

function post(q: unknown, code = 's3cret'): Request {
  return new Request('https://w.example/search', {
    method: 'POST',
    headers: { origin: 'https://brandonrussell.io', 'x-access-code': code,
               'content-type': 'application/json' },
    body: JSON.stringify({ q }),
  });
}

function item(id: string, title: string, duration = 'PT10M') {
  return {
    id,
    snippet: { title, channelId: 'UC1', channelTitle: 'Chan', publishedAt: '2026-01-01T00:00:00Z',
               liveBroadcastContent: 'none', thumbnails: { medium: { url: `${id}.jpg` } } },
    contentDetails: { duration },
    status: { embeddable: true, privacyStatus: 'public' },
  };
}

/** Stand-in for YouTube, the site and Claude. Records every address asked for. */
function stubFetch(opts: { verdicts?: unknown; quota?: boolean; aiFails?: boolean } = {}) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push(url.split('?')[0]);
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (url.includes('/youtube/v3/search')) {
      if (opts.quota) return reply({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403);
      return reply({ items: [{ id: { videoId: 'a' } }, { id: { videoId: 'b' } },
                             { id: { videoId: 's' } }] });
    }
    if (url.includes('/youtube/v3/videos')) {
      return reply({ items: [item('a', 'Good one'), item('b', 'Clickbait'), item('s', 'Short', 'PT30S')] });
    }
    if (url.includes('site.example')) return reply({ interests_brief: 'He likes hacking.' });
    if (url.includes('api.anthropic.com')) {
      if (opts.aiFails) return reply({ error: 'overloaded' }, 529);
      return reply({ content: [{ type: 'text', text: JSON.stringify(opts.verdicts ?? { results: [
        { id: 'a', keep: true, score: 8, topics: ['hacking'], reason: 'Solid.' },
        { id: 'b', keep: false, score: 2, topics: [], reason: 'Clickbait.' },
      ] }) }] });
    }
    return reply({}, 404);
  });
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

test('a search returns only what Claude kept, and says how many YouTube found', async () => {
  stubFetch();
  const response = await worker.fetch(post('GDB  Tutorial'), makeEnv());
  expect(response.status).toBe(200);
  const body = await response.json() as any;
  expect(body).toMatchObject({ query: 'gdb tutorial', cached: false, filtered: true, found: 3 });
  expect(body.results.map((r: any) => r.id)).toEqual(['a']);
  expect(body.results[0]).toMatchObject({ score: 8, reason: 'Solid.', thumbnail: 'a.jpg' });
  expect(response.headers.get('access-control-allow-origin')).toBe('https://brandonrussell.io');
});

test('a repeated search comes from the cache and costs nothing', async () => {
  const env = makeEnv();
  stubFetch();
  await worker.fetch(post('gdb tutorial'), env);
  const calls = stubFetch();
  const body = await (await worker.fetch(post(' GDB tutorial '), env)).json() as any;
  expect(body.cached).toBe(true);
  expect(calls).toEqual([]);
});

test('past the daily cap, new searches are refused but cached ones still answer', async () => {
  const env = makeEnv();
  stubFetch();
  await worker.fetch(post('one'), env);
  await worker.fetch(post('two'), env);
  const calls = stubFetch();
  const refused = await worker.fetch(post('three'), env);
  expect(refused.status).toBe(429);
  expect(await refused.json()).toEqual({ error: 'cap' });
  expect(calls).toEqual([]);
  expect((await worker.fetch(post('one'), env)).status).toBe(200);
});

test('when YouTube quota is spent the answer is 429 quota', async () => {
  stubFetch({ quota: true });
  const response = await worker.fetch(post('anything'), makeEnv());
  expect(response.status).toBe(429);
  expect(await response.json()).toEqual({ error: 'quota' });
});

test('if Claude fails, results come back marked unfiltered and are not cached', async () => {
  const kv = new FakeKV();
  stubFetch({ aiFails: true });
  const body = await (await worker.fetch(post('gdb'), makeEnv(kv))).json() as any;
  expect(body.filtered).toBe(false);
  expect(body.results.map((r: any) => r.id)).toEqual(['a', 'b']);
  expect(kv.data.has('q:gdb')).toBe(false);
});

test('a video Claude says nothing about is dropped', async () => {
  stubFetch({ verdicts: { results: [{ id: 'b', keep: true, score: 6, topics: [], reason: 'ok' }] } });
  const body = await (await worker.fetch(post('gdb'), makeEnv())).json() as any;
  expect(body.results.map((r: any) => r.id)).toEqual(['b']);
});

test('an empty query, a wrong passcode and a foreign site are each refused', async () => {
  const calls = stubFetch();
  expect((await worker.fetch(post('   '), makeEnv())).status).toBe(400);
  expect((await worker.fetch(post(42), makeEnv())).status).toBe(400);
  expect((await worker.fetch(post('gdb', 'wrong'), makeEnv())).status).toBe(401);
  const foreign = new Request('https://w.example/search', {
    method: 'POST', headers: { origin: 'https://evil.example', 'x-access-code': 's3cret' },
    body: '{"q":"gdb"}',
  });
  const response = await worker.fetch(foreign, makeEnv());
  expect(response.status).toBe(403);
  expect(response.headers.get('access-control-allow-origin')).toBeNull();
  expect(calls).toEqual([]);
});

test('health needs no passcode, and the keys never appear in an answer', async () => {
  stubFetch();
  const health = await worker.fetch(new Request('https://w.example/health'), makeEnv());
  expect(await health.json()).toEqual({ ok: true });
  const text = await (await worker.fetch(post('gdb'), makeEnv())).text();
  expect(text).not.toMatch(/yt-key|ai-key|s3cret/);
});

function guess(codeTried: string, ip: string): Request {
  return new Request('https://w.example/search', {
    method: 'POST',
    headers: { origin: 'https://brandonrussell.io', 'x-access-code': codeTried,
               'cf-connecting-ip': ip, 'content-type': 'application/json' },
    body: JSON.stringify({ q: 'gdb' }),
  });
}

test('after ten wrong passcodes an address is locked out, even with the right one', async () => {
  const env = makeEnv();
  stubFetch();
  for (let i = 0; i < 10; i++) {
    expect((await worker.fetch(guess(`wrong${i}`, '203.0.113.9'), env)).status).toBe(401);
  }
  const locked = await worker.fetch(guess('s3cret', '203.0.113.9'), env);
  expect(locked.status).toBe(429);
  expect(await locked.json()).toEqual({ error: 'locked' });
});

test('one address being locked out does not lock out another', async () => {
  const env = makeEnv();
  stubFetch();
  for (let i = 0; i < 10; i++) await worker.fetch(guess(`wrong${i}`, '203.0.113.9'), env);
  expect((await worker.fetch(guess('s3cret', '198.51.100.7'), env)).status).toBe(200);
});

test('a few typos do not lock him out', async () => {
  const env = makeEnv();
  stubFetch();
  for (let i = 0; i < 3; i++) await worker.fetch(guess('typo', '203.0.113.9'), env);
  expect((await worker.fetch(guess('s3cret', '203.0.113.9'), env)).status).toBe(200);
});
