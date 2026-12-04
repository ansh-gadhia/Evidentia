# Contributing to Evidentia

Thank you for helping build Evidentia. This document covers workflow, standards, and
the bar a change must clear before it merges.

## Code of conduct

Participation is governed by [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

## Ways to contribute

- **Bugs / features** — open an issue using the templates in `.github/`.
- **Security issues** — do **not** open a public issue; follow [SECURITY.md](SECURITY.md).
- **Code** — fork or branch, then open a PR per the workflow below.
- **Docs** — the `docs/` site is first-class; doc-only PRs are welcome.

## Branching & commits

- Branch from `main`. Naming: `feat/<scope>`, `fix/<scope>`, `docs/<scope>`,
  `chore/<scope>`, `refactor/<scope>`.
- Use [Conventional Commits](https://www.conventionalcommits.org/):
  `feat(evidence): add E01 segment validation`.
- PRs are **squash-merged**; the PR title becomes the squash commit.

## Local setup

```bash
make init && make up && make migrate && make seed
pre-commit install
```

See the [Developer Guide](docs/DeveloperGuide.md) for full details.

## Engineering standards

These are enforced by CI and pre-commit; a PR that violates them will not merge.

### Python (backend & worker)
- **Python 3.12+**. Type hints are mandatory on public functions.
- **Ruff** (lint + import sort) and **Black** (format), line length **100**.
- **mypy** in non-strict mode must pass on `app/`.
- Pydantic models for all I/O; never trust unvalidated input.
- No business logic in route handlers — delegate to `services/`.
- Forensic tools are **only** invoked through analyzer adapters in `worker/analyzers/`,
  never with `shell=True`, always with argument lists. See [SecurityGuide](docs/SecurityGuide.md).

### TypeScript (frontend)
- **TypeScript strict mode**. No `any` without a `// eslint-disable` justification.
- **ESLint** + **Prettier**. Components are functional + hooks.
- Data fetching via the typed API client (`src/api/`) and TanStack Query.
- UI built from the shared design system (shadcn/ui + Tailwind tokens).

### Testing
- **Backend:** Pytest. New endpoints need request/response tests; new services
  need unit tests. Target ≥ 80% coverage on changed code.
- **Frontend:** Vitest + Testing Library for components and hooks.
- Tests must not require network access or real evidence files; use fixtures.

### Definition of done
- [ ] Lint, format, typecheck, and tests pass (`make lint typecheck test`).
- [ ] New/changed behavior covered by tests.
- [ ] Docs updated (API reference, guides) when behavior changes.
- [ ] Audit-logging added for any new state-changing action.
- [ ] No secrets, evidence, or large binaries committed.

## Review

At least one maintainer approval is required. CI must be green. Security-relevant
changes (auth, uploads, tool execution) require a second reviewer.
