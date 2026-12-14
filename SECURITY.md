# Security Policy

## Supported Versions

| Version | Supported          |
| ------- | ------------------ |
| 0.1.0   | :white_check_mark: |

## Reporting a Vulnerability

Please disclose security vulnerabilities responsibly. Do not open public issues for security bugs.

Email security@trestle-defi.example with:
- A description of the issue
- Steps to reproduce
- Affected components/versions

We will acknowledge receipt within 48 hours and work with you on a fix and disclosure timeline.

## Scope

- Secret/PII redaction logic in `src/sanitizer.ts`
- TEE guardrail enforcement in `src/guardrail.ts`
- DID authentication flow in `src/auth.ts`

Out of scope: third-party SDK (`@terminal3/t3n-sdk`) and LLM providers.
