"""Feature-map conflicts: union rows by their ID, the incoming side (theirs) winning where both have the ID. Prints what it did; check gap rows by hand."""
import re
p='docs/feature-map.md'; s=open(p).read()
def rid(l):
    m=re.match(r'\| ([A-Z]+[0-9]+) \|',l); return m.group(1) if m else l
def fix(m):
    o=[l for l in m.group(1).splitlines() if l.strip()]; t=[l for l in m.group(2).splitlines() if l.strip()]
    ids={rid(l) for l in t}; out=t+[l for l in o if rid(l) not in ids]
    print('kept', [rid(l) for l in out])
    return '\n'.join(out)+'\n'
s=re.sub(r'<<<<<<< [^\n]*\n(.*?)=======\n(.*?)>>>>>>> [^\n]*\n',fix,s,flags=re.S); open(p,'w').write(s)
