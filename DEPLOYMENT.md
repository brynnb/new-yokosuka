# Frontend deployment

This repository deploys only the New Yokosuka browser client. The Go backend,
database migrations, and service configuration are owned by the separate
[`new-yokosuka-server`](https://github.com/brynnb/new-yokosuka-server)
repository and must be released independently.

Run [`deploy/deploy-local.sh`](deploy/deploy-local.sh) from a checked-out
workstation with SSH access to the OVHcloud production host (`ovh`). The script
builds Vite with hosted R2 assets, delta-syncs `dist/` and stages an atomic
frontend release, validates the existing Caddy cache policy and backend health,
activates the release, verifies public endpoints and cache headers (rolling back
automatically on failure), and prunes older releases.

## Production contract

- SSH host alias: `ovh` (override with `DEPLOY_HOST`)
- Application directory: `/home/ubuntu/app/new-yokosuka` (override with `DEPLOY_APP_DIR`)
- Frontend releases: `$DEPLOY_APP_DIR/releases`
- Active frontend symlink: `$DEPLOY_APP_DIR/dist`
- Internal backend address: `127.0.0.1:8084`
- Public site: `https://www.newyokosuka.com`
- Hosted assets: `https://pub-c3aa1dfd53424ee9af1b87ad19954589.r2.dev`

The backend's install path is intentionally not part of the client deployment
contract. Caddy only needs to proxy the same-origin `/ws`, `/api/*`, and
`/healthz` routes to it. See
[`deploy/Caddyfile.client.example`](deploy/Caddyfile.client.example).

## Local deployment settings

Configure an SSH host entry named `ovh` (or pass `DEPLOY_HOST`) pointing at the
OVHcloud server with strict host-key verification and non-interactive `sudo`
access for validating `/etc/caddy/Caddyfile` and `/etc/caddy/new-yokosuka-cache.caddy`.
Never commit SSH private keys.

Optional environment overrides for `deploy/deploy-local.sh`:

- `DEPLOY_HOST`: SSH host alias or `user@host` (default: `ovh`);
- `DEPLOY_APP_DIR`: absolute application directory on that host (default:
  `/home/ubuntu/app/new-yokosuka`); and
- `VITE_ASSET_URL`: hosted R2 asset base URL (default:
  `https://pub-c3aa1dfd53424ee9af1b87ad19954589.r2.dev`).

## Pre-deployment checks

Review every unpublished commit, not just the dirty worktree:

```sh
git fetch origin
git status --short
git rev-list --count origin/main..main
git log --oneline origin/main..main
git diff --stat origin/main...main
```

Run the client checks:

```sh
npm test
npm run build
```

If `src/runtime-assets.generated.json` changed, publish and verify those
versioned objects before deploying the client. See [runtime assets](docs/guides/runtime-assets.md).
The upload command validates local hashes and verifies remote writes; a Git
diff alone is not evidence that assets have been published.

Prepared scenery has a separate build-pinned catalog at
`play/data/scenery-bundles.generated.json`. After rebuilding, register all bundles
and publish/verify them with `--game scenery` before deploying. CI checks that
the catalog's preparation definitions and ownership inputs remain current;
it does not regenerate extracted geometry. Test a hosted production build with
NPCs active, travel, an already-open client's pinned URLs, and the
`?scenery=original` comparison path. No backend migration or restart is introduced
by scenery delivery alone. See the runtime-assets guide for publication commands.

Versioned JSON remains in Git even when binary payloads are hosted remotely.
`tests/RuntimeAssets.test.js` checks those local JSON sizes and checksums against
the runtime registry, and deployment CI runs it before building. After running
an extractor, update its changed metadata records as well as its new binaries;
an older published JSON version is not evidence that the current output is ready.

Run browser checks with `npm run test:e2e:docker`, which enforces one worker and
an 8 GiB RAM ceiling with no swap. Use hosted assets for release verification,
including the complete new-character opening, gameplay handoff and early NPC
conversation cancellation. Test the release script's old-client asset retention
before pushing, and verify an already-open browser after the actual release.

Server checks belong in its checkout:

```sh
cd ../new-yokosuka-server
go test ./...
```

## Release behavior

`deploy/deploy-local.sh` builds with hosted assets and a 4 GiB Node heap, stages
the complete `dist` output under a timestamped commit-SHA release ID, and
validates the persistent motion banks before activation. It requires the
installed Caddy cache policy to match this repository and validates the existing
proxy configuration, verifies the separately deployed backend at
`http://127.0.0.1:8084/healthz`, and changes the live `dist` symlink atomically.

Client deployment never reloads shared Caddy or restarts game services. The
static-root path stays unchanged, so switching its frontend symlink is enough.
If the installed cache policy differs, deployment fails before activation;
update shared proxy configuration in separately authorized maintenance instead
of disconnecting other games' WebSockets during a client release.

HTML revalidates on every visit while content-hashed assets are cached for a
year. After activation, the script verifies those public cache headers and the
forklift terrain binaries. A new release also retains the two previous builds'
asset, audio, and music files using hard links, so already-open clients can
finish lazy loads after the switch. Each release records its own asset inventory
to keep this retention bounded. A failed public verification rolls the frontend
symlink back to the preceding release. The live release and two rollback
releases are retained.

Frontend deployment does not build, install, restart, migrate, or roll back the
Go server. That separation prevents a client release from silently deploying
backend code from a different repository history.

## Verification

After deployment:

```sh
curl --fail --silent https://www.newyokosuka.com/healthz
curl --location --fail --silent --output /dev/null \
  --write-out '%{http_code} %{url_effective}\n' \
  https://www.newyokosuka.com/play
curl --head --fail --silent https://www.newyokosuka.com/play/ \
  | grep -i '^cache-control: no-cache, must-revalidate'
```

The bare `/play` URL may redirect to `/play/`; use `--location` or request the
canonical trailing-slash URL directly.

## Frontend rollback

Prefer reverting the bad client commit and re-running `deploy/deploy-local.sh`
so the normal verified release script publishes the correction. During
infrastructure recovery, `deploy/frontend-release.sh rollback` on `ovh` can
switch the frontend symlink back to the previously recorded release. Backend
rollback is documented and performed from the server repository.
