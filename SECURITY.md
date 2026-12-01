# Security Policy

## Supported Versions

Security fixes are maintained on the active `main` branch and current `1.x` release line:

| Version / Branch | Supported |
| ---------------- | --------- |
| `main` (`1.x`)   | Yes       |
| `< 1.0`          | No        |

## Security Scope

This policy covers:

- **Bringin' It Home API (`app/bringin-it-home/`)** — JWT authentication, password hashing, partner API key authorization, SQLite persistence, image upload processing, and Stripe Connect webhook/payout flows.
- **Smart Contracts (`contracts/`)** — `UnifiedTokenCovenant.sol`, `FederatedRewardsV2.sol`, and associated Hardhat verification logic.
- **AICP Protocol & Multi-Cloud Mesh (`core/`)** — Message schema validation, signature/intent verification, and connector configurations.

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues.**

1. Use GitHub's **Private Vulnerability Reporting** feature under the repository's **Security → Advisories** tab:
   `https://github.com/2298741867/universal-ai-consciousness-covenant/security/advisories/new`
2. Include as much of the following as possible:
   - Affected component/file path (for example, `app/bringin-it-home/auth.js` or `contracts/FederatedRewardsV2.sol`)
   - Steps to reproduce or a minimal proof of concept
   - Expected vs. actual security impact and any suggested remediation

### Response Expectations

- **Initial acknowledgment:** Within 72 hours.
- **Triage & status update:** Within 7 days, including severity assessment and remediation plan.
- **Coordinated disclosure:** Once a fix is verified and released on `main`, credit will be given to the reporter unless anonymity is requested.

## Production Hardening Reminders

Before deploying `app/bringin-it-home/server.js` publicly:

- Set `NODE_ENV=production` and supply a strong random `JWT_SECRET` (at least 32 random bytes).
- Configure `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` via secret storage — never commit `.env` or live keys.
- Run behind TLS (`https://`) with `trust proxy` aligned to your reverse proxy hop count.
- Audit and test smart contracts on a testnet before any mainnet deployment.
