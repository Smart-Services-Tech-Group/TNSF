# TNSF Worker API (Cloudflare Workers)

Port of `backend/` (Express + PostgreSQL) to Cloudflare Workers. The route handlers and SQL are kept
as-is from `backend/src/server.js` (copied to `src/app.js`); only the runtime plumbing changes:

- **Database**: Neon PostgreSQL through a Hyperdrive binding (`HYPERDRIVE`) and a per-request `pg` Client.
  Transactions that used `pool.connect()` reuse the request's Client (`db.js`). **Hyperdrive query caching must be
  disabled** (`caching.disabled: true` on the Hyperdrive config, via
  `wrangler hyperdrive update <id> --caching-disabled`); otherwise admin lists can serve stale cached reads for
  up to `max_age` seconds right after a create/update/delete.
- **Uploads**: R2 binding `UPLOADS` (bucket `tnsf-uploads`), served at `GET /uploads/:filename`.
  Without the binding, upload endpoints respond `503` and all JSON/URL features keep working.
  Short videos are YouTube links only (`POST /api/videos` rejects file uploads and non-YouTube URLs).
- **Feeds**: Cron Triggers run science feed refresh every 30 minutes and OpenAlex journal indexing every 6 hours.
  Jobs & Exams and Press/announcements feeds use the same in-memory TTL-cached services as the Express backend
  (public job RSS feeds and the tnsf.co.in announcements feed plus Bing News by default; override with
  `OPPORTUNITY_FEED_URLS` and `PRESS_FEED_URLS`).
- **Passwords**: Web Crypto PBKDF2-HMAC-SHA256 (`src/lib/password.js`, mirrored from `backend/src/password.js`).
  Format: `pbkdf2_sha256$100000$<salt>$<hash>`. Cloudflare's workerd rejects PBKDF2 iteration counts above
  **100000** (`NotSupportedError`), so keep `PBKDF2_ITERATIONS = 100000`. Legacy bcrypt hashes (`$2a$`/`$2b$`/`$2y$`)
  still verify with `bcryptjs` and are rehashed to PBKDF2 on the next successful login. bcrypt cost-12 logins on
  Workers Free could exceed CPU limits (~529 ms, intermittent 503 `exceededCpu`); PBKDF2 avoids that.
- **Approval control**: per-module auto-approval switches, pending queues, manual approve/reject and
  Approve All Pending for all 18 modules (`src/lib/approval.js` mirrored from `backend/src/approval.js`; routes in
  `src/app.js`). Only Admin and Super Admin can change switches; editors can still approve/reject/Approve All.
  Live feed syncs and the first Super Admin are never gated. Public reads filter approved/published rows only.
  Schema block in `database/postgres/schema.sql` must be applied to Neon before deploying.
- **Journal manuscripts**: member journal submissions (`POST /api/articles`) do not accept file uploads or pasted
  manuscript text. They require a public Google Docs or Google Drive `.txt` link (`src/lib/manuscriptDrive.js`,
  mirrored from `backend/src/manuscriptDrive.js`). The Worker downloads the text from Google (`fetch` is built in;
  no binding or env var needed), caps it at 400 KB / 100,000 characters with a 10-second timeout, stores the text in
  `articles.full_text` and the canonical link in `articles.manuscript_url`, and then runs the existing word-count,
  archive, bad-word and Quetext checks. Schema column `articles.manuscript_url` must be applied to Neon before deploy.
- **Rate limits**: in-memory, per-isolate approximation of the original express-rate-limit rules
  (login limiter: 20 attempts per 15 minutes; a deploy/isolate restart clears it).
- **API domain**: deployed at `https://tnsf-api.sstgtech.workers.dev` (Workers subdomain `sstgtech`), with the
  Pages frontend built using `VITE_API_BASE=https://tnsf-api.sstgtech.workers.dev/api` and `CORS_ORIGINS=https://tnsf.pages.dev`.
  The Pages project `tnsf` is also connected to GitHub (`smartservicestechgroupsstg-dev/TNSF`, branch `main`, root
  `frontend`, build `npm run build`), so every push triggers an automatic rebuild. Its Production **and** Preview
  `VITE_API_BASE` environment variables must stay set to `https://tnsf-api.sstgtech.workers.dev/api`; if they point to
  the old `tnsf-api.smartservicestechgroupsstg.workers.dev` URL, the auto-built bundle talks to the dead API and both
  the public and admin pages show fetch errors. Manual fallback:
  `$env:VITE_API_BASE='https://tnsf-api.sstgtech.workers.dev/api'; npm.cmd run build; npx.cmd wrangler pages deploy dist --project-name tnsf --branch main`.

## Bindings / vars / secrets

| Name | Type | Notes |
| --- | --- | --- |
| `HYPERDRIVE` | Hyperdrive (`4af2074e01654284abcfbfec1047424a`) | Points to Neon `tnsf-production`; query caching disabled |
| `UPLOADS` | R2 bucket (`tnsf-uploads`) | Commented out in `wrangler.jsonc` until R2 is activated on the account |
| `JWT_SECRET` | Secret | Set with `wrangler secret put JWT_SECRET` |
| `NODE_ENV`, `PUBLIC_SITE_URL`, `ADMIN_SITE_URL`, `CORS_ORIGINS`, ... | Vars | See `wrangler.jsonc` |

## Commands

```powershell
npm install
npm run check
npx wrangler dev                 # needs CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE
npx wrangler deploy
npx wrangler tail
```

Local smoke tests (read-only against any deployment; write tests only against a local/disposable DB):

```powershell
$env:TNSF_ADMIN_EMAIL='...'; $env:TNSF_ADMIN_PASSWORD='...'
node scripts/smoke.mjs https://tnsf-api.sstgtech.workers.dev
node scripts/smoke-write.mjs http://127.0.0.1:8789   # uses .wrangler-test.jsonc with local R2 simulation
```

Auth token lifecycle test (email verification + password reset preview tokens, only returned when
`NODE_ENV !== 'production'`; run against a local server started with `--var NODE_ENV:development`):

```powershell
node scripts/smoke-auth-dev.mjs http://127.0.0.1:8793
```

No outbound email provider is configured yet: production hides the preview tokens, so verification
and reset links are not delivered until a mail provider is wired in.

## Enabling R2 uploads

1. Activate R2 on the Cloudflare account (requires a payment method).
2. `npx wrangler r2 bucket create tnsf-uploads`
3. Uncomment `r2_buckets` in `wrangler.jsonc` and run `npx wrangler deploy`.
