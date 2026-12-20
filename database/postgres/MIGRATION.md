# TNSF MongoDB to PostgreSQL migration

The application runtime and seed scripts use PostgreSQL. MongoDB is no longer a runtime dependency. The PostgreSQL schema preserves the former model fields and stores MongoDB ObjectIds in each table's `legacy_mongo_id` column so existing relationships can be mapped.

## 1. Back up and export MongoDB collections

Do not delete or modify the MongoDB database. Export JSON files first. Set `MONGODB_URI` in your local PowerShell session (do not paste it into chat or commit it).

Run from the repository root:

```powershell
$export = Join-Path (Get-Location) "backend\mongo-export"
New-Item -ItemType Directory -Force -Path $export | Out-Null

$mongoexport = "C:\Program Files\MongoDB\Tools\100\bin\mongoexport.exe"
if (!(Test-Path $mongoexport)) { $mongoexport = "mongoexport" }

$collections = @(
  @{ Collection = "users"; File = "users.json" },
  @{ Collection = "issues"; File = "issues.json" },
  @{ Collection = "articles"; File = "articles.json" },
  @{ Collection = "communityposts"; File = "communityPosts.json" },
  @{ Collection = "scienceitems"; File = "scienceItems.json" },
  @{ Collection = "opportunities"; File = "opportunities.json" },
  @{ Collection = "journalentries"; File = "journalEntries.json" },
  @{ Collection = "livesessions"; File = "liveSessions.json" },
  @{ Collection = "contests"; File = "contests.json" },
  @{ Collection = "shortvideos"; File = "shortVideos.json" },
  @{ Collection = "notificationitems"; File = "notifications.json" },
  @{ Collection = "auditlogs"; File = "auditLogs.json" },
  @{ Collection = "revokedsessions"; File = "revokedSessions.json" }
)

foreach ($item in $collections) {
  & $mongoexport --uri $env:MONGODB_URI --collection $item.Collection --jsonArray --out (Join-Path $export $item.File)
  if ($LASTEXITCODE -ne 0) { throw "Export failed for collection $($item.Collection). Check the collection name and MongoDB connection." }
}
```

If your MongoDB collection names differ, change only the `Collection` values. Keep the destination filenames as shown.

## 2. Apply the PostgreSQL schema

Make sure PostgreSQL is running and `DATABASE_URL` is configured in `backend/.env`. From the repository root:

```powershell
docker compose -f database/postgres/docker-compose.yml up -d
Get-Content database/postgres/schema.sql -Raw | docker compose -f database/postgres/docker-compose.yml exec -T postgres psql -U tnsf -d tnsf
```

If your PostgreSQL container has a different name, use the container name shown by `docker ps`. The schema is additive; it does not delete the MongoDB database.

## 3. Import the exported records

```powershell
Set-Location backend
npm.cmd install
npm.cmd run db:import-mongo-json
```

The importer reads `backend/mongo-export/*.json`, preserves original MongoDB ObjectIds in `legacy_mongo_id`, and maps references between users, issues, articles, posts, sessions, contests, videos, notifications, and audit logs.

You can pass a different export directory:

```powershell
npm.cmd run db:import-mongo-json -- "D:\path\to\mongo-export"
```

## 4. Verify

```powershell
npm.cmd run db:check
node --check src/server.js
node --check src/scripts/importMongoJson.js
node --test
```

Compare record counts in MongoDB and PostgreSQL before switching production traffic. Keep the MongoDB backup until the PostgreSQL application and all data have been verified.

## Data model mapping

- MongoDB embedded article authors, keywords, and references → `article_authors`, `article_keywords`, `article_references`.
- Community post likes, comments, and reports → `post_likes`, `post_comments`, `post_reports`.
- Live-session registered attendees → `session_registrations`.
- Video comments and reports → `video_comments`, `video_reports`.
- Contest voter fingerprints → `contest_votes`.
- User research areas → `user_research_areas`.
- Revoked JWT sessions → `revoked_sessions`.

The JSON importer requires a valid PostgreSQL schema and a running PostgreSQL instance. It is designed to be re-runnable by legacy MongoDB ID for the main model records; always keep a backup and validate counts before production cutover.
