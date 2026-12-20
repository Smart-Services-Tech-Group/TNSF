# TNSF PostgreSQL database

PostgreSQL 16 is the application's database. The Express API, authentication middleware, admin tools, seed scripts, screening, and Quetext cache now use PostgreSQL. Mongoose is not used by the runtime.

## Files

- `schema.sql` — normalized SQL schema corresponding to the former MongoDB model fields, including related child tables and validation constraints.
- `docker-compose.yml` — PostgreSQL 16 with a persistent named volume, loopback-only host port, health check, and private API network.
- `MIGRATION.md` — export old MongoDB collections, apply the schema, import JSON data, and verify record counts.

## Start PostgreSQL on Windows

From the repository root, set the password in PowerShell and start the database:

```powershell
$env:POSTGRES_PASSWORD = "your-existing-postgres-password"
docker compose -f database/postgres/docker-compose.yml up -d
```

Copy `backend/.env.example` to `backend/.env` and set `DATABASE_URL` to:

```text
postgresql://tnsf:URL_ENCODED_PASSWORD@localhost:5432/tnsf
```

Apply or re-apply the schema safely:

```powershell
Get-Content database/postgres/schema.sql -Raw | docker compose -f database/postgres/docker-compose.yml exec -T postgres psql -U tnsf -d tnsf
```

Check the connection:

```powershell
Set-Location backend
npm.cmd install
npm.cmd run db:check
```

## Data migration

The SQL schema keeps each original MongoDB ObjectId in `legacy_mongo_id` and normalizes embedded arrays into child tables. To migrate existing MongoDB records, follow [MIGRATION.md](./MIGRATION.md). Keep the original MongoDB backup until the PostgreSQL row counts and application workflows are verified.

Do not run `docker compose down -v`; it deletes the persistent PostgreSQL data volume.
