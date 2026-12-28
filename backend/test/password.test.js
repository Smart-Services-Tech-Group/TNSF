import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { hashPassword, verifyPassword, isLegacyBcryptHash, PASSWORD_SCHEME, PBKDF2_ITERATIONS } from '../src/password.js';

test('password hashing uses PBKDF2 with per-password salt and verifies correctly', async () => {
  const first = await hashPassword('TnsfPass#2026!');
  const second = await hashPassword('TnsfPass#2026!');
  assert.ok(first.startsWith(`${PASSWORD_SCHEME}$${PBKDF2_ITERATIONS}$`));
  assert.notEqual(first, second);
  assert.equal(isLegacyBcryptHash(first), false);
  assert.deepEqual(await verifyPassword('TnsfPass#2026!', first), { ok: true, needsRehash: false });
  assert.deepEqual(await verifyPassword('WrongPass#2026!', first), { ok: false, needsRehash: false });
  assert.deepEqual(await verifyPassword('TnsfPass#2026!', 'not-a-hash'), { ok: false, needsRehash: false });
  assert.deepEqual(await verifyPassword('TnsfPass#2026!', ''), { ok: false, needsRehash: false });
});

test('legacy bcrypt hashes still verify and request a rehash', async () => {
  const legacy = await bcrypt.hash('LegacyPass#2026!', 4);
  assert.equal(isLegacyBcryptHash(legacy), true);
  assert.deepEqual(await verifyPassword('LegacyPass#2026!', legacy), { ok: true, needsRehash: true });
  assert.deepEqual(await verifyPassword('WrongPass#2026!', legacy), { ok: false, needsRehash: false });
});

test('malformed PBKDF2 parameters are rejected', async () => {
  for (const malformed of [
    'pbkdf2_sha256$1$c2FsdA$aGFzaA',
    'pbkdf2_sha256$210000$***$aGFzaA',
    'pbkdf2_sha256$210000$c2FsdA$',
    'other_sha256$210000$c2FsdA$aGFzaA',
  ]) {
    const result = await verifyPassword('TnsfPass#2026!', malformed);
    assert.equal(result.ok, false, malformed);
  }
});
