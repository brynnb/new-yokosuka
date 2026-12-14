#!/usr/bin/env bash
set -euo pipefail

# Local OVHcloud deployment for New Yokosuka frontend.
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HOST="${DEPLOY_HOST:-ovh}"
APP_DIR="${DEPLOY_APP_DIR:-/home/ubuntu/app/new-yokosuka}"
ASSET_URL="${VITE_ASSET_URL:-https://pub-c3aa1dfd53424ee9af1b87ad19954589.r2.dev}"
RELEASE_ID="$(date -u +%Y%m%dT%H%M%SZ)-$(git -C "$REPO_ROOT" rev-parse --short HEAD)"
REMOTE_SYNC="/tmp/new-yokosuka-dist-sync-${RELEASE_ID}"

cleanup() {
  rm -f \
    /tmp/new-yokosuka-play-headers \
    /tmp/new-yokosuka-play-document \
    /tmp/new-yokosuka-review-headers \
    /tmp/new-yokosuka-review-document \
    /tmp/new-yokosuka-asset-headers \
    /tmp/new-yokosuka-mfsy-headers \
    /tmp/new-yokosuka-mfsy.bin \
    /tmp/new-yokosuka-ma00-headers \
    /tmp/new-yokosuka-ma00.bin
  ssh "$HOST" "rm -rf -- '$REMOTE_SYNC' /tmp/new-yokosuka-frontend-release /tmp/new-yokosuka-cache.caddy" 2>/dev/null || true
}
trap cleanup EXIT

cd "$REPO_ROOT"

echo "Building New Yokosuka frontend (hosted R2 assets)..."
VITE_ASSET_URL="$ASSET_URL" \
VITE_OFFLINE_ASSETS=false \
NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=4096}" \
npm run build

# Verify immutable game assets on OVHcloud before staging.
ssh "$HOST" "set -e; cd '$APP_DIR/assets'; printf '%s  %s\n' \
  'aca6a41b967b9f9f92ad847c9495e780058b8194e359bca9a9c2763b0d337b23' 'MOTION.BIN' \
  'c552168abe318805f65a515a5f5c4133bab1c4eb9c74a4c931aa30046bae5ee1' 'M_FGT1.BIN' \
  | sha256sum --check --strict
  if [ -f M_FGT4.BIN ]; then
    echo 'b64c0d287c58d27cad7043ddabb9f18c879f67502edb33a8c81e9e6f20feed32  M_FGT4.BIN' | sha256sum --check --strict
  fi"

scp deploy/frontend-release.sh "$HOST:/tmp/new-yokosuka-frontend-release"
ssh "$HOST" "chmod 755 /tmp/new-yokosuka-frontend-release; mkdir -p '$APP_DIR/releases' '$REMOTE_SYNC'"
rsync -az --delete --link-dest="$APP_DIR/dist/" dist/ "$HOST:$REMOTE_SYNC/"
ssh "$HOST" "set -euo pipefail; tar cf - -C '$REMOTE_SYNC' . | gzip -1 | /tmp/new-yokosuka-frontend-release stage '$APP_DIR' '$RELEASE_ID'; rm -rf -- '$REMOTE_SYNC'"

scp deploy/new-yokosuka-cache.caddy "$HOST:/tmp/new-yokosuka-cache.caddy"
ssh "$HOST" "set -e; sudo -n cmp /tmp/new-yokosuka-cache.caddy /etc/caddy/new-yokosuka-cache.caddy; sudo -n grep -qF 'import /etc/caddy/new-yokosuka-cache.caddy' /etc/caddy/Caddyfile; sudo -n caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile"

ssh "$HOST" "curl --fail --silent --retry 15 --retry-delay 1 --retry-all-errors http://127.0.0.1:8084/healthz >/dev/null"

ASSET_PATH=$(sed -nE 's@^[[:space:]]*<script[[:space:]]+type="module"[^>]*[[:space:]]src="(/assets/[A-Za-z0-9_-]+\.js)"[^>]*>.*$@\1@p; T; q' dist/play/index.html)
test -n "$ASSET_PATH"
MFSY_SHA=$(sha256sum dist/data/forklift-terrain/MFSY.bin | awk '{print $1}')
MA00_SHA=$(sha256sum dist/data/forklift-terrain/MA00.bin | awk '{print $1}')

ssh "$HOST" "/tmp/new-yokosuka-frontend-release activate '$APP_DIR' '$RELEASE_ID'"

if ! {
  curl --fail --silent --show-error --retry 8 --retry-delay 1 \
    -D /tmp/new-yokosuka-play-headers -o /tmp/new-yokosuka-play-document \
    https://www.newyokosuka.com/play/ &&
  grep -qi '^cache-control: no-cache, must-revalidate' /tmp/new-yokosuka-play-headers &&
  grep -qF "$ASSET_PATH" /tmp/new-yokosuka-play-document &&
  curl --fail --silent --show-error --retry 8 --retry-delay 1 \
    -D /tmp/new-yokosuka-review-headers -o /tmp/new-yokosuka-review-document \
    https://www.newyokosuka.com/story-review/index.html &&
  grep -qi '^cache-control: no-cache, must-revalidate' /tmp/new-yokosuka-review-headers &&
  grep -qF "$ASSET_PATH" /tmp/new-yokosuka-review-document &&
  curl --fail --silent --show-error \
    -D /tmp/new-yokosuka-asset-headers -o /dev/null \
    "https://www.newyokosuka.com$ASSET_PATH" &&
  grep -qi '^cache-control: public, max-age=31536000, immutable' /tmp/new-yokosuka-asset-headers &&
  curl --fail --silent --show-error \
    -D /tmp/new-yokosuka-mfsy-headers -o /tmp/new-yokosuka-mfsy.bin \
    https://www.newyokosuka.com/data/forklift-terrain/MFSY.bin &&
  grep -qi '^content-type: application/octet-stream' /tmp/new-yokosuka-mfsy-headers &&
  echo "${MFSY_SHA}  /tmp/new-yokosuka-mfsy.bin" | sha256sum --check --strict &&
  curl --fail --silent --show-error \
    -D /tmp/new-yokosuka-ma00-headers -o /tmp/new-yokosuka-ma00.bin \
    https://www.newyokosuka.com/data/forklift-terrain/MA00.bin &&
  grep -qi '^content-type: application/octet-stream' /tmp/new-yokosuka-ma00-headers &&
  echo "${MA00_SHA}  /tmp/new-yokosuka-ma00.bin" | sha256sum --check --strict;
}; then
  echo "Live verification failed; rolling back." >&2
  ssh "$HOST" "/tmp/new-yokosuka-frontend-release rollback '$APP_DIR' '$RELEASE_ID'"
  exit 1
fi

ssh "$HOST" "/tmp/new-yokosuka-frontend-release prune '$APP_DIR' '$RELEASE_ID' 3"
echo "New Yokosuka local deploy complete ($RELEASE_ID)."
