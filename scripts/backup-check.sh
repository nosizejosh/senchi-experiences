#!/usr/bin/env bash
# Proves the nightly backup (#579, D245) against a local database: an empty
# database is refused; a real one is dumped and encrypted by db-backup.sh with
# a throwaway key, decrypted straight into pg_restore into a new database, and
# the app's role can still read it there (the grants came back, so row-level
# security works after a restore). Then that a night is skipped only when
# nothing but our own night jobs wrote (#1241, D466). Prints counts only.
#
#   DATABASE_URL=postgres://postgres:postgres@localhost:5432/senchi scripts/backup-check.sh
#
# Needs age and pg_dump/pg_restore at least the server's version. Creates and
# drops the databases backup_check_empty and backup_check_restore.
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is missing}"
here="$(cd "$(dirname "$0")" && pwd)"
admin="${DATABASE_URL%/*}/postgres"
work="$(mktemp -d)"
fails=0
ok() { echo "ok   $1"; }
bad() { echo "FAIL $1"; fails=$((fails + 1)); }
cleanup() {
  psql "$admin" -X -qc "drop database if exists backup_check_empty" -c "drop database if exists backup_check_restore" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

age-keygen -o "$work/key.txt" 2>/dev/null
recipient=$(grep -o 'age1[0-9a-z]*' "$work/key.txt")

psql "$admin" -X -qc "drop database if exists backup_check_empty" -c "create database backup_check_empty" 2>/dev/null
if DATABASE_URL="${DATABASE_URL%/*}/backup_check_empty" AGE_RECIPIENT="$recipient" "$here/db-backup.sh" "$work/empty.age" > "$work/empty.log" 2>&1; then
  bad "an empty database was backed up as if it were production"
else
  ok "an empty database is refused ($(grep -o 'fewer than [0-9]*' "$work/empty.log" | head -1))"
fi

out=$(DATABASE_URL="$DATABASE_URL" AGE_RECIPIENT="$recipient" "$here/db-backup.sh" "$work/backup.dump.age")
echo "$out"
head -c 21 "$work/backup.dump.age" | grep -q '^age-encryption.org/v1' && ok "the file is age-encrypted" || bad "the file isn't age-encrypted"
grep -q -a 'CREATE TABLE' "$work/backup.dump.age" && bad "the encrypted file has readable SQL in it" || ok "no readable SQL in the encrypted file"

# The restore guide's own steps: the roles first, then decrypt straight into pg_restore
for r in anon authenticated service_role rls_client; do psql "$admin" -X -qc "create role $r nologin" >/dev/null 2>&1 || true; done
psql "$admin" -X -qc "drop database if exists backup_check_restore" -c "create database backup_check_restore" 2>/dev/null
restore="${DATABASE_URL%/*}/backup_check_restore"
age --decrypt --identity "$work/key.txt" "$work/backup.dump.age" | pg_restore --no-owner --dbname "$restore" > "$work/restore.log" 2>&1 || true
errors=$(grep -c 'error:' "$work/restore.log" || true)
others=$(grep 'error:' "$work/restore.log" | grep -vc 'schema "public" already exists' || true)
[ "$others" = 0 ] && ok "restored with $errors error(s), only the expected 'schema public already exists'" || { bad "the restore had $others unexpected error(s)"; grep 'error:' "$work/restore.log" | grep -v 'schema "public"' | head -5; }

for t in booking theme product '"user"'; do
  a=$(psql "$DATABASE_URL" -X -tAc "select count(*) from $t"); b=$(psql "$restore" -X -tAc "select count(*) from $t")
  [ "$a" = "$b" ] && ok "$t: $b rows, as in the source" || bad "$t: $b rows restored, $a in the source"
done
# What the app does on every signed-in request (server/utils/db-rls.ts): switch to authenticated and ask rls.*
if psql "$restore" -X -tAc "begin; set local role authenticated; select rls.is_authenticated(), count(*) from theme; commit" > "$work/role.log" 2>&1; then
  ok "the app's role reads the restored database through rls.* (grants restored)"
else
  bad "the app's role can't use the restored database: $(grep -m1 -o "ERROR: .*" "$work/role.log")"
fi

# A night is skipped only when nothing but our own night jobs wrote (D466). In the restored copy, never the source
hash() { DATABASE_URL="$restore" "$here/db-fingerprint.sh"; }
event() { psql "$restore" -X -v ON_ERROR_STOP=1 -qc "insert into activity_event (id, level, kind, actor_kind, action) values (gen_random_uuid(), 'platform', 'system', '$1', 'backup.check')"; }
event job; event user
one=$(hash); two=$(hash)
[ -n "$one" ] && [ "$one" = "$two" ] && ok "the same database gives the same hash" || bad "two reads of the same database differ"
psql "$restore" -X -qc "update slot set updated_at = now() where id in (select id from slot limit 1)"; event job; two=$(hash)
[ "$one" = "$two" ] && ok "what the night jobs write doesn't change it" || bad "the night jobs alone change the hash: no night would ever be skipped"
event user; two=$(hash)
[ "$one" != "$two" ] && ok "something a person did changes it" || bad "a person's action left the hash the same: that night's backup would be skipped"
psql "$restore" -X -qc "update product set updated_at = now() where id in (select id from product limit 1)"; three=$(hash)
[ "$two" != "$three" ] && ok "a changed product changes it" || bad "a changed product left the hash the same"
if DATABASE_URL="${DATABASE_URL%/*}/no_such_database" "$here/db-fingerprint.sh" > "$work/none.log" 2>&1; then bad "a database that can't be read gave a hash"; else ok "a database that can't be read gives none, so that night backs up"; fi

[ "$fails" = 0 ] || { echo "$fails backup check(s) failed"; exit 1; }
echo "All backup checks passed"
