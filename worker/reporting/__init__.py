"""Report rendering: turns a report context dict into HTML / PDF / JSON."""

from reporting.renderer import render_html, render_json, render_pdf

__all__ = ["render_html", "render_json", "render_pdf"]
