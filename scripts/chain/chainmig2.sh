#!/bin/bash
# chain2 + renumber this branch's own migrations if they clash with the merged meta + keep journal `when` increasing + commit
cd "$(git rev-parse --show-toplevel)"
prev=$1; shift
for b in "$@"; do
  scripts/chain/chain2.sh $prev $b; rc=$?
  if [ $rc -eq 2 ]; then
    # supabase meta conflicts: resolve by regenerating own migrations on MERGE_HEAD's meta
    left=$(git diff --name-only --diff-filter=U | grep -v '^supabase/' )
    [ -n "$left" ] && { echo "REAL conflicts in $b: $left"; exit 2; }
    git checkout --theirs supabase/migrations/meta/_journal.json 2>/dev/null; git add supabase/migrations/meta 2>/dev/null
    own=$(comm -23 <(git ls-files supabase/migrations/*.sql | xargs -n1 basename | sort) <(git ls-tree --name-only MERGE_HEAD supabase/migrations/ | grep sql | xargs -n1 basename | sort))
    for f in $own; do name=${f#*_}; name=${name%.sql}; rm -f /tmp/orig_$name.sql; scripts/chain/renum.sh supabase/migrations/$f $name 2>&1 | grep "^new:"; n=$(ls supabase/migrations/*_$name.sql 2>/dev/null | tail -1); if [ -z "$n" ]; then scripts/chain/datamig.sh $name; else cp /tmp/orig_$name.sql $n; fi; done
    git add -A supabase
    git diff --name-only --diff-filter=U | grep -q . && { echo "STOP $b still conflicted"; exit 2; }
    scripts/chain/ckmark.sh >/dev/null || exit 3
    git commit -q --no-edit
  elif [ $rc -ne 0 ]; then exit $rc; fi
  python3 scripts/chain/whenfix.py && { git diff --quiet || git commit -qam "Migrations: journal order follows the merge order (#770)"; }
  prev=$b
done
