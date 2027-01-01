"""Resolve every conflict block in a file by keeping both sides: develop's (theirs) first, then the branch's (ours)."""
import re, sys
p = sys.argv[1]; order = sys.argv[2] if len(sys.argv) > 2 else 'theirs-first'
s = open(p).read()
pat = re.compile(r'<<<<<<< [^\n]*\n(.*?)(?:\|\|\|\|\|\|\| [^\n]*\n.*?)?=======\n(.*?)>>>>>>> [^\n]*\n', re.S)
def fix(m):
    ours, theirs = m.group(1), m.group(2)
    return theirs + ours if order == 'theirs-first' else ours + theirs
s2, n = pat.subn(fix, s)
assert '<<<<<<<' not in s2 and '>>>>>>>' not in s2
open(p, 'w').write(s2); print(p, 'resolved', n)
