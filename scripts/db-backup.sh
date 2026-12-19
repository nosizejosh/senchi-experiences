#!/usr/bin/env bash
# Production's nightly encrypted backup (#579, D244, D245): dumps the app's
# schemas straight into age, encrypted to Josh's public key, so the dump is
# never on disk unencrypted. Fails (exit 1) on a missing setting, an empty or
# unreadable dump, or a dump without the booking data, and prints only
# counts: never a table's contents or the connection string.
#
#   DATABASE_URL=… AGE_RECIPIENT=age1… scripts/db-backup.sh <out.dump.age>
#
# Restore: docs/code/42-production.md, "Restoring the nightly backup".
set -euo pipefail

out="${1:-}"
[ -n "$out" ] || { echo "::error::Say where to write the backup: scripts/db-backup.sh <out.dump.age>"; exit 1; }
[ -n "${DATABASE_URL:-}" ] || { echo "::error::DATABASE_URL is missing"; exit 1; }
[[ "${AGE_RECIPIENT:-}" == age1* ]] || { echo "::error::AGE_RECIPIENT must be the backup's public key (age1…)"; exit 1; }
# Fewer tables than this means the wrong or an empty database (there are about 80)
min_tables="${MIN_TABLES:-40}"

tables=$(psql "$DATABASE_URL" -X -tAc "select count(*) from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'")
[ "$tables" -ge "$min_tables" ] || { echo "::error::The database has $tables tables in public, fewer than $min_tables: the wrong or an empty database"; exit 1; }

work="$(mktemp -d)"
toc="$work/toc"
trap 'rm -rf "$work"' EXIT
mkfifo "$work/copy"
# The table of contents is read from a copy of the stream as it passes: names only, never rows
pg_restore --list < "$work/copy" > "$toc" &
lister=$!
# The app's own schemas only: Supabase's (auth, storage, …) come with any new project, and
# pg-boss rebuilds its own when the server starts (a restored queue could send a message twice).
# With their grants: the app's role reads through rls.* only because of them (0001_rls_foundation.sql)
pg_dump "$DATABASE_URL" --format=custom --no-owner --lock-wait-timeout=2min --schema=public --schema=drizzle --schema=rls \
  | tee --output-error=warn-nopipe "$work/copy" \
  | age --encrypt --recipient "$AGE_RECIPIENT" --output "$out"
wait "$lister" || { echo "::error::The dump couldn't be read back (pg_restore --list failed)"; exit 1; }

data=$(grep -c ' TABLE DATA ' "$toc" || true)
bytes=$(wc -c < "$out")
grep -q ' TABLE DATA public booking ' "$toc" || { echo "::error::The dump has no booking table: not a backup of production"; exit 1; }
[ "$data" -ge "$min_tables" ] || { echo "::error::The dump holds $data tables' data, fewer than $min_tables"; exit 1; }
[ "$bytes" -gt 1024 ] || { echo "::error::The encrypted backup is only $bytes bytes"; exit 1; }
# A count only, to check a restore against (docs/code/42-production.md)
bookings=$(psql "$DATABASE_URL" -X -tAc "select count(*) from booking")
echo "Backed up $data tables ($tables in public), $bookings bookings, $bytes bytes encrypted"
