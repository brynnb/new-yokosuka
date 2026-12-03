# Client / Server Contract Guard

- Client/server compatibility is verified automatically via `virtual:new-yokosuka-contract` (`scripts/server-contract-fingerprint.mjs`, `src/multiplayer/ServerContract.js`) against the server's `serverContract` payload in `/healthz` and WebSocket `welcome`.
- Reserve `MULTIPLAYER_PROTOCOL_VERSION` bumps for breaking wire protocol changes; ordinary client edits and additive fields are tracked automatically.
- When client code depends on a new `welcome.character` field, add that field name to `REQUIRED_WELCOME_CHARACTER_FIELDS` in `src/multiplayer/ServerContract.js`.
- When adding a new shared JSON catalog, register it in `scripts/server-contract-fingerprint.mjs`, `scripts/check-server-contract.mjs`, and `new-yokosuka-server/internal/contract/contract.go`.
- In local dev, resolve any mismatch reported by the top alert banner or `GET /__dev/server-contract-status` (sync catalogs or rebuild and restart `.build/new-yokosuka-server`) before playtesting.
