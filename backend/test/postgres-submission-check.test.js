import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { query, closeDatabase } from '../src/db.js';
import { checkSubmission } from '../src/submissionCheck.js';

test('PostgreSQL duplicate checks scan published articles, approved posts and approved videos', {
  skip: !process.env.DATABASE_URL,
}, async () => {
  const suffix = randomUUID().replaceAll('-', '');
  const records = [];

  async function assertDuplicate(table, insertSql, values, title, phrase) {
    const inserted = await query(insertSql, values);
    const id = inserted.rows[0].id;
    records.push({ table, id });
    const message = await checkSubmission({ title: 'A unique editorial submission', body: phrase }, ['title', 'body']);
    assert.match(message, new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  }

  try {
    await assertDuplicate(
      'articles',
      `INSERT INTO articles (title, slug, abstract, status)
       VALUES ($1, $2, $3, 'published') RETURNING id`,
      [`CI article ${suffix}`, `ci-article-${suffix}`, 'amber comet isotope classroom archive'],
      `CI article ${suffix}`,
      'amber comet isotope classroom archive',
    );
    await query('DELETE FROM articles WHERE id = $1', [records.pop().id]);

    await assertDuplicate(
      'community_posts',
      `INSERT INTO community_posts (title, body, author_name, moderation_status)
       VALUES ($1, $2, $3, 'approved') RETURNING id`,
      [`CI post ${suffix}`, 'violet basalt isotope chemistry archive', 'CI Tester'],
      `CI post ${suffix}`,
      'violet basalt isotope chemistry archive',
    );
    await query('DELETE FROM community_posts WHERE id = $1', [records.pop().id]);

    await assertDuplicate(
      'videos',
      `INSERT INTO videos (title, creator_name, video_url, description, moderation_status)
       VALUES ($1, $2, $3, $4, 'approved') RETURNING id`,
      [`CI video ${suffix}`, 'CI Tester', 'https://example.com/ci-video', 'silver orbit neutron classroom archive'],
      `CI video ${suffix}`,
      'silver orbit neutron classroom archive',
    );
  } finally {
    for (const record of records) {
      await query(`DELETE FROM ${record.table} WHERE id = $1`, [record.id]);
    }
    await closeDatabase();
  }
});
