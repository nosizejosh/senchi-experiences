"""Tidy docs/unreleased.md after a keep-both merge: one block per group heading, blank line between groups."""
import re
p='docs/unreleased.md'; s=open(p).read()
head, sep, body = s.partition('## Unreleased\n')
blocks=[]; cur=None; pre=[]
for line in body.split('\n'):
    if re.match(r'\*\*[^*]+\*\*', line):
        key=line.strip()
        cur=next((b for b in blocks if b[0]==key),None)
        if cur is None: cur=[key,[]]; blocks.append(cur)
    elif cur is None:
        if line.strip(): pre.append(line)
    elif line.strip():
        if line not in cur[1]: cur[1].append(line)
blocks.sort(key=lambda b: b[0].startswith("**Retest"))
out=head+sep+'\n'+('\n'.join(pre)+'\n\n' if pre else '')+'\n\n'.join(k+'\n'+'\n'.join(v) for k,v in blocks)+'\n'
open(p,'w').write(out)
