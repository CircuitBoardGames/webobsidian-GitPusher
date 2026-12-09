# Security Policy

## Reporting a vulnerability

**Please do not open a public GitHub issue for security vulnerabilities.**

Instead, report privately:

- Use **GitHub Security Advisories** ("Report a vulnerability" on the Security tab), or
- Email the maintainer: **xnohat@gmail.com**

Please include:

- A description of the issue and its impact.
- Steps to reproduce (a proof-of-concept if possible).
- Affected version / commit.

You can expect an initial acknowledgement within a few days. We'll work with you on a fix
and coordinate disclosure once a patch is available.

## Scope & hardening notes

WebObsidian is **self-hosted and single-user**. Operators are responsible for deploying it
safely. Key points:

- **There is no default password.** The first start generates a random one (log, and
  `initial-password.txt` in the data directory, 0600). The API serves nothing but the password
  change until you replace it. The web UI listens on `127.0.0.1` unless you set `HOST` /
  `HTTP_BIND`.
- Master password is scrypt-hashed; the JWT secret is auto-generated.
- API keys are hashed at rest and scoped (`read` / `write` / `search`) with per-key rate
  limiting.
- File paths are guarded against traversal; the vault picker is confined to `ALLOWED_ROOTS`.
- The login screen's vault-folder picker (`GET /auth/browse`) is intentionally reachable
  without authentication — the vault has to be selectable before a session exists. It is
  strictly read-only (directory names only, no file contents) and confined to the same
  `ALLOWED_ROOTS` containment check as the authenticated Settings browser, but it does mean
  an unauthenticated caller can enumerate folder names under those roots. Keep `ALLOWED_ROOTS`
  scoped to directories you're comfortable naming to an anonymous caller.
- Secrets (git token, API keys) live in `data/settings.json` on the server — mount `/data`
  as a private volume and keep it out of version control.
- Run behind a TLS-terminating reverse proxy (set `HTTP_BIND=127.0.0.1`) for any
  internet-facing deployment. `TRUST_PROXY` defaults to `true` so `X-Forwarded-Proto`
  is honoured (Secure cookies work) behind that proxy; tighten it to a subnet list
  if you want, or set `TRUST_PROXY=false` for an instance exposed directly to clients
  with no proxy. Either way the login rate limit is keyed on the real TCP socket
  address, so it cannot be bypassed by rotating `X-Forwarded-For`.

## Supported versions

This project is pre-1.0; security fixes are applied to the latest `main`. Please run a
recent build.
