import { SHORT_MAX_SECONDS } from './config';

export interface Video {
  id: string;
  title: string;
  description: string;
  tags: string[];
  channel_id: string;
  channel_title: string;
  published_at: string;
  thumbnail: string;
  duration_seconds: number;
  embeddable: boolean;
  privacy_status: string;
  live_broadcast_content: string;
  was_livestream: boolean;
}

const DURATION = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;

/** Seconds in a YouTube ISO 8601 duration such as "PT1H2M3S"; 0 if missing or unreadable. */
export function parseDuration(iso: unknown): number {
  const m = typeof iso === 'string' ? DURATION.exec(iso) : null;
  if (!m) return 0;
  const [weeks, days, hours, minutes, seconds] = m.slice(1).map((part) => Number(part ?? 0));
  return (((weeks * 7 + days) * 24 + hours) * 60 + minutes) * 60 + seconds;
}

// Cards are small, so a medium thumbnail is plenty.
function bestThumbnail(thumbnails: Record<string, { url?: string } | undefined>): string {
  for (const size of ['medium', 'high', 'standard', 'default', 'maxres']) {
    const url = thumbnails[size]?.url;
    if (url) return url;
  }
  return '';
}

/** Flatten a videos.list item into the fields the Worker uses. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function normalizeVideo(item: any): Video {
  const snippet = item?.snippet ?? {};
  const status = item?.status ?? {};
  const details = item?.contentDetails ?? {};
  return {
    id: String(item?.id ?? ''),
    title: String(snippet.title ?? ''),
    description: String(snippet.description ?? ''),
    tags: Array.isArray(snippet.tags) ? snippet.tags.map(String) : [],
    channel_id: String(snippet.channelId ?? ''),
    channel_title: String(snippet.channelTitle ?? ''),
    published_at: String(snippet.publishedAt ?? ''),
    thumbnail: bestThumbnail(snippet.thumbnails ?? {}),
    duration_seconds: parseDuration(details.duration),
    embeddable: status.embeddable === true,
    privacy_status: String(status.privacyStatus ?? ''),
    live_broadcast_content: String(snippet.liveBroadcastContent ?? 'none'),
    was_livestream: item != null && 'liveStreamingDetails' in item,
  };
}

/**
 * Why a search result cannot be shown, or null if it can.
 *
 * Unlike the nightly job there is no length limit beyond leaving out Shorts,
 * and a finished recording of a live stream is allowed: he asked for it by name.
 */
export function hardFilter(v: Video): string | null {
  if (v.privacy_status !== 'public') return 'not_public';
  if (!v.embeddable) return 'not_embeddable';
  if (v.live_broadcast_content !== 'none') return 'livestream';
  if (v.duration_seconds <= SHORT_MAX_SECONDS) return 'short';
  const text = [v.title, v.description, ...v.tags].join(' ').toLowerCase();
  if (/#shorts?\b/.test(text) || v.tags.some((tag) => tag.toLowerCase() === 'shorts')) return 'short';
  return null;
}
