// Local write-path smoke test for the TNSF Worker API.
// MUST be run against a disposable local database + local R2 simulation (wrangler dev with .wrangler-test.jsonc),
// never against Neon production.
// Usage: node scripts/smoke-write.mjs [baseUrl]
import crypto from 'node:crypto';

const base = (process.argv[2] || 'http://127.0.0.1:8789').replace(/\/$/, '');
if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) {
  console.error('Refusing to run write tests against a non-local URL:', base);
  process.exit(2);
}
const adminEmail = process.env.TNSF_ADMIN_EMAIL || '';
const adminPassword = process.env.TNSF_ADMIN_PASSWORD || '';
if (!adminEmail || !adminPassword) { console.error('Set TNSF_ADMIN_EMAIL and TNSF_ADMIN_PASSWORD'); process.exit(2); }

const ts = Date.now();
let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(`PASS ${name}`); }
  else { fail++; console.log(`FAIL ${name} ${String(detail).slice(0, 300)}`); }
}
async function req(method, path, { token, body, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.authorization = `Bearer ${token}`;
  let payload = body;
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  if (body !== undefined && !isForm && typeof body !== 'string') {
    h['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${base}${path}`, { method, headers: h, body: payload });
  const buf = Buffer.from(await res.arrayBuffer());
  const text = buf.toString('utf8');
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, json, text, buf, headers: res.headers };
}
const iso = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// --- health ---
const health = await req('GET', '/api/health');
check('health (local db)', health.status === 200 && health.json?.dbConnected === true, health.text);

// --- admin login ---
const adminLogin = await req('POST', '/api/auth/login', { body: { email: adminEmail, password: adminPassword } });
check('admin login', adminLogin.status === 200 && adminLogin.json?.user?.role === 'super_admin', adminLogin.text);
const admin = adminLogin.json?.token;
if (!admin) process.exit(1);

// --- registration / auth flows ---
const userEmail = `qa.worker.${ts}@tnsf.test`;
const userPassword = 'QaWorker#2026x';
const register = await req('POST', '/api/auth/register', {
  body: { name: 'Worker QA', email: userEmail, password: userPassword, role: 'student', institution: 'QA Institute', district: 'Coimbatore' },
  headers: { 'x-forwarded-for': '198.51.100.11' },
});
check('register 201 student + token', register.status === 201 && UUID_RE.test(register.json?.user?.id || '') && register.json?.user?.role === 'student', register.text);
check('register hides verificationTokenPreview in production', register.json && !('verificationTokenPreview' in register.json), register.text);
const user = register.json?.token;

const dup = await req('POST', '/api/auth/register', {
  body: { name: 'Worker QA Dup', email: userEmail, password: userPassword },
  headers: { 'x-forwarded-for': '198.51.100.12' },
});
check('duplicate register 409', dup.status === 409 && dup.json?.error === 'An account with this email already exists', dup.text);

const badVerify = await req('POST', '/api/auth/verify-email', { body: { token: 'bogus-token' } });
check('verify-email bogus 400', badVerify.status === 400, badVerify.text);

const userLogin = await req('POST', '/api/auth/login', { body: { email: userEmail, password: userPassword }, headers: { 'x-forwarded-for': '198.51.100.13' } });
check('user login', userLogin.status === 200 && Boolean(userLogin.json?.token), userLogin.text);
const wrongLogin = await req('POST', '/api/auth/login', { body: { email: userEmail, password: 'WrongPassword!' }, headers: { 'x-forwarded-for': '198.51.100.14' } });
check('wrong password 401', wrongLogin.status === 401 && wrongLogin.json?.error === 'Invalid email or password', wrongLogin.text);

let me = await req('GET', '/api/auth/me', { token: user });
check('me fresh user', me.status === 200 && Array.isArray(me.json?.user?.researchAreas) && me.json.user.email === userEmail, me.text);

const patchMe = await req('PATCH', '/api/auth/me', {
  token: user,
  body: { name: 'Worker QA Two', institution: 'QA Institute', researchAreas: ['Physics', 'AI & Society'] },
});
check('PATCH me with researchAreas transaction', patchMe.status === 200 && JSON.stringify(patchMe.json?.user?.researchAreas) === JSON.stringify(['Physics', 'AI & Society']) && patchMe.json?.user?.name === 'Worker QA Two', patchMe.text);
me = await req('GET', '/api/auth/me', { token: user });
check('me persists researchAreas', me.status === 200 && JSON.stringify(me.json?.user?.researchAreas) === JSON.stringify(['Physics', 'AI & Society']), me.text);
const patchBad = await req('PATCH', '/api/auth/me', { token: user, body: { name: 'x' } });
check('PATCH me invalid 400', patchBad.status === 400 && patchBad.json?.error === 'Invalid profile update', patchBad.text);

const forgot = await req('POST', '/api/auth/forgot-password', { body: { email: userEmail }, headers: { 'x-forwarded-for': '198.51.100.15' } });
check('forgot-password generic 200, no preview', forgot.status === 200 && !('resetTokenPreview' in (forgot.json || {})) && /If an account exists/.test(forgot.json?.message || ''), forgot.text);
const resetBad = await req('POST', '/api/auth/reset-password', { body: { token: 'bogus-reset-token', newPassword: 'NewPassword#2026' } });
check('reset-password bogus 400', resetBad.status === 400, resetBad.text);

const forbiddenOverview = await req('GET', '/api/admin/overview', { token: user });
check('student blocked from admin 403', forbiddenOverview.status === 403 && forbiddenOverview.json?.error === 'Insufficient permissions for this action', forbiddenOverview.text);
const forbiddenArticle = await req('POST', '/api/admin/articles', { token: user, body: {} });
check('student blocked from admin articles 403', forbiddenArticle.status === 403, forbiddenArticle.text);

// --- journal submission validations + limiter ---
const journalShort = await req('POST', '/api/articles', { token: user, body: { title: 'QA Journal Title', abstract: 'short', manuscriptUrl: 'https://example.com/manuscript.txt' } });
check('journal validation 400', journalShort.status === 400 && /Enter a title/.test(journalShort.json?.error || ''), journalShort.text);
const journalOtherHost = await req('POST', '/api/articles', { token: user, body: { title: 'QA Journal Title', abstract: 'This is a sufficiently long QA abstract.', manuscriptUrl: 'https://example.com/manuscript.txt' } });
check('journal non-Google link 400', journalOtherHost.status === 400 && /Only Google Drive or Google Docs links/.test(journalOtherHost.json?.error || ''), journalOtherHost.text);
const journalSheet = await req('POST', '/api/articles', { token: user, body: { title: 'QA Journal Title', abstract: 'This is a sufficiently long QA abstract.', manuscriptUrl: 'https://docs.google.com/spreadsheets/d/AAAAAAAAAAAAAAAAAAAA/edit' } });
check('journal spreadsheet link 400', journalSheet.status === 400 && /Spreadsheets, slides and forms/.test(journalSheet.json?.error || ''), journalSheet.text);

// --- admin articles (transactions) ---
const slug = `worker-qa-article-${ts}`;
const articleBody = {
  title: `Worker QA Article ${ts}`, slug, category: 'Science',
  abstract: 'This is a worker QA abstract that is long enough for validation.',
  authors: [{ name: 'QA Author', affiliation: 'QA Lab', email: 'qa@example.com' }, { name: 'Second Author' }],
  keywords: ['qa', 'workers'], issue: null, publishedAt: null, pdfUrl: '', doi: '10.0000/qa', license: 'CC-BY',
  references: ['Ref one', 'Ref two'], fullText: 'Full text body content.', status: 'draft',
};
const createArt = await req('POST', '/api/admin/articles', { token: admin, body: articleBody });
check('admin create article 201', createArt.status === 201 && UUID_RE.test(createArt.json?.article?._id || '') && createArt.json?.article?.status === 'draft', createArt.text);
const artId = createArt.json?.article?._id;
const artList = await req('GET', '/api/admin/articles', { token: admin });
check('admin article list has new article', artList.status === 200 && artList.json?.items?.some(a => a._id === artId), artList.text.slice(0, 200));
const patchArt = await req('PATCH', `/api/admin/articles/${artId}`, {
  token: admin,
  body: { status: 'published', title: 'Worker QA Article Updated', authors: [{ name: 'New Author' }], keywords: ['updated'], references: ['Only ref'] },
});
check('PATCH article transaction updates children', patchArt.status === 200 && patchArt.json?.article?.status === 'published' && patchArt.json?.article?.title === 'Worker QA Article Updated', patchArt.text);
const pubArt = await req('GET', `/api/articles/${slug}`);
check('public article by slug after publish', pubArt.status === 200 && pubArt.json?.article?.status === 'published' && pubArt.json?.article?.authors?.[0]?.name === 'New Author' && JSON.stringify(pubArt.json?.article?.keywords) === JSON.stringify(['updated']) && JSON.stringify(pubArt.json?.article?.references) === JSON.stringify(['Only ref']), pubArt.text);
const approveArt = await req('PATCH', `/api/admin/articles/${artId}/approve`, { token: admin, body: { note: 'QA approve' } });
check('approve article', approveArt.status === 200 && approveArt.json?.article?.status === 'published' && approveArt.json?.article?.publishedAt, approveArt.text);
const articleSearch = await req('GET', `/api/articles?limit=12&q=${encodeURIComponent('Worker QA Article Updated')}`);
check('public article list/search returns published article with ordered keywords', articleSearch.status === 200 && articleSearch.json?.items?.some(a => a._id === artId && JSON.stringify(a.keywords) === JSON.stringify(['updated'])), articleSearch.text.slice(0, 300));
const rejectArt = await req('PATCH', `/api/admin/articles/${artId}/reject`, { token: admin, body: { note: 'QA reject' } });
check('reject article', rejectArt.status === 200 && rejectArt.json?.article?.status === 'rejected' && rejectArt.json?.article?.reviewNote === 'QA reject', rejectArt.text);
const rejectedPublic = await req('GET', `/api/articles/${slug}`);
check('rejected article hidden publicly', rejectedPublic.status === 404, rejectedPublic.text);
const dupArt = await req('POST', '/api/admin/articles', { token: admin, body: articleBody });
check('duplicate slug article 409', dupArt.status === 409 && dupArt.json?.error === 'Slug already exists', dupArt.text);
const delArt = await req('DELETE', `/api/admin/articles/${artId}`, { token: admin });
check('delete article 204', delArt.status === 204, `${delArt.status} ${delArt.text}`);

// --- admin users ---
const staffEmail = `qa.staff.${ts}@tnsf.test`;
const staffCreate = await req('POST', '/api/admin/users', { token: admin, body: { name: 'QA Staff', email: staffEmail, password: 'QaStaffPass#2026', role: 'editor' } });
check('super admin create editor', staffCreate.status === 201 && UUID_RE.test(staffCreate.json?.user?.id || '') && staffCreate.json?.user?.role === 'editor', staffCreate.text);
const staffId = staffCreate.json?.user?.id;
const staffDup = await req('POST', '/api/admin/users', { token: admin, body: { name: 'QA Staff Dup', email: staffEmail, password: 'QaStaffPass#2026', role: 'editor' } });
check('duplicate admin user 409', staffDup.status === 409, staffDup.text);
const staffPatch = await req('PATCH', `/api/admin/users/${staffId}`, { token: admin, body: { role: 'admin', profileVerified: true } });
check('patch user role/profileVerified', staffPatch.status === 200 && staffPatch.json?.user?.role === 'admin' && staffPatch.json?.user?.profileVerified === true, staffPatch.text);
const staffLogin = await req('POST', '/api/auth/login', { body: { email: staffEmail, password: 'QaStaffPass#2026' }, headers: { 'x-forwarded-for': '198.51.100.16' } });
check('created staff can login', staffLogin.status === 200, staffLogin.text);
const staffEscalate = await req('PATCH', `/api/admin/users/${staffId}`, { token: staffLogin.json?.token, body: { role: 'super_admin' } });
check('non-super admin cannot assign super_admin 403', staffEscalate.status === 403, staffEscalate.text);

// --- helper for multipart ---
function formOf(fields = {}, files = []) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
  for (const [field, bytes, filename, type] of files) fd.append(field, new Blob([bytes], { type }), filename);
  return fd;
}

// --- programs: JSON CRUD + moderation + multipart uploads + R2 serving ---
const progCreate = await req('POST', '/api/admin/programs', { token: admin, body: { title: 'QA Science Program', category: 'Science Program', summary: 'Worker QA summary', description: 'QA description', location: 'Coimbatore', status: 'published' } });
check('create program 201', progCreate.status === 201 && UUID_RE.test(progCreate.json?.item?._id || '') && progCreate.json?.item?.status === 'published', progCreate.text);
const progId = progCreate.json?.item?._id;
const progPatch = await req('PATCH', `/api/admin/programs/${progId}`, { token: admin, body: { summary: 'Updated QA summary' } });
check('patch program', progPatch.status === 200 && progPatch.json?.item?.summary === 'Updated QA summary', progPatch.text);
const progBadId = await req('PATCH', '/api/admin/programs/not-a-uuid', { token: admin, body: { summary: 'x' } });
check('patch program invalid id 400', progBadId.status === 400 && progBadId.json?.error === 'Invalid programs id', progBadId.text);
const progEmpty = await req('PATCH', `/api/admin/programs/${progId}`, { token: admin, body: {} });
check('patch program empty 400', progEmpty.status === 400 && progEmpty.json?.error === 'No changes supplied', progEmpty.text);
const progMod = await req('POST', '/api/admin/programs', { token: admin, body: { title: 'QA shit program', status: 'published' } });
check('profanity moderation strips word + reports count', progMod.status === 201 && progMod.json?.moderation?.removed === 1 && progMod.json?.item?.title === 'QA program', progMod.text);
if (progMod.json?.item?._id) await req('DELETE', `/api/admin/programs/${progMod.json.item._id}`, { token: admin });
const progDel = await req('DELETE', `/api/admin/programs/${progId}`, { token: admin });
check('delete program 204', progDel.status === 204, `${progDel.status} ${progDel.text}`);
const progDel2 = await req('DELETE', `/api/admin/programs/${progId}`, { token: admin });
check('delete program again 404', progDel2.status === 404, progDel2.text);

const pngBytes = crypto.randomBytes(256);
const upCreate = await req('POST', '/api/admin/programs', {
  token: admin,
  body: formOf({ title: 'QA Upload Program', category: 'Science Program', summary: 'With image', status: 'published' }, [['coverImage', pngBytes, 'cover.png', 'image/png']]),
});
const coverUrl = upCreate.json?.item?.coverImageUrl || '';
check('multipart create program uploads coverImage', upCreate.status === 201 && /^\/uploads\/[0-9a-f-]{36}\.png$/.test(coverUrl), upCreate.text);
let getCover = await req('GET', coverUrl);
check('GET /uploads serves R2 image', getCover.status === 200 && getCover.buf.equals(pngBytes) && getCover.headers.get('content-type') === 'image/png' && /immutable/.test(getCover.headers.get('cache-control') || '') && getCover.headers.get('cross-origin-resource-policy') === 'cross-origin', `${getCover.status} ${getCover.headers.get('content-type')} len=${getCover.buf.length}`);
const uploadProgId = upCreate.json?.item?._id;

const pdfBytes = crypto.randomBytes(512);
const upPatch = await req('PATCH', `/api/admin/programs/${uploadProgId}`, {
  token: admin,
  body: formOf({ summary: 'Patched with attachment' }, [['attachment', pdfBytes, 'doc.pdf', 'application/pdf']]),
});
const attachUrl = upPatch.json?.item?.attachmentUrl || '';
check('multipart patch program uploads attachment', upPatch.status === 200 && /^\/uploads\/[0-9a-f-]{36}\.pdf$/.test(attachUrl) && upPatch.json?.item?.coverImageUrl === coverUrl, upPatch.text);
const getPdf = await req('GET', attachUrl);
check('GET /uploads serves R2 pdf', getPdf.status === 200 && getPdf.buf.equals(pdfBytes) && getPdf.headers.get('content-type') === 'application/pdf', `${getPdf.status} ${getPdf.headers.get('content-type')}`);

const png2 = crypto.randomBytes(128);
const upReplace = await req('PATCH', `/api/admin/programs/${uploadProgId}`, {
  token: admin,
  body: formOf({}, [['coverImage', png2, 'new.png', 'image/png']]),
});
check('multipart patch with only a replacement image', upReplace.status === 200 && /^\/uploads\/[0-9a-f-]{36}\.png$/.test(upReplace.json?.item?.coverImageUrl || '') && upReplace.json?.item?.coverImageUrl !== coverUrl, upReplace.text);

const badType = await req('POST', '/api/admin/programs', {
  token: admin,
  body: formOf({ title: 'QA Bad Type Program' }, [['coverImage', Buffer.from('x'), 'bad.exe', 'application/x-msdownload']]),
});
check('unsupported upload type 400', badType.status === 400 && badType.json?.error === 'Unsupported file type', badType.text);
const unexpectedField = await req('POST', '/api/admin/programs', {
  token: admin,
  body: formOf({ title: 'QA Unexpected Field' }, [['otherFile', png2, 'x.png', 'image/png']]),
});
check('unexpected upload field 400', unexpectedField.status === 400, unexpectedField.text);
const oversize = await req('POST', '/api/admin/programs', {
  token: admin,
  body: formOf({ title: 'QA Oversize Upload' }, [['coverImage', new Uint8Array(15 * 1024 * 1024 + 16), 'big.png', 'image/png']]),
});
check('oversized content upload 413', oversize.status === 413 && /exceeds the allowed size limit/.test(oversize.json?.error || ''), `${oversize.status} ${oversize.text}`);
await req('DELETE', `/api/admin/programs/${uploadProgId}`, { token: admin });

// --- press release ---
const pressSlug = `qa-press-${ts}`;
const pressCreate = await req('POST', '/api/admin/press-releases', { token: admin, body: { title: 'QA Press Release', slug: pressSlug, body: 'This is the QA press release body text.', summary: 'QA press', category: 'Science Forum Activity', location: 'Coimbatore', status: 'published' } });
check('create press release 201', pressCreate.status === 201 && pressCreate.json?.item?.slug === pressSlug, pressCreate.text);
const pressGet = await req('GET', `/api/press-releases/${pressSlug}`);
check('public press release by slug', pressGet.status === 200 && pressGet.json?.item?.title === 'QA Press Release', pressGet.text);
const pressDup = await req('POST', '/api/admin/press-releases', { token: admin, body: { title: 'QA Press Release', slug: pressSlug, body: 'This is the QA press release body text.' } });
check('duplicate press slug 409', pressDup.status === 409, pressDup.text);
if (pressCreate.json?.item?._id) await req('DELETE', `/api/admin/press-releases/${pressCreate.json.item._id}`, { token: admin });

// --- ticker headlines ---
const ticker = await req('POST', '/api/admin/ticker-headlines', { token: admin, body: { text: 'QA ticker headline', category: 'Headline', active: false, sortOrder: 5 } });
check('create inactive ticker headline', ticker.status === 201 && ticker.json?.item?.active === false, ticker.text);
const headlineOff = await req('GET', '/api/headlines');
check('inactive ticker not in public headlines', !headlineOff.json?.items?.some(i => i.text === 'QA ticker headline'), '');
const tickerId = ticker.json?.item?._id;
const tickerOn = await req('PATCH', `/api/admin/ticker-headlines/${tickerId}`, { token: admin, body: { active: true } });
check('activate ticker headline', tickerOn.status === 200 && tickerOn.json?.item?.active === true, tickerOn.text);
const headlineOn = await req('GET', '/api/headlines');
check('active ticker in public headlines', headlineOn.json?.items?.some(i => i.text === 'QA ticker headline' && i.custom === true), '');
if (tickerId) await req('DELETE', `/api/admin/ticker-headlines/${tickerId}`, { token: admin });

// --- community posts ---
const postCreate = await req('POST', '/api/community/posts', { token: user, body: { title: 'QA Community Post', body: 'This is a QA community post body for testing.', topic: 'General Science' } });
check('create community post', postCreate.status === 201 && UUID_RE.test(postCreate.json?.post?._id || '') && postCreate.json?.post?.authorVerified === false && postCreate.json?.post?.likesCount === 0, postCreate.text);
const postId = postCreate.json?.post?._id;
const unitPost = await req('POST', '/api/community/posts', { token: user, body: { title: 'QA Unit Symbols', body: 'The vessel holds 2 L of water and the lamp draws 60 W of power.', topic: 'General Science' } });
check('community post accepts L and W unit symbols', unitPost.status === 201 && unitPost.json?.post?.body?.includes('2 L of water'), unitPost.text);
const like1 = await req('POST', `/api/community/posts/${postId}/like`, { token: user, body: {}, headers: { 'x-forwarded-for': '198.51.100.21', 'user-agent': 'qa-agent-1' } });
const like2 = await req('POST', `/api/community/posts/${postId}/like`, { token: user, body: {}, headers: { 'x-forwarded-for': '198.51.100.21', 'user-agent': 'qa-agent-1' } });
const like3 = await req('POST', `/api/community/posts/${postId}/like`, { token: user, body: {}, headers: { 'x-forwarded-for': '198.51.100.21', 'user-agent': 'qa-agent-1' } });
check('post like toggles 1 -> 0 -> 1', like1.json?.likesCount === 1 && like2.json?.likesCount === 0 && like3.json?.likesCount === 1, `${JSON.stringify(like1.json)} ${JSON.stringify(like2.json)} ${JSON.stringify(like3.json)}`);
const postShare = await req('POST', `/api/community/posts/${postId}/share`, { token: user, body: {} });
check('post share', postShare.status === 200 && postShare.json?.sharesCount === 1, postShare.text);
const postComment = await req('POST', `/api/community/posts/${postId}/comments`, { token: user, body: { body: 'QA comment text' } });
check('post comment', postComment.status === 201 && postComment.json?.comment?.authorName === 'Worker QA Two' && postComment.json?.comment?.authorRole === 'student', postComment.text);
const postReport = await req('POST', `/api/community/posts/${postId}/report`, { token: user, body: { reason: 'QA report reason' } });
check('post report', postReport.status === 201 && postReport.json?.reported === true, postReport.text);
const postVisible = await req('GET', '/api/community/posts');
check('public posts include new post with comment', postVisible.json?.items?.some(p => p._id === postId && p.comments?.length === 1), '');
const postModerate = await req('PATCH', `/api/admin/community/posts/${postId}/moderate`, { token: admin, body: { moderationStatus: 'rejected' } });
check('moderate community post rejected', postModerate.status === 200 && postModerate.json?.post?.moderationStatus === 'rejected', postModerate.text);
const postVisible2 = await req('GET', '/api/community/posts');
check('rejected post hidden publicly', !postVisible2.json?.items?.some(p => p._id === postId), '');
const postModerateBad = await req('PATCH', `/api/admin/community/posts/${postId}/moderate`, { token: admin, body: { moderationStatus: 'bogus' } });
check('moderate invalid status 400', postModerateBad.status === 400, postModerateBad.text);

// --- videos + contests ---
const mp4Bytes = crypto.randomBytes(1024);
const vidMultipart = await req('POST', '/api/videos', {
  token: user,
  body: formOf({ title: 'QA Video Clip', description: 'A QA test video description', category: 'Physics' }, [['videoFile', mp4Bytes, 'clip.mp4', 'video/mp4']]),
});
check('video multipart upload rejected 400', vidMultipart.status === 400 && /Only YouTube links are accepted/.test(vidMultipart.json?.error || ''), vidMultipart.text);
const vidShortLink = await req('POST', '/api/videos', {
  token: user,
  body: { title: 'QA YouTube Short Link', description: 'A QA test YouTube short link video', videoUrl: 'https://youtu.be/dQw4w9WgXcQ?t=5', category: 'Physics' },
});
check('youtube short link video 201 canonical', vidShortLink.status === 201 && vidShortLink.json?.video?.storageMode === 'external_url' && vidShortLink.json?.video?.videoUrl === 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', vidShortLink.text);
const approvedVideoId = vidShortLink.json?.video?._id;
const vidBadUrl = await req('POST', '/api/videos', { token: user, body: { title: 'QA Bad URL', description: 'desc', videoUrl: 'https://example.com/qa-video.mp4' } });
check('non-YouTube video URL 400', vidBadUrl.status === 400 && /valid YouTube video link/.test(vidBadUrl.json?.error || ''), vidBadUrl.text);
const vidBadId = await req('POST', '/api/videos', { token: user, body: { title: 'QA Bad YouTube ID', description: 'desc', videoUrl: 'https://www.youtube.com/watch?v=short' } });
check('invalid YouTube video id 400', vidBadId.status === 400, vidBadId.text);
const vidNoSource = await req('POST', '/api/videos', { token: user, body: { title: 'QA No Source', description: 'desc' } });
check('video without YouTube link 400', vidNoSource.status === 400 && /valid YouTube video link/.test(vidNoSource.json?.error || ''), vidNoSource.text);
const vidExternal = await req('POST', '/api/videos', { token: user, body: { title: 'QA External Video', description: 'External YouTube video description', videoUrl: 'https://www.youtube.com/shorts/aBcDeFgHiJk', category: 'Physics' } });
check('youtube shorts link video 201 canonical', vidExternal.status === 201 && vidExternal.json?.video?.storageMode === 'external_url' && vidExternal.json?.video?.videoUrl === 'https://www.youtube.com/watch?v=aBcDeFgHiJk', vidExternal.text);
const externalVideoId = vidExternal.json?.video?._id;
const vidLike = await req('POST', `/api/videos/${externalVideoId}/like`, { token: user, body: {} });
const vidShare = await req('POST', `/api/videos/${externalVideoId}/share`, { token: user, body: {} });
const vidComment = await req('POST', `/api/videos/${externalVideoId}/comments`, { token: user, body: { body: 'QA video comment' } });
const vidReport = await req('POST', `/api/videos/${externalVideoId}/report`, { token: user, body: { reason: 'QA video report' } });
check('video like/share/comment/report', vidLike.json?.likesCount === 1 && vidShare.json?.sharesCount === 1 && vidComment.status === 201 && vidComment.json?.comment?.body === 'QA video comment' && vidReport.status === 201, `${vidLike.text} ${vidShare.text} ${vidComment.text} ${vidReport.text}`);
const vidModerate = await req('PATCH', `/api/admin/videos/${externalVideoId}/moderate`, { token: admin, body: { moderationStatus: 'pending' } });
check('moderate video pending', vidModerate.status === 200 && vidModerate.json?.video?.moderationStatus === 'pending', vidModerate.text);
const vidsPublic = await req('GET', '/api/videos');
check('pending video hidden publicly, approved video visible', !vidsPublic.json?.items?.some(v => v._id === externalVideoId) && vidsPublic.json?.items?.some(v => v._id === approvedVideoId), '');
await req('PATCH', `/api/admin/videos/${externalVideoId}/moderate`, { token: admin, body: { moderationStatus: 'approved' } });

const contestCreate = await req('POST', '/api/admin/contests', { token: admin, body: { title: 'QA Contest', category: 'Science Experiments', rules: 'These are the QA contest rules.', deadline: iso(86400000), status: 'open' } });
check('create contest 201', contestCreate.status === 201 && UUID_RE.test(contestCreate.json?.contest?._id || ''), contestCreate.text);
const contestId = contestCreate.json?.contest?._id;
const contestBad = await req('POST', '/api/admin/contests', { token: admin, body: { title: 'QA Contest Bad' } });
check('invalid contest 400', contestBad.status === 400, contestBad.text);
const contestDateOnly = await req('POST', '/api/admin/contests', { token: admin, body: { title: 'QA Contest Date Only', category: 'Science Experiments', rules: 'These are QA rules for a date-only deadline.', deadline: '2027-07-10', status: 'open' } });
check('contest accepts date-only deadline as IST end of day', contestDateOnly.status === 201 && contestDateOnly.json?.contest?.deadline === '2027-07-10T18:29:59.999Z', contestDateOnly.text);
const contestInvalidDate = await req('POST', '/api/admin/contests', { token: admin, body: { title: 'QA Contest Invalid Date', category: 'Science Experiments', rules: 'These are QA rules for an invalid deadline.', deadline: '2027-02-30', status: 'open' } });
check('contest rejects invalid calendar date 400', contestInvalidDate.status === 400, contestInvalidDate.text);
const entry = await req('POST', '/api/videos', { token: user, body: { title: 'QA Contest Entry', description: 'Contest video entry description', videoUrl: 'https://www.youtube.com/live/qaLive00001', category: 'Physics', contestId } });
check('contest entry video 201', entry.status === 201 && entry.json?.video?.contestId === contestId, entry.text);
const entryId = entry.json?.video?._id;
const vote1 = await req('POST', `/api/contests/${contestId}/vote`, { token: user, body: { submissionId: entryId }, headers: { 'x-forwarded-for': '198.51.100.31', 'user-agent': 'qa-voter-1' } });
check('contest vote 200', vote1.status === 200 && vote1.json?.voted === true && vote1.json?.votesCount === 1, vote1.text);
const voteDup = await req('POST', `/api/contests/${contestId}/vote`, { token: user, body: { submissionId: entryId }, headers: { 'x-forwarded-for': '198.51.100.31', 'user-agent': 'qa-voter-1' } });
check('duplicate contest vote 429', voteDup.status === 429 && /Duplicate vote/.test(voteDup.json?.error || ''), voteDup.text);
const voteNotEntry = await req('POST', `/api/contests/${contestId}/vote`, { token: user, body: { submissionId: approvedVideoId }, headers: { 'x-forwarded-for': '198.51.100.32', 'user-agent': 'qa-voter-2' } });
check('vote for non-contest video 404', voteNotEntry.status === 404 && /submission not found/.test(voteNotEntry.json?.error || ''), voteNotEntry.text);
const voteBadId = await req('POST', `/api/contests/${contestId}/vote`, { token: user, body: { submissionId: 'bogus' } });
check('vote invalid submissionId 400', voteBadId.status === 400, voteBadId.text);
const contestsGet = await req('GET', '/api/contests');
check('public contests include entry', contestsGet.json?.contests?.some(c => c._id === contestId) && contestsGet.json?.submissions?.some(v => v._id === entryId), '');
const judge = await req('PATCH', `/api/admin/contests/${contestId}/judge`, { token: admin, body: { status: 'completed', winnerSubmissionId: entryId } });
check('judge contest', judge.status === 200 && judge.json?.contest?.winnerSubmissionId === entryId && judge.json?.contest?.status === 'completed', judge.text);
const voteClosed = await req('POST', `/api/contests/${contestId}/vote`, { token: user, body: { submissionId: entryId }, headers: { 'x-forwarded-for': '198.51.100.33', 'user-agent': 'qa-voter-3' } });
check('vote on closed contest 400', voteClosed.status === 400 && /Voting is closed/.test(voteClosed.json?.error || ''), voteClosed.text);

// --- live sessions / notifications ---
const sessionCreate = await req('POST', '/api/admin/live-sessions', { token: admin, body: { title: 'QA Live Webinar', speaker: 'QA Speaker', sessionType: 'Live Webinar', scheduledAt: iso(3600000), description: 'QA session description' } });
check('create live session', sessionCreate.status === 201 && UUID_RE.test(sessionCreate.json?.session?._id || ''), sessionCreate.text);
const sessionId = sessionCreate.json?.session?._id;
const reg = await req('POST', `/api/live-sessions/${sessionId}/register`, { token: user, body: {} });
check('register for live session', reg.status === 200 && reg.json?.registered === true && reg.json?.attendeeCount === 1, reg.text);
const regAgain = await req('POST', `/api/live-sessions/${sessionId}/register`, { token: user, body: {} });
check('duplicate live registration keeps attendee count', regAgain.status === 200 && regAgain.json?.registered === true && regAgain.json?.alreadyRegistered === true && regAgain.json?.attendeeCount === 1, regAgain.text);
const regStaff = await req('POST', `/api/live-sessions/${sessionId}/register`, { token: staffLogin.json?.token, body: {} });
check('second member increments live attendee count', regStaff.status === 200 && regStaff.json?.attendeeCount === 2, regStaff.text);
const sessionLocal = await req('POST', '/api/admin/live-sessions', { token: admin, body: { title: 'QA Live IST Session', speaker: 'QA Speaker', sessionType: 'Live Webinar', scheduledAt: '2027-07-10T15:30', description: 'QA IST session description' } });
check('live session accepts IST local datetime', sessionLocal.status === 201 && sessionLocal.json?.session?.scheduledAt === '2027-07-10T10:00:00.000Z', sessionLocal.text);
const regMissing = await req('POST', `/api/live-sessions/${crypto.randomUUID()}/register`, { token: user, body: {} });
check('register missing session 404', regMissing.status === 404, regMissing.text);

const noticeCreate = await req('POST', '/api/admin/notifications', { token: admin, body: { title: 'QA Notice', message: 'QA notification message body', audienceRole: 'student', category: 'announcement' } });
check('create notification', noticeCreate.status === 201 && noticeCreate.json?.item?.audienceRole === 'student', noticeCreate.text);
const noticesStudent = await req('GET', '/api/notifications?role=student');
const noticesTeacher = await req('GET', '/api/notifications?role=teacher');
check('notifications audience filter', noticesStudent.json?.items?.some(n => n.title === 'QA Notice') && !noticesTeacher.json?.items?.some(n => n.title === 'QA Notice'), '');

// --- journals / opportunities / science feed admin ---
const journalCreate = await req('POST', '/api/admin/journals', { token: admin, body: { name: 'QA Journal of Testing', publisher: 'QA Press', scope: 'Open-Access', discipline: 'Multidisciplinary Science', issn: '1234-5678', accessType: 'Open Access', url: 'https://example.com/journal', description: 'QA journal description' } });
check('create journal entry', journalCreate.status === 201 && journalCreate.json?.item?.name === 'QA Journal of Testing', journalCreate.text);
const oppCreate = await req('POST', '/api/admin/opportunities', { token: admin, body: { title: 'QA Research Fellowship', organization: 'QA Org', type: 'Fellowship', eligibility: 'MSc graduates', deadline: iso(86400000), location: 'India', applyUrl: 'https://example.com/apply', summary: 'QA opportunity summary' } });
check('create opportunity', oppCreate.status === 201 && oppCreate.json?.item?.title === 'QA Research Fellowship', oppCreate.text);
const oppDateOnly = await req('POST', '/api/admin/opportunities', { token: admin, body: { title: 'QA Fellowship Date Only', organization: 'QA Org', type: 'Fellowship', eligibility: 'MSc graduates', deadline: '2027-08-15', location: 'India', applyUrl: 'https://example.com/apply-date', summary: 'QA opportunity date-only summary' } });
check('opportunity accepts date-only deadline as IST end of day', oppDateOnly.status === 201 && oppDateOnly.json?.item?.deadline === '2027-08-15T18:29:59.999Z', oppDateOnly.text);
const opList = await req('GET', '/api/opportunities');
check('admin opportunity visible in public list', opList.json?.items?.some(i => i.title === 'QA Research Fellowship' && i.sourceType === 'admin'), '');
const scienceCreate = await req('POST', '/api/admin/science-feed', { token: admin, body: { title: 'QA Science Update', summary: 'QA science summary text for testing.', category: 'Research', publisher: 'QA Publisher', sourceUrl: 'https://example.com/science', publishedAt: iso(), trending: true } });
check('create science item', scienceCreate.status === 201 && scienceCreate.json?.item?.title === 'QA Science Update', scienceCreate.text);
const scienceList = await req('GET', '/api/science-feed?q=QA%20Science%20Update');
check('science item searchable', scienceList.json?.items?.some(i => i.title === 'QA Science Update'), '');

// --- archive overlap / duplicate-submission checks (per-request ALS DB path) ---
const overlapTag = `z${String(ts).slice(-8)}q`;
const overlapArticleTitle = `Overlap QA Article ${ts}`;
const overlapPhrase = `cobalt lantern harbor nebula ${overlapTag}`;
const overlapArticle = await req('POST', '/api/admin/articles', {
  token: admin,
  body: {
    title: overlapArticleTitle, slug: `overlap-qa-article-${ts}`, category: 'Science',
    abstract: `This published QA abstract contains ${overlapPhrase} for duplicate checking.`,
    authors: [{ name: 'QA Author' }], keywords: ['qa'], fullText: `Body text also mentions ${overlapPhrase} once.`,
    status: 'published',
  },
});
check('overlap fixture article published', overlapArticle.status === 201 && overlapArticle.json?.article?.status === 'published', overlapArticle.text);
const overlapArticleId = overlapArticle.json?.article?._id;

const blockedPost = await req('POST', '/api/community/posts', { token: user, body: { title: 'QA Blocked Post', body: 'This QA post contains shit and must be rejected.' } });
check('blocked word community post 422', blockedPost.status === 422 && /blocked word was found in body/i.test(blockedPost.json?.error || ''), blockedPost.text);

const postOverlapArticle = await req('POST', '/api/community/posts', { token: user, body: { title: 'QA Overlap Post', body: `My community post repeats ${overlapPhrase} and should be blocked.` } });
check('community post overlapping published article 422', postOverlapArticle.status === 422 && (postOverlapArticle.json?.error || '').includes(overlapArticleTitle), postOverlapArticle.text);

const videoOverlapArticle = await req('POST', '/api/videos', { token: user, body: { title: 'QA Overlap Video', description: `Video description repeats ${overlapPhrase} and should be blocked.`, videoUrl: 'https://www.youtube.com/watch?v=qaOverlap01', category: 'Physics' } });
check('video overlapping published article 422', videoOverlapArticle.status === 422 && (videoOverlapArticle.json?.error || '').includes(overlapArticleTitle), videoOverlapArticle.text);

const commentOverlapArticle = await req('POST', `/api/community/posts/${postId}/comments`, { token: user, body: { body: `QA comment repeats ${overlapPhrase} and should be blocked.` } });
check('comment overlapping published article 422', commentOverlapArticle.status === 422 && (commentOverlapArticle.json?.error || '').includes(overlapArticleTitle), commentOverlapArticle.text);

const journalOverlapArticle = await req('POST', '/api/articles', {
  token: user,
  body: { title: 'QA Overlap Manuscript', abstract: 'A manuscript abstract that repeats published wording from the archive.', fullText: `${'research '.repeat(20)}${overlapPhrase} ${'science '.repeat(20)}` },
});
check('journal submission overlapping published article 422 before Quetext', journalOverlapArticle.status === 422 && (journalOverlapArticle.json?.error || '').includes(overlapArticleTitle), journalOverlapArticle.text);

// approved video/community-post sources for comment and short-title overlap rules
const videoPhrase = `quartz meadow lantern orchard ${overlapTag}`;
const sourceVideo = await req('POST', '/api/videos', { token: user, body: { title: `Overlap Source Video ${ts}`, description: `Source video description with ${videoPhrase} included.`, videoUrl: 'https://www.youtube.com/watch?v=qaSourceV01', category: 'Physics' } });
check('overlap fixture video published', sourceVideo.status === 201 && UUID_RE.test(sourceVideo.json?.video?._id || ''), sourceVideo.text);
const sourceVideoId = sourceVideo.json?.video?._id;
const postOverlapVideo = await req('POST', '/api/community/posts', { token: user, body: { title: 'QA Post Overlap Video', body: `My post repeats approved video wording ${videoPhrase} inside.` } });
check('community post overlapping approved video 422', postOverlapVideo.status === 422 && (postOverlapVideo.json?.error || '').includes(`Overlap Source Video ${ts}`), postOverlapVideo.text);
const commentOverlapVideo = await req('POST', `/api/videos/${sourceVideoId}/comments`, { token: user, body: { body: `Comment repeats ${videoPhrase} inside.` } });
check('comment overlapping approved video 422', commentOverlapVideo.status === 422 && (commentOverlapVideo.json?.error || '').includes(`Overlap Source Video ${ts}`), commentOverlapVideo.text);

const postPhrase = `ember thicket meadow lantern ${overlapTag}`;
const sourcePost = await req('POST', '/api/community/posts', { token: user, body: { title: `Overlap Source Post ${ts}`, body: `Source post body with ${postPhrase} included for overlap checks.`, topic: 'General Science' } });
check('overlap fixture post published', sourcePost.status === 201 && UUID_RE.test(sourcePost.json?.post?._id || ''), sourcePost.text);
const sourcePostId = sourcePost.json?.post?._id;
const commentOverlapPost = await req('POST', `/api/community/posts/${sourcePostId}/comments`, { token: user, body: { body: `Comment repeats approved post wording ${postPhrase} inside.` } });
check('comment overlapping approved post 422', commentOverlapPost.status === 422 && (commentOverlapPost.json?.error || '').includes(`Overlap Source Post ${ts}`), commentOverlapPost.text);

const shortTitle = `Zircon${overlapTag} Harbor`;
const shortTitleVideo = await req('POST', '/api/videos', { token: user, body: { title: shortTitle, description: 'A short title QA video description used for overlap testing.', videoUrl: 'https://www.youtube.com/watch?v=qaShortTtl1', category: 'Physics' } });
check('short-title fixture video published', shortTitleVideo.status === 201, shortTitleVideo.text);
const shortTitleVideoId = shortTitleVideo.json?.video?._id;
const shortTitlePost = await req('POST', '/api/community/posts', { token: user, body: { title: shortTitle, body: 'A completely different body trying to reuse a short approved title.' } });
check('short full title reuse (under 5 words) rejected 422', shortTitlePost.status === 422 && (shortTitlePost.json?.error || '').includes(shortTitle), shortTitlePost.text);

// cleanup fixtures (article delete, moderation rejected hides the rest)
const overlapDelete = overlapArticleId ? await req('DELETE', `/api/admin/articles/${overlapArticleId}`, { token: admin }) : { status: 0, text: 'missing id' };
check('cleanup overlap fixture article 204', overlapDelete.status === 204, overlapDelete.text);
for (const vid of [sourceVideoId, shortTitleVideoId]) if (vid) await req('PATCH', `/api/admin/videos/${vid}/moderate`, { token: admin, body: { moderationStatus: 'rejected' } });
if (sourcePostId) await req('PATCH', `/api/admin/community/posts/${sourcePostId}/moderate`, { token: admin, body: { moderationStatus: 'rejected' } });

// --- screening + rate limiters ---
const screenForbidden = await req('POST', '/api/screening/check', { token: user, body: { text: 'short text' } });
check('student blocked from screening 403', screenForbidden.status === 403, screenForbidden.text);
let lastScreen;
for (let i = 0; i < 6; i++) {
  lastScreen = await req('POST', '/api/screening/check', { token: admin, body: { text: 'This is a short QA manuscript for screening.' }, headers: { 'x-forwarded-for': '198.51.100.77' } });
  if (i === 0) check('screening check 200', lastScreen.status === 200 && lastScreen.json && 'eligible' in lastScreen.json, lastScreen.text);
}
check('screening 6th request in a minute 429', lastScreen.status === 429 && /Too many requests/.test(lastScreen.json?.error || ''), `${lastScreen.status} ${lastScreen.text}`);

// journal limiter uses per-user key: fresh user -> 10 allowed through to the Drive/Quetext handlers, 11th -> 429.
// Registered before the auth-limiter loop below, because local dev requests all share one loopback IP bucket.
const rlEmail = `qa.ratelimit.${ts}@tnsf.test`;
const rlReg = await req('POST', '/api/auth/register', { body: { name: 'QA Ratelimit', email: rlEmail, password: userPassword }, headers: { 'x-forwarded-for': '198.51.100.41' } });
const rlToken = rlReg.json?.token;
check('rate-limit test user registered', Boolean(rlToken), rlReg.text);
let lastJournal;
for (let i = 0; i < 11; i++) {
  // A syntactically valid Google Docs link reaches the Drive fetch (fake ID -> 422/404 or 502 offline) unless rate-limited.
  lastJournal = await req('POST', '/api/articles', { token: rlToken, body: { title: 'QA Rate Limited Manuscript', abstract: 'This is a sufficiently long QA abstract.', manuscriptUrl: 'https://docs.google.com/document/d/AAAAAAAAAAAAAAAAAAAA/edit' } });
  if (i === 0) check('journal limiter 1st request passes limiter (not 429)', lastJournal.status !== 429, `${lastJournal.status} ${lastJournal.text}`);
}
check('journal limiter 11th request 429', lastJournal.status === 429 && /Too many journal submissions/.test(lastJournal.json?.error || ''), `${lastJournal.status} ${lastJournal.text}`);

let lastLogin;
for (let i = 0; i < 21; i++) {
  lastLogin = await req('POST', '/api/auth/login', { body: { email: `nobody.${i}@tnsf.test`, password: 'WrongPassword!' }, headers: { 'x-forwarded-for': '198.51.100.88' } });
  if (i === 0) check('auth login attempt 401', lastLogin.status === 401, lastLogin.text);
}
check('auth limiter 21st attempt 429', lastLogin.status === 429 && /Too many authentication attempts/.test(lastLogin.json?.error || ''), `${lastLogin.status} ${lastLogin.text}`);

// --- security headers / method handling ---
const headUpload = await req('HEAD', coverUrl);
check('HEAD /uploads works', headUpload.status === 200 && headUpload.buf.length === 0, `${headUpload.status}`);
const notFoundUpload = await req('GET', '/uploads/not-a-real-file.png');
check('unknown upload 404', notFoundUpload.status === 404, `${notFoundUpload.status}`);
const badUuid = await req('GET', '/uploads/..%2F..%2Fsecret');
check('upload path traversal rejected', badUuid.status === 404, `${badUuid.status}`);
const secHeaders = await req('GET', '/api/health');
check('security headers present', secHeaders.headers.get('x-content-type-options') === 'nosniff' && secHeaders.headers.get('x-frame-options') === 'DENY', '');

console.log(`\nMarker data created in local DB: ts=${ts}, user=${userEmail}, staff=${staffEmail}, slug=${slug}`);
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
