# TNSF Coimbatore — science education project
Independent district project adapted from the supplied ZIP, inspired by https://tnsf.co.in/. Not an official district website without authorization. State contact information is retained as state contact; replace with verified district details before publishing. No official store checkout or district registration integration is implemented.

## Windows / VS Code setup
1. Install Node.js 22 LTS, npm, Docker Desktop, and PostgreSQL 16 support through Docker. Extract this archive and open the folder containing this README in VS Code.
2. In PowerShell run `Copy-Item backend/.env.example backend/.env`. Set `DATABASE_URL` in `backend/.env` to your local PostgreSQL connection (URL-encode special characters in the password), and set `ADMIN_EMAIL`, `ADMIN_PASSWORD` (14+ characters), and `JWT_SECRET` (32+ characters). Generate a secret using `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. Never publish `.env`.
3. Set `$env:POSTGRES_PASSWORD` in PowerShell and start PostgreSQL with `docker compose -f database/postgres/docker-compose.yml up -d`. Run `npm run setup`, then `npm run seed:admin`. Live science/journal data is fetched automatically after the API starts; there is no sample-data seeding. If you have an older database with demo rows, run `npm run cleanup:demo -- --dry-run` first and then `npm run cleanup:demo` to remove them safely.
4. Open two terminals in the project root: run `npm run api` in one and `npm run frontend` in the other. API health: http://localhost:8000/api/health (`dbConnected` should be true). Public: http://localhost:5173. Admin: http://localhost:5173/admin. Login with your configured admin credentials.
For a containerized API instead of `npm run api`, set `$env:DATABASE_URL = "postgresql://tnsf:$([uri]::EscapeDataString($env:POSTGRES_PASSWORD))@postgres:5432/tnsf"` in the Docker terminal and run `docker compose up -d --build`. Do not run both API modes at once.
5. Run `npm test` and `npm run build`. Production frontend output: `frontend/dist`. Set `VITE_API_BASE` to the deployed API URL ending in `/api` before building the frontend, set backend CORS URLs to the same deployed frontend origin (no `/admin` path), use HTTPS, secure PostgreSQL and persistent uploads. When the Cloudflare Pages project is connected to GitHub, the same `VITE_API_BASE` value must also be stored in the Pages project's **Production and Preview environment variables** (`https://tnsf-api.sstgtech.workers.dev/api` for the current deployment); otherwise the automatic Git build uses the old API URL and both pages show fetch errors.

## Online originality check for student journals

Add `QUETEXT_API_KEY=your_key` to backend/.env and restart the backend. Create the key in Quetext under Account → API Keys. The subscription's word quota applies. The new release uses Quetext as the sole external plagiarism service.

Members do not upload manuscript files directly. The manuscript is uploaded to Google Drive as a Google Doc or a plain `.txt` file, shared as **Anyone with the link (Viewer)**, and submitted as a link. The server downloads the text from Google (`docs.google.com/document/d/{id}/export?format=txt` for Google Docs, `drive.google.com/uc?export=download&id={id}` for `.txt` files) before running the word count, archive overlap, bad-word and Quetext checks. Only `https://docs.google.com` and `https://drive.google.com` links are accepted; PDF, Word and other formats are rejected with a clear message, and private files return a sharing instruction. Limits: 400 KB / 100,000 characters, 10-second Google timeout. The extracted text is stored as `articles.full_text` and the canonical Drive link as `articles.manuscript_url`.

Student submission sends the title plus the full abstract and extracted manuscript to Quetext after local checks pass. Only a completed report with an empty match list and a zero or null score allows the submission to be saved for admin approval. Any match or positive similarity score blocks submission. A provider failure or pending report keeps the article unsubmitted. For a pending scan, wait ten seconds and click Check and submit for approval again with the same link. The backend stores the report ID for seven days so retries can resume it. Quetext's score indicates textual similarity. It does not establish authorship.

## Student submission — check and submit for admin approval

1. Sign in as a student. Open **Journals → Submit a journal article for approval**. Enter the title and abstract, upload the manuscript to Google Drive as a Google Doc or UTF-8 `.txt` file, share it as **Anyone with the link (Viewer)**, paste the Drive link, and click **Check and submit for approval**. The extracted manuscript needs at least 40 words and can contain up to 100,000 characters. Direct `.txt` file upload and pasted manuscript text are no longer accepted for member submissions.
2. The backend checks the supplied dictionary and compares the writing with published journal articles, approved posts, video metadata and visible comments in this installation. Five consecutive matching words, or a complete repeated short field with fewer than five words, trigger a rejection. This is a local text-overlap rule. Quotations and common phrases can match, and paraphrases and sources outside the archive can be missed.
3. A blocking result shows the field or matching source. Edit the draft and resubmit. A clean article is saved as **pending_approval** with the signed-in member as author and is not yet visible on the public site. An administrator, super admin or editor approves or rejects it from **Admin Dashboard → Journal Approvals**. Approved articles are published with the member as author; rejected articles stay hidden and record the review note. Student journal publication requires the Quetext service described above before the approval step.
4. Community posts, comments and video titles/descriptions use the same word and overlap checks. Video files and links auto-publish when their text passes. The checker does not analyze footage, spoken audio or external pages. Unreadable sources or a database failure prevent publication until a retry succeeds.
5. To update an existing installation, keep your existing backend/.env, PostgreSQL data volume and upload storage. Extract this release into a new folder, copy your existing environment settings, install the dependencies and restart both services. Existing posts that already await approval are not bulk-published.

## Per-module approval control (all modules)

The Admin Dashboard has an **Approval Control** tab with an independent ON/OFF auto-approval switch for all 18 content modules:

- **Journal Articles** — default **OFF** (manual approval; originality and bad-word checks still run before a submission is queued)
- **Community Posts, Short Videos, Journal Issues, Programs, Student Projects, Press Releases, Homepage Timeline, Forum Members, Academy Profiles, Ticker Headlines, Science News (manual), Jobs & Exams (manual), Journal Directory (manual), Live Sessions, Contests, Notifications, Member Accounts** — default **ON**

Three approval methods work for every module:

1. **Manual review** — approve or reject an item individually, with an optional note.
2. **Approve All Pending** — approve every pending item in one module or across all modules, after a confirmation.
3. **Auto-approve switch** — ON publishes new items immediately; OFF holds new items as pending until someone approves them.

Role rules: **Admin** and **Super Admin** can change switches. **Editors** see the switches locked, but can still approve/reject individual items and use Approve All Pending. Every switch change and approval decision is written to the audit log.

Behavior notes:

- The switch applies to new submissions, including content created from the Admin Dashboard. A requested draft, archived or rejected status is kept as-is; explicit pending stays pending.
- When Member Accounts is **OFF**, new registrations are saved as pending without a token; member sign-in is blocked ("awaiting administrator approval") until an admin or editor approves the account. Rejected accounts cannot sign in. Accounts created by a Super Admin in **Users & Roles** are created pre-approved, and the first Super Admin is never gated.
- Pending and rejected items are hidden from public APIs, and member interactions (comments, likes, votes, session registration) are limited to approved items.
- Automated live feed syncs (science news, OpenAlex journals, external press feeds and Jobs & Exams RSS items) are not gated and stay approved.
- Existing published content is not re-reviewed when the schema is applied; only new items follow the switch. Pending items appear in **Approval Control** until approved or rejected; rejected items stay hidden and can be reopened from that module's own admin tab by changing the item's status.

## Admin-managed public content

Administrators, super admins and editors can manage the following from the Admin Dashboard. Public pages only show published and approved records.

- **Programs & Projects** tab: create science programs (title, category, summary, description, location, start/end dates, registration URL, cover image and PDF/DOC/DOCX/TXT brochure upload up to 15 MB) and student projects (students, school, district, class/grade, category, mentor, year, summary, description, cover image and project file up to 15 MB). Public: **Programs** and **Projects** pages, plus highlights on the homepage.
- **Press Releases** tab: create press releases with a unique lowercase slug, publication date/time, category, location, summary, body, cover image and PDF attachment. Public: **Press Releases** page with full-release detail view; live TNSF announcements and news coverage from external feeds are merged into the same list, labelled with their source, and link to the original article. Published admin releases also feed the scrolling ticker.
- **Homepage & Academy** tab: manage the homepage **history timeline** entries, **members** directory, **Dr. Anu Keerthana Academy** government-exam profile (also shown on **Jobs & Exams**), and custom **scrolling ticker headlines**. Ticker headlines are combined with published press releases, science feed items and notifications. The public history timeline ships with six verified milestones from public TNSF records; `database/postgres/seed-verified-timeline.sql` is idempotent and re-applies them if the table is empty.
- **Approval Control** tab: per-module auto-approval switches (Admin/Super Admin only), pending counts and per-module pending lists, individual approve/reject, per-module **Approve N Pending** and a global **Approve All Pending** action. Pending counts also appear in the sidebar badge and Overview.
- **Journal Approvals** tab: review pending member journal submissions, open the manuscript in Google Drive or expand the extracted manuscript text, then approve and publish or reject with a note. Overview shows pending counts. Published member articles show an **Open manuscript in Google Drive** button and the extracted manuscript text.
- Public **Home** includes the history timeline, members, activity highlights, and **Latest Scientific Happenings Around the World** with global science source links. Uploaded files are stored under `backend/uploads` and served from `/uploads`.

Run `npm run cleanup:demo` to remove old placeholder/sample rows created by earlier demo seeds from programs, student projects, press releases, timeline, members, academy profile, science items, journals, opportunities, live sessions, contests, videos, community posts, notifications, ticker headlines, articles and issues. The script is safe to run repeatedly and matches rows flagged `is_sample_data` or known seeded sample slugs/titles. Use `npm run cleanup:demo -- --dry-run` to preview counts without deleting anything. Demo seeding is disabled so placeholder content cannot be added back; real TNSF content is managed from the Admin Dashboard and public empty states stay clean.

## Live external feeds (free, no API key required)

The backend fetches free, public external data on the server with timeouts, caching and graceful failure. Existing admin/member data is never overwritten and nothing is fabricated when a source is unavailable.

- **Science news** — NASA (`https://www.nasa.gov/feed/`), ScienceDaily (`https://www.sciencedaily.com/rss/all.xml`), Phys.org (`https://phys.org/rss-feed/`), Nature (`https://www.nature.com/nature.rss`) and WHO (`https://www.who.int/rss-feeds/news-english.xml`). RSS 2.0, RDF and Atom formats are parsed, HTML summaries are stripped, categories are mapped to the eight science dashboard categories, and items are upserted into `science_items` by source URL. Live items are shown in the science dashboard and automatically in `/api/headlines` (the scrolling ticker) alongside admin ticker headlines, published press releases and notifications. They are labelled as live feed items and link to the original source.
- **Science journals** — OpenAlex Sources API (`https://api.openalex.org/sources`, journals sorted by works count). Journals are stored in `journal_entries` and deduplicated by `openalex_id`. A free `OPENALEX_API_KEY` is optional (anonymous requests share a small daily limit); `OPENALEX_MAILTO` is optional too.
- **Jobs & Exams** — admin-created opportunities remain primary. `OPPORTUNITY_FEED_URLS` accepts comma-separated free RSS/Atom feed URLs; when left empty, two public job RSS feeds are used by default (FreeJobAlert and IndGovtJobs). Feed items are keyword-filtered (job, exam, recruitment, notification, vacancy, result, admit card, fellowship, scholarship, internship, etc.), labelled as live feed items, show the feed source name and link to the original article, and are cached in memory for 45 minutes (configurable 30–60 minutes). A failing or slow feed never breaks admin entries, the public page or the API; when both admin and feed sources are empty, a clean empty state is shown.
- **Press & announcements** — admin press releases are merged with live external feeds: the official TNSF announcements feed (`https://tnsf.co.in/category/announcements/feed/`) and Bing News coverage for `Tamil Nadu Science Forum`. Feed items are labelled **TNSF Official Announcement** or **TNSF in the News**, carry their source name and date, and open the original article in a new tab (Bing News redirect links are unwrapped to the publisher URL). Live press items can be filtered by category and search text alongside admin releases. `PRESS_FEED_URLS` overrides the default feeds; `PRESS_FEED_REFRESH_MINUTES` (45 default, 5–1440) and `PRESS_FEED_TIMEOUT_MS` (8000 default, 500–30000) control caching and timeouts.

Refresh behavior:

- Science feeds refresh on API startup and every `SCIENCE_FEED_REFRESH_MINUTES` (default 30). OpenAlex refreshes on startup and every `OPENALEX_REFRESH_MINUTES` (default 360).
- Admins, super admins and editors can force a refresh from **Admin Dashboard → Overview & Analytics → Live External Feeds** using the **Refresh Science News**, **Refresh Journals (OpenAlex)**, **Refresh Jobs & Exams Feed** and **Refresh Press Feeds** buttons. These call `POST /api/admin/science-feed/refresh`, `POST /api/admin/journals/refresh`, `POST /api/admin/opportunities/refresh` and `POST /api/admin/press-releases/refresh` and require staff authentication. Refresh actions are recorded in the audit log.
- The public site refreshes live science, jobs, journals, press and ticker data every 30 minutes while open and after a manual page reload.
- If there is no internet access, the server still starts and every page/API works with cached rows or clean empty states. Failed refreshes keep previously stored rows and never show sample/fake content.

Environment variables (see `backend/.env.example` and `.env.example`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `LIVE_FEEDS_ENABLED` | `true` | Set to `false` to disable all external feed and OpenAlex fetching |
| `SCIENCE_FEED_NASA_URL`, `SCIENCE_FEED_SCIENCEDAILY_URL`, `SCIENCE_FEED_PHYSORG_URL`, `SCIENCE_FEED_NATURE_URL`, `SCIENCE_FEED_WHO_URL` | public feed URLs above | Override or clear individual science feed URLs |
| `SCIENCE_FEED_REFRESH_MINUTES` | `30` | Auto-refresh interval (5–1440 minutes); use 30–60 for normal operation |
| `SCIENCE_FEED_TIMEOUT_MS` | `10000` | Per-request timeout for science feeds (500–30000 ms) |
| `OPENALEX_ENABLED` | `true` | Set to `false` to skip OpenAlex journal syncing |
| `OPENALEX_API_URL` | `https://api.openalex.org/sources` | OpenAlex sources endpoint |
| `OPENALEX_API_KEY` | empty | Optional free OpenAlex API key |
| `OPENALEX_MAILTO` | empty | Optional contact email parameter for OpenAlex |
| `OPENALEX_PAGES` | `2` | Number of OpenAlex result pages (1–5, 100 per page) |
| `OPENALEX_TIMEOUT_MS` | `10000` | OpenAlex request timeout (500–30000 ms) |
| `OPENALEX_REFRESH_MINUTES` | `360` | OpenAlex auto-refresh interval (30–1440 minutes) |
| `OPPORTUNITY_FEED_URLS` | FreeJobAlert + IndGovtJobs public RSS feeds | Optional comma-separated RSS/Atom URLs for Jobs & Exams; empty uses the defaults |
| `OPPORTUNITY_FEED_REFRESH_MINUTES` | `45` | Opportunity feed cache duration (30–60 minutes) |
| `OPPORTUNITY_FEED_TIMEOUT_MS` | `8000` | Per-request timeout for opportunity feeds (500–30000 ms) |
| `PRESS_FEED_URLS` | TNSF announcements feed + Bing News query | Optional comma-separated RSS/Atom URLs for Press & announcements; empty uses the defaults |
| `PRESS_FEED_REFRESH_MINUTES` | `45` | Press feed cache duration (5–1440 minutes) |
| `PRESS_FEED_TIMEOUT_MS` | `8000` | Per-request timeout for press feeds (500–30000 ms) |

Existing `.env` files with legacy `SCIENCE_NEWS_API_URL` / `SCIENCE_NEWS_API_KEY` entries can remove them; those variables are no longer used. Apply the updated `database/postgres/schema.sql` before starting the upgraded backend so the new feed columns and unique indexes exist.

## Journal plagiarism check — Tanglish guide

1. Admin dashboard-la **Articles & Issues** open pannu. Article title, abstract, full manuscript text fill pannu.
2. **Check manuscript overlap** click pannu. Manuscript text screening form-ku varum. **Run screening** click pannu. Minimum 40 words venum. **Return to article form** click pannina previous form values irukkum.
3. Already saved article-na **Originality Screening → Manuscript source** dropdown-la article select pannu. Full text irundha adhaiyum, illaina abstract-aiyum compare pannum. Article thannaiye compare pannaadhu. Recent articles-ku Overview-la **Check overlap** shortcut irukku.
4. Report-la manuscript coverage, matched word count, checked source count, source links, matching passages paakalaam. **100 words-la 20 words match** aana **20% coverage**. Orey words rendu source-la match aanaalum overall count-la once dhaan serum. Source link pudhu tab-la open aagum.
5. Archive-la published articles irukkanum. Most recent 5,000 published articles varaikkum check pannum. Minimum five consecutive matching words thevai. Top ten sources, ovvoru source-kum maximum three passage examples kaattum. Quotation, citation, common phrase ellam match aagalaam. Editor evidence paarthu publication decision edukkanum. Internet-wide search, external journal-directory links, PDF/DOCX extraction indha check-la cover aagaadhu.

Local archive screening runs without a key. Editors can select Include a Quetext plagiarism report to send the manuscript for external checking. Run screening again to resume a pending report.

## Architecture
Single React/Vite frontend (5173), public at / and admin at /admin -> Express API (8000) -> PostgreSQL 16. Admin screening -> local comparison -> optional Quetext scan -> report. Existing roles, journal articles, posts, videos, contests, opportunities, live sessions retained. Public and admin modules live in frontend/src/public and frontend/src/admin with separate styles loaded only for their respective routes. Both share a single package, Vite server and production build. Configure SPA fallback to index.html for /admin and /article/* on your hosting service. Netlify and Vercel fallback files are included. Passwords are stored with Web Crypto PBKDF2-HMAC-SHA256 (100,000 iterations, per-user random salt); existing bcrypt hashes still verify and are transparently upgraded to PBKDF2 on the next successful sign-in.

## Docker alternative
After setting backend/.env, `$env:POSTGRES_PASSWORD`, and the escaped Docker `$env:DATABASE_URL`, run `docker compose -f database/postgres/docker-compose.yml up -d` to start PostgreSQL, then `docker compose up -d --build` to start the API; `docker compose exec api node src/scripts/seedAdmin.js` seeds admin. Run the frontend dev server locally after npm setup. Docker uses persistent volumes. Do not expose PostgreSQL publicly.

## Member uploads and access

Visitors can read published content. Sign in to share a YouTube short video link, post, comment, report, react, vote or register for a session. Short videos accept YouTube links only (`youtube.com/watch?v=`, `youtu.be/`, `youtube.com/shorts/`, `youtube.com/live/` or `/embed/` links are normalised to a canonical watch URL); non-YouTube URLs and video file uploads are rejected with a clear error. The API checks the active account before processing submissions and takes contributor details from that account. Member journal articles always wait for approval (the Journal Articles switch defaults OFF). Posts, comments and video submissions publish immediately after the server checks them while their module switch is ON, and wait as pending while it is OFF. When Member Accounts is OFF, new registrations must be approved before the member can sign in. Previously queued items keep their review status. Staff can still act on reports. Successful logout revokes the current session on the server.

## Local verification and deployment

Run `npm test` after installing dependencies. The suite covers guest access, profanity filtering and originality screening. The upload and login flow should be verified locally against PostgreSQL and Chromium before production cutover. Frontend dependencies retain their lockfile; backend dependencies are installed from package.json and npm recreates the backend lockfile during setup. For a separate production API, set VITE_API_BASE in frontend/.env before building and configure persistent storage for backend uploads. Password reset and verification emails still need a mail provider for production delivery.

## Automatic profanity removal

The server rejects member submissions containing a blocked word before publication. Profile bios and separate staff editorial forms retain their existing cleanup behavior. Your uploaded dictionary is included at `backend/src/data/badwords.json`. It has 384 English, 317 Tamil and 374 Tanglish entries. The backend loads all three lists alongside the built-in words at startup. To edit the list, keep the JSON format and restart the API. Entries apply as complete words or phrases, ignoring case. Single-letter scientific unit symbols such as L and W are not filtered; review the list for your journal before using it on manuscripts. On staff forms using automatic cleanup, users receive a removal notice when words are removed. Configure `MODERATION_EXTRA_WORDS` in `backend/.env` with comma-separated additional words and restart the backend. No LLM key is needed. Authentication credentials, URLs and identifiers are untouched. Existing database records, uploaded media/PDF contents, unlisted variants and contextual harassment are not automatically cleaned. Whole-word matching reduces but does not eliminate false positives; editors should review scientific quotations. Run `npm test` for offline tests.
