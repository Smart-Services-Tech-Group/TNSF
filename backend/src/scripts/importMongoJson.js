import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, closeDatabase } from '../db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const exportDir = path.resolve(process.argv[2] || path.join(here, '../../mongo-export'));

function idOf(value) {
  if (value == null) return null;
  if (typeof value === 'object' && value.$oid) return String(value.$oid);
  return String(value);
}
function dateOf(value) {
  if (value == null || value === '') return null;
  const raw = typeof value === 'object' && value.$date !== undefined ? value.$date : value;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}
function bool(value, fallback = false) { return value == null ? fallback : Boolean(value); }
function text(value, fallback = '') { return value == null ? fallback : String(value); }
function array(value) { return Array.isArray(value) ? value : []; }

async function readCollection(filename) {
  try {
    const raw = await fs.readFile(path.join(exportDir, filename), 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch (error) {
    if (error.code === 'ENOENT') {
      console.warn(`[mongo-import] Missing ${filename}; skipping this collection.`);
      return [];
    }
    throw error;
  }
}
async function upsert(table, legacyId, values) {
  const entries = Object.entries(values).filter(([, value]) => value !== undefined);
  const columns = ['legacy_mongo_id', ...entries.map(([key]) => key)];
  const params = [legacyId, ...entries.map(([, value]) => value)];
  const placeholders = params.map((_, i) => '$' + (i + 1));
  const updates = entries.map(([key]) => `${key}=EXCLUDED.${key}`).join(',');
  const sql = `INSERT INTO ${table} (${columns.join(',')}) VALUES (${placeholders.join(',')})
    ON CONFLICT (legacy_mongo_id) DO UPDATE SET ${updates || 'legacy_mongo_id=EXCLUDED.legacy_mongo_id'}
    RETURNING id`;
  const result = await pool.query(sql, params);
  return result.rows[0].id;
}
async function lookup(table, legacyId) {
  if (!legacyId) return null;
  const result = await pool.query(`SELECT id FROM ${table} WHERE legacy_mongo_id=$1`, [idOf(legacyId)]);
  return result.rows[0]?.id || null;
}
function legacy(doc) { return idOf(doc._id); }

let imported = 0;
async function importUsers() {
  for (const d of await readCollection('users.json')) {
    const id = await upsert('users', legacy(d), {
      name:text(d.name,'Member'), email:text(d.email).toLowerCase(), password_hash:text(d.passwordHash),
      role:text(d.role,'student'), active:bool(d.active,true), email_verified:bool(d.emailVerified),
      email_verification_token_hash:d.emailVerificationTokenHash ?? null, profile_verified:bool(d.profileVerified),
      institution:text(d.institution), district:text(d.district), bio:text(d.bio), qualifications:text(d.qualifications),
      reset_password_token_hash:d.resetPasswordTokenHash ?? null,
      reset_password_expires_at:dateOf(d.resetPasswordExpiresAt), last_login_at:dateOf(d.lastLoginAt),
      created_at:dateOf(d.createdAt)||new Date(), updated_at:dateOf(d.updatedAt)||new Date()
    });
    await pool.query('DELETE FROM user_research_areas WHERE user_id=$1',[id]);
    for(let i=0;i<array(d.researchAreas).length;i++)
      await pool.query('INSERT INTO user_research_areas(user_id,research_area,position) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[id,text(d.researchAreas[i]),i]);
    imported++;
  }
}
async function importIssues() {
  for(const d of await readCollection('issues.json')){
    await upsert('issues',legacy(d),{
      title:text(d.title,'Untitled issue'),magazine:text(d.magazine,'TNSF E-Journal'),volume:Number(d.volume)||1,
      issue_number:Number(d.issueNumber)||1,year:Number(d.year)||new Date().getFullYear(),
      published_at:dateOf(d.publishedAt),cover_image_url:text(d.coverImageUrl),pdf_url:text(d.pdfUrl),
      description:text(d.description),status:text(d.status,'draft'),
      created_at:dateOf(d.createdAt)||new Date(),updated_at:dateOf(d.updatedAt)||new Date()
    }); imported++;
  }
}
async function importArticles() {
  for(const d of await readCollection('articles.json')){
    const issueId=await lookup('issues',d.issue);
    const createdBy=await lookup('users',d.createdBy);
    const id=await upsert('articles',legacy(d),{
      member_publication:bool(d.memberPublication),submission_key:d.submissionKey??null,
      title:text(d.title,'Untitled article'),slug:text(d.slug,`legacy-${legacy(d)}`),
      category:text(d.category,'Science'),abstract:text(d.abstract),issue_id:issueId,
      published_at:dateOf(d.publishedAt),pdf_url:text(d.pdfUrl),doi:text(d.doi),license:text(d.license),
      full_text:text(d.fullText),status:text(d.status,'draft'),created_by:createdBy,
      created_at:dateOf(d.createdAt)||new Date(),updated_at:dateOf(d.updatedAt)||new Date()
    });
    await pool.query('DELETE FROM article_authors WHERE article_id=$1',[id]);
    for(let i=0;i<array(d.authors).length;i++){const a=d.authors[i];await pool.query('INSERT INTO article_authors(article_id,name,affiliation,email,position,legacy_mongo_id) VALUES($1,$2,$3,$4,$5,$6)',[id,text(a.name,'Unknown'),text(a.affiliation),text(a.email),i,legacy(a)]);}
    await pool.query('DELETE FROM article_keywords WHERE article_id=$1',[id]);
    for(let i=0;i<array(d.keywords).length;i++)await pool.query('INSERT INTO article_keywords(article_id,keyword,position) VALUES($1,$2,$3) ON CONFLICT(article_id,keyword) DO UPDATE SET position=EXCLUDED.position',[id,text(d.keywords[i]),i]);
    await pool.query('DELETE FROM article_references WHERE article_id=$1',[id]);
    for(let i=0;i<array(d.references).length;i++)await pool.query('INSERT INTO article_references(article_id,reference_text,position) VALUES($1,$2,$3)',[id,text(d.references[i]),i]);
    imported++;
  }
}
async function importCommunityPosts() {
  for(const d of await readCollection('communityPosts.json')){
    const authorId=await lookup('users',d.authorId);
    const id=await upsert('community_posts',legacy(d),{
      submission_key:d.submissionKey??null,title:text(d.title,'Untitled post'),body:text(d.body),
      topic:text(d.topic,'General Science'),author_id:authorId,author_name:text(d.authorName,'Member'),
      author_role:text(d.authorRole,'student'),author_verified:bool(d.authorVerified),
      moderation_status:text(d.moderationStatus,'pending'),shares_count:Number(d.sharesCount)||0,
      created_at:dateOf(d.createdAt)||new Date(),updated_at:dateOf(d.updatedAt)||new Date()
    });
    await pool.query('DELETE FROM post_likes WHERE post_id=$1',[id]);
    for(const key of array(d.likes))await pool.query('INSERT INTO post_likes(post_id,voter_key) VALUES($1,$2) ON CONFLICT DO NOTHING',[id,text(key)]);
    await pool.query('DELETE FROM post_comments WHERE post_id=$1',[id]);
    for(const x of array(d.comments))await pool.query('INSERT INTO post_comments(post_id,author_name,author_role,body,created_at,legacy_mongo_id) VALUES($1,$2,$3,$4,$5,$6)',[id,text(x.authorName,'Member'),text(x.authorRole,'member'),text(x.body),dateOf(x.createdAt)||new Date(),legacy(x)]);
    await pool.query('DELETE FROM post_reports WHERE post_id=$1',[id]);
    for(const x of array(d.reports))await pool.query('INSERT INTO post_reports(post_id,reported_by_name,reason,status,created_at,legacy_mongo_id) VALUES($1,$2,$3,$4,$5,$6)',[id,text(x.reportedByName,'Community Member'),text(x.reason),text(x.status,'open'),dateOf(x.createdAt)||new Date(),legacy(x)]);
    imported++;
  }
}
async function importSimple(filename,table,mapper) {
  for(const d of await readCollection(filename)){await upsert(table,legacy(d),await mapper(d));imported++;}
}
async function importSessions() {
  for(const d of await readCollection('liveSessions.json')){
    const id=await upsert('live_sessions',legacy(d),{
      title:text(d.title,'Untitled session'),speaker:text(d.speaker,'TNSF'),session_type:text(d.sessionType,'Live Webinar'),
      scheduled_at:dateOf(d.scheduledAt)||new Date(),stream_url:text(d.streamUrl),recording_url:text(d.recordingUrl),
      description:text(d.description),created_at:dateOf(d.createdAt)||new Date(),updated_at:dateOf(d.updatedAt)||new Date()
    });
    await pool.query('DELETE FROM session_registrations WHERE session_id=$1',[id]);
    for(const a of array(d.registeredAttendees))await pool.query('INSERT INTO session_registrations(session_id,name,email,role,registered_at,legacy_mongo_id) VALUES($1,$2,$3,$4,$5,$6)',[id,a.name??null,a.email??null,a.role??null,dateOf(a.registeredAt)||new Date(),legacy(a)]);
    imported++;
  }
}
async function importContests() {
  for(const d of await readCollection('contests.json')){
    const id=await upsert('contests',legacy(d),{
      title:text(d.title,'Untitled contest'),category:text(d.category,'Science Experiments'),rules:text(d.rules),
      deadline:dateOf(d.deadline)||new Date(),status:text(d.status,'open'),
      created_at:dateOf(d.createdAt)||new Date(),updated_at:dateOf(d.updatedAt)||new Date()
    });
    for(const fingerprint of array(d.voterFingerprints))await pool.query('INSERT INTO contest_votes(contest_id,voter_fingerprint) VALUES($1,$2) ON CONFLICT DO NOTHING',[id,text(fingerprint)]);
    imported++;
  }
}
async function importVideos() {
  for(const d of await readCollection('shortVideos.json')){
    const creatorId=await lookup('users',d.creatorId),contestId=await lookup('contests',d.contestId);
    const id=await upsert('videos',legacy(d),{
      submission_key:d.submissionKey??null,title:text(d.title,'Untitled video'),description:text(d.description),
      category:text(d.category,'Physics'),creator_id:creatorId,creator_name:text(d.creatorName,'Member'),
      creator_role:text(d.creatorRole,'educator'),video_url:text(d.videoUrl),storage_mode:text(d.storageMode,'external_url'),
      moderation_status:text(d.moderationStatus,'approved'),likes_count:Number(d.likesCount)||0,
      shares_count:Number(d.sharesCount)||0,contest_id:contestId,votes_count:Number(d.votesCount)||0,
      created_at:dateOf(d.createdAt)||new Date(),updated_at:dateOf(d.updatedAt)||new Date()
    });
    await pool.query('DELETE FROM video_comments WHERE video_id=$1',[id]);
    for(const x of array(d.comments))await pool.query('INSERT INTO video_comments(video_id,author_name,author_role,body,created_at,legacy_mongo_id) VALUES($1,$2,$3,$4,$5,$6)',[id,text(x.authorName,'Member'),text(x.authorRole,'member'),text(x.body),dateOf(x.createdAt)||new Date(),legacy(x)]);
    await pool.query('DELETE FROM video_reports WHERE video_id=$1',[id]);
    for(const x of array(d.reports))await pool.query('INSERT INTO video_reports(video_id,reported_by_name,reason,status,created_at,legacy_mongo_id) VALUES($1,$2,$3,$4,$5,$6)',[id,text(x.reportedByName,'Community Member'),text(x.reason),text(x.status,'open'),dateOf(x.createdAt)||new Date(),legacy(x)]);
    imported++;
  }
  for(const d of await readCollection('contests.json')){
    const winner=await lookup('videos',d.winnerSubmissionId);
    if(winner)await pool.query('UPDATE contests SET winner_submission_id=$1 WHERE legacy_mongo_id=$2',[winner,legacy(d)]);
  }
}
async function importRevokedSessions() {
  for(const d of await readCollection('revokedSessions.json')){
    await pool.query('INSERT INTO revoked_sessions(session_digest,expires_at) VALUES($1,$2) ON CONFLICT(session_digest) DO UPDATE SET expires_at=EXCLUDED.expires_at',[text(d._id),dateOf(d.expiresAt)||new Date()]);
    imported++;
  }
}

try {
  console.log(`Importing MongoDB Extended JSON exports from ${exportDir}`);
  await importUsers();
  await importIssues();
  await importArticles();
  await importCommunityPosts();
  await importSimple('scienceItems.json','science_items',d=>({title:text(d.title,'Untitled'),summary:text(d.summary),category:text(d.category,'Research'),publisher:text(d.publisher,'Unknown'),source_url:text(d.sourceUrl),published_at:dateOf(d.publishedAt)||new Date(),trending:bool(d.trending),is_sample_data:bool(d.isSampleData,true),created_at:dateOf(d.createdAt)||new Date(),updated_at:dateOf(d.updatedAt)||new Date()}));
  await importSimple('opportunities.json','opportunities',d=>({title:text(d.title,'Untitled'),organization:text(d.organization,'Unknown'),type:text(d.type,'Government Exam'),eligibility:text(d.eligibility),deadline:dateOf(d.deadline)||new Date(),location:text(d.location,'India'),apply_url:text(d.applyUrl),summary:text(d.summary),is_sample_data:bool(d.isSampleData,true),created_at:dateOf(d.createdAt)||new Date(),updated_at:dateOf(d.updatedAt)||new Date()}));
  await importSimple('journalEntries.json','journal_entries',d=>({name:text(d.name,'Untitled'),publisher:text(d.publisher,'Unknown'),scope:text(d.scope,'Open-Access'),discipline:text(d.discipline,'Multidisciplinary Science'),issn:text(d.issn),access_type:text(d.accessType,'Open Access'),url:text(d.url),description:text(d.description),created_at:dateOf(d.createdAt)||new Date(),updated_at:dateOf(d.updatedAt)||new Date()}));
  await importSessions();
  await importContests();
  await importVideos();
  await importSimple('notifications.json','notifications',d=>({title:text(d.title,'Notification'),message:text(d.message),audience_role:text(d.audienceRole,'all'),category:text(d.category,'announcement'),link_url:text(d.linkUrl),created_at:dateOf(d.createdAt)||new Date(),updated_at:dateOf(d.updatedAt)||new Date()}));
  await importSimple('auditLogs.json','audit_logs',async d=>({actor_id:await lookup('users',d.actorId),actor_email:text(d.actorEmail,'system'),actor_role:text(d.actorRole,'system'),action:text(d.action),target_type:text(d.targetType),target_id:text(d.targetId),details:text(d.details),created_at:dateOf(d.createdAt)||new Date(),updated_at:dateOf(d.updatedAt)||new Date()}));
  await importRevokedSessions();
  console.log(`MongoDB export import finished. Processed ${imported} source records.`);
} catch (error) {
  console.error('[mongo-import] Failed:', error);
  process.exitCode=1;
} finally {
  await closeDatabase();
}
