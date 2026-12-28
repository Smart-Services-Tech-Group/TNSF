import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { query, closeDatabase } from '../src/db.js';

test('approval workflow covers per-module toggles, manual decisions, bulk approval and role limits', {
  skip: !process.env.DATABASE_URL,
}, async (t) => {
  process.env.SKIP_SERVER_LISTEN = 'true';
  const { default: app } = await import('../src/server.js');
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject));

  const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
  const base = 'http://127.0.0.1:' + server.address().port + '/api';
  const touchedModules = ['programs', 'articles', 'ticker_headlines', 'community_posts', 'users'];
  const originalSettings = new Map();
  const createdPrograms = [];
  const createdArticles = [];
  const createdTicker = [];
  const createdPosts = [];
  const createdUsers = [];
  const password = 'QaPass#2026!x';
  const passwordHash = await bcrypt.hash(password, 4);

  async function api(method, path, { token, body } = {}) {
    const headers = {};
    if (body !== undefined) headers['content-type'] = 'application/json';
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await fetch(base + path, {
      method, headers, body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* non-json */ }
    return { status: res.status, json, text };
  }

  async function createUser(label, role) {
    const email = `qa.approval.${label}.${suffix}@tnsf.test`;
    const inserted = await query(
      `INSERT INTO users (name, email, password_hash, role, active, email_verified, profile_verified)
       VALUES ($1,$2,$3,$4,TRUE,TRUE,TRUE) RETURNING id`,
      [`QA ${label}`, email, passwordHash, role],
    );
    const id = inserted.rows[0].id;
    createdUsers.push(id);
    return { id, email };
  }

  try {
    for (const moduleKey of touchedModules) {
      const current = await query('SELECT auto_approve FROM approval_settings WHERE module = $1', [moduleKey]);
      originalSettings.set(moduleKey, current.rowCount ? Boolean(current.rows[0].auto_approve) : null);
    }

    const admin = await createUser('admin', 'super_admin');
    const editor = await createUser('editor', 'editor');
    const member = await createUser('member', 'student');

    async function login(email) {
      const res = await api('POST', '/auth/login', { body: { email, password } });
      assert.equal(res.status, 200, res.text);
      return res.json.token;
    }
    const adminToken = await login(admin.email);
    const editorToken = await login(editor.email);
    const memberToken = await login(member.email);

    // Settings read + role-limited toggles.
    const settings = await api('GET', '/admin/approval-settings', { token: editorToken });
    assert.equal(settings.status, 200, settings.text);
    assert.equal(settings.json.canToggle, false);
    assert.equal(settings.json.items.length, 18);
    assert.equal(settings.json.items.find((item) => item.module === 'articles').autoApprove, false);

    const editorToggle = await api('PATCH', '/admin/approval-settings/programs', {
      token: editorToken, body: { autoApprove: false },
    });
    assert.equal(editorToggle.status, 403, editorToggle.text);

    const memberToggle = await api('PATCH', '/admin/approval-settings/programs', {
      token: memberToken, body: { autoApprove: false },
    });
    assert.equal(memberToggle.status, 403, memberToggle.text);

    const invalidToggle = await api('PATCH', '/admin/approval-settings/programs', {
      token: adminToken, body: { autoApprove: 'no' },
    });
    assert.equal(invalidToggle.status, 400, invalidToggle.text);

    const unknownToggle = await api('PATCH', '/admin/approval-settings/not-a-module', {
      token: adminToken, body: { autoApprove: false },
    });
    assert.equal(unknownToggle.status, 404, unknownToggle.text);

    const adminSettings = await api('GET', '/admin/approval-settings', { token: adminToken });
    assert.equal(adminSettings.json.canToggle, true);

    // Programs: OFF -> pending (hidden), individual approve, bulk approve, ON -> published.
    const programsOff = await api('PATCH', '/admin/approval-settings/programs', {
      token: adminToken, body: { autoApprove: false },
    });
    assert.equal(programsOff.status, 200, programsOff.text);
    assert.equal(programsOff.json.setting.autoApprove, false);

    const pendingProgram = await api('POST', '/admin/programs', {
      token: adminToken,
      body: { title: `QA Approval Program A ${suffix}`, summary: 'Pending program', status: 'published' },
    });
    assert.equal(pendingProgram.status, 201, pendingProgram.text);
    assert.equal(pendingProgram.json.approvalPending, true);
    assert.equal(pendingProgram.json.item.status, 'pending');
    const programA = pendingProgram.json.item._id;
    createdPrograms.push(programA);

    let publicPrograms = await api('GET', '/programs');
    assert.equal(publicPrograms.json.items.some((item) => item._id === programA), false);
    const pendingPrograms = await api('GET', '/admin/approvals/pending?module=programs', { token: adminToken });
    assert.equal(pendingPrograms.status, 200, pendingPrograms.text);
    assert.equal(pendingPrograms.json.modules[0].items.some((item) => item._id === programA), true);

    // Editors can approve individual items.
    const approveProgram = await api('POST', `/admin/approvals/programs/${programA}/approve`, { token: editorToken, body: {} });
    assert.equal(approveProgram.status, 200, approveProgram.text);
    assert.equal(approveProgram.json.approved, true);
    publicPrograms = await api('GET', '/programs');
    assert.equal(publicPrograms.json.items.some((item) => item._id === programA), true);

    const pendingProgramB = await api('POST', '/admin/programs', {
      token: adminToken, body: { title: `QA Approval Program B ${suffix}`, status: 'published' },
    });
    assert.equal(pendingProgramB.json.item.status, 'pending');
    const programB = pendingProgramB.json.item._id;
    createdPrograms.push(programB);
    const bulkPrograms = await api('POST', '/admin/approvals/approve-all', {
      token: editorToken, body: { module: 'programs' },
    });
    assert.equal(bulkPrograms.status, 200, bulkPrograms.text);
    assert.equal(bulkPrograms.json.approved.programs, 1);
    publicPrograms = await api('GET', '/programs');
    assert.equal(publicPrograms.json.items.some((item) => item._id === programB), true);

    await api('PATCH', '/admin/approval-settings/programs', { token: adminToken, body: { autoApprove: true } });
    const autoProgram = await api('POST', '/admin/programs', {
      token: adminToken, body: { title: `QA Approval Program C ${suffix}`, status: 'published' },
    });
    assert.equal(autoProgram.json.item.status, 'published');
    assert.equal(autoProgram.json.approvalPending, false);
    createdPrograms.push(autoProgram.json.item._id);

    // Articles: OFF -> pending_approval, bulk approve publishes, ON -> published.
    await api('PATCH', '/admin/approval-settings/articles', { token: adminToken, body: { autoApprove: false } });
    const articleBody = {
      title: `QA Approval Article A ${suffix}`,
      slug: `qa-approval-article-a-${suffix}`,
      category: 'Science',
      abstract: 'This is a QA approval workflow abstract with enough characters.',
      authors: [{ name: 'QA Author' }],
      status: 'published',
    };
    const pendingArticle = await api('POST', '/admin/articles', { token: adminToken, body: articleBody });
    assert.equal(pendingArticle.status, 201, pendingArticle.text);
    assert.equal(pendingArticle.json.approvalPending, true);
    assert.equal(pendingArticle.json.article.status, 'pending_approval');
    createdArticles.push(pendingArticle.json.article._id);
    assert.equal((await api('GET', `/articles/${articleBody.slug}`)).status, 404);
    const hiddenList = await api('GET', `/articles?q=${encodeURIComponent(articleBody.title)}`);
    assert.equal(hiddenList.json.items.some((item) => item.slug === articleBody.slug), false);

    const bulkArticles = await api('POST', '/admin/approvals/approve-all', {
      token: adminToken, body: { module: 'articles' },
    });
    assert.equal(bulkArticles.status, 200, bulkArticles.text);
    assert.ok(bulkArticles.json.approved.articles >= 1);
    const publishedArticle = await api('GET', `/articles/${articleBody.slug}`);
    assert.equal(publishedArticle.status, 200, publishedArticle.text);

    await api('PATCH', '/admin/approval-settings/articles', { token: adminToken, body: { autoApprove: true } });
    const autoArticleBody = { ...articleBody, title: `QA Approval Article B ${suffix}`, slug: `qa-approval-article-b-${suffix}` };
    const autoArticle = await api('POST', '/admin/articles', { token: adminToken, body: autoArticleBody });
    assert.equal(autoArticle.json.article.status, 'published');
    createdArticles.push(autoArticle.json.article._id);

    // Approval-column resource: ticker headlines.
    await api('PATCH', '/admin/approval-settings/ticker_headlines', { token: adminToken, body: { autoApprove: false } });
    const tickerText = `QA Approval Ticker ${suffix}`;
    const pendingTicker = await api('POST', '/admin/ticker-headlines', {
      token: adminToken, body: { text: tickerText, active: true },
    });
    assert.equal(pendingTicker.status, 201, pendingTicker.text);
    assert.equal(pendingTicker.json.approvalPending, true);
    assert.equal(pendingTicker.json.item.approvalStatus, 'pending');
    createdTicker.push(pendingTicker.json.item._id);
    const headlinesHidden = await api('GET', '/headlines');
    assert.equal(headlinesHidden.json.items.some((item) => item.text === tickerText), false);
    const approveTicker = await api('POST', `/admin/approvals/ticker_headlines/${pendingTicker.json.item._id}/approve`, { token: adminToken, body: {} });
    assert.equal(approveTicker.status, 200, approveTicker.text);
    const headlinesVisible = await api('GET', '/headlines');
    assert.equal(headlinesVisible.json.items.some((item) => item.text === tickerText), true);

    // Community posts: member submission waits for approval when OFF.
    await api('PATCH', '/admin/approval-settings/community_posts', { token: adminToken, body: { autoApprove: false } });
    const postTitle = `QA Approval Post ${suffix}`;
    const pendingPost = await api('POST', '/community/posts', {
      token: memberToken,
      body: { title: postTitle, body: `A QA approval workflow community post body ${suffix}.`, topic: 'General Science' },
    });
    assert.equal(pendingPost.status, 201, pendingPost.text);
    assert.equal(pendingPost.json.approvalPending, true);
    assert.equal(pendingPost.json.post.moderationStatus, 'pending');
    const postId = pendingPost.json.post._id;
    createdPosts.push(postId);
    const hiddenPosts = await api('GET', '/community/posts');
    assert.equal(hiddenPosts.json.items.some((item) => item._id === postId), false);
    const approvePost = await api('POST', `/admin/approvals/community_posts/${postId}/approve`, { token: editorToken, body: {} });
    assert.equal(approvePost.status, 200, approvePost.text);
    const visiblePosts = await api('GET', '/community/posts');
    assert.equal(visiblePosts.json.items.some((item) => item._id === postId), true);
    await api('POST', `/admin/approvals/community_posts/${postId}/reject`, { token: adminToken, body: { note: 'QA takedown' } });
    const hiddenAgain = await api('GET', '/community/posts');
    assert.equal(hiddenAgain.json.items.some((item) => item._id === postId), false);

    // Users: manual approval blocks login until approved; reject blocks login.
    await api('PATCH', '/admin/approval-settings/users', { token: adminToken, body: { autoApprove: false } });
    const userEmail = `qa.approval.pending.${suffix}@tnsf.test`;
    const registered = await api('POST', '/auth/register', {
      body: { name: 'QA Pending User', email: userEmail, password, role: 'student' },
    });
    assert.equal(registered.status, 201, registered.text);
    assert.equal(registered.json.approvalRequired, true);
    assert.equal(registered.json.token, undefined);
    assert.equal(registered.json.user.approvalStatus, 'pending');
    const pendingUserId = registered.json.user.id;
    createdUsers.push(pendingUserId);
    const loginPending = await api('POST', '/auth/login', { body: { email: userEmail, password } });
    assert.equal(loginPending.status, 403, loginPending.text);
    assert.match(loginPending.json.error, /awaiting administrator approval/i);
    const pendingUsers = await api('GET', '/admin/approvals/pending?module=users', { token: adminToken });
    assert.equal(pendingUsers.json.modules[0].items.some((item) => item._id === pendingUserId), true);
    const approveUser = await api('POST', `/admin/approvals/users/${pendingUserId}/approve`, { token: adminToken, body: {} });
    assert.equal(approveUser.status, 200, approveUser.text);
    const loginApproved = await api('POST', '/auth/login', { body: { email: userEmail, password } });
    assert.equal(loginApproved.status, 200, loginApproved.text);
    assert.equal(loginApproved.json.user.approvalStatus, 'approved');

    const rejectedEmail = `qa.approval.rejected.${suffix}@tnsf.test`;
    const rejectedReg = await api('POST', '/auth/register', {
      body: { name: 'QA Rejected User', email: rejectedEmail, password, role: 'student' },
    });
    assert.equal(rejectedReg.status, 201, rejectedReg.text);
    const rejectedId = rejectedReg.json.user.id;
    createdUsers.push(rejectedId);
    const rejectUser = await api('POST', `/admin/approvals/users/${rejectedId}/reject`, { token: adminToken, body: { note: 'QA reject' } });
    assert.equal(rejectUser.status, 200, rejectUser.text);
    const loginRejected = await api('POST', '/auth/login', { body: { email: rejectedEmail, password } });
    assert.equal(loginRejected.status, 403, loginRejected.text);
    assert.match(loginRejected.json.error, /not approved/i);

    // Invalid ids/modules.
    const badModule = await api('POST', `/admin/approvals/not-a-module/${programA}/approve`, { token: adminToken, body: {} });
    assert.equal(badModule.status, 404, badModule.text);
    const badId = await api('POST', '/admin/approvals/programs/not-a-uuid/approve', { token: adminToken, body: {} });
    assert.equal(badId.status, 400, badId.text);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    for (const moduleKey of touchedModules) {
      const original = originalSettings.get(moduleKey);
      if (original === null || original === undefined) continue;
      await query('UPDATE approval_settings SET auto_approve = $2 WHERE module = $1', [moduleKey, original]);
    }
    for (const id of createdPrograms) await query('DELETE FROM programs WHERE id = $1', [id]);
    for (const id of createdArticles) await query('DELETE FROM articles WHERE id = $1', [id]);
    for (const id of createdTicker) await query('DELETE FROM ticker_headlines WHERE id = $1', [id]);
    for (const id of createdPosts) await query('DELETE FROM community_posts WHERE id = $1', [id]);
    for (const id of createdUsers) await query('DELETE FROM users WHERE id = $1', [id]);
    await closeDatabase();
  }
});
