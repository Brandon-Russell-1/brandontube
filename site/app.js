// BrandonTube: the page. Decisions that can be tested live in logic.js.
//
// Everything that comes from a JSON file or from YouTube is put on the page as
// text, never as HTML, so a video title cannot inject markup.

import {
  filterPool, formatDuration, progressUpdate, rankFeed, relatedTo, timeAgo, videosForTopic,
} from './logic.js';

const PAGE_SIZE = 36;
const CHANNEL_BUTTONS = 30;
const REMEMBERED_VIDEOS = 300;
const VIDEO_ID = /^[\w-]{11}$/;
const CHANNEL_ID = /^UC[\w-]{22}$/;
const ICON_URL = /^https:\/\/yt3\.(?:ggpht|googleusercontent)\.com\/[\w\-./=~%]+$/;

const state = {
  pool: [],          // approved videos, in feed order
  byId: new Map(),
  channels: {},      // channel id -> { title, icon }
  site: { topics: [], worker_url: '', repo: '' },
  updated: '',
  loaded: false,
  loadFailed: false,
};

// ── Things remembered in this browser ──────────────────────────────────────

const store = {
  read(key, fallback) {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      return value ?? fallback;
    } catch {
      return fallback;
    }
  },
  write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Private browsing or a full disk: the site still works, it just forgets.
    }
  },
};

const code = () => store.read('bt.code', '');
const watched = () => store.read('bt.watched', {});
const saved = () => store.read('bt.saved', {});
const progress = () => store.read('bt.progress', {});
const hideWatched = () => store.read('bt.hideWatched', false);

/** Details of videos he has opened, so Saved and Keep watching work for search results too. */
function remember(video) {
  const known = store.read('bt.videos', {});
  known[video.id] = {
    id: video.id, title: video.title, channel_id: video.channel_id,
    channel_title: video.channel_title, duration_seconds: video.duration_seconds,
    published_at: video.published_at, score: video.score, topics: video.topics,
    reason: video.reason, at: Date.now(),
  };
  const keep = new Set([...Object.keys(saved()), ...Object.keys(progress())]);
  const entries = Object.values(known).sort((a, b) => b.at - a.at);
  const trimmed = entries.filter((v, i) => i < REMEMBERED_VIDEOS || keep.has(v.id));
  store.write('bt.videos', Object.fromEntries(trimmed.map((v) => [v.id, v])));
}

function findVideo(id) {
  return state.byId.get(id) ?? store.read('bt.videos', {})[id] ?? null;
}

// ── Small helpers ──────────────────────────────────────────────────────────

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (name === 'class') node.className = value;
    else if (name === 'text') node.textContent = value;
    else if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else node.setAttribute(name, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child);
  }
  return node;
}

const main = document.getElementById('main');

function show(...nodes) {
  stopPlayer();
  main.replaceChildren(...nodes.flat().filter(Boolean));
}

function plural(n, word) {
  return `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;
}

function setTitle(text) {
  document.title = text ? `${text} | BrandonTube` : 'BrandonTube';
}

// ── Loading the data ───────────────────────────────────────────────────────

async function getJson(path) {
  const response = await fetch(path, { cache: 'no-cache' });
  if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  return response.json();
}

async function load() {
  const [approved, channels, site] = await Promise.allSettled([
    getJson('data/approved.json'), getJson('data/channels.json'), getJson('data/site.json'),
  ]);
  if (site.status === 'fulfilled' && site.value && typeof site.value === 'object') {
    state.site = {
      topics: Array.isArray(site.value.topics) ? site.value.topics.filter((t) => t && t.name) : [],
      worker_url: typeof site.value.worker_url === 'string' ? site.value.worker_url : '',
      repo: typeof site.value.repo === 'string' ? site.value.repo : '',
    };
  }
  if (channels.status === 'fulfilled' && channels.value?.channels) {
    state.channels = channels.value.channels;
  }
  if (approved.status === 'fulfilled' && Array.isArray(approved.value?.videos)) {
    const videos = approved.value.videos.filter((v) => v && VIDEO_ID.test(v.id));
    state.pool = rankFeed(videos, state.site.topics, Date.now());
    state.byId = new Map(state.pool.map((v) => [v.id, v]));
    state.updated = approved.value.updated ?? '';
  } else {
    state.loadFailed = true;
  }
  state.loaded = true;
}

// ── Cards ──────────────────────────────────────────────────────────────────

function meter(score) {
  const n = Math.max(0, Math.min(10, Math.round(Number(score) || 0)));
  const bar = el('div', { class: 'meter', role: 'img', 'aria-label': `Score ${n} out of 10` });
  for (let i = 1; i <= 10; i++) bar.append(el('i', { class: i <= n ? 'on' : '' }));
  return bar;
}

function card(video, { why = false } = {}) {
  const seen = Boolean(watched()[video.id]);
  const at = progress()[video.id];
  const length = formatDuration(video.duration_seconds);
  const done = at && video.duration_seconds ? Math.min(100, (at / video.duration_seconds) * 100) : 0;
  const meta = [video.channel_title, timeAgo(video.published_at, Date.now())].filter(Boolean);
  return el('a', { class: `card${seen ? ' watched' : ''}`, href: `#/watch/${video.id}` },
    el('div', { class: 'thumb' },
      el('img', {
        src: `https://i.ytimg.com/vi/${video.id}/mqdefault.jpg`, alt: '', loading: 'lazy',
        width: 320, height: 180,
      }),
      length && el('span', { class: 'length', text: length }),
      done > 0 && !seen && el('span', { class: 'progress', style: `width:${done.toFixed(1)}%` }),
    ),
    video.score ? meter(video.score) : el('div', { class: 'meter', 'aria-hidden': 'true' }),
    el('h3', { class: 'title', text: video.title }),
    el('p', { class: 'meta', text: meta.join(', ') }),
    why && video.reason && el('p', { class: 'why', text: video.reason }),
  );
}

/** A grid that adds more cards as he scrolls. */
function grid(videos, options) {
  const box = el('div', { class: 'grid' });
  let shown = 0;
  const sentinel = el('div', { 'aria-hidden': 'true' });
  const more = () => {
    box.append(...videos.slice(shown, shown + PAGE_SIZE).map((v) => card(v, options)));
    shown += PAGE_SIZE;
    if (shown >= videos.length) watcher.disconnect();
  };
  const watcher = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) more();
  }, { rootMargin: '800px' });
  more();
  if (shown < videos.length) watcher.observe(sentinel);
  return [box, sentinel];
}

function head(title, count, level = 'h1') {
  return el('div', { class: 'view-head' },
    el(level, { text: title }),
    count !== undefined && el('span', { class: 'count', text: count }),
  );
}

function empty(title, text) {
  return el('div', { class: 'empty' }, el('strong', { text: title }), text);
}

function visible(videos) {
  if (!hideWatched()) return videos;
  const seen = watched();
  return videos.filter((v) => !seen[v.id]);
}

// ── Navigation rows ────────────────────────────────────────────────────────

function renderTopics(current) {
  const row = document.getElementById('topics');
  const link = (href, label, emoji, active) => el('a', {
    href, 'aria-current': active ? 'page' : null,
  }, emoji && el('span', { class: 'emoji', text: emoji, 'aria-hidden': 'true' }), label);
  row.replaceChildren(
    link('#/', 'Everything', '', current === ''),
    ...state.site.topics.map((t) =>
      link(`#/topic/${encodeURIComponent(t.name)}`, t.name, t.emoji, current === t.name)),
  );
}

function renderChannels(current) {
  const counts = new Map();
  for (const v of state.pool) counts.set(v.channel_id, (counts.get(v.channel_id) ?? 0) + 1);
  const top = [...counts.entries()].filter(([id]) => CHANNEL_ID.test(id))
    .sort((a, b) => b[1] - a[1]).slice(0, CHANNEL_BUTTONS);
  const row = document.getElementById('channels');
  row.hidden = current === false;   // the watch page gives the room to the player
  row.replaceChildren(...top.map(([id]) => {
    const info = state.channels[id] ?? {};
    const name = info.title || state.pool.find((v) => v.channel_id === id)?.channel_title || '';
    const icon = typeof info.icon === 'string' && ICON_URL.test(info.icon) ? info.icon : null;
    return el('a', { href: `#/channel/${id}`, 'aria-current': current === id ? 'page' : null, title: name },
      icon
        ? el('img', { src: icon, alt: '', loading: 'lazy', width: 44, height: 44, referrerpolicy: 'no-referrer' })
        : el('span', { class: 'initial', text: name.slice(0, 1).toUpperCase() }),
      el('span', { class: 'name', text: name }),
    );
  }));
}

// ── Views ──────────────────────────────────────────────────────────────────

function nothingYet() {
  return state.loadFailed
    ? empty('Nothing screened yet.',
        'The first nightly run fills this in.')
    : empty('Nothing here yet.', 'No approved videos match. The nightly run adds more.');
}

function viewFeed() {
  setTitle('');
  const nodes = [];
  // Most recently opened first. A video leaves this shelf once it is watched.
  const opened = store.read('bt.videos', {});
  const inProgress = Object.keys(progress())
    .filter((id) => !watched()[id])
    .sort((a, b) => (opened[b]?.at ?? 0) - (opened[a]?.at ?? 0))
    .map((id) => findVideo(id)).filter(Boolean).slice(0, 12);
  if (inProgress.length > 0) {
    nodes.push(head('Keep watching', undefined, 'h2'),
      el('div', { class: 'shelf' }, inProgress.map((v) => card(v))),
      el('div', { class: 'section' }));
  }
  const videos = visible(state.pool);
  if (videos.length === 0) {
    nodes.push(state.pool.length === 0 ? nothingYet()
      : empty('You have watched everything.', 'Turn off "Hide videos I have watched" in Settings to see them again.'));
  } else {
    nodes.push(head('Newest', plural(videos.length, 'video')), ...grid(videos, { why: true }));
  }
  show(nodes);
}

function viewList(title, videos, emptyNode) {
  setTitle(title);
  const list = visible(videos);
  show(head(title, plural(list.length, 'video')),
    list.length > 0 ? grid(list, { why: true }) : emptyNode);
}

function viewTopic(name) {
  const topic = state.site.topics.find((t) => t.name === name);
  if (!topic) return viewList(name, [], empty('No such topic.', 'It may have been renamed in rules.yaml.'));
  return viewList(`${topic.emoji ? `${topic.emoji} ` : ''}${topic.name}`,
    videosForTopic(state.pool, topic), nothingYet());
}

function viewChannel(id) {
  const videos = state.pool.filter((v) => v.channel_id === id);
  const name = state.channels[id]?.title || videos[0]?.channel_title || 'Channel';
  viewList(name, videos, nothingYet());
}

function viewSaved() {
  const list = Object.entries(saved()).sort((a, b) => b[1] - a[1])
    .map(([id]) => findVideo(id)).filter(Boolean);
  setTitle('Saved');
  show(head('Saved', plural(list.length, 'video')),
    list.length > 0 ? grid(list, { why: true })
      : empty('Nothing saved yet.', 'Press Save under a video to keep it here.'));
}

// ── Search ─────────────────────────────────────────────────────────────────

let searchRun = 0;
// Live answers from this visit, by query, so going Back from a video shows them
// again without spending another search.
const liveAnswers = new Map();

function viewSearch(query, { live }) {
  setTitle(query);
  const run = ++searchRun;
  const input = document.getElementById('search-input');
  if (document.activeElement !== input) input.value = query;
  const matches = filterPool(state.pool, query);
  const nodes = [head(`"${query}"`, `${plural(matches.length, 'video')} already screened`)];
  if (matches.length > 0) nodes.push(...grid(matches, { why: true }));

  const liveBox = el('section', { class: 'section', 'aria-live': 'polite' });
  nodes.push(liveBox);
  show(nodes);
  // An unfiltered answer is tried again when he presses Enter.
  const earlier = liveAnswers.get(query);
  if (earlier && !(live && earlier.filtered === false)) showLiveAnswer(liveBox, earlier);
  else if (live) runLiveSearch(query, liveBox, run);
  else {
    liveBox.append(el('p', { class: 'note' },
      'Press Enter to search all of YouTube, with the junk filtered out.'));
  }
}

function liveNote(box, text, { warn = false } = {}) {
  box.replaceChildren(head('From YouTube', undefined, 'h2'),
    el('p', { class: `note${warn ? ' warn' : ''}`, text }));
}

function askForCode(box, query, run, wrong) {
  const input = el('input', { type: 'password', autocomplete: 'off', 'aria-label': 'Search passcode' });
  const form = el('form', {
    onsubmit: (event) => {
      event.preventDefault();
      store.write('bt.code', input.value.trim());
      runLiveSearch(query, box, run);
    },
  }, input, el('button', { class: 'btn primary', type: 'submit', text: 'Save passcode and search' }));
  box.replaceChildren(head('From YouTube', undefined, 'h2'),
    el('div', { class: `note${wrong ? ' warn' : ''}` },
      el('p', { text: wrong ? 'That passcode was not accepted. Enter it again.'
        : 'Live search needs your passcode. It is saved in this browser only.' }),
      form));
  if (wrong) input.focus();
}

async function runLiveSearch(query, box, run) {
  const stale = () => run !== searchRun;
  if (!state.site.worker_url) {
    return liveNote(box, state.loadFailed
      ? 'Live search starts working after the first nightly run.'
      : 'Live search is unavailable: no search address is set in rules.yaml.');
  }
  if (!code()) return askForCode(box, query, run, false);

  box.replaceChildren(head('From YouTube', undefined, 'h2'),
    el('p', { class: 'loading', text: 'Searching YouTube and filtering the results' }));
  let response;
  try {
    response = await fetch(`${state.site.worker_url}/search`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-access-code': code() },
      body: JSON.stringify({ q: query }),
    });
  } catch {
    if (!stale()) liveNote(box, 'Live search is unavailable: the search service did not answer.', { warn: true });
    return undefined;
  }
  if (stale()) return undefined;

  if (response.status === 401) {
    store.write('bt.code', '');
    return askForCode(box, query, run, true);
  }
  if (response.status === 429) {
    let reason = '';
    try {
      reason = (await response.json()).error;
    } catch {
      // No readable reason: treated as the daily limit.
    }
    if (reason === 'locked') {
      return liveNote(box, 'Too many wrong passcodes from this network today. Live search opens again tomorrow.', { warn: true });
    }
    return liveNote(box, 'Live search is done for today. It starts again tomorrow; your screened videos are above.');
  }
  if (!response.ok) {
    return liveNote(box, 'Live search is unavailable right now. Try again in a minute.', { warn: true });
  }

  let data;
  try {
    data = await response.json();
  } catch {
    return liveNote(box, 'Live search is unavailable: the answer could not be read.', { warn: true });
  }
  if (stale()) return undefined;
  const results = (Array.isArray(data.results) ? data.results : [])
    .filter((v) => v && VIDEO_ID.test(v.id));
  for (const video of results) {
    if (!state.byId.has(video.id)) remember(video);
  }
  const answer = { found: data.found, filtered: data.filtered, results };
  liveAnswers.set(query, answer);
  showLiveAnswer(box, answer);
  return undefined;
}

function showLiveAnswer(box, data) {
  const { results } = data;
  const summary = `YouTube returned ${data.found ?? results.length}, kept ${results.length}`;
  const nodes = [head('From YouTube', summary, 'h2')];
  if (data.filtered === false) {
    nodes.push(el('p', { class: 'note warn', text: 'Shown unfiltered: the AI check failed.' }));
  }
  nodes.push(results.length > 0 ? grid(results, { why: true })
    : el('p', { class: 'note', text: 'Nothing worth watching came back. Try different words.' }));
  box.replaceChildren(...nodes.flat());
  return undefined;
}

// ── Watching ───────────────────────────────────────────────────────────────

let player = null;
let ticker = null;
let apiPromise = null;

function loadPlayerApi() {
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT);
    window.onYouTubeIframeAPIReady = () => resolve(window.YT);
    const script = el('script', { src: 'https://www.youtube.com/iframe_api' });
    script.onerror = () => { apiPromise = null; reject(new Error('player API blocked')); };
    document.head.append(script);
    return undefined;
  });
  return apiPromise;
}

function stopPlayer() {
  clearInterval(ticker);
  ticker = null;
  try {
    player?.destroy();
  } catch {
    // The frame may already be gone.
  }
  player = null;
}

function noteProgress(video) {
  let seconds = 0;
  let total = 0;
  try {
    seconds = player.getCurrentTime();
    total = player.getDuration() || video.duration_seconds || 0;
  } catch {
    return;
  }
  if (!seconds) return;
  const update = progressUpdate(seconds, total);
  if (update.watched) {
    const seen = watched();
    if (!seen[video.id]) {
      seen[video.id] = Date.now();
      store.write('bt.watched', seen);
    }
  }
  const all = progress();
  if (update.resumeAt === null) {
    if (update.watched) delete all[video.id];
  } else all[video.id] = update.resumeAt;
  store.write('bt.progress', all);
}

async function startPlayer(video, frame) {
  const startAt = Math.max(0, (progress()[video.id] ?? 0) - 5);
  const plainFrame = () => frame.replaceChildren(el('iframe', {
    src: `https://www.youtube-nocookie.com/embed/${video.id}?rel=0&start=${startAt}`,
    title: video.title, allowfullscreen: true,
    allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share',
  }));
  try {
    const YT = await loadPlayerApi();
    if (!frame.isConnected) return;
    const target = el('div');
    frame.replaceChildren(target);
    player = new YT.Player(target, {
      videoId: video.id,
      host: 'https://www.youtube-nocookie.com',
      playerVars: { rel: 0, start: startAt, playsinline: 1 },
    });
    ticker = setInterval(() => noteProgress(video), 5000);
  } catch {
    // The player script was blocked. A plain frame still plays; progress is not tracked.
    if (frame.isConnected) plainFrame();
  }
}

function viewWatch(id) {
  const video = VIDEO_ID.test(id) ? findVideo(id) : null;
  if (!video) {
    setTitle('Not found');
    return show(empty('That video is not in your pool.',
      el('a', { href: `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`, rel: 'noopener', text: 'Open it on YouTube' })));
  }
  setTitle(video.title);
  remember(video);

  const frame = el('div', { class: 'player' });
  const isSaved = () => Boolean(saved()[video.id]);
  const saveButton = el('button', { class: 'btn', type: 'button' });
  const paint = () => {
    saveButton.textContent = isSaved() ? 'Saved' : 'Save';
    saveButton.setAttribute('aria-pressed', String(isSaved()));
  };
  saveButton.addEventListener('click', () => {
    const all = saved();
    if (all[video.id]) delete all[video.id];
    else all[video.id] = Date.now();
    store.write('bt.saved', all);
    paint();
  });
  paint();

  const channelLink = CHANNEL_ID.test(video.channel_id ?? '') && state.pool.some((v) => v.channel_id === video.channel_id)
    ? el('a', { href: `#/channel/${video.channel_id}`, text: video.channel_title })
    : el('span', { text: video.channel_title });
  const facts = [timeAgo(video.published_at, Date.now()), formatDuration(video.duration_seconds)].filter(Boolean);

  const details = el('div', {},
    frame,
    el('h1', { text: video.title }),
    el('p', { class: 'byline' }, channelLink, facts.length > 0 && `, ${facts.join(', ')}`),
    el('div', { class: 'actions' },
      saveButton,
      el('a', { class: 'btn', href: `https://www.youtube.com/watch?v=${video.id}`, target: '_blank', rel: 'noopener', text: 'Open on YouTube' }),
    ),
    (video.reason || video.score) && el('div', { class: 'verdict' },
      video.score ? meter(video.score) : null,
      video.reason && el('p', { text: video.reason, style: 'margin:0' }),
      (video.topics ?? []).length > 0 && el('p', { class: 'tags', text: video.topics.join(', ') }),
    ),
  );

  const related = relatedTo(state.pool, video, 10);
  const side = related.length > 0
    ? el('aside', { class: 'related' }, el('h2', { text: 'More like this' }), related.map((v) => card(v)))
    : null;

  show(el('div', { class: 'watch' }, details, side));
  window.scrollTo(0, 0);
  startPlayer(video, frame);
  return undefined;
}

// ── Routing ────────────────────────────────────────────────────────────────

let liveRequested = false;

function route() {
  const [, kind = '', ...rest] = location.hash.split('/');
  let arg = rest.join('/');
  try {
    arg = decodeURIComponent(arg);
  } catch {
    // A mangled address: use it as typed.
  }
  const live = liveRequested;
  liveRequested = false;

  renderTopics(kind === '' ? '' : kind === 'topic' ? arg : null);
  renderChannels(kind === 'watch' ? false : kind === 'channel' ? arg : null);

  if (kind === 'topic') viewTopic(arg);
  else if (kind === 'channel') viewChannel(arg);
  else if (kind === 'saved') viewSaved();
  else if (kind === 'watch') viewWatch(arg);
  else if (kind === 'search' && arg.trim()) viewSearch(arg.trim(), { live });
  else viewFeed();
}

function goSearch(query, live) {
  const target = `#/search/${encodeURIComponent(query)}`;
  liveRequested = live;
  if (location.hash === target) route();
  else if (location.hash.startsWith('#/search/')) {
    // Typing replaces the address, so Back leaves search in one step.
    history.replaceState(null, '', target);
    route();
  } else location.hash = target;
}

function wireSearch() {
  const form = document.getElementById('search-form');
  const input = document.getElementById('search-input');
  let timer = null;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const query = input.value.trim();
      if (query) goSearch(query, false);
      else if (location.hash.startsWith('#/search/')) location.hash = '#/';
    }, 150);
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    clearTimeout(timer);
    const query = input.value.trim();
    if (query) goSearch(query, true);
  });
  document.addEventListener('keydown', (event) => {
    const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '');
    if (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      input.focus();
      input.select();
    }
  });
}

function wireSettings() {
  const dialog = document.getElementById('settings');
  const codeInput = document.getElementById('code-input');
  const hide = document.getElementById('hide-watched');
  document.getElementById('settings-open').addEventListener('click', () => {
    codeInput.value = code();
    hide.checked = hideWatched();
    const link = document.getElementById('rules-link');
    if (state.site.repo) link.href = `https://github.com/${state.site.repo}/edit/main/rules.yaml`;
    else link.parentElement.hidden = true;
    const when = state.updated ? `, last updated ${timeAgo(state.updated, Date.now())}` : '';
    document.getElementById('pool-stats').textContent =
      `${plural(state.pool.length, 'video')} in your pool${when}.`;
    dialog.showModal();
  });
  dialog.addEventListener('close', () => {
    if (dialog.returnValue !== 'save') return;
    store.write('bt.code', codeInput.value.trim());
    store.write('bt.hideWatched', hide.checked);
    route();
  });
}

async function start() {
  wireSearch();
  wireSettings();
  main.replaceChildren(el('p', { class: 'loading', text: 'Loading your videos' }));
  await load();
  window.addEventListener('hashchange', route);
  route();
}

start();
