#!/bin/bash
# renum.sh <old sql path> <name>: during a merge, keep the incoming migration history and regenerate this branch's migration on top
set -e
cd "$(git rev-parse --show-toplevel)"
old=$1; name=$2
[ -f /tmp/orig_$name.sql ] || cp $old /tmp/orig_$name.sql
# The incoming meta exactly: its journal and snapshots, nothing of ours
for f in supabase/migrations/meta/*.json; do git cat-file -e MERGE_HEAD:$f 2>/dev/null || git rm -qf --cached $f 2>/dev/null || true; git cat-file -e MERGE_HEAD:$f 2>/dev/null || rm -f $f; done
git checkout MERGE_HEAD -- supabase/migrations/meta
git rm -qf $old 2>/dev/null || rm -f $old
npx drizzle-kit generate --config ./server/database/drizzle.config.ts --name $name 2>&1 | tail -1
new=$(ls supabase/migrations/*_$name.sql | tail -1); echo "new: $new"
diff /tmp/orig_$name.sql $new || true
# Drizzle regenerates only what the schema declares: a line the chat added by hand (RLS on, a policy) is put back, or the table would ship open
grep -hE '^(ALTER TABLE "[a-z0-9_]+" ENABLE ROW LEVEL SECURITY;|CREATE POLICY )' /tmp/orig_$name.sql | while IFS= read -r line; do
  stmt=${line%%--> statement-breakpoint}
  grep -qF "$stmt" "$new" || { printf '%s\n--> statement-breakpoint\n%s' "$(cat "$new")" "$stmt" > "$new.tmp" && mv "$new.tmp" "$new"; echo "kept by hand: $stmt"; }
done
