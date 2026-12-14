# Architecture

## Overview

VeilID Guard is a zero-leak privacy firewall and scoped credential vault for AI agents on the Terminal 3 Network (T3N).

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

1. `T3nClient.authenticate()` returns a session `tenantDid` (never hardcoded).
2. Prompt passes through sanitizer → raw secrets/PII replaced with `{{placeholder}}`.
3. LLM receives placeholder-only text — zero secret leakage.
4. TEE guardrail contract enforces delegated-DID policy + allowlisted outbound domains.
5. Secrets resolved only inside the isolated TEE runtime for allowlisted requests.
6. Audit receipts written to tenant KV `z::audit` for traction proof.

## Public endpoints

- `POST /guard` — guarded agent prompt
- `GET /stats` — traction dashboard (unique DIDs, blocked/allowed, credit burn)
