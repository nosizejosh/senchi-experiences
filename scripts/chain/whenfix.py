# Make every journal entry's `when` later than the one before it (#770, #800): drizzle applies only migrations later than the last applied
import json,sys
p='supabase/migrations/meta/_journal.json'; j=json.load(open(p)); e=j['entries']; changed=0
for a,b in zip(e,e[1:]):
    if b['when']<=a['when']:
        b['when']=a['when']+1000; changed+=1
if changed:
    json.dump(j,open(p,'w'),indent=2); open(p,'a').write('\n'); print(f'whenfix: {changed} entries moved later')
