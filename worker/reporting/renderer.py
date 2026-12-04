"""Render a report context into HTML, PDF, or JSON."""

from __future__ import annotations

import json
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, select_autoescape

_TEMPLATE_DIR = Path(__file__).parent / "templates"

_env = Environment(
    loader=FileSystemLoader(str(_TEMPLATE_DIR)),
    autoescape=select_autoescape(["html", "xml"]),
)


def render_html(context: dict) -> str:
    template = _env.get_template("report.html.j2")
    return template.render(**context)


def render_pdf(html: str) -> bytes:
    # Imported lazily so HTML/JSON rendering works even where WeasyPrint's native
    # libraries are unavailable (e.g. unit tests on a bare host).
    from weasyprint import HTML  # type: ignore

    return HTML(string=html).write_pdf()


def render_json(context: dict) -> str:
    return json.dumps(context, indent=2, default=str)
