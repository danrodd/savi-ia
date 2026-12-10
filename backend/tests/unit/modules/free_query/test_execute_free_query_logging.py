"""Un error que la base contesta es parte del trabajo del modelo, no un fallo.

En el log de un equipo de soporte, cada "no existe la columna" del modelo
salía como ERROR con el traceback completo (unas 30 líneas): el modelo se
corrige solo con ese mensaje, pero soporte veía errores donde no los había.
"""

from __future__ import annotations

import logging
from typing import Any
from uuid import UUID

import pytest

from app.modules.free_query.application.use_cases.execute_free_query import (
    ExecuteFreeQueryUseCase,
)
from app.modules.free_query.domain.errors import DatabaseExecutionError, RejectionReason
from app.modules.free_query.domain.interfaces import QueryAuditor, QueryExecutor
from app.modules.free_query.domain.policy import DEFAULT_POLICY


class DriverError(Exception):
    """Como el `DBAPIError` de SQLAlchemy: el error crudo del motor en `.orig`."""

    def __init__(self, orig: Exception) -> None:
        super().__init__(str(orig))
        self.orig = orig


class FailingExecutor(QueryExecutor):
    def __init__(self, error: Exception) -> None:
        self.error = error

    async def estimate_rows(self, sql: str) -> int:
        return 1

    async def count_rows(self, sql: str) -> int | None:
        return None

    async def execute_select(
        self, sql: str, *, max_rows: int
    ) -> tuple[list[str], list[dict[str, Any]]]:
        raise self.error


class SilentAuditor(QueryAuditor):
    async def record(
        self,
        *,
        conversation_id: UUID | None,
        user_question: str | None,
        sql: str,
        result: RejectionReason,
        estimated_rows: int | None,
        returned_rows: int | None,
        duration_ms: int | None,
        error_message: str | None,
    ) -> None:
        return None


async def _run(error: Exception) -> None:
    use_case = ExecuteFreeQueryUseCase(FailingExecutor(error), SilentAuditor(), DEFAULT_POLICY)
    with pytest.raises(DatabaseExecutionError):
        await use_case.execute(
            sql='SELECT "x" FROM "Ventas"."Factura"', conversation_id=None, user_question=None
        )


async def test_a_column_the_database_does_not_have_is_a_short_warning(
    caplog: pytest.LogCaptureFixture,
) -> None:
    caplog.set_level(logging.INFO)

    await _run(DriverError(Exception("no existe la columna «x»")))

    records = [r for r in caplog.records if r.name.endswith("execute_free_query")]
    assert [r.levelno for r in records] == [logging.WARNING]
    assert records[0].exc_info is None
    assert "no existe la columna" in records[0].getMessage()


async def test_a_real_failure_keeps_its_traceback(caplog: pytest.LogCaptureFixture) -> None:
    caplog.set_level(logging.INFO)

    await _run(RuntimeError("se cayó el proceso"))

    records = [r for r in caplog.records if r.name.endswith("execute_free_query")]
    assert [r.levelno for r in records] == [logging.ERROR]
    assert records[0].exc_info is not None
