# Database Workflow

This document covers the database migration workflow using Drizzle ORM with local Supabase.

## Table of Contents

- [Overview](#overview)
- [Daily Workflow](#daily-workflow)
- [Schema Changes](#schema-changes)
- [Fresh Database Setup](#fresh-database-setup)
- [Important Rules](#important-rules)
- [Troubleshooting](#troubleshooting)

---

## Overview

We use **Drizzle ORM** for database schema management and migrations.

| Tool | Purpose |
|------|---------|
| `npm run db:generate` | Generate SQL migration from schema changes |
| `npm run db:migrate` | Apply pending migrations to database |
| `npm run db:studio` | Open Drizzle Studio to browse database |
| `npx supabase start` | Start local Supabase (database server) |
| `npx supabase stop` | Stop local Supabase |

**Key files:**
- `server/database/schema/` - Drizzle schema definitions
- `supabase/migrations/` - Generated SQL migration files
- `server/database/drizzle.config.ts` - Drizzle configuration

---

## Daily Workflow

### Starting Development

```bash
# 1. Start local Supabase (if not running)
npx supabase start

# 2. Start dev server
npm run dev
```

### Stopping Development

```bash
npx supabase stop
```

---

## Schema Changes

When you modify schema files in `server/database/schema/`:

```bash
# 1. Generate migration from schema changes
npm run db:generate

# 2. Apply migration to database
npm run db:migrate
```

**Example:** Adding a new table

1. Create schema file: `server/database/schema/myTable.ts`
2. Export from index: `server/database/schema/index.ts`
3. Run `npm run db:generate` - creates SQL in `supabase/migrations/`
4. Run `npm run db:migrate` - applies to database

### Manual SQL Migrations

Sometimes you need to write SQL that Drizzle can't generate (RLS policies, custom functions, etc.):

1. `npm run db:generate -- --custom --name descriptive_name`: an empty SQL file, its journal entry and its snapshot. Never add the entry by hand: without a snapshot the next migration is made on the wrong parent, and the migration guard fails it (#1133).
2. Write the SQL in the file.
3. `npm run db:migrate`: applies it.

### Numbers follow the merge order (#1133)

A migration's number is a count, not a name. drizzle-kit makes the next migration from the **highest-numbered** snapshot file, while databases run migrations by the journal's `when`; when the two orders differ, a migration can make another's tables a second time. So before the merge order is given, the Site chain:

1. gives each branch's migration its number in merge order: `node scripts/migration-renumber.mjs 0133_organisers 130`. It renames the SQL and the snapshot, rewrites the journal, and lists the files that still say the old number;
2. makes each one again on the branch below it: delete its SQL, snapshot and journal entry, run `npm run db:generate`, and put back what was written by hand (RLS, grants).

The migration guard (`scripts/migration-journal-guard.mjs`) fails a new entry whose `when` isn't later than the base branch's latest (D345), whose number isn't above the entry before it, or whose snapshot wasn't made on that entry's. Code never says a migration's number: a check that runs one reads it by name, `migrationSql('ask_help_rules')` from `scripts/lib/migration.mjs`.

---

## Fresh Database Setup

For a completely fresh local database:

### Option 1: Clean Tables Only (Recommended)

Run this SQL in Supabase Studio (http://127.0.0.1:8787 or via MCP):

```sql
-- Drop drizzle tracking
DROP SCHEMA IF EXISTS drizzle CASCADE;

-- Drop RLS helper schema
DROP SCHEMA IF EXISTS auth CASCADE;

-- Drop all application tables
DROP TABLE IF EXISTS jwks CASCADE;
DROP TABLE IF EXISTS audit_log CASCADE;
DROP TABLE IF EXISTS account CASCADE;
DROP TABLE IF EXISTS subscription CASCADE;
DROP TABLE IF EXISTS "user" CASCADE;
DROP TABLE IF EXISTS verification CASCADE;
DROP TABLE IF EXISTS file CASCADE;
```

Then apply migrations:

```bash
npm run db:migrate
```

### Option 2: Full Docker Reset

```bash
# Stop Supabase
npx supabase stop

# Remove Docker volumes (nuclear option)
docker volume rm $(docker volume ls -q | grep supabase)

# Start fresh
npx supabase start

# Apply migrations
npm run db:migrate
```

---

## Important Rules

### DO NOT use `supabase db reset`

**Why:** `supabase db reset` automatically applies SQL files from `supabase/migrations/` but uses its own tracking system, not Drizzle's `drizzle.__drizzle_migrations` table. This causes conflicts where:
- Tables exist (Supabase applied them)
- Drizzle thinks they don't (no record in its tracking table)
- `npm run db:migrate` fails with "table already exists"

### Always use Drizzle commands for migrations

| ✅ Use | ❌ Avoid |
|--------|----------|
| `npm run db:generate` | `supabase db reset` |
| `npm run db:migrate` | `supabase db push` |
| `npm run db:push` (for quick dev) | `supabase migration new` |

### Migration files are source of truth

- Commit migration files to git
- Don't manually edit generated SQL files
- Each developer runs `npm run db:migrate` after pulling changes

---

## Troubleshooting

### "relation already exists" error

The database has tables but Drizzle's tracking is out of sync.

**Fix:** Clean the database (see Fresh Database Setup above) and run `npm run db:migrate`.

### "permission denied for schema drizzle"

The postgres user doesn't have permissions on the drizzle schema.

**Fix:** Run in Supabase Studio:
```sql
GRANT ALL ON SCHEMA drizzle TO postgres;
GRANT ALL ON ALL TABLES IN SCHEMA drizzle TO postgres;
```

### Connection refused errors

Local Supabase isn't running.

**Fix:** Run `npx supabase start`

---

## Related Documentation

- [Database Schema](./02-database.md) - Schema details
- [Configuration](./08-configuration.md) - Environment setup
