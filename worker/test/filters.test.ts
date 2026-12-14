import { expect, test } from 'vitest';
import { hardFilter, normalizeVideo, parseDuration, type Video } from '../src/filters';

function video(overrides: Partial<Video> = {}): Video {
  return {
    id: 'abc', title: 'GDB tutorial', description: '', tags: [], channel_id: 'UC1',
    channel_title: 'Low Level', published_at: '2026-01-01T00:00:00Z', thumbnail: 't.jpg',
    duration_seconds: 600, embeddable: true, privacy_status: 'public',
    live_broadcast_content: 'none', was_livestream: false, ...overrides,
  };
}

test('an ordinary video passes', () => {
  expect(hardFilter(video())).toBeNull();
});

test('shorts, unembeddable, private and live videos are dropped', () => {
  expect(hardFilter(video({ duration_seconds: 45 }))).toBe('short');
  expect(hardFilter(video({ title: 'Quick trick #shorts' }))).toBe('short');
  expect(hardFilter(video({ embeddable: false }))).toBe('not_embeddable');
  expect(hardFilter(video({ privacy_status: 'unlisted' }))).toBe('not_public');
  expect(hardFilter(video({ live_broadcast_content: 'live' }))).toBe('livestream');
  expect(hardFilter(video({ duration_seconds: 0 }))).toBe('short');
});

test('search has no maximum length, and keeps recordings of past streams', () => {
  expect(hardFilter(video({ duration_seconds: 4 * 3600 + 1 }))).toBeNull();
  expect(hardFilter(video({ was_livestream: true }))).toBeNull();
});

test('parseDuration reads ISO 8601 durations', () => {
  expect(parseDuration('PT1H2M3S')).toBe(3723);
  expect(parseDuration('PT45S')).toBe(45);
  expect(parseDuration('P0D')).toBe(0);
  expect(parseDuration(undefined)).toBe(0);
  expect(parseDuration('garbage')).toBe(0);
});

test('normalizeVideo flattens a videos.list item', () => {
  const v = normalizeVideo({
    id: 'xyz',
    snippet: {
      title: 'T', description: 'D', channelId: 'UC1', channelTitle: 'C',
      publishedAt: '2026-01-01T00:00:00Z', tags: ['a'], liveBroadcastContent: 'none',
      thumbnails: { high: { url: 'h.jpg' }, medium: { url: 'm.jpg' } },
    },
    contentDetails: { duration: 'PT5M' },
    status: { embeddable: true, privacyStatus: 'public' },
  });
  expect(v.duration_seconds).toBe(300);
  expect(v.thumbnail).toBe('m.jpg');
  expect(v.embeddable).toBe(true);
  expect(hardFilter(v)).toBeNull();
});

test('a video with no status never counts as embeddable', () => {
  expect(normalizeVideo({ id: 'x' }).embeddable).toBe(false);
});
