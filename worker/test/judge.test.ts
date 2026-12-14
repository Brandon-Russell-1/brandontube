import { expect, test } from 'vitest';
import { buildJudgePrompt, parseJudgement } from '../src/judge';

test('scores are clamped, topics tidied, repeats and unknown IDs ignored', () => {
  const m = parseJudgement(JSON.stringify({ results: [
    { id: 'a', keep: true, score: 12, topics: ['Hacking'], reason: 'good' },
    { id: 'a', keep: false, score: 1, topics: [], reason: 'dup' },
    { id: 'zzz', keep: true, score: 9, topics: [], reason: 'not sent' },
  ] }), ['a', 'b']);
  expect([...m.keys()]).toEqual(['a']);
  expect(m.get('a')).toEqual({ keep: true, score: 10, topics: ['hacking'], reason: 'good' });
});

test('an unreadable answer gives no verdicts', () => {
  expect(parseJudgement('not json', ['a']).size).toBe(0);
  expect(parseJudgement('[]', ['a']).size).toBe(0);
  expect(parseJudgement('{"results": "none"}', ['a']).size).toBe(0);
});

test('a malformed entry is skipped without losing the good ones', () => {
  const m = parseJudgement(JSON.stringify({ results: [
    { id: 'a', keep: 'yes', score: 5, topics: [], reason: '' },
    { id: 'b', keep: true, score: 7, topics: [], reason: 'ok' },
    null,
  ] }), ['a', 'b']);
  expect([...m.keys()]).toEqual(['b']);
});

test('the prompt carries the query and tells the model not to drop off-topic results', () => {
  const { system, user } = buildJudgePrompt('2011 jeep pcv valve', 'He likes hacking.', [
    { id: 'a', title: 'Jeep PCV valve <replace>', channel_title: 'Garage', description: 'd',
      duration_seconds: 300 },
  ]);
  expect(system).toContain('He likes hacking.');
  expect(system).toMatch(/never drop a video only because it is outside his interests/i);
  expect(user).toContain('2011 jeep pcv valve');
  expect(user).toContain('id="a"');
  expect(user).not.toContain('<replace>');
});

test('the prompt still works with no interests text', () => {
  const { system } = buildJudgePrompt('q', '', []);
  expect(system).not.toContain('undefined');
});
