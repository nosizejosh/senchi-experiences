p='.github/workflows/smoke.yml'; s=open(p).read()
line='''          grep -q 'class="ds-ticket ticket"' /tmp/body; grep -q '<details' /tmp/body  # each stop in the design system's one ticket (#1072)\n'''
while '<<<<<<< ours\n' in s:
    a=s.index('<<<<<<< ours\n'); b=s.index('>>>>>>> theirs\n')+len('>>>>>>> theirs\n')
    block=s[a:b]
    assert 'ds-ticket ticket' in block, block[:300]
    s=s[:a]+line+s[b:]
open(p,'w').write(s)
