#!/usr/bin/env bash
# Build and publish the app to the gh-pages branch (GitHub Pages).
set -euo pipefail
cd "$(dirname "$0")"
node scripts/icons.mjs
python3 build.py
tmp=$(mktemp -d)
cp docs/index.html "$tmp/index.html"; cp -r public/icons "$tmp/icons"; cp -r public/brand "$tmp/brand"; cp -r public/legal "$tmp/legal"; touch "$tmp/.nojekyll"
cd "$tmp"
git init -q -b gh-pages
git add -A
git -c user.name="majidsufyani-ai" -c user.email="majidsufyani-ai@users.noreply.github.com" commit -qm "Publish Pivra app" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NnyZhus51woeHZMKnBAq3J"
git push -f https://github.com/majidsufyani-ai/Pivra gh-pages 2>&1 | tail -1
