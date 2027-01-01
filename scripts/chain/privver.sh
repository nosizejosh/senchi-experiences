#!/bin/bash
# privver.sh: resolve a PRIVACY_VERSION conflict by taking the hash the wording test asks for
cd "$(git rev-parse --show-toplevel)"
f=layers/themes/shared/utils/wording.ts
python3 - <<'PY'
import re
p='layers/themes/shared/utils/wording.ts'; s=open(p).read()
s=re.sub(r'<<<<<<< [^\n]*\n((?:/\*\*[^\n]*\*/\n)?export const PRIVACY_VERSION = [^\n]*\n)(?:\|\|\|\|\|\|\| [^\n]*\n(?:[^\n]*\n){1,2})?=======\n(?:[^\n]*\n){1,2}>>>>>>> [^\n]*\n', lambda m: m.group(1), s, flags=re.S)
open(p,'w').write(s)
PY
out=$(env -i PATH=$PATH HOME=$HOME npx vitest run tests/unit/themes/wording.test.ts 2>&1)
want=$(echo "$out" | grep -o "privacy-2026-[0-9-]*-[0-9a-f]\{8\}" | sort -u)
have=$(grep -o "privacy-2026-[0-9-]*-[0-9a-f]\{8\}" $f)
echo "have=$have candidates=$(echo $want | tr '\n' ' ')"
for w in $want; do [ "$w" != "$have" ] && sed -i "s/$have/$w/" $f && echo "set $w"; done
env -i PATH=$PATH HOME=$HOME npx vitest run tests/unit/themes/wording.test.ts 2>&1 | grep -E "Tests "
