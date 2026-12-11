"""Sin documentos cargados, el modelo no los busca antes de rechazar una
pregunta ajena: era una vuelta más del modelo que nunca encontraba nada."""

from __future__ import annotations

from datetime import date

from app.modules.chat.infrastructure.llm.system_prompt import (
    SYSTEM_PROMPT,
    build_system_prompt,
    has_documents,
)

_TODAY = date(2026, 12, 10)
_SKIP = "sáltate el paso 1"


def test_without_documents_the_search_step_is_skipped() -> None:
    prompt = build_system_prompt(_TODAY, has_documents=False)

    assert _SKIP in prompt
    # Al final: el resto del prompt sigue siendo el mismo prefijo (caché).
    assert prompt.startswith(SYSTEM_PROMPT)


def test_with_documents_the_prompt_is_unchanged() -> None:
    assert _SKIP not in build_system_prompt(_TODAY)


def test_no_document_context_means_no_documents() -> None:
    assert has_documents(None) is False
