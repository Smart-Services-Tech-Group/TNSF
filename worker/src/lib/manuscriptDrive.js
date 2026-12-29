// Google Drive manuscript links for member journal submissions.
// Shared by backend and Worker — mirrored into worker/src/lib/manuscriptDrive.js; keep both copies identical.
// Only Google Docs documents and plain .txt files in Google Drive are supported. The server
// downloads the text from Google (public "Anyone with the link" sharing required) so the usual
// word-count, archive and Quetext checks still run before a submission is accepted.

const FILE_ID_PATTERN = /^[A-Za-z0-9_-]{10,200}$/;
const MAX_TEXT_CHARS = 100000;
const MAX_BYTES = 400000;
const FETCH_TIMEOUT_MS = 10000;

function sharingError() {
  return {
    ok: false,
    status: 422,
    error: 'Google Drive manuscript is not readable. Open the file in Drive, choose Share, set General access to "Anyone with the link" (Viewer), then paste the link again.',
  };
}

function unsupportedError() {
  return {
    ok: false,
    status: 422,
    error: 'Only Google Docs and plain .txt files stored in Google Drive are accepted. Upload the manuscript as a Google Doc or a .txt file and paste its link — PDF, Word and other formats are not supported.',
  };
}

function tooLargeError() {
  return {
    ok: false,
    status: 422,
    error: 'Manuscript is too large. The limit is 400 KB (100,000 characters).',
  };
}

export function parseDriveManuscriptUrl(raw) {
  const value = String(raw || '').trim();
  if (!value || value.length > 2048) {
    return { ok: false, error: 'Paste your Google Drive or Google Docs manuscript link.' };
  }
  let url;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, error: 'Enter a valid Google Drive or Google Docs link.' };
  }
  if (url.protocol !== 'https:') {
    return { ok: false, error: 'Use an https:// Google Drive or Google Docs link.' };
  }
  const host = url.hostname.toLowerCase();
  if (host === 'docs.google.com') {
    const docMatch = url.pathname.match(/^\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]+)(?:\/|$)/);
    const openId = url.pathname === '/open' ? url.searchParams.get('id') : null;
    const fileId = docMatch ? docMatch[1] : openId;
    if (!fileId) {
      if (/^\/(?:spreadsheets|presentation|forms)\//.test(url.pathname)) {
        return { ok: false, error: 'Upload the manuscript as a Google Doc or a .txt file. Spreadsheets, slides and forms are not supported.' };
      }
      return { ok: false, error: 'Paste a Google Docs document link (docs.google.com/document/d/…).' };
    }
    if (!FILE_ID_PATTERN.test(fileId)) {
      return { ok: false, error: 'The Google Docs link is not valid.' };
    }
    return {
      ok: true,
      kind: 'google_doc',
      fileId,
      canonicalUrl: `https://docs.google.com/document/d/${fileId}/edit`,
    };
  }
  if (host === 'drive.google.com') {
    if (/^\/drive\/folders\//.test(url.pathname)) {
      return { ok: false, error: 'Link the manuscript file, not a Drive folder.' };
    }
    const fileMatch = url.pathname.match(/^\/file\/d\/([A-Za-z0-9_-]+)(?:\/|$)/);
    let fileId = fileMatch ? fileMatch[1] : null;
    if (!fileId && (url.pathname === '/open' || url.pathname === '/uc')) {
      fileId = url.searchParams.get('id');
    }
    if (!fileId) {
      return { ok: false, error: 'Paste a Google Drive file link (drive.google.com/file/d/…).' };
    }
    if (!FILE_ID_PATTERN.test(fileId)) {
      return { ok: false, error: 'The Google Drive link is not valid.' };
    }
    return {
      ok: true,
      kind: 'drive_file',
      fileId,
      canonicalUrl: `https://drive.google.com/file/d/${fileId}/view`,
    };
  }
  return {
    ok: false,
    error: 'Only Google Drive or Google Docs links are accepted. Upload the manuscript to Drive, share it as "Anyone with the link", and paste the link here.',
  };
}

export function driveManuscriptDownloadUrl(parsed) {
  return parsed.kind === 'google_doc'
    ? `https://docs.google.com/document/d/${parsed.fileId}/export?format=txt`
    : `https://drive.google.com/uc?export=download&id=${parsed.fileId}`;
}

async function readLimitedBytes(response, maxBytes) {
  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch { /* ignore */ }
        return null;
      }
      chunks.push(value);
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  }
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > maxBytes) return null;
  return new Uint8Array(buffer);
}

export async function fetchDriveManuscriptText(parsed, options = {}) {
  if (!parsed || !parsed.ok || !parsed.fileId) {
    return { ok: false, status: 400, error: 'Enter a valid Google Drive or Google Docs manuscript link.' };
  }
  const fetchImpl = options.fetchImpl || fetch;
  const timeoutMs = options.timeoutMs || FETCH_TIMEOUT_MS;
  const maxBytes = options.maxBytes || MAX_BYTES;
  const maxChars = options.maxChars || MAX_TEXT_CHARS;
  const downloadUrl = driveManuscriptDownloadUrl(parsed);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response;
    try {
      response = await fetchImpl(downloadUrl, { method: 'GET', redirect: 'follow', signal: controller.signal });
    } catch (error) {
      if (error && error.name === 'AbortError') {
        return { ok: false, status: 502, error: 'Google Drive took too long to respond. Try again in a moment.' };
      }
      return { ok: false, status: 502, error: 'Could not reach Google Drive to read the manuscript. Check the link and try again.' };
    }
    if (response.status === 401 || response.status === 403) return sharingError();
    if (response.status === 404) {
      return { ok: false, status: 422, error: 'Google Drive could not find that manuscript. Check the link and that the file still exists.' };
    }
    if (!response.ok) {
      return { ok: false, status: 502, error: `Google Drive returned an error (${response.status}). Try again in a moment.` };
    }
    const contentType = String(response.headers?.get?.('content-type') || '').toLowerCase();
    const contentLength = Number(response.headers?.get?.('content-length') || 0);
    if (contentLength > maxBytes) return tooLargeError();
    if (/pdf|msword|officedocument|zip|image\/|audio\/|video\//.test(contentType) && !contentType.includes('text/plain')) {
      return unsupportedError();
    }
    const bytes = await readLimitedBytes(response, maxBytes);
    if (!bytes) return tooLargeError();
    if (!bytes.length) {
      return { ok: false, status: 422, error: 'The manuscript file is empty.' };
    }
    const decodedLenient = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    const looksLikeHtml = contentType.includes('text/html')
      || /^<!doctype html/i.test(decodedLenient.trimStart())
      || /^<html/i.test(decodedLenient.trimStart());
    if (looksLikeHtml) {
      if (/accounts\.google\.com|servicelogin|request access|you need permission|sign in|access denied/i.test(decodedLenient)) {
        return sharingError();
      }
      return {
        ok: false,
        status: 422,
        error: 'Google Drive returned a web page instead of a manuscript file. Upload the manuscript as a Google Doc or a .txt file and share it as "Anyone with the link".',
      };
    }
    if (bytes.includes(0)) return unsupportedError();
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      return { ok: false, status: 422, error: 'The manuscript must be UTF-8 plain text (Google Docs are exported as plain text).' };
    }
    text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
    if (!text) {
      return { ok: false, status: 422, error: 'The manuscript file is empty.' };
    }
    if (text.length > maxChars) {
      return { ok: false, status: 422, error: 'Manuscript is too long. The limit is 100,000 characters.' };
    }
    return { ok: true, text, sourceUrl: downloadUrl };
  } catch (error) {
    if (error && error.name === 'AbortError') {
      return { ok: false, status: 502, error: 'Google Drive took too long to respond. Try again in a moment.' };
    }
    return { ok: false, status: 502, error: 'Could not read the manuscript from Google Drive. Try again in a moment.' };
  } finally {
    clearTimeout(timer);
  }
}
