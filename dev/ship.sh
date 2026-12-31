set -e
cd /home/user/repo; git stash -q; git pull -q --ff-only; if git stash list | grep -q .; then git stash pop -q; fi; LAST=$(git show HEAD:docs/app.js | grep -o 'const VERSION = [0-9]*' | grep -o '[0-9]*$'); cd ..; NOW=$(grep -o 'const VERSION = [0-9]*' app/app.js | grep -o '[0-9]*$'); [ "$NOW" -gt "$LAST" ] || { echo "raise VERSION in app/app.js: $LAST is out already"; exit 1; }
 venv/bin/python split.py; venv/bin/python host.py; cp /tmp/r.txt host/point-and-read/先看我.txt
(cd host && rm -f o.zip && zip -qr -0 o.zip point-and-read); P=/mnt/project-files/point-and-read; cp host/o.zip $P/point-and-read-offline.zip
cp app/*.js app/*.html $P/source/ 2>/dev/null; cp host.py split.py kitten.py sw.src.js names.json $P/source/
find repo/docs -mindepth 1 -maxdepth 1 ! -name .nojekyll -exec rm -rf {} +; cp -r host/point-and-read/. repo/docs/; rm -f "repo/docs/先看我.txt"
cp app/*.js app/*.html host.py split.py kitten.py sw.src.js names.json ship.sh licences.txt repo/dev/; mkdir -p repo/dev/tests/pages; cp bench/*.py bench/*.cjs repo/dev/tests/pages/; mkdir -p repo/dev/tests/layouts; cp bench/lay/mk.py bench/lay/dump.cjs bench/lay/cmp.cjs bench/lay/near.cjs repo/dev/tests/layouts/; cp app/lib/words.js repo/dev/ ; cp test/v7.py test/ui.py test/run2.py test/h3.py test/send.py test/ga.py test/mem.py test/first.py test/web.py test/update.py test/sound.py test/live.py test/lag.py test/lag2.py test/lag3.py test/early.py test/aloud.cjs repo/dev/tests/
cd repo; git add -A; git diff --cached --quiet || git commit -q -m "$1

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_019atWu7dab285WDdXhExMGr"
git push -q origin HEAD:main; git log --oneline | head -1; git status --short | head -3
cmp /home/user/host/o.zip /mnt/project-files/point-and-read/point-and-read-offline.zip && ls -la /home/user/host/o.zip
