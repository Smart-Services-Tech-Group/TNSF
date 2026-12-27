import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config();

const secret = process.env.JWT_SECRET || (process.env.NODE_ENV !== 'production' ? 'tnsf-dev-secret-change-in-production-min-32-chars' : '');

function boundedNumber(value, fallback, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

// Public Google News RSS queries (free, no API key) used when no custom feed URLs are configured.
const DEFAULT_OPPORTUNITY_FEED_URLS = [
  'https://news.google.com/rss/search?q=TNPSC+OR+UPSC+OR+SSC+OR+RRB+recruitment+notification+when:60d&hl=en-IN&gl=IN&ceid=IN:en',
  'https://news.google.com/rss/search?q=ISRO+OR+DRDO+OR+CSIR+OR+ICMR+OR+DST+recruitment+OR+fellowship+OR+internship+when:90d&hl=en-IN&gl=IN&ceid=IN:en',
].join(',');
const DEFAULT_PRESS_FEED_URLS = [
  'https://tnsf.co.in/category/announcements/feed/',
  'https://news.google.com/rss/search?q=%22Tamil+Nadu+Science+Forum%22+when:365d&hl=en-IN&gl=IN&ceid=IN:en',
].join(',');

export const config = {
  port: Number(process.env.PORT || 8000),
  nodeEnv: process.env.NODE_ENV || 'development',
  databaseUrl: process.env.DATABASE_URL || '',
  jwtSecret: secret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  publicSiteUrl: process.env.PUBLIC_SITE_URL || 'http://localhost:5173',
  adminSiteUrl: process.env.ADMIN_SITE_URL || 'http://localhost:5173',
  trustProxy: process.env.TRUST_PROXY === 'true',
  uploadDir: path.resolve(process.cwd(), process.env.UPLOAD_DIR || './uploads'),
  liveFeedsEnabled: process.env.LIVE_FEEDS_ENABLED !== 'false',
  scienceFeedUrls: {
    nasa: process.env.SCIENCE_FEED_NASA_URL || 'https://www.nasa.gov/feed/',
    sciencedaily: process.env.SCIENCE_FEED_SCIENCEDAILY_URL || 'https://www.sciencedaily.com/rss/all.xml',
    physorg: process.env.SCIENCE_FEED_PHYSORG_URL || 'https://phys.org/rss-feed/',
    nature: process.env.SCIENCE_FEED_NATURE_URL || 'https://www.nature.com/nature.rss',
    who: process.env.SCIENCE_FEED_WHO_URL || 'https://www.who.int/rss-feeds/news-english.xml',
  },
  scienceFeedRefreshMinutes: boundedNumber(process.env.SCIENCE_FEED_REFRESH_MINUTES || 30, 30, 5, 1440),
  scienceFeedTimeoutMs: boundedNumber(process.env.SCIENCE_FEED_TIMEOUT_MS || 10000, 10000, 500, 30000),
  opportunityFeedUrls: process.env.OPPORTUNITY_FEED_URLS || DEFAULT_OPPORTUNITY_FEED_URLS,
  opportunityFeedRefreshMinutes: boundedNumber(process.env.OPPORTUNITY_FEED_REFRESH_MINUTES || 45, 45, 30, 60),
  opportunityFeedTimeoutMs: boundedNumber(process.env.OPPORTUNITY_FEED_TIMEOUT_MS || 8000, 8000, 500, 30000),
  pressFeedUrls: process.env.PRESS_FEED_URLS || DEFAULT_PRESS_FEED_URLS,
  pressFeedRefreshMinutes: boundedNumber(process.env.PRESS_FEED_REFRESH_MINUTES || 45, 45, 5, 1440),
  pressFeedTimeoutMs: boundedNumber(process.env.PRESS_FEED_TIMEOUT_MS || 8000, 8000, 500, 30000),
  openAlexEnabled: process.env.OPENALEX_ENABLED !== 'false',
  openAlexApiUrl: process.env.OPENALEX_API_URL || 'https://api.openalex.org/sources',
  openAlexApiKey: process.env.OPENALEX_API_KEY || '',
  openAlexMailto: process.env.OPENALEX_MAILTO || '',
  openAlexPages: boundedNumber(process.env.OPENALEX_PAGES || 2, 2, 1, 5),
  openAlexTimeoutMs: boundedNumber(process.env.OPENALEX_TIMEOUT_MS || 10000, 10000, 500, 30000),
  openAlexRefreshMinutes: boundedNumber(process.env.OPENALEX_REFRESH_MINUTES || 360, 360, 30, 1440),
};

if (!config.databaseUrl) {
  console.warn('[config] DATABASE_URL is not set; PostgreSQL-backed endpoints require a configured PostgreSQL database.');
}
if (!config.jwtSecret || config.jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters long');
}
