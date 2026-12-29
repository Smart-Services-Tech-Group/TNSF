# PostgreSQL setup and upgrades

TNSF uses PostgreSQL 16 as its sole application database.

## First-time setup

From the repository root in PowerShell:

1. Configure `POSTGRES_PASSWORD` in your current PowerShell session.
2. Start PostgreSQL:

```powershell
docker compose -f database/postgres/docker-compose.yml up -d
```

3. Apply the schema:

```powershell
Get-Content database/postgres/schema.sql -Raw | docker compose -f database/postgres/docker-compose.yml exec -T postgres psql -U tnsf -d tnsf
```

4. Copy `backend/.env.example` to `backend/.env` and configure `DATABASE_URL`, `JWT_SECRET`, and administrator credentials.
5. Install and verify the backend:

```powershell
Set-Location backend
npm.cmd install
npm.cmd run db:check
node --test
```

## Existing PostgreSQL installation

Keep the existing PostgreSQL data volume and environment settings. Apply only the schema updates supplied with the release, then run `npm.cmd run db:check` and the test suite.

### Public content and journal approval update

Re-apply `database/postgres/schema.sql`: it is additive and idempotent. It adds `review_note`, `reviewed_by` and `reviewed_at` to `articles`, expands the article status constraint with `pending_approval` and `rejected`, and creates `programs`, `student_projects`, `press_releases`, `history_timeline`, `forum_members`, `academy_profiles` and `ticker_headlines`. Existing member journal articles that were already published remain published. New member journal submissions are stored as `pending_approval` and stay hidden from public APIs until an admin, super admin or editor approves them in **Admin Dashboard → Journal Approvals**. The schema no longer inserts the placeholder **Dr. Anu Keerthana Academy** profile; add real verified academy profiles from **Admin Dashboard → Homepage & Academy**. Older databases that already have the placeholder can remove it with `npm run cleanup:demo`.

### Regression fixes update (admin dates, Quetext retries, session registrations, unit symbols)

Re-apply `database/postgres/schema.sql` (safe to run repeatedly) before deploying the matching API code. It adds `session_registrations.member_id`, backfills it by matching email to `users`, removes duplicate registrations for the same session and member (keeping the earliest row), and creates the `session_registrations_session_member_key` unique index used by `POST /api/live-sessions/:id/register`. Apply the schema before deploying the API because the registration route relies on this index.

No other schema change is required: `quetext_scans` already has a primary key on `content_hash`, and expired reservations are now reclaimed atomically by the API.

### Live external feeds update

Re-apply `database/postgres/schema.sql` (safe to run repeatedly). It adds:

- `science_items.is_feed_item` and `science_items.feed_source`, plus `science_items_source_url_key` unique index for feed deduplication. Duplicate legacy rows sharing a source URL are removed first, keeping the newest row.
- `journal_entries.openalex_id`, `journal_entries.is_feed_item`, `journal_entries.feed_source`, plus `journal_entries_openalex_id_key` unique index.
- Changes the default of `science_items.is_sample_data` and `opportunities.is_sample_data` to `FALSE` for new inserts.
- Stops seeding sample/demo rows by schema. Schemas from earlier releases that inserted the placeholder academy profile are not re-seeded.

After applying the schema, remove old demo/sample rows once with:

```powershell
npm.cmd run cleanup:demo -- --dry-run
npm.cmd run cleanup:demo
```

Then configure the optional feed environment variables from `backend/.env.example` (all free; no keys required) and restart the API. On startup the backend refreshes science news and OpenAlex journals in the background, then repeats on the configured intervals. The admin dashboard also has manual refresh buttons for science news, journals and Jobs & Exams feeds. This requires no new database tables: science feed items live in `science_items`, OpenAlex journals in `journal_entries`, and Jobs & Exams feed items are cached in server memory and merged with admin-managed `opportunities`.

Upgrade notes:

- No existing admin or member content is deleted by the live feeds update, except duplicate `science_items` rows that share the exact same `source_url` (newest kept).
- Admin-created science items, journals and opportunities continue to work; feed items are labelled and deduplicated separately.
- If `OPPORTUNITY_FEED_URLS` is unset or a feed is offline/times out, admin opportunities and all other endpoints continue to work normally.
- To disable all external fetching (for example in an air-gapped environment), set `LIVE_FEEDS_ENABLED=false` and restart the backend.

### Approval control and password hashing update

Re-apply `database/postgres/schema.sql` (safe to run repeatedly) **before** deploying the matching API code. The approval block:

- Creates `approval_settings` with one row per content module (18 modules) and seeds the defaults: **Journal Articles OFF** (manual approval) and all other modules **ON** (auto-approve). The table stores `updated_by` and `updated_at`; existing rows and custom switches are never overwritten by re-running the schema.
- Adds `users.approval_status` (default `approved`) for new member registrations, and adds `approval_status` (default `approved`) to `ticker_headlines`, `science_items`, `opportunities`, `journal_entries`, `live_sessions`, `contests` and `notifications`. Existing rows therefore stay visible; only new rows follow the module switch.
- Widens the status constraints on `issues`, `programs`, `student_projects`, `press_releases`, `history_timeline`, `forum_members` and `academy_profiles` to allow `pending` and `rejected`. `articles` keeps `pending_approval`/`rejected`, and `community_posts`/`videos` keep `moderation_status`.
- Seeds no content and deletes nothing; no existing published item is hidden or re-reviewed.

Password hashing: new and changed passwords are now stored as `pbkdf2_sha256$100000$<salt>$<hash>` using Web Crypto PBKDF2-HMAC-SHA256 (100,000 iterations, 16-byte random salt, 256-bit key). Cloudflare Workers Web Crypto caps PBKDF2 at 100,000 iterations, and native PBKDF2 avoids the CPU-limit failures (`Worker exceeded resource limits`) seen with pure-JS bcrypt on the Workers Free plan. Existing bcrypt (`$2a$`/`$2b$`/`$2y$`) hashes remain valid: they are verified once on the next successful sign-in and transparently replaced with a PBKDF2 hash. No user action or password reset is required. Requires `nodejs_compat` on Workers (already enabled).

### Google Drive journal manuscript links

Re-apply `database/postgres/schema.sql` before deploying the matching API. The articles block adds one nullable column:

- `articles.manuscript_url TEXT` — canonical Google Docs / Google Drive link supplied by the member. Existing rows keep `NULL`; no data is deleted or changed.

Member journal submissions (`POST /api/articles`) now require `manuscriptUrl` instead of `fullText`. The API accepts only `https://docs.google.com/document/d/...` and `https://drive.google.com/file/d/...` (or `/open?id=`, `/uc?id=`) links, downloads the text server-side (Google Docs export as txt, Drive `.txt` download), enforces a 400 KB / 100,000 character limit with a 10-second timeout, and runs the same word-count, archive, bad-word and Quetext checks on the extracted text. PDF/Word and other formats are rejected; the file must be shared as "Anyone with the link (Viewer)". The extracted text is still stored in `articles.full_text` and the canonical link in `articles.manuscript_url`. No new environment variables are required, and Workers needs no extra binding (outbound `fetch` is built in).

## Data safety

The schema uses additive table and index creation where possible. Keep a PostgreSQL backup before applying schema changes. Do not delete the Docker volume or run `docker compose down -v` as part of routine setup.
