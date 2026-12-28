import { hashPassword } from '../password.js';
import { query, closeDatabase } from '../db.js';

const email = (process.env.ADMIN_EMAIL || '').toLowerCase().trim();
const password = process.env.ADMIN_PASSWORD || '';
const name = process.env.ADMIN_NAME || 'TNSF Super Administrator';
const role = process.env.ADMIN_ROLE === 'admin' ? 'admin' : 'super_admin';

if (!email || !password || password.length < 14) {
  console.error('Set ADMIN_EMAIL and ADMIN_PASSWORD (at least 14 characters) in backend/.env');
  process.exit(1);
}

try {
  const existing = await query('SELECT id FROM users WHERE email = $1 LIMIT 1', [email]);
  if (existing.rowCount) console.log(`User already exists: ${email}; no changes made.`);
  else {
    const passwordHash = await hashPassword(password);
    await query(`INSERT INTO users (name,email,password_hash,role,active,email_verified,profile_verified)
      VALUES ($1,$2,$3,$4,TRUE,TRUE,TRUE)`, [name,email,passwordHash,role]);
    console.log(`Administrator created: ${email} (${role})`);
  }
} finally { await closeDatabase(); }
