import bcrypt from 'bcryptjs';

// Password hashing uses Web Crypto PBKDF2-HMAC-SHA256 (native, low JS CPU time on Workers).
// Existing bcrypt hashes ($2a$/$2b$/$2y$) are still verified and rehashed on the next successful login.
export const PASSWORD_SCHEME = 'pbkdf2_sha256';
// Cloudflare Workers Web Crypto supports at most 100,000 PBKDF2 iterations.
export const PBKDF2_ITERATIONS = 100000;
const SALT_BYTES = 16;
const KEY_BYTES = 32;

function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(value) {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null;
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

async function deriveBits(password, salt, iterations) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(password)),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    key,
    KEY_BYTES * 8,
  ));
}

export function isLegacyBcryptHash(stored) {
  return typeof stored === 'string' && /^\$2[aby]\$/.test(stored);
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const derived = await deriveBits(password, salt, PBKDF2_ITERATIONS);
  return `${PASSWORD_SCHEME}$${PBKDF2_ITERATIONS}$${bytesToBase64Url(salt)}$${bytesToBase64Url(derived)}`;
}

// Returns { ok, needsRehash }. needsRehash is true for legacy bcrypt or weaker PBKDF2 parameters.
export async function verifyPassword(password, stored) {
  if (typeof stored !== 'string' || !stored) return { ok: false, needsRehash: false };
  if (isLegacyBcryptHash(stored)) {
    let ok = false;
    try { ok = await bcrypt.compare(String(password), stored); } catch { ok = false; }
    return { ok, needsRehash: ok };
  }
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== PASSWORD_SCHEME) return { ok: false, needsRehash: false };
  const iterations = Number(parts[1]);
  if (iterations !== PBKDF2_ITERATIONS) {
    return { ok: false, needsRehash: false };
  }
  const salt = base64UrlToBytes(parts[2]);
  const expected = base64UrlToBytes(parts[3]);
  if (!salt || !expected || expected.length !== KEY_BYTES) return { ok: false, needsRehash: false };
  const actual = await deriveBits(password, salt, iterations);
  let diff = 0;
  for (let i = 0; i < KEY_BYTES; i += 1) diff |= actual[i] ^ expected[i];
  const ok = diff === 0;
  return { ok, needsRehash: ok && iterations !== PBKDF2_ITERATIONS };
}
