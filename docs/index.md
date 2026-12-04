# Evidentia

A modern, web-based **Digital Forensics & Incident Response** platform that wraps
industry-standard forensic tooling — The Sleuth Kit, Volatility 3, TShark, and
YARA — behind a professional web console and an asynchronous analysis engine.

Evidentia is developed as a containerized application stack and shipped as a
preconfigured **VMware OVA** on Ubuntu 24.04 LTS.

## Where to start

| If you want to… | Read |
|---|---|
| Understand how the system is built | [Architecture](Architecture.md) |
| Call or extend the REST API | [API Reference](API.md) |
| Set up a dev environment / contribute | [Developer Guide](DeveloperGuide.md) |
| Deploy the stack or build the OVA | [Deployment Guide](DeploymentGuide.md) |
| Review the threat model & hardening | [Security Guide](SecurityGuide.md) |
| See what's built and what's next | [Implementation Roadmap](ImplementationRoadmap.md) |

## Core principles

1. **Evidence integrity is non-negotiable.** Originals are hashed on ingest and
   never modified. All analysis runs on read-only mounts.
2. **Everything is auditable.** Append-only audit log + per-evidence chain of custody.
3. **Analysis never blocks the UI.** Work is queued and executed by isolated workers.
4. **Extensible by contract.** New engines implement a stable analyzer interface.
5. **Product-grade UX.** Dark-mode, accessible, consistent design system.
