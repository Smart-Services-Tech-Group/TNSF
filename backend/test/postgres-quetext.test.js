import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { query, closeDatabase } from '../src/db.js';
import { scanQuetext } from '../src/quetext.js';

test('PostgreSQL Quetext reservations reclaim expired rows and keep active scans pending', {
  skip: !process.env.DATABASE_URL,
}, async () => {
  const suffix = crypto.randomUUID();
  const submission = {
    owner: `ci-quetext-${suffix}`,
    title: 'Quetext reservation test',
    text: 'An independent classroom observation repeated for a scan reservation test. '.repeat(4),
  };
  const hash = crypto.createHash('sha256').update(JSON.stringify([submission.owner, submission.title, submission.text])).digest('hex');
  let posts = 0;
  let gets = 0;
  const fetcher = async (_url, options) => {
    if (options.method === 'POST') {
      posts++;
      return Response.json({ status: true, data: { id: 'new-report' } });
    }
    gets++;
    return Response.json({
      status: true,
      data: { id: 'new-report', status: 'completed', percentage: 100, score: 0, matches: [] },
    });
  };
  const options = { key: 'fixture', fetcher, pause: async () => {} };

  try {
    await query(
      `INSERT INTO quetext_scans (content_hash, report_id, expires_at)
       VALUES ($1, 'expired-report', NOW() - INTERVAL '1 second')`,
      [hash],
    );
    const reclaimed = await scanQuetext(submission, options);
    assert.equal(reclaimed.status, 'clear');
    assert.equal(posts, 1);
    assert.equal(gets, 1);
    const saved = await query('SELECT report_id FROM quetext_scans WHERE content_hash = $1', [hash]);
    assert.equal(saved.rows[0].report_id, 'new-report');

    posts = 0;
    gets = 0;
    const active = await scanQuetext(submission, options);
    assert.equal(active.status, 'clear');
    assert.equal(posts, 0);
    assert.equal(gets, 1);

    await query(
      `UPDATE quetext_scans SET report_id = 'expired-report', expires_at = NOW() - INTERVAL '1 second'
       WHERE content_hash = $1`,
      [hash],
    );
    await query('DELETE FROM quetext_scans WHERE content_hash = $1', [hash]);
    // A fresh expired row must be reclaimed by exactly one of two concurrent retries.
    await query(
      `INSERT INTO quetext_scans (content_hash, report_id, expires_at)
       VALUES ($1, 'expired-report', NOW() - INTERVAL '1 second')`,
      [hash],
    );
    posts = 0;
    gets = 0;
    let releasePost;
    const postGate = new Promise((resolve) => { releasePost = resolve; });
    let postStarted;
    const started = new Promise((resolve) => { postStarted = resolve; });
    const gatedFetcher = async (url, requestOptions) => {
      if (requestOptions.method === 'POST') {
        posts++;
        postStarted();
        await postGate;
        return Response.json({ status: true, data: { id: 'new-report' } });
      }
      gets++;
      return Response.json({
        status: true,
        data: { id: 'new-report', status: 'completed', percentage: 100, score: 0, matches: [] },
      });
    };
    const first = scanQuetext(submission, { key: 'fixture', fetcher: gatedFetcher, pause: async () => {} });
    await started;
    const secondResult = await scanQuetext(submission, { key: 'fixture', fetcher: gatedFetcher, pause: async () => {} });
    assert.equal(secondResult.status, 'pending');
    releasePost();
    assert.equal((await first).status, 'clear');
    assert.equal(posts, 1);
  } finally {
    await query('DELETE FROM quetext_scans WHERE content_hash = $1', [hash]);
    await closeDatabase();
  }
});
