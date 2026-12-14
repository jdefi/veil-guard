# Deployment — VeilID Guard

## Prerequisites

You must obtain a real `T3_API_KEY` from the Terminal 3 portal before deploying. The SDK (`@terminal3/t3n-sdk`) requires it to authenticate and issue a `tenantDid`. Do not hardcode it — pass it via environment variable.

Required env vars:

| Variable | Purpose | Example |
|---|---|---|
| `T3_API_KEY` | Terminal 3 SDK API key (required) | `t3_live_...` |
| `T3_ENV` | T3 environment | `sandbox` |
| `PORT` | HTTP listen port | `3000` |
| `LLM_BASE_URL` | LLM API base URL | `https://api.openai.com/v1` |
| `LLM_MODEL` | LLM model name | `gpt-4o-mini` |
| `LLM_API_KEY` / `OPENAI_API_KEY` | LLM API key (optional; demo mode if unset) | `sk-...` |

## Option 1: Docker (recommended)

```bash
# Build
docker build -t veil-guard .

# Run (fill in your real T3_API_KEY)
docker run -d -p 3000:3000 \
  -e T3_API_KEY=your_t3_key \
  -e T3_ENV=sandbox \
  -e PORT=3000 \
  -e LLM_BASE_URL=https://api.openai.com/v1 \
  -e LLM_MODEL=gpt-4o-mini \
  veil-guard
```

This container is API-only (T3 bridge). The public Guarded Agent Workspace
frontend is hosted on the Cloudflare Worker: `https://veil-guard-worker.nobtx-io.workers.dev/`.
`GET /` returns bridge info pointing at that Worker URL; `GET /stats` serves the
traction dashboard API.

## Option 2: PM2

```bash
# Build TypeScript
npm run build

# Create .env (never commit)
cp .env.example .env
# edit .env and fill in T3_API_KEY

# Start
npm install -g pm2
pm2 start ecosystem.config.js
pm2 save
```

## Option 3: Direct Node

```bash
npm run build
cp .env.example .env
# edit .env and fill in T3_API_KEY
npm start
```

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/` | Bridge info JSON (points at Worker-hosted frontend) |
| GET | `/health` | Bridge health check |
| POST | `/guard` | Run a guarded agent prompt |
| POST | `/share` | Generate a delegated agent link |
| GET | `/stats` | Traction dashboard (unique DIDs, executions, blocked) |

## DoraHacks Submission

For the DoraHacks submission you need a **live deployment URL**. Submit the Cloudflare Worker public app — https://veil-guard-worker.nobtx-io.workers.dev/ — which auto-deploys via GitHub Actions. The SnapDeploy container is only the Node/T3-SDK bridge backend.

## TEE Contract

The Rust → WASM guardrail contract lives in `contracts/`. Build with:

```bash
cd contracts
cargo build --release --target wasm32-unknown-unknown
```

Register via `tenant.contracts.register()` inside T3N.
