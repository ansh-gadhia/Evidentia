# Security Policy

Evidentia processes potentially malicious evidence (malware-laden disk images, memory
dumps, hostile PCAPs). Security is a first-class concern. The full threat model and
security architecture live in [docs/SecurityGuide.md](docs/SecurityGuide.md).

## Supported versions

| Version | Supported |
|---|---|
| `main` (pre-release) | ✅ |
| Tagged releases `>= 1.0` | ✅ (latest minor) |

## Reporting a vulnerability

**Do not open a public GitHub issue for security vulnerabilities.**

Email **security@evidentia.local** (replace with your project's address) with:

- A description of the issue and its impact.
- Steps to reproduce / proof of concept.
- Affected component(s) and version/commit.

We aim to acknowledge within **3 business days** and to provide a remediation
timeline within **10 business days**. Please allow coordinated disclosure before
publishing.

## Operator responsibilities

Evidentia is an analysis platform that **intentionally handles malware**. Operators must:

- Deploy on an **isolated forensic network segment**; the worker has no egress by default.
- Treat the host as potentially exposed to hostile samples; do not reuse it for other duties.
- Rotate `SECRET_KEY`, database, and Redis credentials from the `.env.example` defaults.
- Restrict the admin console to trusted operators (RBAC) and front it with TLS.

## Hardening defaults shipped in the OVA

- Non-root containers; read-only root filesystems where possible.
- Worker network egress disabled; capabilities dropped; seccomp profile applied.
- Evidence stored read-only to the API; only workers hold scoped write access to artifacts.
- Append-only audit log and per-evidence chain-of-custody ledger.
