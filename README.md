# VeilID Guard

Zero-leak privacy firewall and scoped credential vault for AI agents on the Terminal 3 Network (T3N).

- **Live demo (Cloudflare Worker):** https://veil.nobtx-io.workers.dev/
- **▶ Demo video (2m30s):** [`demo-video.mp4`](https://raw.githubusercontent.com/jdefi/veil-guard/main/demo-video.mp4) — problem → architecture → blocked/allowed live demo → audit & traction stats, with Google TTS male voiceover and burned-in subtitles
- **SnapDeploy bridge (T3 SDK, Node):** deployed via GitHub Actions (see `.github/workflows/deploy-snapdeploy.yml`)

## Architecture

```
+----------------+      +------------------+      +----------------------+
|   User / LLM   | ---> |  Pre-LLM Sanitizer | --> |   LLM (placeholders)   |
+----------------+      +------------------+      +----------------------+
                                              |
                                              v
                                      +---------------+
                                      |   TEE Guardrail   |  (Rust → WASM)
                                      |  - Delegated DID  |
                                      |  - Allowlist domain |
                                      |  - Secret inject  |
                                      +---------------+
                                              |
                                              v
                                      +---------------+
                                      | Tenant KV Maps  |  (z::*)
                                      +---------------+
```

## Data flow

1. `T3nClient.authenticate()` returns a session `tenantDid` (not hardcoded in source; `T3_FALLBACK_DID` env var used only when the live handshake fails).
2. Prompt passes through sanitizer → raw secrets/PII replaced with `{{placeholder}}`.
3. LLM receives placeholder-only text — zero secret leakage.
4. TEE guardrail contract enforces delegated-DID policy + allowlisted outbound domains.
5. Secrets resolved only inside the isolated TEE runtime for allowlisted requests.
6. Audit receipts written to tenant KV `z::audit` for traction proof.

## Public endpoints

- `GET /` — Worker: Guarded Agent Workspace UI · Container bridge: info JSON pointing at the Worker frontend
- `POST /vault` / `GET /vault` — register / list vault credentials (per-credential domain allowlists)
- `POST /guard` — run a guarded agent prompt (optional delegated `linkId`); response includes `sanitizedPrompt` (placeholder-only text) + `redactedCount` on both allowed and blocked paths
- `POST /share`, `GET /share` (recent links), `GET /share/:id` — delegated agent links (TTL + call budget); browsers opening `/share/:id` are redirected to the workspace with the link prefilled, API clients get JSON
- `GET /audit` — recent audit receipts (result, reason, domain, DID, redacted count)
- `GET /stats` — traction dashboard (unique DIDs, blocked/allowed executions, active links)

## Quick Start (Node bridge)

```bash
cp .env.example .env
# fill in T3_API_KEY etc.
npm run dev
```

The Node bridge is API-only. Open the Worker-hosted Guarded Agent Workspace at https://veil.nobtx-io.workers.dev/ (locally: `cd worker && npm run dev`).

## Cloudflare Worker deployment

The always-on public app (`worker/`) deploys via GitHub Actions on every push
touching `worker/**`. One-time setup and secrets are documented in `.github/workflows/deploy-worker.yml`.

## Scripts

- `npm run dev` — start dev server via tsx
- `npm run build` — compile TypeScript
- `npm start` — run compiled output

## TEE Contract

Rust → WASM guardrail contract lives in `contracts/`. Build with:
```bash
cd contracts
cargo build --release --target wasm32-unknown-unknown
```
Register via `tenant.contracts.register()` inside T3N.

## Project Repository

`git@github.com:jdefi/veil-guard.git`
