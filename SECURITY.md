# Security

Unitary holds user funds in smart contracts. We take every report seriously.

## Reporting a vulnerability

Email **contact@unitary.cloud** with the subject "Security". Please do not open a public issue, and do not
share the details with anyone else until we have fixed the problem.

Include:
- what is affected (contract and function, API route, or page),
- how to reproduce it, with a proof of concept if you have one,
- what an attacker could gain.

We aim to reply within 2 working days and to keep you updated until it is resolved.

## Rules for testing

- Test on the testnet (chain 46630) or on a local fork. Never against other users' funds or jobs on mainnet.
- No denial of service, spam, social engineering or physical attacks.
- Do not read, change or delete data that is not yours. Stop and report as soon as you have shown the issue.

## In scope

- The smart contracts in `contracts/contracts/` (not `mocks/`).
- The backend API and the web app.
- The SDK and the node agent.

## For the team

- Never commit secrets. `.env` and `.env.*` are gitignored; only `*.example` files and the public development
  keys in `backend/.env.e2e` belong in git.
- Mainnet keys are created on hardware wallets or a KMS, never by a script and never reused from testnet.
- Admin and treasury roles belong on a multisig.
- If a key or token may have leaked, rotate it first and then tell the team.
