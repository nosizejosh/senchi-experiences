"""Resolve diff3 conflict blocks line by line when both sides have the same number of lines: take whichever side changed each line.
A line both sides changed is left as a conflict. Usage: git checkout --conflict=diff3 F; python3 linewise.py F"""
import re,sys
p=sys.argv[1]; s=open(p).read(); left=0
def fix(m):
    global left
    o,b,t=m.group(1).split('\n'),m.group(2).split('\n'),m.group(3).split('\n')
    if not (len(o)==len(b)==len(t)): left+=1; return m.group(0)
    out=[]
    for oo,bb,tt in zip(o,b,t):
        if oo==bb: out.append(tt)
        elif tt==bb or tt==oo: out.append(oo)
        else: left+=1; return m.group(0)
    return '\n'.join(out)
s2=re.sub(r'<<<<<<< [^\n]*\n(.*?)\|\|\|\|\|\|\| [^\n]*\n(.*?)=======\n(.*?)>>>>>>> [^\n]*\n', fix, s, flags=re.S)
open(p,'w').write(s2); print(p,'blocks left',left)
