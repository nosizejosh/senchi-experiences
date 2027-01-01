#!/bin/bash
# datamig.sh <name>: register /tmp/orig_<name>.sql as the next migration by hand (a data-only migration drizzle can't generate)
cd "$(git rev-parse --show-toplevel)"
name=$1
last=$(ls supabase/migrations/*.sql | xargs -n1 basename | sort | tail -1 | cut -c1-4)
next=$(printf "%04d" $((10#$last + 1)))
cp /tmp/orig_$name.sql supabase/migrations/${next}_$name.sql
python3 - "$next" "$name" "$last" <<'PY'
import json,uuid,time,sys
nxt,name,last=sys.argv[1],sys.argv[2],sys.argv[3]
j=json.load(open('supabase/migrations/meta/_journal.json'))
j['entries'].append({'idx':int(nxt),'version':'7','when':int(time.time()*1000),'tag':f'{nxt}_{name}','breakpoints':True})
json.dump(j,open('supabase/migrations/meta/_journal.json','w'),indent=2)
s=json.load(open(f'supabase/migrations/meta/{last}_snapshot.json')); s['prevId']=s['id']; s['id']=str(uuid.uuid4())
json.dump(s,open(f'supabase/migrations/meta/{nxt}_snapshot.json','w'),indent=2)
print(f'new: supabase/migrations/{nxt}_{name}.sql (data migration, by hand)')
PY
