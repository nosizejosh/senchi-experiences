#!/usr/bin/env bash
# One line that changes whenever a backup would hold something new (#1241,
# D466): the nightly backup skips a night when it is the same as the last
# one's. Reads PostgreSQL's own counts of rows written, never a row's
# contents, and prints only a hash of them.
#
#   DATABASE_URL=… scripts/db-fingerprint.sh
#
# Six tables are left out because our own jobs write them every day whether or
# not anyone was here: the calendar's newest day (slot, made again when the
# server starts), the daily check with Paystack, the event log and each day's
# count of it, and the rulebook's measures, worked out from the rest. What a person, an agent or Paystack did is still seen:
# the log's own rows for it are counted, and it writes other tables too.
# Errs towards a backup: a restarted or recovered database, counts set back
# to nothing, or a table rewritten or emptied all give a new line. So does a
# new daily job that writes a table not named here: no night is skipped again
# until it is.
set -euo pipefail
[ -n "${DATABASE_URL:-}" ] || { echo "DATABASE_URL is missing" >&2; exit 1; }
line=$(psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -tAc "
  select md5(concat_ws('|',
    pg_postmaster_start_time(),
    (select stats_reset from pg_stat_database where datname = current_database()),
    (select string_agg(concat_ws(':', s.schemaname, s.relname, c.relfilenode, s.n_tup_ins, s.n_tup_upd, s.n_tup_del), ',' order by s.schemaname, s.relname)
       from pg_stat_user_tables s join pg_class c on c.oid = s.relid
      where s.schemaname in ('public', 'drizzle', 'rls')
        and s.relname not in ('slot', 'payment_reconciliation', 'activity_event', 'activity_words', 'activity_digest', 'rule_measure')),
    (select concat_ws(':', count(*), max(written_at)) from public.activity_event where actor_kind <> 'job')))")
[[ "$line" =~ ^[0-9a-f]{32}$ ]] || { echo "no fingerprint came back" >&2; exit 1; }
echo "$line"
