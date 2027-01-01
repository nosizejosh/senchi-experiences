#!/bin/bash
cd "$(git rev-parse --show-toplevel)"
m=$(git grep -l '^<<<<<<< \|^>>>>>>> \|^||||||| ' -- . ':!node_modules' ':!*.lock' 2>/dev/null)
[ -z "$m" ] && echo "no markers" || { echo "MARKERS: $m"; exit 1; }
