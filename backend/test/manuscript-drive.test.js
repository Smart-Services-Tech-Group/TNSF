import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import {
  parseDriveManuscriptUrl,
  fetchDriveManuscriptText,
  driveManuscriptDownloadUrl,
} from '../src/manuscriptDrive.js';
import { query, closeDatabase } from '../src/db.js';

const DOC_ID = '1AbCdEfGhIjKlMnOpQrStUvWxYz012345';
const DRIVE_ID = '1ZyXwVuTsRqPoNmLkJiHgFeDcBa987654';

test('Google Docs links parse to document kind and canonical edit URL', () => {
  for (const raw of [
    `https://docs.google.com/document/d/${DOC_ID}/edit?usp=sharing`,
    `https://docs.google.com/document/d/${DOC_ID}/view`,
    `https://docs.google.com/document/u/0/d/${DOC_ID}/edit`,
    `https://docs.google.com/open?id=${DOC_ID}`,
  ]) {
    const parsed = parseDriveManuscriptUrl(raw);
    assert.equal(parsed.ok, true, raw);
    assert.equal(parsed.kind, 'google_doc', raw);
    assert.equal(parsed.fileId, DOC_ID, raw);
    assert.equal(parsed.canonicalUrl, `https://docs.google.com/document/d/${DOC_ID}/edit`);
    assert.equal(driveManuscriptDownloadUrl(parsed), `https://docs.google.com/document/d/${DOC_ID}/export?format=txt`);
  }
});

test('Drive file links parse to drive_file kind and canonical view URL', () => {
  for (const raw of [
    `https://drive.google.com/file/d/${DRIVE_ID}/view?usp=drive_link`,
    `https://drive.google.com/open?id=${DRIVE_ID}`,
    `https://drive.google.com/uc?export=download&id=${DRIVE_ID}`,
  ]) {
    const parsed = parseDriveManuscriptUrl(raw);
    assert.equal(parsed.ok, true, raw);
    assert.equal(parsed.kind, 'drive_file', raw);
    assert.equal(parsed.fileId, DRIVE_ID, raw);
    assert.equal(parsed.canonicalUrl, `https://drive.google.com/file/d/${DRIVE_ID}/view`);
    assert.equal(driveManuscriptDownloadUrl(parsed), `https://drive.google.com/uc?export=download&id=${DRIVE_ID}`);
  }
});

test('invalid, non-Google, folder and non-document links are rejected with clear messages', () => {
  assert.match(parseDriveManuscriptUrl('').error, /Paste your Google Drive/);
  assert.match(parseDriveManuscriptUrl('not a url').error, /valid Google Drive/);
  assert.match(parseDriveManuscriptUrl(`http://docs.google.com/document/d/${DOC_ID}/edit`).error, /https/);
  assert.match(parseDriveManuscriptUrl(`https://example.com/manuscript.txt`).error, /Only Google Drive or Google Docs links/);
  assert.match(parseDriveManuscriptUrl(`https://drive.google.com/drive/folders/${DRIVE_ID}`).error, /not a Drive folder/);
  assert.match(parseDriveManuscriptUrl(`https://docs.google.com/spreadsheets/d/${DOC_ID}/edit`).error, /Spreadsheets, slides and forms/);
  assert.match(parseDriveManuscriptUrl(`https://docs.google.com/presentation/d/${DOC_ID}/edit`).error, /Spreadsheets, slides and forms/);
  assert.match(parseDriveManuscriptUrl(`https://docs.google.com/document/d/short/edit`).error, /not valid/);
  assert.match(parseDriveManuscriptUrl(`https://drive.google.com/file/d/abc/view`).error, /not valid/);
});

test('Google Docs export text is read, BOM/CRLF normalised and trimmed', async () => {
  let seenUrl = '';
  const result = await fetchDriveManuscriptText(parseDriveManuscriptUrl(`https://docs.google.com/document/d/${DOC_ID}/edit`), {
    fetchImpl: async (url) => {
      seenUrl = url;
      return new Response('\uFEFFFirst line\r\n\r\nSecond line\r\n', { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    },
  });
  assert.equal(seenUrl, `https://docs.google.com/document/d/${DOC_ID}/export?format=txt`);
  assert.equal(result.ok, true);
  assert.equal(result.text, 'First line\n\nSecond line');
});

test('Drive .txt file is fetched through the uc download endpoint', async () => {
  let seenUrl = '';
  const result = await fetchDriveManuscriptText(parseDriveManuscriptUrl(`https://drive.google.com/file/d/${DRIVE_ID}/view`), {
    fetchImpl: async (url) => {
      seenUrl = url;
      return new Response('Plain manuscript text', { status: 200, headers: { 'content-type': 'text/plain' } });
    },
  });
  assert.equal(seenUrl, `https://drive.google.com/uc?export=download&id=${DRIVE_ID}`);
  assert.equal(result.ok, true);
  assert.equal(result.text, 'Plain manuscript text');
});

test('private or login-walled Drive files return a sharing error', async () => {
  const parsed = parseDriveManuscriptUrl(`https://drive.google.com/file/d/${DRIVE_ID}/view`);
  const forbidden = await fetchDriveManuscriptText(parsed, {
    fetchImpl: async () => new Response('', { status: 403 }),
  });
  assert.equal(forbidden.ok, false);
  assert.equal(forbidden.status, 422);
  assert.match(forbidden.error, /Anyone with the link/);

  const loginPage = await fetchDriveManuscriptText(parsed, {
    fetchImpl: async () => new Response('<html><body>Sign in - <a href="https://accounts.google.com/ServiceLogin">Sign in</a></body></html>', {
      status: 200, headers: { 'content-type': 'text/html; charset=utf-8' },
    }),
  });
  assert.equal(loginPage.ok, false);
  assert.equal(loginPage.status, 422);
  assert.match(loginPage.error, /Anyone with the link/);

  const missing = await fetchDriveManuscriptText(parsed, { fetchImpl: async () => new Response('', { status: 404 }) });
  assert.equal(missing.ok, false);
  assert.equal(missing.status, 422);
  assert.match(missing.error, /could not find/);
});

test('PDF, binary and HTML non-login pages are rejected as unsupported', async () => {
  const parsed = parseDriveManuscriptUrl(`https://drive.google.com/file/d/${DRIVE_ID}/view`);
  const pdf = await fetchDriveManuscriptText(parsed, {
    fetchImpl: async () => new Response('%PDF-1.4', { status: 200, headers: { 'content-type': 'application/pdf' } }),
  });
  assert.equal(pdf.ok, false);
  assert.equal(pdf.status, 422);
  assert.match(pdf.error, /Only Google Docs and plain \.txt files/);

  const binary = await fetchDriveManuscriptText(parsed, {
    fetchImpl: async () => new Response(new Uint8Array([80, 75, 3, 4, 0, 1, 2]), { status: 200, headers: { 'content-type': 'application/octet-stream' } }),
  });
  assert.equal(binary.ok, false);
  assert.match(binary.error, /Only Google Docs and plain \.txt files/);

  const webpage = await fetchDriveManuscriptText(parsed, {
    fetchImpl: async () => new Response('<html><body>Google Drive preview</body></html>', { status: 200, headers: { 'content-type': 'text/html' } }),
  });
  assert.equal(webpage.ok, false);
  assert.match(webpage.error, /web page instead of a manuscript/);
});

test('oversized, too long, empty and unreachable manuscripts are rejected', async () => {
  const parsed = parseDriveManuscriptUrl(`https://docs.google.com/document/d/${DOC_ID}/edit`);
  const tooLarge = await fetchDriveManuscriptText(parsed, {
    maxBytes: 10,
    fetchImpl: async () => new Response('this text is longer than ten bytes', { status: 200, headers: { 'content-type': 'text/plain' } }),
  });
  assert.equal(tooLarge.ok, false);
  assert.match(tooLarge.error, /too large/);

  const tooLong = await fetchDriveManuscriptText(parsed, {
    maxChars: 5,
    fetchImpl: async () => new Response('longer than five', { status: 200, headers: { 'content-type': 'text/plain' } }),
  });
  assert.equal(tooLong.ok, false);
  assert.match(tooLong.error, /too long/);

  const empty = await fetchDriveManuscriptText(parsed, {
    fetchImpl: async () => new Response('   \n', { status: 200, headers: { 'content-type': 'text/plain' } }),
  });
  assert.equal(empty.ok, false);
  assert.match(empty.error, /empty/);

  const network = await fetchDriveManuscriptText(parsed, {
    fetchImpl: async () => { throw new Error('network down'); },
  });
  assert.equal(network.ok, false);
  assert.equal(network.status, 502);

  const slow = await fetchDriveManuscriptText(parsed, {
    timeoutMs: 5,
    fetchImpl: (_url, opts) => new Promise((_resolve, reject) => {
      opts.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    }),
  });
  assert.equal(slow.ok, false);
  assert.equal(slow.status, 502);
  assert.match(slow.error, /too long to respond/);
});

test('POST /api/articles validates the Google Drive link before any network fetch', {
  skip: !process.env.DATABASE_URL,
}, async (t) => {
  process.env.SKIP_SERVER_LISTEN = 'true';
  const { default: app } = await import('../src/server.js');
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject));
  const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const password = 'QaPass#2026!x';
  const email = `qa.manuscript.${suffix}@tnsf.test`;
  let userId = null;

  async function api(method, path, { token, body } = {}) {
    const headers = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (token) headers.authorization = 'Bearer ' + token;
    const res = await fetch(base + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* non-json */ }
    return { status: res.status, json, text };
  }

  try {
    const inserted = await query(
      `INSERT INTO users (name, email, password_hash, role, active, email_verified, profile_verified)
       VALUES ($1,$2,$3,'student',TRUE,TRUE,TRUE) RETURNING id`,
      ['QA Manuscript', email, await bcrypt.hash(password, 4)],
    );
    userId = inserted.rows[0].id;
    const login = await api('POST', '/auth/login', { body: { email, password } });
    assert.equal(login.status, 200, login.text);
    const token = login.json.token;

    const missing = await api('POST', '/articles', { token, body: { title: 'QA Manuscript Title', abstract: 'This abstract is long enough for validation.' } });
    assert.equal(missing.status, 400, missing.text);
    assert.match(missing.json.error, /Google Drive manuscript link/);

    const legacy = await api('POST', '/articles', { token, body: { title: 'QA Manuscript Title', abstract: 'This abstract is long enough for validation.', fullText: 'word '.repeat(50) } });
    assert.equal(legacy.status, 400, legacy.text);
    assert.match(legacy.json.error, /Google Drive manuscript link/);

    const otherHost = await api('POST', '/articles', { token, body: { title: 'QA Manuscript Title', abstract: 'This abstract is long enough for validation.', manuscriptUrl: 'https://example.com/manuscript.txt' } });
    assert.equal(otherHost.status, 400, otherHost.text);
    assert.match(otherHost.json.error, /Only Google Drive or Google Docs links/);

    const sheet = await api('POST', '/articles', { token, body: { title: 'QA Manuscript Title', abstract: 'This abstract is long enough for validation.', manuscriptUrl: `https://docs.google.com/spreadsheets/d/${DOC_ID}/edit` } });
    assert.equal(sheet.status, 400, sheet.text);
    assert.match(sheet.json.error, /Spreadsheets, slides and forms/);
  } finally {
    if (userId) await query('DELETE FROM users WHERE id = $1', [userId]).catch(() => {});
    await new Promise((resolve) => server.close(resolve));
    await closeDatabase().catch(() => {});
  }
});
