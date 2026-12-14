import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  filterPool, formatDuration, matches, progressUpdate, rankFeed, relatedTo, timeAgo, videosForTopic,
} from '../../site/logic.js';

const pool = [
  { id: '1', title: 'GDB tutorial', channel_id: 'UCa', channel_title: 'Low Level', topics: ['hacking'],
    published_at: '2026-12-01T00:00:00Z', score: 8 },
  { id: '2', title: 'Brew day', channel_id: 'UCb', channel_title: 'Clawhammer Supply', topics: ['brewing'],
    published_at: '2026-12-02T00:00:00Z', score: 7 },
  { id: '3', title: 'Heap exploits explained', channel_id: 'UCa', channel_title: 'Low Level',
    topics: ['hacking', 'computer science'], published_at: '2026-12-03T00:00:00Z', score: 9 },
];

test('filterPool matches every word across title, channel and topics', () => {
  assert.deepEqual(filterPool(pool, 'gdb low').map((v) => v.id), ['1']);
  assert.deepEqual(filterPool(pool, 'BREWING').map((v) => v.id), ['2']);
  assert.deepEqual(filterPool(pool, 'low level').map((v) => v.id), ['1', '3']);
  assert.equal(filterPool(pool, '').length, 3);
  assert.equal(filterPool(pool, '   ').length, 3);
  assert.equal(filterPool(pool, 'zebra').length, 0);
});

test('matching follows the same rules as the nightly job', () => {
  assert.ok(matches('Heap exploits explained', ['exploit']));
  assert.ok(matches('Spider-Man', ['spiderman']));
  assert.ok(!matches('education', ['cat']));
  assert.ok(matches('3D Printing a case', ['3d print']));
  assert.ok(!matches('anything', []));
});

test('videosForTopic uses the topic match words', () => {
  const topic = { name: 'hacking', match: ['hacking', 'exploit', 'gdb'] };
  assert.deepEqual(videosForTopic(pool, topic).map((v) => v.id), ['1', '3']);
  assert.deepEqual(videosForTopic(pool, { name: 'math', match: ['math'] }), []);
});

test('rankFeed is newest first, with score breaking near ties', () => {
  const now = Date.parse('2026-12-13T00:00:00Z');
  const vids = [
    { id: 'old', published_at: '2026-06-01T00:00:00Z', score: 10, topics: [] },
    { id: 'new6', published_at: '2026-12-12T00:00:00Z', score: 6, topics: [] },
    { id: 'new9', published_at: '2026-12-11T12:00:00Z', score: 9, topics: [] },
  ];
  assert.deepEqual(rankFeed(vids, [], now).map((v) => v.id), ['new9', 'new6', 'old']);
  assert.equal(vids[0].id, 'old', 'the list passed in is left as it was');
});

test('rankFeed gives a small lift to heavier topics and survives bad dates', () => {
  const now = Date.parse('2026-12-13T00:00:00Z');
  const topics = [{ name: 'hacking', weight: 3, match: ['hacking'] }, { name: 'ai', weight: 1, match: ['ai'] }];
  const vids = [
    { id: 'ai', published_at: '2026-12-12T00:00:00Z', score: 7, topics: ['ai'] },
    { id: 'hack', published_at: '2026-12-11T18:00:00Z', score: 7, topics: ['hacking'] },
    { id: 'nodate', score: 7, topics: [] },
  ];
  assert.deepEqual(rankFeed(vids, topics, now).map((v) => v.id), ['hack', 'ai', 'nodate']);
});

test('relatedTo offers the same channel first, then shared topics, never the video itself', () => {
  assert.deepEqual(relatedTo(pool, pool[0], 5).map((v) => v.id), ['3']);
  const more = [...pool, { id: '4', title: 'ROP chains', channel_id: 'UCz', channel_title: 'Other',
    topics: ['hacking'], published_at: '2026-11-01T00:00:00Z', score: 6 }];
  assert.deepEqual(relatedTo(more, more[0], 5).map((v) => v.id), ['3', '4']);
  assert.deepEqual(relatedTo(more, more[0], 1).map((v) => v.id), ['3']);
});

test('formatDuration', () => {
  assert.equal(formatDuration(3725), '1:02:05');
  assert.equal(formatDuration(65), '1:05');
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(undefined), '');
});

test('timeAgo', () => {
  const now = Date.parse('2026-12-13T00:00:00Z');
  assert.equal(timeAgo('2026-12-10T00:00:00Z', now), '3 days ago');
  assert.equal(timeAgo('2026-12-12T00:00:00Z', now), '1 day ago');
  assert.equal(timeAgo('2026-12-12T20:00:00Z', now), 'today');
  assert.equal(timeAgo('2026-10-13T00:00:00Z', now), '2 months ago');
  assert.equal(timeAgo('2024-12-13T00:00:00Z', now), '2 years ago');
  assert.equal(timeAgo('not a date', now), '');
});

test('very short words must match a whole word', () => {
  assert.ok(matches('How AI works', ['ai']));
  assert.ok(!matches('Aircraft engines explained', ['ai']));
  assert.ok(matches('Learn C++ in an hour', ['c++']));
  assert.ok(!matches('Compilers from scratch', ['c++']));
});

test('a long video stays in Keep watching until it is nearly finished', () => {
  // Ten minutes into a two-hour lecture: remembered, not yet watched.
  assert.deepEqual(progressUpdate(600, 7200), { watched: false, resumeAt: 600 });
  // 80% through counts as watched, and there is nothing left to resume.
  assert.deepEqual(progressUpdate(5800, 7200), { watched: true, resumeAt: null });
  // The last half minute counts as finished even on a short video.
  assert.deepEqual(progressUpdate(100, 125), { watched: true, resumeAt: null });
  // The first few seconds are not worth remembering.
  assert.deepEqual(progressUpdate(8, 7200), { watched: false, resumeAt: null });
  // Unknown length: remember the place, never mark watched.
  assert.deepEqual(progressUpdate(600, 0), { watched: false, resumeAt: 600 });
});
