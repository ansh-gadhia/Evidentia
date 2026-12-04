"""Shared YARA helpers: rule-source validation and compilation.

Used by the API (validate on upload) and the worker (compile for scanning), so a
rule is only ever stored or run if it compiles cleanly.
"""

from __future__ import annotations

try:
    import yara  # type: ignore
except ImportError:  # pragma: no cover
    yara = None


class YaraUnavailableError(RuntimeError):
    pass


def validate_source(source: str) -> tuple[bool, str | None]:
    """Return (is_valid, error_message). Compiles the source in isolation."""
    if yara is None:
        raise YaraUnavailableError("yara-python is not installed")
    try:
        yara.compile(source=source)
        return True, None
    except yara.Error as exc:  # type: ignore[attr-defined]
        return False, str(exc)


def compile_sources(sources: dict[str, str]) -> "yara.Rules":
    """Compile a {namespace: source} mapping into a single ruleset."""
    if yara is None:
        raise YaraUnavailableError("yara-python is not installed")
    return yara.compile(sources=sources)
