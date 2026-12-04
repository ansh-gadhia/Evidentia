# Evidentia Worker (Celery)

Executes forensic analysis asynchronously. This is the **highest-risk component**
(it parses hostile evidence) and therefore the most isolated — non-root, all
capabilities dropped, no network egress, read-only evidence mount. See
[docs/SecurityGuide.md](../docs/SecurityGuide.md).

## Layout

```
celery_app.py      # Celery instance + config (reuses backend settings)
db.py / results.py # session scope + job state transitions / finding persistence
tasks/             # named Celery tasks dispatched by the API
│  ├── _runner.py        # generic run_analysis(job_id, AnalyzerClass) for case jobs
│  ├── _malware_runner.py # standalone malware-scan runner (no case/evidence)
│  ├── hashing.py        # evidence hashing + verification + genesis custody entry
│  ├── malware_scan.py   # tasks.malware_scan.run — the standalone Malware module
│  └── {network,memory,disk,yara}.py
analyzers/
│  ├── base.py     # BaseAnalyzer: sandboxed argv execution, timeouts
│  └── {tshark,volatility,tsk,yara}_analyzer.py
malware/           # self-contained static malware-analysis engine (see below)
tests/
```

## How a job runs

1. API dispatches a task by name (e.g. `tasks.network.run`) with a `job_id`.
2. `_runner.run_analysis` marks the job running, instantiates the analyzer.
3. `BaseAnalyzer.run([...argv])` executes the tool (no shell, with a timeout) in a
   per-job sandbox directory; the evidence path is validated under the evidence root.
4. The analyzer returns normalized findings; they're persisted with extracted IOCs.
5. A `analyzed` chain-of-custody entry is written; the job is marked succeeded.

## Adding an analyzer

Subclass `BaseAnalyzer`, implement `analyze()`, register a `tasks/<module>.py`
binding, and add the param model + enum on the backend. See
[docs/DeveloperGuide.md](../docs/DeveloperGuide.md#6-adding-a-new-analysis-module-the-extension-pattern).

## Static malware-analysis module (`malware/`)

A self-contained, **offline-first, static** analyzer for suspicious files. It
**never executes, opens, or renders** the sample — it only inspects bytes. It
produces a normalized, typed report of hashes, true file type, entropy, strings,
structural anomalies, YARA matches, capabilities, IOCs, and a transparent risk
score.

### Layout

```
malware/
├── schema.py        # MalwareReport dataclasses + SCHEMA_VERSION (the stable contract)
├── analyzer.py      # analyze_file(path, AnalysisOptions) — the pipeline orchestrator
├── identify.py      # content-based type ID (libmagic) + extension-mismatch
├── hashes.py        # reuse platform MD5/SHA1/SHA256 + TLSH/ssdeep fuzzy hashes
├── entropy.py       # Shannon entropy (whole-file + per PE section)
├── strings_.py      # ASCII + UTF-16LE extraction, suspicious-API/URL classification
├── iocs.py          # extract + validate + dedupe + DEFANG indicators
├── scoring.py       # transparent risk score (every point traceable to a reason)
├── parsers/         # pe.py (pefile) · elf.py (pyelftools) · office.py (oletools) · pdf.py (in-house)
├── yara_scan.py     # yara-python scan over bundled + user rule dirs
├── capabilities.py  # optional capa -> MITRE ATT&CK (flagged)
├── reputation.py    # optional hash-only VT / MalwareBazaar lookups (flagged, OFF)
├── render.py        # human-readable Markdown report (defanged IOCs)
├── cli.py           # `evidentia-malscan` entry point
└── rules/           # starter YARA ruleset (add your own .yar here)
```

### CLI

```bash
evidentia-malscan sample.bin                  # Markdown report to stdout
evidentia-malscan sample.bin --json           # normalized JSON
evidentia-malscan --dir ./samples --recursive --json
evidentia-malscan x.doc --yara-rules ./myrules --capa --out report.md
evidentia-malscan x.exe --reputation          # hash-only network lookups (opt-in)
```

Exit code reflects the worst risk band (0 clean/low, 1 suspicious, 2 malicious).

### Library / schema

```python
from malware import analyze_file, AnalysisOptions, render_markdown
report = analyze_file("/path/to/sample", AnalysisOptions())
report.to_json()          # stable, machine-readable (raw IOCs, pivotable)
render_markdown(report)   # human-readable (IOCs defanged)
```

The result object is `malware.schema.MalwareReport` (`SCHEMA_VERSION` is bumped on
any breaking change). Every field is a plain dataclass, so `report.to_dict()` is
always JSON-serializable. Downstream consumers should read
`report.metadata.schema_version`.

### As a standalone dashboard module

Malware Analysis is its **own** top-level module — deliberately **not** part of the
case/evidence/job pipeline. An investigator uploads a single file on the *Malware*
page; the API stores it read-only, hashes it, and dispatches `tasks.malware_scan.run`
with a `scan_id`. `tasks/_malware_runner.py` loads the sample, runs `analyze_file`,
and writes the normalized `report` (raw IOCs) plus a pre-rendered, defanged
`report_markdown` back onto the `malware_scans` row.

API: `POST /malware/scans` (multipart upload + `enable_capa` / `enable_reputation` /
`use_malwarebazaar` toggles), `GET /malware/scans`, `GET /malware/scans/{id}`,
`GET /malware/scans/{id}/report.md`, `DELETE /malware/scans/{id}`. A VirusTotal key,
if used, is read from the worker env (`VT_API_KEY`) — never stored on the scan row.

### Adding YARA rules

Drop `.yar`/`.yara` files into `malware/rules/` (shipped with the engine), into the
operator rules dir (`YARA_RULES_DIR`), or pass `--yara-rules DIR` on the CLI. Set
`meta.severity = info|low|medium|high|critical` to weight a rule's risk
contribution. Each rule file compiles independently, so one broken file never sinks
the scan.

### Safety guarantees

Sample opened read-only and never modified; hashes computed before any parsing;
every stage wrapped in try/except (a malformed/hostile file yields a partial report
with recorded `errors`, never a crash); size cap + bounded buffers; zip/decompression
-bomb guards for OOXML; no sample execution/import/rendering; offline by default;
logs carry only hashes and findings, never raw sample bytes.

### capa + optional extras

`capa` (capability → MITRE ATT&CK) ships in the worker image as the **standalone
release binary** (`/usr/local/bin/capa`, pinned in the Dockerfile) — it bundles its
rules + signatures, so a scan with `enable_capa` runs it directly (the pip package
ships no rules). `ssdeep` (extra fuzzy hash) is system-dependent and stays in the
`malware-extra` extra (import-guarded):

```bash
pip install -e ".[malware-extra]"   # + apt: libfuzzy-dev (ssdeep), build tools
```

## Test

```bash
pip install -e ".[dev]" && pytest -q   # hermetic; no forensic binaries needed
```
