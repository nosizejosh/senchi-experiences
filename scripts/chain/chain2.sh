#!/bin/bash
# chain2.sh <prev> <branch>...: like chain.sh, but branches named in $LOCAL keep their local head (pushed work not yet on origin)
cd "$(git rev-parse --show-toplevel)"
prev=$1; shift
for b in "$@"; do
  git reset -q --hard; git clean -fdq -e node_modules -e .output -e .nuxt
  if echo " $LOCAL " | grep -q " $b "; then git checkout -q $b || exit 1; else git checkout -q -B $b origin/$b || { echo "checkout failed $b"; exit 1; }; fi
  [ "$(git branch --show-current)" = "$b" ] || { echo "not on $b"; exit 1; }
  if git merge-base --is-ancestor $prev HEAD; then echo "ok $b (already has $prev)"; prev=$b; continue; fi
  git merge --no-ff $prev -m "Merge $prev into $b (merge chain)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" >/dev/null 2>&1
  for f in $(git diff --name-only --diff-filter=U); do
    case $f in
      docs/unreleased.md|docs/learnings.md) python3 scripts/chain/keepboth.py $f >/dev/null ;;
    esac
  done
  python3 scripts/chain/fixgroups.py 2>/dev/null
  for f in $(git diff --name-only --diff-filter=U); do case $f in supabase/*|docs/unreleased.md|docs/learnings.md) ;; *) git checkout --conflict=diff3 -- "$f" 2>/dev/null && python3 scripts/chain/linewise.py "$f" >/dev/null && python3 scripts/chain/charmerge.py "$f" | grep -v 'left 0';; esac; done
  if git diff --name-only HEAD MERGE_HEAD 2>/dev/null | grep -qE 'wording.ts|privacy'; then scripts/chain/privver.sh | tail -2; git add layers/themes/shared/utils/wording.ts; fi
  for f in $(git diff --name-only --diff-filter=U); do grep -q '^<<<<<<< ' $f 2>/dev/null || git add $f; done
  left=$(git diff --name-only --diff-filter=U)
  if [ -n "$left" ]; then echo "STOP at $b, conflicts: $left"; exit 2; fi
  if git rev-parse -q --verify MERGE_HEAD >/dev/null; then git commit -q --no-edit; fi
  git grep -l '^<<<<<<< ' -- docs scripts layers server app tests .github 2>/dev/null | head -1 | grep -q . && { echo "markers left in $b"; exit 3; }
  echo "ok $b"; prev=$b
done
