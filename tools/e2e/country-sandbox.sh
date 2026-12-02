#!/usr/bin/env bash
# The country and developer search, end to end in Docker: the real back end and the real front end, a real browser, no AI key (tools/e2e/ai-stub-country.js).
# Everything runs in containers named skcountry-* on their own network and is removed at the end; nothing runs on the host and no existing container is touched.
# The browser shares the front end's network namespace, so the site is http://localhost:3000: the back end's security headers upgrade plain-http links to https on any other host name (correct in production, a trap here).
# Usage: FE_SRC=<front end checkout> tools/e2e/country-sandbox.sh [shots-dir]   needs Docker and the image node:22-slim. MODES="live demo" (default); KEEP_CACHE=1 keeps the npm and browser volumes between runs (remove the skcountry-* volumes afterwards)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"; SHOTS="${1:-$ROOT/docs/sandbox/country-search}"; mkdir -p "$SHOTS"
NET=skcountry-net; WORK="$(mktemp -d "${TMPDIR:-/tmp}/skcountry.XXXXXX")"
cleanup() { docker rm -f skcountry-be skcountry-fe skcountry-driver >/dev/null 2>&1; docker network rm "$NET" >/dev/null 2>&1; [ -n "${KEEP_CACHE:-}" ] || docker volume rm skcountry-pw skcountry-fe-nm skcountry-be-nm >/dev/null 2>&1; rm -rf "$WORK"; }
trap cleanup EXIT
mkdir -p "$WORK/be" "$WORK/fe"; rsync -a --exclude node_modules --exclude .git "$ROOT/" "$WORK/be/"
FE_SRC="${FE_SRC:?set FE_SRC to the front end checkout}"; rsync -a --exclude node_modules --exclude .next --exclude .git "$FE_SRC/" "$WORK/fe/"
docker network create "$NET" >/dev/null; docker volume create skcountry-pw >/dev/null; docker volume create skcountry-fe-nm >/dev/null; docker volume create skcountry-be-nm >/dev/null
BEENV=(-e NODE_ENV=development -e PORT=4000 -e ACCOUNTS_ENABLED=off -e SEARCH_COUNTRY_STRICT=on -e SEARCH_DEVELOPER_CHECK=on -e BOT_GUARD=off -e ANTHROPIC_API_KEY=k -e AI_PERSONAL_DATA_ENGINES=anthropic -e PDF_AUTO=on -e INVESTIGATE_DAILY_CAP=500 -e INVESTIGATE_CONCURRENCY=20 -e INVESTIGATE_PER_USER_DAILY=500 -e ADMIN_USERNAME=admin -e ADMIN_PASSWORD=sandbox-admin-password-1 -e PUBLIC_BASE_URL=http://skcountry-fe:3000 -e LIVE_JOBS_DIR=/tmp/jobs -e PLAYWRIGHT_BROWSERS_PATH=/pw)
echo "starting the back end"
docker run -d --name skcountry-be --network "$NET" -v "$WORK/be:/work" -v skcountry-be-nm:/work/backend/node_modules -v skcountry-pw:/pw -w /work/backend "${BEENV[@]}" node:22-slim bash -c \
  "npm ci --no-audit --no-fund >/dev/null 2>&1; ./node_modules/.bin/playwright install --with-deps chromium >/dev/null 2>&1; exec node -r ../tools/e2e/ai-stub-country.js server.js" >/dev/null
for i in $(seq 1 240); do docker run --rm --network "$NET" node:22-slim node -e "fetch('http://skcountry-be:4000/api/markets').then(r=>process.exit(r.status===200?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1 && break; sleep 2; done
FAIL=0
run_fe() { # $1 = live|demo, $2 = NEXT_PUBLIC_DEMO_MODE
  docker rm -f skcountry-fe >/dev/null 2>&1
  docker run -d --name skcountry-fe --network "$NET" -v "$WORK/fe:/work" -v skcountry-fe-nm:/work/node_modules -w /work -e API_ORIGIN=http://skcountry-be:4000 -e NEXT_PUBLIC_DEMO_MODE="$2" -e NEXT_TELEMETRY_DISABLED=1 node:22-slim bash -c "[ -d node_modules/next ] || npm ci --no-audit --no-fund >/dev/null 2>&1; rm -rf .next; exec npx next dev -H 0.0.0.0 -p 3000" >/dev/null
  for i in $(seq 1 180); do docker run --rm --network "$NET" node:22-slim node -e "fetch('http://skcountry-fe:3000/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1 && break; sleep 2; done
  docker run --rm --name skcountry-driver --network container:skcountry-fe -v "$WORK/be:/work" -v skcountry-be-nm:/work/backend/node_modules -v skcountry-pw:/pw -v "$SHOTS:/shots" -e PLAYWRIGHT_BROWSERS_PATH=/pw -e FE=http://localhost:3000 -e BE=http://skcountry-be:4000 node:22-slim bash -c "apt-get update >/dev/null 2>&1; /work/backend/node_modules/.bin/playwright install-deps chromium >/dev/null 2>&1; node /work/tools/e2e/country-browser.js $1" || FAIL=1
}
for m in ${MODES:-live demo}; do [ "$m" = live ] && run_fe live false || run_fe demo true; done
docker logs skcountry-be 2>&1 | tail -40 > "$SHOTS/backend-log-tail.txt"
exit $FAIL
