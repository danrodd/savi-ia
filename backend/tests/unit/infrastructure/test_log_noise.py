"""El `savi.log` de un cliente es lo que lee soporte.

En el log de un equipo de soporte (2026-12-09), 1.867 de 6.270 líneas eran
consultas periódicas del navegador (`/auth/me/modules-version` y
`/updates/status`). Con el tope de 20 MB, ese ruido se come los días de
historia que hacen falta para diagnosticar.
"""

from __future__ import annotations

import logging

from app.launcher import QuietPollingFilter


def _access(method: str, path: str, status: int) -> logging.LogRecord:
    return logging.LogRecord(
        "uvicorn.access",
        logging.INFO,
        __file__,
        1,
        '%s - "%s %s HTTP/%s" %d',
        ("127.0.0.1:5000", method, path, "1.1", status),
        None,
    )


def test_successful_polling_requests_are_not_logged() -> None:
    quiet = QuietPollingFilter()

    assert not quiet.filter(_access("GET", "/auth/me/modules-version", 200))
    assert not quiet.filter(_access("GET", "/updates/status", 200))
    assert not quiet.filter(_access("GET", "/health", 200))


def test_failures_and_real_requests_are_still_logged() -> None:
    quiet = QuietPollingFilter()

    assert quiet.filter(_access("GET", "/updates/status", 500))
    assert quiet.filter(_access("POST", "/chat", 200))
    assert quiet.filter(_access("GET", "/conversations?limit=50", 200))
