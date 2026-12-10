"""La tabla de datos sale debajo de la respuesta desde 5 filas: el modelo lo
sabe y no la copia en el texto (antes el usuario veía los datos dos veces)."""

from __future__ import annotations

from typing import Any

import pytest

from app.modules.data_query.application import run_semantic_query as runner
from app.modules.data_query.domain.query_result import QueryResult
from app.modules.data_query.domain.semantic_query import QueryMode
from app.modules.free_query.application.formatter import format_result
from app.modules.free_query.domain.query_result import QueryResult as FreeQueryResult

_SHOWN = "ya le aparece al usuario debajo de tu respuesta"


async def _recorder(*_: Any) -> str:
    return "c-1"


async def _catalog_text(monkeypatch: pytest.MonkeyPatch, rows: int) -> str:
    async def fake_execute(compiled: Any, entidad: str, modo: QueryMode, **_: Any) -> QueryResult:
        data = [{"nombre": f"Cliente {i}"} for i in range(rows)]
        return QueryResult(
            entidad=entidad, modo=modo, columns=["nombre"], rows=data, row_count=rows
        )

    monkeypatch.setattr(runner, "execute_compiled", fake_execute)
    return await runner.run_semantic_query(
        {"entidad": "terceros", "modo": "detalle", "campos": ["nombre"], "limite": 50},
        modules=None,
        recorder=_recorder,
        full_fetch=10_001,
    )


async def test_the_catalog_says_the_table_is_already_shown(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    text = await _catalog_text(monkeypatch, rows=7)

    assert _SHOWN in text
    assert "No la copies" in text


async def test_a_short_catalog_result_has_no_card_note(monkeypatch: pytest.MonkeyPatch) -> None:
    assert _SHOWN not in await _catalog_text(monkeypatch, rows=3)


def _free(rows: int) -> FreeQueryResult:
    return FreeQueryResult(
        columns=["codigo"],
        rows=[{"codigo": i} for i in range(rows)],
        returned_rows=rows,
        truncated=False,
        total_rows=None,
    )


def test_the_free_query_says_the_table_is_already_shown() -> None:
    payload = format_result(_free(7), shown=50, kept=True, result_set_id="c-2")

    assert _SHOWN in payload
    assert "No la copies" in payload


def test_no_card_note_when_short_or_not_kept() -> None:
    assert _SHOWN not in format_result(_free(3), shown=50, kept=True)
    assert _SHOWN not in format_result(_free(7), shown=50, kept=False)


def test_an_explicit_top_n_is_still_listed() -> None:
    payload = format_result(_free(7), shown=50, kept=True)

    assert "número concreto de filas" in payload
