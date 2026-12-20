-- TNSF PostgreSQL schema foundation
-- PostgreSQL 16+. Additive: the existing MongoDB database is not modified.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id VARCHAR(24) UNIQUE,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(254) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role VARCHAR(32) NOT NULL DEFAULT 'student' CHECK (role IN ('student','teacher','researcher','educationalist','admin','super_admin','editor')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  email_verification_token_hash TEXT,
  profile_verified BOOLEAN NOT NULL DEFAULT FALSE,
  institution VARCHAR(200) NOT NULL DEFAULT '',
  district VARCHAR(120) NOT NULL DEFAULT '',
  bio VARCHAR(1000) NOT NULL DEFAULT '',
  qualifications VARCHAR(500) NOT NULL DEFAULT '',
  reset_password_token_hash TEXT,
  reset_password_expires_at TIMESTAMPTZ,
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS users_role_idx ON users(role);
CREATE INDEX IF NOT EXISTS users_active_idx ON users(active);
CREATE TABLE IF NOT EXISTS user_research_areas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  research_area VARCHAR(80) NOT NULL,
  position INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS issues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id VARCHAR(24) UNIQUE,
  title VARCHAR(240) NOT NULL,
  magazine VARCHAR(120) NOT NULL DEFAULT 'TNSF E-Journal',
  volume INTEGER NOT NULL CHECK (volume > 0),
  issue_number INTEGER NOT NULL CHECK (issue_number > 0),
  year INTEGER NOT NULL CHECK (year BETWEEN 1900 AND 2200),
  published_at TIMESTAMPTZ,
  cover_image_url TEXT,
  pdf_url TEXT,
  description VARCHAR(3000),
  status VARCHAR(16) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(volume, issue_number, year)
);

CREATE TABLE IF NOT EXISTS articles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id VARCHAR(24) UNIQUE,
  member_publication BOOLEAN NOT NULL DEFAULT FALSE,
  submission_key TEXT UNIQUE,
  title VARCHAR(300) NOT NULL,
  slug VARCHAR(300) NOT NULL UNIQUE,
  category VARCHAR(100) NOT NULL DEFAULT 'Science',
  abstract VARCHAR(10000) NOT NULL,
  issue_id UUID REFERENCES issues(id) ON DELETE SET NULL,
  published_at TIMESTAMPTZ,
  pdf_url TEXT,
  doi TEXT,
  license TEXT,
  full_text TEXT,
  status VARCHAR(16) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS articles_status_published_idx ON articles(status, published_at DESC);
CREATE INDEX IF NOT EXISTS articles_category_idx ON articles(category);
CREATE INDEX IF NOT EXISTS articles_search_idx ON articles USING GIN (to_tsvector('english', coalesce(title,'') || ' ' || coalesce(abstract,'')));
CREATE TABLE IF NOT EXISTS article_authors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  article_id UUID NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  affiliation TEXT,
  email TEXT,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS article_authors_article_idx ON article_authors(article_id, position);
CREATE TABLE IF NOT EXISTS article_keywords (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  article_id UUID NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  keyword VARCHAR(80) NOT NULL,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS article_references (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  article_id UUID NOT NULL REFERENCES articles(id) ON DELETE CASCADE,
  reference_text VARCHAR(1000) NOT NULL,
  position INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS community_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id VARCHAR(24) UNIQUE,
  submission_key TEXT UNIQUE,
  title VARCHAR(240) NOT NULL,
  body VARCHAR(8000) NOT NULL,
  topic VARCHAR(80) NOT NULL DEFAULT 'General Science',
  author_id UUID REFERENCES users(id) ON DELETE SET NULL,
  author_name VARCHAR(120) NOT NULL,
  author_role VARCHAR(60) NOT NULL DEFAULT 'student',
  author_verified BOOLEAN NOT NULL DEFAULT FALSE,
  moderation_status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending','approved','rejected')),
  shares_count INTEGER NOT NULL DEFAULT 0 CHECK (shares_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS community_posts_moderation_idx ON community_posts(moderation_status, created_at DESC);
CREATE TABLE IF NOT EXISTS post_likes (
  post_id UUID NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
  voter_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(post_id, voter_key)
);
CREATE TABLE IF NOT EXISTS post_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
  author_name VARCHAR(120) NOT NULL,
  author_role VARCHAR(60) NOT NULL DEFAULT 'member',
  body VARCHAR(2000) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS post_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
  reported_by_name VARCHAR(120) NOT NULL DEFAULT 'Community Member',
  reason VARCHAR(500) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS science_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id VARCHAR(24) UNIQUE,
  title VARCHAR(300) NOT NULL,
  summary VARCHAR(3000) NOT NULL,
  category VARCHAR(64) NOT NULL DEFAULT 'Research',
  publisher VARCHAR(180) NOT NULL,
  source_url VARCHAR(500) NOT NULL,
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  trending BOOLEAN NOT NULL DEFAULT FALSE,
  is_sample_data BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS science_items_feed_idx ON science_items(category, published_at DESC);

CREATE TABLE IF NOT EXISTS opportunities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id VARCHAR(24) UNIQUE,
  title VARCHAR(260) NOT NULL,
  organization VARCHAR(200) NOT NULL,
  type VARCHAR(40) NOT NULL DEFAULT 'Government Exam',
  eligibility VARCHAR(1000) NOT NULL,
  deadline TIMESTAMPTZ NOT NULL,
  location VARCHAR(160) NOT NULL DEFAULT 'India',
  apply_url VARCHAR(500) NOT NULL,
  summary VARCHAR(2000) NOT NULL DEFAULT '',
  is_sample_data BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS opportunities_deadline_idx ON opportunities(deadline);

CREATE TABLE IF NOT EXISTS journal_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id VARCHAR(24) UNIQUE,
  name VARCHAR(240) NOT NULL,
  publisher VARCHAR(200) NOT NULL,
  scope VARCHAR(32) NOT NULL DEFAULT 'Open-Access',
  discipline VARCHAR(120) NOT NULL DEFAULT 'Multidisciplinary Science',
  issn VARCHAR(50) NOT NULL DEFAULT '',
  access_type VARCHAR(100) NOT NULL DEFAULT 'Open Access',
  url VARCHAR(500) NOT NULL,
  description VARCHAR(1500) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS live_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id VARCHAR(24) UNIQUE,
  title VARCHAR(240) NOT NULL,
  speaker VARCHAR(160) NOT NULL,
  session_type VARCHAR(32) NOT NULL DEFAULT 'Live Webinar',
  scheduled_at TIMESTAMPTZ NOT NULL,
  stream_url VARCHAR(500) NOT NULL DEFAULT '',
  recording_url VARCHAR(500) NOT NULL DEFAULT '',
  description VARCHAR(2000) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS session_registrations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES live_sessions(id) ON DELETE CASCADE,
  name TEXT,
  email TEXT,
  role TEXT,
  registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS session_registrations_session_idx ON session_registrations(session_id);

CREATE TABLE IF NOT EXISTS contests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id VARCHAR(24) UNIQUE,
  title VARCHAR(220) NOT NULL,
  category VARCHAR(100) NOT NULL DEFAULT 'Science Experiments',
  rules VARCHAR(4000) NOT NULL,
  deadline TIMESTAMPTZ NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open','judging','completed')),
  winner_submission_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS videos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id VARCHAR(24) UNIQUE,
  submission_key TEXT UNIQUE,
  title VARCHAR(200) NOT NULL,
  description VARCHAR(2000) NOT NULL DEFAULT '',
  category VARCHAR(100) NOT NULL DEFAULT 'Physics',
  creator_id UUID REFERENCES users(id) ON DELETE SET NULL,
  creator_name VARCHAR(120) NOT NULL,
  creator_role VARCHAR(60) NOT NULL DEFAULT 'educator',
  video_url VARCHAR(500) NOT NULL,
  storage_mode VARCHAR(16) NOT NULL DEFAULT 'external_url' CHECK (storage_mode IN ('external_url','uploaded_file')),
  moderation_status VARCHAR(16) NOT NULL DEFAULT 'approved' CHECK (moderation_status IN ('pending','approved','rejected')),
  likes_count INTEGER NOT NULL DEFAULT 0 CHECK (likes_count >= 0),
  shares_count INTEGER NOT NULL DEFAULT 0 CHECK (shares_count >= 0),
  contest_id UUID REFERENCES contests(id) ON DELETE SET NULL,
  votes_count INTEGER NOT NULL DEFAULT 0 CHECK (votes_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE contests DROP CONSTRAINT IF EXISTS contests_winner_submission_fk;
ALTER TABLE contests ADD CONSTRAINT contests_winner_submission_fk
  FOREIGN KEY (winner_submission_id) REFERENCES videos(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS videos_moderation_idx ON videos(moderation_status, created_at DESC);
CREATE TABLE IF NOT EXISTS video_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id UUID NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  author_name VARCHAR(120) NOT NULL,
  author_role VARCHAR(60) NOT NULL DEFAULT 'member',
  body VARCHAR(2000) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS video_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  video_id UUID NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  reported_by_name VARCHAR(120) NOT NULL DEFAULT 'Community Member',
  reason VARCHAR(500) NOT NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS video_likes (
  video_id UUID NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  voter_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(video_id, voter_key)
);
CREATE TABLE IF NOT EXISTS contest_votes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contest_id UUID NOT NULL REFERENCES contests(id) ON DELETE CASCADE,
  voter_fingerprint TEXT NOT NULL,
  video_id UUID REFERENCES videos(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(contest_id, voter_fingerprint)
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id VARCHAR(24) UNIQUE,
  title VARCHAR(200) NOT NULL,
  message VARCHAR(1500) NOT NULL,
  audience_role VARCHAR(60) NOT NULL DEFAULT 'all',
  category VARCHAR(80) NOT NULL DEFAULT 'announcement',
  link_url TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS notifications_created_idx ON notifications(created_at DESC);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_mongo_id VARCHAR(24) UNIQUE,
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_email TEXT NOT NULL DEFAULT 'system',
  actor_role VARCHAR(60) NOT NULL DEFAULT 'system',
  action VARCHAR(160) NOT NULL,
  target_type VARCHAR(80) NOT NULL,
  target_id TEXT NOT NULL DEFAULT '',
  details VARCHAR(1000) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS audit_logs_actor_created_idx ON audit_logs(actor_id, created_at DESC);

CREATE TABLE IF NOT EXISTS revoked_sessions (
  session_digest CHAR(64) PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS revoked_sessions_expiry_idx ON revoked_sessions(expires_at);

CREATE TABLE IF NOT EXISTS quetext_scans (
  content_hash CHAR(64) PRIMARY KEY,
  report_id TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS quetext_scans_expiry_idx ON quetext_scans(expires_at);

-- Constraints mirroring the former Mongoose enum/length rules.
ALTER TABLE science_items DROP CONSTRAINT IF EXISTS science_items_category_check;
ALTER TABLE science_items ADD CONSTRAINT science_items_category_check
  CHECK (category IN ('Space & Astronomy','AI & Technology','Physics','Chemistry','Biology','Environment','Experiments','Research'));
ALTER TABLE opportunities DROP CONSTRAINT IF EXISTS opportunities_type_check;
ALTER TABLE opportunities ADD CONSTRAINT opportunities_type_check
  CHECK (type IN ('Government Job','Research Vacancy','Private Science Job','Internship','Fellowship','Scholarship','Government Exam'));
ALTER TABLE journal_entries DROP CONSTRAINT IF EXISTS journal_entries_scope_check;
ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_scope_check
  CHECK (scope IN ('Indian','International','Open-Access','Research Report','Educational Resource'));
ALTER TABLE live_sessions DROP CONSTRAINT IF EXISTS live_sessions_session_type_check;
ALTER TABLE live_sessions ADD CONSTRAINT live_sessions_session_type_check
  CHECK (session_type IN ('Live Webinar','Science Seminar','Online Class','Recorded Session'));
ALTER TABLE articles DROP CONSTRAINT IF EXISTS articles_full_text_length_check;
ALTER TABLE articles ADD CONSTRAINT articles_full_text_length_check
  CHECK (full_text IS NULL OR char_length(full_text) <= 1000000);
ALTER TABLE article_authors DROP CONSTRAINT IF EXISTS article_authors_name_length_check;
ALTER TABLE article_authors ADD CONSTRAINT article_authors_name_length_check
  CHECK (char_length(name) BETWEEN 2 AND 120);
ALTER TABLE article_keywords DROP CONSTRAINT IF EXISTS article_keywords_length_check;
ALTER TABLE article_keywords ADD CONSTRAINT article_keywords_length_check
  CHECK (char_length(keyword) BETWEEN 1 AND 80);
ALTER TABLE article_references DROP CONSTRAINT IF EXISTS article_references_length_check;
ALTER TABLE article_references ADD CONSTRAINT article_references_length_check
  CHECK (char_length(reference_text) <= 1000);

-- Preserve MongoDB subdocument ObjectIds when importing embedded arrays.
ALTER TABLE article_authors ADD COLUMN IF NOT EXISTS legacy_mongo_id VARCHAR(24);
CREATE UNIQUE INDEX IF NOT EXISTS article_authors_legacy_id_uq ON article_authors(legacy_mongo_id) WHERE legacy_mongo_id IS NOT NULL;
ALTER TABLE post_comments ADD COLUMN IF NOT EXISTS legacy_mongo_id VARCHAR(24);
CREATE UNIQUE INDEX IF NOT EXISTS post_comments_legacy_id_uq ON post_comments(legacy_mongo_id) WHERE legacy_mongo_id IS NOT NULL;
ALTER TABLE post_reports ADD COLUMN IF NOT EXISTS legacy_mongo_id VARCHAR(24);
CREATE UNIQUE INDEX IF NOT EXISTS post_reports_legacy_id_uq ON post_reports(legacy_mongo_id) WHERE legacy_mongo_id IS NOT NULL;
ALTER TABLE video_comments ADD COLUMN IF NOT EXISTS legacy_mongo_id VARCHAR(24);
CREATE UNIQUE INDEX IF NOT EXISTS video_comments_legacy_id_uq ON video_comments(legacy_mongo_id) WHERE legacy_mongo_id IS NOT NULL;
ALTER TABLE video_reports ADD COLUMN IF NOT EXISTS legacy_mongo_id VARCHAR(24);
CREATE UNIQUE INDEX IF NOT EXISTS video_reports_legacy_id_uq ON video_reports(legacy_mongo_id) WHERE legacy_mongo_id IS NOT NULL;
ALTER TABLE session_registrations ADD COLUMN IF NOT EXISTS legacy_mongo_id VARCHAR(24);
CREATE UNIQUE INDEX IF NOT EXISTS session_registrations_legacy_id_uq ON session_registrations(legacy_mongo_id) WHERE legacy_mongo_id IS NOT NULL;

-- Match fields that had no maximum length in the original Mongoose models.
ALTER TABLE notifications ALTER COLUMN audience_role TYPE TEXT;
ALTER TABLE notifications ALTER COLUMN category TYPE TEXT;
ALTER TABLE audit_logs ALTER COLUMN actor_role TYPE TEXT;
ALTER TABLE articles DROP CONSTRAINT IF EXISTS articles_slug_length_check;
ALTER TABLE articles ADD CONSTRAINT articles_slug_length_check CHECK (char_length(slug) <= 180);
ALTER TABLE articles DROP CONSTRAINT IF EXISTS articles_slug_lowercase_check;
ALTER TABLE articles ADD CONSTRAINT articles_slug_lowercase_check CHECK (slug = lower(slug));
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_email_lowercase_check;
ALTER TABLE users ADD CONSTRAINT users_email_lowercase_check CHECK (email = lower(email));
ALTER TABLE article_authors DROP CONSTRAINT IF EXISTS article_authors_affiliation_length_check;
ALTER TABLE article_authors ADD CONSTRAINT article_authors_affiliation_length_check
  CHECK (affiliation IS NULL OR char_length(affiliation) <= 250);

ALTER TABLE article_keywords ADD COLUMN IF NOT EXISTS position INTEGER NOT NULL DEFAULT 0;
ALTER TABLE article_keywords DROP CONSTRAINT IF EXISTS article_keywords_pkey;
ALTER TABLE article_keywords ADD COLUMN IF NOT EXISTS id UUID DEFAULT gen_random_uuid();
ALTER TABLE article_keywords ALTER COLUMN id SET NOT NULL;
ALTER TABLE article_keywords ADD CONSTRAINT article_keywords_pkey PRIMARY KEY (id);
CREATE INDEX IF NOT EXISTS article_keywords_order_idx ON article_keywords(article_id, position);
ALTER TABLE user_research_areas DROP CONSTRAINT IF EXISTS user_research_areas_pkey;
ALTER TABLE user_research_areas ADD COLUMN IF NOT EXISTS id UUID DEFAULT gen_random_uuid();
ALTER TABLE user_research_areas ALTER COLUMN id SET NOT NULL;
ALTER TABLE user_research_areas ADD CONSTRAINT user_research_areas_pkey PRIMARY KEY (id);
CREATE INDEX IF NOT EXISTS user_research_areas_order_idx ON user_research_areas(user_id, position);
