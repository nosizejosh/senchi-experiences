"""Resolve diff3 conflict blocks by merging both sides' edits to the base character by character, when the edits don't overlap.
Usage: git checkout --conflict=diff3 F; python3 charmerge.py F"""
import re,sys,difflib
def edits(b,x):
    return [(i1,i2,x[j1:j2]) for tag,i1,i2,j1,j2 in difflib.SequenceMatcher(None,b,x,autojunk=False).get_opcodes() if tag!='equal']
def merge(o,b,t):
    eo,et=edits(b,o),edits(b,t)
    et=[e for e in et if e not in eo]
    allx=sorted([(e,'o') for e in eo]+[(e,'t') for e in et], key=lambda z:(z[0][0],z[0][1]))
    out=[];pos=0;last_end=-1;last=None
    for (i1,i2,rep),side in allx:
        if i1<pos or (i1==pos and last and last[0]==i1 and i1==i2 and last[1]!=side and False): return None
        if i1<last_end: return None
        out.append(b[pos:i1]); out.append(rep); pos=i2; last_end=i2 if i2>i1 else i1; last=(i1,side)
    out.append(b[pos:]); return ''.join(out)
p=sys.argv[1]; s=open(p).read(); left=0
def fix(m):
    global left
    o,b,t=m.group(1),m.group(2),m.group(3)
    r=merge(o,b,t)
    if r is None:
        # theirs' edits all already present in ours (ours did the same and more): take ours
        if all(e[2] in o for e in edits(b,t)) and len(edits(b,t))>0: return o
        left+=1; return m.group(0)
    return r
s=re.sub(r'<<<<<<< [^\n]*\n(.*?)\|\|\|\|\|\|\| [^\n]*\n(.*?)=======\n(.*?)>>>>>>> [^\n]*\n', fix, s, flags=re.S)
open(p,'w').write(s); print(p,'blocks left',left)
