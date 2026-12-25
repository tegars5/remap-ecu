#!/bin/sh
# finish-phase.sh <nomor fase> <pesan commit>: periksa, centang TASKS.md, commit.
set -e
sh scripts/check.sh > .check.log 2>&1 || { tail -80 .check.log; exit 1; }
grep -E "Tests |built in|test=" .check.log
sed -i "/^## Fase $1:/,/^## Fase $(($1 + 1)):/s/- \[ \]/- [x]/" TASKS.md
git add -A
git commit -qm "$2

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>"
git log --oneline -1
