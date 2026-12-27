const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set(['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com']);

/**
 * Validates a YouTube video link and returns its canonical watch URL.
 * Accepts youtube.com/watch?v=..., youtu.be/..., youtube.com/shorts/...,
 * youtube.com/live/... and youtube.com/embed/... links. Returns null otherwise.
 */
export function parseYouTubeUrl(value) {
  const raw = String(value || '').trim();
  if (!raw || raw.length > 500) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  let id = '';
  if (host === 'youtu.be') {
    id = url.pathname.split('/').filter(Boolean)[0] || '';
  } else if (YOUTUBE_HOSTS.has(host)) {
    if (url.pathname === '/watch') {
      id = url.searchParams.get('v') || '';
    } else {
      const match = /^\/(?:shorts|live|embed)\/([^/]+)\/?$/.exec(url.pathname);
      id = match ? match[1] : '';
    }
  } else {
    return null;
  }
  if (!YOUTUBE_ID.test(id)) return null;
  return `https://www.youtube.com/watch?v=${id}`;
}

export function isYouTubeUrl(value) {
  return Boolean(parseYouTubeUrl(value));
}
