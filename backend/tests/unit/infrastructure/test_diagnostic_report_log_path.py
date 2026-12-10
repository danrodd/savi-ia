"""Lo primero que soporte le pide al cliente es el `savi.log`: el reporte del
diagnóstico dice dónde está, en texto y en la página."""

from __future__ import annotations

from app.diagnostics import Report, render_html


def test_the_report_says_where_the_log_is() -> None:
    report = Report(
        env_path="C:\\SAVI\\.env",
        generated_at="hoy",
        app_version="1.6.4",
        log_path="C:\\Users\\ana\\AppData\\Local\\SAVI\\savi.log",
    )

    assert "Registro (log): C:\\Users\\ana\\AppData\\Local\\SAVI\\savi.log" in report.as_text()
    assert "AppData\\Local\\SAVI\\savi.log" in render_html(report)
