# Security Guide

Evidentia intentionally ingests and processes **hostile evidence** — malware-laden
disk images, memory dumps of compromised hosts, and attacker-controlled PCAPs.
The platform is therefore designed under the assumption that *the data is trying
to compromise the analyst*. This document presents the threat model and the
security architecture that addresses it.

---

## 1. Threat model

### Assets

| Asset | Why it matters |
|---|---|
| Original evidence | Legal admissibility depends on provenance & integrity |
| Chain-of-custody ledger | Tamper-evidence is the value; corruption destroys it |
| Findings & reports | Investigation conclusions; confidentiality + integrity |
| Credentials / tokens | Access to all cases |
| The host itself | A foothold here pivots to the analyst network |

### Adversaries

1. **Malicious evidence** — a sample that exploits a parser (TShark, Volatility,
   TSK) to achieve code execution inside the worker.
2. **Unauthenticated external attacker** — probing the exposed web surface.
3. **Authenticated low-privilege user** — attempting privilege escalation or
   access to cases they aren't assigned to.
4. **Insider** — attempting to tamper with evidence/custody to alter conclusions.

### Trust boundaries

```mermaid
flowchart TB
    subgraph Untrusted
        EXT[Internet / analyst browser]
        EVID[Evidence content]
    end
    subgraph DMZ[Edge - semi-trusted]
        NG[Nginx + TLS + rate limit]
    end
    subgraph App[Trusted app plane]
        API[FastAPI]
        PG[(PostgreSQL)]
    end
    subgraph Quarantine[Highest-risk plane - no egress]
        W[Worker + forensic tools]
    end
    EXT -->|TLS only| NG --> API --> PG
    API -->|enqueue id only| W
    EVID -. parsed by .-> W
    W -->|results| PG
```

The two critical boundaries: **browser → edge** (everything external is hostile)
and **evidence → worker** (the content itself is hostile, even from an authorized
user).

---

## 2. Controls by category

### File upload security
- **Type/format allow-list** validated server-side (E01/RAW/DD/VMDK/VHD/MEM/PCAP/
  PCAPNG); never trust the client-supplied content type or extension alone.
- **Size cap** (`MAX_EVIDENCE_SIZE`); chunked uploads with a streamed write to a
  write-once path (no in-memory buffering of multi-GB files).
- **No execution surface:** uploads land outside any web-served path; the API
  mounts evidence **read-only** and never interprets it.
- **Hash on ingest** (MD5/SHA1/SHA256) recorded before any analysis; the immutable
  copy is what every downstream step reads.
- **Quarantine state** lets an operator hold suspect evidence out of pipelines.

### Command injection prevention
- Forensic tools are **only** invoked through `BaseAnalyzer`, which uses
  `subprocess.run([...argv], shell=False)` — **argument lists, never shell strings**.
- All path/identifier parameters are validated against strict schemas and resolved
  with `Path.resolve()` confined to the evidence/artifact roots (no `..` escapes).
- No user-supplied string is ever concatenated into a command line.

### Sandboxing / isolation of tool execution
- The worker runs as a **non-root** user with **all Linux capabilities dropped**
  (`cap_drop: ALL`) and `no-new-privileges`.
- The worker container is attached to an **`internal` Docker network with no
  egress** — a compromised parser cannot phone home or exfiltrate.
- Evidence is mounted **read-only**; only the artifacts volume is writable, scoped
  per job to a working directory.
- A **seccomp** profile and (in the OVA) AppArmor confinement restrict syscalls.
- Hard **wall-clock timeouts** (`ANALYSIS_JOB_TIMEOUT`) kill runaway/hung tools.
- Resource limits (CPU/memory via compose `deploy.resources`) cap blast radius.

### Authentication
- Passwords hashed with **argon2id** (bcrypt fallback), never stored or logged.
- **JWT** access tokens are short-lived; **refresh tokens rotate** and are
  single-use (reuse revokes the family — detects token theft).
- Brute-force resistance via per-IP rate limiting on `/auth/*` and account
  lockout backoff.

### Authorization
- **RBAC** (admin / lead_analyst / analyst / viewer) enforced by dependency guards
  on every protected route; default-deny.
- **Case-scoped access:** even with a global role, a user only sees cases they own
  or are a member of. Object-level checks happen in services, not just routes.

### Secrets management
- All secrets come from the environment (`.env`, never committed); `.env.example`
  ships only placeholders.
- `gitleaks` runs in pre-commit and CI to block accidental secret commits.
- In the OVA, secrets are generated on first boot (cloud-init) — no shipped
  default credentials.
- Production supports external secret stores (Docker secrets / Vault) via env
  indirection.

### Container security
- Minimal base images; multi-stage builds; non-root `USER`; `read_only` root FS
  with `tmpfs` for scratch where feasible.
- Images scanned with **Trivy** in CI (`security.yml`); builds fail on HIGH/CRITICAL.
- SBOM generated per release; dependencies pinned and Dependabot-updated.

### Audit logging
- **Append-only audit log** for every state-changing action (who, what, when, from
  where, request-id). Never cascaded on delete — survives resource deletion.
- **Chain-of-custody ledger** per evidence item: each entry hashes the previous
  one (`entry_hash = H(prev_hash || action || actor || ts || note)`), making
  tampering detectable. Verifiable via `GET /evidence/{id}/custody`.

---

## 3. Transport & web hardening
- TLS terminated at Nginx (modern cipher suite); HTTP redirects to HTTPS in prod.
- Security headers: `Strict-Transport-Security`, `Content-Security-Policy`,
  `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`.
- CORS restricted to configured origins; no wildcard with credentials.
- Refresh token in `HttpOnly; Secure; SameSite=Strict` cookie to blunt XSS theft.

---

## 4. Data protection & retention
- Evidence-at-rest can be placed on an encrypted volume (LUKS in the OVA).
- Reports and artifacts inherit case access controls.
- Retention sweeps (Celery beat) purge derived artifacts per policy while
  preserving the audit log and custody ledger.

---

## 5. Residual risks & operator guidance
- A novel 0-day in a forensic parser could still execute code in the worker;
  isolation limits — but does not eliminate — impact. **Deploy on an isolated
  forensic network.**
- Evidentia is an analysis tool, not a malware detonation sandbox; do not use the
  worker to intentionally execute samples.
- Operators must rotate all default credentials and keep the host patched.

See [DeploymentGuide.md](DeploymentGuide.md) for how these controls map to compose
and the OVA, and the [Architecture](Architecture.md) deployment topology for the
network isolation diagram.
