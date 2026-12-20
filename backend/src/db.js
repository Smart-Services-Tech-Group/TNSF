import pg from 'pg';
import { config } from './config.js';

const { Pool } = pg;

export const pool = new Pool({
  ...(config.databaseUrl ? { connectionString: config.databaseUrl } : {}),
  max: Number(process.env.PG_POOL_MAX || 10),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  statement_timeout: 30_000,
});

pool.on('error', (error) => {
  console.error('[postgres] Unexpected idle client error:', error);
});

export async function query(text, params = []) {
  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL is required. Configure PostgreSQL before using database-backed services.');
  }
  return pool.query(text, params);
}

export async function checkDatabaseConnection() {
  const result = await query('SELECT NOW() AS current_time, current_database() AS database');
  return result.rows[0];
}

export async function closeDatabase() {
  await pool.end();
}
