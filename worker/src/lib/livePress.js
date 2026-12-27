import crypto from 'node:crypto';
import { fetchWithTimeout, parseFeedXml, stripHtml } from './rssParser.js';

export function parsePressFeedUrls(value) {
  const parts = Array.isArray(value) ? value : String(value || '').split(',');
  const seen = new Set();
  const urls = [];
  for (const part of parts) {
    const url = String(part || '').trim();
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
    try {
      const parsed = new URL(url);
      if (!['http:', 'https:'].includes(parsed.protocol)) continue;
    } catch { continue; }
    seen.add(url);
    urls.push(url);
  }
  return urls;
}

function hostName(url) {
  try { return new URL(url).hostname.replace(/^www\./i, ''); } catch { return ''; }
}

function categoryForFeed(url, feedTitle) {
  const host = hostName(url).toLowerCase();
  if (host === 'tnsf.co.in') return 'TNSF Official Announcement';
  if (host === 'bing.com' || host.endsWith('.bing.com')) return 'TNSF in the News';
  if (host === 'news.google.com' || host.endsWith('.google.com')) return 'TNSF in the News';
  return String(feedTitle || host || 'Press Release').slice(0, 100);
}

function feedItemId(link) {
  return 'press-' + crypto.createHash('sha1').update(String(link)).digest('hex').slice(0, 20);
}

function feedSlug(link) {
  return 'feed-' + crypto.createHash('sha1').update(String(link)).digest('hex').slice(0, 16);
}

export function mapFeedItemToPress(item, source = {}) {
  const title = stripHtml(item?.title || '').slice(0, 300).trim();
  const link = String(item?.link || '').trim().slice(0, 500);
  if (!title || !/^https?:\/\//i.test(link)) return null;
  const body = stripHtml(item?.summary || '').slice(0, 100000);
  const summary = body.length > 320 ? `${body.slice(0, 319).trimEnd()}…` : body;
  const publisher = String(item?.sourceName || source.publisher || source.name || 'External feed').trim().slice(0, 200);
  return {
    _id: feedItemId(link),
    title,
    slug: feedSlug(link),
    summary: summary || title,
    body: body || summary || title,
    category: String(source.category || source.name || 'Press Release').slice(0, 100),
    location: '',
    publishedAt: item?.publishedAt || null,
    coverImageUrl: '',
    attachmentUrl: '',
    sourceUrl: link,
    sourceName: publisher || 'External feed',
    isFeedItem: true,
    sourceType: 'feed',
    status: 'published',
  };
}

export function filterPressItems(items = [], { category = 'All', q = '' } = {}) {
  const query = String(q || '').trim().toLowerCase();
  return items.filter((item) => {
    if (category && category !== 'All' && item.category !== category) return false;
    if (!query) return true;
    const searchable = [item.title, item.summary, item.body, item.category, item.location, item.sourceName]
      .filter(Boolean).join(' ').toLowerCase();
    return searchable.includes(query);
  });
}

async function fetchPressSource(url, { fetcher, timeoutMs, maxItemsPerFeed }) {
  const host = hostName(url);
  try {
    const xml = await fetchWithTimeout(url, { fetcher, timeoutMs });
    const parsed = parseFeedXml(xml);
    const sourceName = String(parsed.title || host || 'External feed').slice(0, 200);
    const category = categoryForFeed(url, parsed.title);
    const items = parsed.items
      .map((item) => mapFeedItemToPress(item, { name: sourceName, publisher: sourceName, category }))
      .filter(Boolean)
      .slice(0, maxItemsPerFeed);
    return { url, sourceName, category, status: 'ok', fetched: parsed.items.length, items };
  } catch (error) {
    return {
      url, sourceName: host || 'External feed', status: 'error', fetched: 0, items: [],
      error: String(error?.message || 'Press feed request failed').slice(0, 300),
    };
  }
}

function emptyStatus(configured) {
  return {
    configured, ok: false, partial: false, stale: false,
    lastAttemptAt: null, lastSuccessAt: null, sources: [], errors: [],
  };
}

/**
 * In-memory cached aggregator for live press/news feeds. Feed failures keep cached items
 * and never throw to the API caller.
 */
export function createPressFeedService({
  urls = [], fetcher = fetch, ttlMs = 45 * 60 * 1000, timeoutMs = 8000,
  maxItemsPerFeed = 30, now = () => Date.now(),
} = {}) {
  const feedUrls = parsePressFeedUrls(urls);
  const cacheTtl = Math.max(1, Number(ttlMs) || 45 * 60 * 1000);
  const state = {
    items: [],
    fetchedAt: 0,
    expiresAt: 0,
    lastSuccessAt: null,
    status: emptyStatus(feedUrls.length > 0),
  };
  let inFlight = null;

  function snapshot(extra = {}) {
    return {
      items: state.items.map((item) => ({ ...item })),
      status: {
        ...state.status,
        configured: feedUrls.length > 0,
        cached: Boolean(state.fetchedAt && now() < state.expiresAt),
        ...extra,
      },
    };
  }

  async function refresh() {
    const attemptAt = new Date(now()).toISOString();
    const results = await Promise.all(feedUrls.map((url) => fetchPressSource(url, {
      fetcher, timeoutMs, maxItemsPerFeed,
    })));
    const successful = results.filter((result) => result.status === 'ok');
    if (successful.length > 0) {
      const seen = new Set();
      const merged = [];
      for (const result of successful) {
        for (const item of result.items) {
          if (seen.has(item.sourceUrl)) continue;
          seen.add(item.sourceUrl);
          merged.push(item);
        }
      }
      merged.sort((a, b) => {
        const aTime = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
        const bTime = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
        return bTime - aTime;
      });
      state.items = merged;
      state.fetchedAt = now();
      // Retry a partial failure sooner (5 min) while keeping the full TTL for healthy refreshes.
      state.expiresAt = state.fetchedAt + (successful.length === feedUrls.length ? cacheTtl : Math.min(cacheTtl, 5 * 60 * 1000));
      state.lastSuccessAt = attemptAt;
    } else {
      state.expiresAt = now() + Math.min(cacheTtl, 60_000);
    }
    state.status = {
      configured: true,
      ok: successful.length === feedUrls.length,
      partial: successful.length > 0 && successful.length < feedUrls.length,
      stale: successful.length === 0 && state.items.length > 0,
      lastAttemptAt: attemptAt,
      lastSuccessAt: state.lastSuccessAt,
      sources: results.map(({ items: _items, ...meta }) => meta),
      errors: results
        .filter((result) => result.status === 'error')
        .map((result) => ({ sourceName: result.sourceName, url: result.url, error: result.error })),
    };
  }

  async function getItems({ force = false } = {}) {
    if (!feedUrls.length) return snapshot();
    const current = now();
    if (!force && state.expiresAt && current < state.expiresAt) {
      return snapshot({ cached: Boolean(state.fetchedAt) });
    }
    if (!inFlight) {
      inFlight = refresh().finally(() => { inFlight = null; });
    }
    await inFlight;
    return snapshot();
  }

  function getStatus() {
    return snapshot().status;
  }

  return {
    getItems,
    getStatus,
    refresh: () => getItems({ force: true }),
    configured: feedUrls.length > 0,
    urls: feedUrls,
  };
}
