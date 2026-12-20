import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config();

const secret = process.env.JWT_SECRET || (process.env.NODE_ENV !== 'production' ? 'tnsf-dev-secret-change-in-production-min-32-chars' : '');

export const config = {
  port: Number(process.env.PORT || 8000),
  nodeEnv: process.env.NODE_ENV || 'development',
  databaseUrl: process.env.DATABASE_URL || '',
  // Temporary compatibility setting: remove only after all MongoDB code is migrated.
  mongoUri: process.env.MONGODB_URI || '',
  jwtSecret: secret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  publicSiteUrl: process.env.PUBLIC_SITE_URL || 'http://localhost:5173',
  adminSiteUrl: process.env.ADMIN_SITE_URL || 'http://localhost:5173',
  trustProxy: process.env.TRUST_PROXY === 'true',
  uploadDir: path.resolve(process.cwd(), process.env.UPLOAD_DIR || './uploads'),
  newsApiUrl: process.env.SCIENCE_NEWS_API_URL || '',
  newsApiKey: process.env.SCIENCE_NEWS_API_KEY || '',
};

if (!config.databaseUrl) {
  console.warn('[config] DATABASE_URL is not set; PostgreSQL-backed endpoints require a configured PostgreSQL database.');
}
if (!config.mongoUri) {
  console.warn('[config] MONGODB_URI is not set; remaining legacy MongoDB code will not connect.');
}
if (!config.jwtSecret || config.jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters long');
}
