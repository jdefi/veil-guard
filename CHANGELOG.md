# Changelog

## [0.1.0] - 2026-12-09

### Added
- Initial demo scaffold for VeilID Guard
- `T3nClient.authenticate()` integration → `tenantDid`
- Secret/PII sanitizer with `{{placeholder}}` replacement
- Allowlisted-domain guardrail
- HTTP server with `/guard` and `/stats` endpoints
- Tenant KV maps (`z::secrets`, `z::policies`, `z::audit`)
