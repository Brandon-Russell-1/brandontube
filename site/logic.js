// The parts of the site that decide things, kept free of the page so they can
// be tested: node --test tests/site/

// Word matching. screener/matching.py has the same rules in Python; keep the
// two in step. A word matches when it starts a word in the text, ignoring
// case, hyphens and apostrophes, with a trailing "s" dropped from longer
// words. One or two characters ("ai", "c") must be a whole word.
export function normalize(text) {
  const cleaned = String(text ?? '').toLowerCase().replace(/['’-]/g, '');
  return ` ${cleaned.replace(/[^a-z0-9]+/g, ' ').trim()} `;
}

export function stem(word) {
  const w = normalize(word).trim();
  return w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w;
}

export function matches(text, words) {
  const haystack = normalize(text);
  return words.some((word) => {
    const s = stem(word);
    return s !== '' && haystack.includes(s.length <= 2 ? ` ${s} ` : ` ${s}`);
  });
}

function searchText(video) {
  return [video.title, video.channel_title, ...(video.topics ?? [])].join(' ');
}

/** Videos whose title, channel or topics contain every word of the query. */
export function filterPool(videos, query) {
  const words = String(query ?? '').split(/\s+/).filter((w) => stem(w) !== '');
  if (words.length === 0) return videos.slice();
  return videos.filter((video) => {
    const text = searchText(video);
    return words.every((word) => matches(text, [word]));
  });
}

export function videosForTopic(videos, topic) {
  return videos.filter((video) => matches(searchText(video), topic.match ?? [topic.name]));
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * The feed order: newest first. A higher score or a heavier topic moves a
 * video up by a day or two at most, so it only settles near ties.
 */
export function rankFeed(videos, topics, now) {
  const weightOf = new Map(topics.map((t) => [t.name, Number(t.weight) || 1]));
  const sortKey = (video) => {
    const published = Date.parse(video.published_at);
    if (Number.isNaN(published)) return Infinity;
    const weight = Math.max(1, ...(video.topics ?? []).map((t) => weightOf.get(t) ?? 1));
    const ageDays = (now - published) / DAY;
    return ageDays - ((Number(video.score) || 6) - 6) * 0.5 - (weight - 1) * 0.25;
  };
  return videos
    .map((video) => ({ video, key: sortKey(video) }))
    .sort((a, b) => a.key - b.key)
    .map((entry) => entry.video);
}

/** What to watch after this one: the same channel first, then shared topics. */
export function relatedTo(videos, current, limit) {
  const newest = (a, b) => String(b.published_at ?? '').localeCompare(String(a.published_at ?? ''));
  const others = videos.filter((v) => v.id !== current.id);
  const sameChannel = others.filter((v) => v.channel_id === current.channel_id).sort(newest);
  const topics = new Set(current.topics ?? []);
  const sameTopic = others
    .filter((v) => v.channel_id !== current.channel_id && (v.topics ?? []).some((t) => topics.has(t)))
    .sort(newest);
  return [...sameChannel, ...sameTopic].slice(0, limit);
}

/**
 * What to remember after watching up to `seconds` of a video `total` seconds long.
 * A video counts as watched at 80%, or in its last half minute; until then its
 * place is kept so it can be picked up again. The first seconds are not kept.
 */
export function progressUpdate(seconds, total) {
  const known = Number.isFinite(total) && total > 0;
  const watched = known && (seconds / total >= 0.8 || total - seconds < 30);
  const resumeAt = !watched && seconds >= 15 ? Math.floor(seconds) : null;
  return { watched, resumeAt };
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const s = Math.floor(seconds);
  const pad = (n) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

export function timeAgo(iso, now) {
  const then = Date.parse(iso);
  if (Number.isNaN(then)) return '';
  const days = Math.floor((now - then) / DAY);
  const plural = (n, unit) => `${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (days < 1) return 'today';
  if (days < 30) return plural(days, 'day');
  if (days < 365) return plural(Math.floor(days / 30), 'month');
  return plural(Math.floor(days / 365), 'year');
}
