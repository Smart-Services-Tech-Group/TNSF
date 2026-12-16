# TNSF PostgreSQL foundation

This is an additive SQL foundation for the existing TNSF application. It does **not** switch the Express API from Mongoose to PostgreSQL yet, and it does not modify or delete MongoDB data.

## Included
- `schema.sql`: normalized PostgreSQL schema for accounts, journal/issues/articles, community, science feed, opportunities, journal directory, live sessions, videos, contests, notifications, audit logs, revoked JWT sessions and Quetext scan tracking.
- `docker-compose.yml`: standalone PostgreSQL 16 service with a named persistent volume and loopback-only port binding.

## Start a local PostgreSQL database

1. Install Docker Compose.
2. Set a strong password in your shell (do not commit it):
   ```sh
   export POSTGRES_PASSWORD='replace-with-a-long-random-secret'
   docker compose -f database/postgres/docker-compose.yml up -d
   ```
3. Apply the schema:
   ```sh
   docker compose -f database/postgres/docker-compose.yml exec -T postgres psql -U tnsf -d tnsf < database/postgres/schema.sql
   ```
4. Verify:
   ```sh
   docker compose -f database/postgres/docker-compose.yml exec postgres psql -U tnsf -d tnsf -c "\\dt"
   ```

Connection string for a local host process:
`postgresql://tnsf:<password>@localhost:5432/tnsf?schema=public`

## Migration safety and next steps

- Keep the existing `MONGODB_URI`, MongoDB service and upload volume intact while validating PostgreSQL.
- The `legacy_mongo_id` columns preserve the original Mongo ObjectId strings during a future import. The importer must maintain an ObjectId-to-UUID map and import parent records before dependents.
- Export a tested MongoDB backup before any data import. Compare source/destination row counts and verify password hashes, user roles, publication state, nested comments/reports, registration data, votes, and audit history.
- Do not copy MongoDB ObjectIds directly into UUID columns. Generate UUIDs and retain the old IDs in `legacy_mongo_id`.
- Do not deploy the API against this database yet: `backend/src/server.js`, `models.js`, `middleware.js`, `config.js` and both seed scripts still use Mongoose. A safe API migration needs a separate implementation and endpoint-by-endpoint tests before cutover.
- The schema intentionally normalizes arrays and embedded records into child tables. Review unique-vote and like identity rules against the production business rules before migrating those rows.
- The schema is designed for repeatable local initialization; it uses `IF NOT EXISTS` and named indexes. For production lifecycle management, introduce versioned migration files and a migration runner before deployment.
