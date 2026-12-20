# TNSF PostgreSQL database

PostgreSQL 16 is the only database used by TNSF. The Express API, authentication, admin tools, seed scripts, screening, and cached reports connect through the `pg` driver.

## Files

- `schema.sql` — normalized relational schema, constraints, indexes, and relationships.
- `docker-compose.yml` — PostgreSQL 16 with a persistent Docker volume.
- `MIGRATION.md` — setup and upgrade instructions for PostgreSQL.

## Start PostgreSQL

From the repository root in PowerShell:

```powershell
$secure = Read-Host "Enter a PostgreSQL password" -AsSecureString
$env:POSTGRES_PASSWORD = [System.Net.NetworkCredential]::new("", $secure).Password
docker compose -f database/postgres/docker-compose.yml up -d
```

Apply the schema:

```powershell
Get-Content database/postgres/schema.sql -Raw | docker compose -f database/postgres/docker-compose.yml exec -T postgres psql -U tnsf -d tnsf
```

## Configure the backend

Copy `backend/.env.example` to `backend/.env` and set `DATABASE_URL` to your PostgreSQL connection string. Also configure a strong `JWT_SECRET` and administrator credentials. Do not commit `.env`.

For a local PostgreSQL server, the URL format is:

```text
postgresql://tnsf:YOUR_URL_ENCODED_PASSWORD@127.0.0.1:5432/tnsf
```

## Run and verify

From `backend`:

```powershell
npm.cmd install
npm.cmd run db:check
node --test
npm.cmd start
```

The API health endpoint is `http://localhost:8000/api/health`. Confirm that `dbConnected` is true.

The database container uses a persistent volume named `tnsf_postgres_data`. Do not use `docker compose down -v` when you want to preserve database contents.
