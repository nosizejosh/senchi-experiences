"""numbers.json conflicts: union both sides' lists, keeping the incoming order and slotting each extra number after its neighbour."""
import re,json
p='docs/test-plans/numbers.json'; s=open(p).read()
def merge(t,o):
    out=list(t)
    for i,x in enumerate(o):
        if x in out: continue
        prev=next((o[j] for j in range(i-1,-1,-1) if o[j] in out),None)
        out.insert(out.index(prev)+1 if prev else 0,x)
    return out
def fix(m):
    o=m.group(1); t=m.group(2)
    lab=re.match(r'\s*"(\w+)":',t).group(1)
    a=json.loads(re.search(r'\[.*\]',o).group(0)); b=json.loads(re.search(r'\[.*\]',t).group(0))
    indent=re.match(r'(\s*)',t).group(1); comma=',' if t.rstrip().endswith(',') else ''
    return f'{indent}"{lab}": '+json.dumps(merge(b,a),ensure_ascii=False).replace('","','", "')+comma+'\n'
s=re.sub(r'<<<<<<< [^\n]*\n(.*?)=======\n(.*?)>>>>>>> [^\n]*\n',fix,s,flags=re.S)
json.loads(s); open(p,'w').write(s); print('ok')
