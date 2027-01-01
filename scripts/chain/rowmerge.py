# rowmerge.py <file>: for conflicts where both sides changed the same table rows, apply ours' edits
# (relative to the merge base) onto theirs, row by row, matched by the row's first cell
import re,sys,subprocess,difflib
f=sys.argv[1]; P=r'<<<<<<< ([^\n]*)\n(.*?)=======\n(.*?)>>>>>>> ([^\n]*)\n'
mb=subprocess.run(['git','merge-base','HEAD','MERGE_HEAD'],capture_output=True,text=True).stdout.strip()
base=subprocess.run(['git','show',f'{mb}:{f}'],capture_output=True,text=True).stdout.splitlines()
key=lambda l:l.split('|')[1].strip() if l.startswith('|') else l
bykey={key(l):l for l in base}
s=open(f).read(); bad=False
def fix(m):
    global bad
    o=m.group(2).splitlines(); t=m.group(3).splitlines(); tk={key(l):i for i,l in enumerate(t)}
    out=list(t)
    for ol in o:
        k=key(ol); b=bykey.get(k)
        if k not in tk:
            out.append(ol); continue
        if b is None or ol==b: continue
        tl=out[tk[k]]; res=tl
        # apply each insertion/replacement ours made to base, anchored on the 40 chars before it
        for op,i1,i2,j1,j2 in reversed(difflib.SequenceMatcher(None,b,ol,autojunk=False).get_opcodes()):
            if op=='equal': continue
            anchor=b[max(0,i1-40):i1]; old=b[i1:i2]; new=ol[j1:j2]
            pos=res.find(anchor+old)
            if pos<0 or res.count(anchor+old)!=1: print('CANNOT place in',k,':',repr(new[:80])); bad=True; continue
            p=pos+len(anchor); res=res[:p]+new+res[p+len(old):]
        out[tk[k]]=res
    return '\n'.join(out)+'\n'
s=re.sub(P,fix,s,flags=re.S)
if bad: sys.exit(1)
open(f,'w').write(s); print('ok',f)
