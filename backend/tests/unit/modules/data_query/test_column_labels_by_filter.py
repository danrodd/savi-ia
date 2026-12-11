"""Con la cartera filtrada a un solo lado, el encabezado dice "Cliente" o
"Proveedor", no "Cliente o proveedor" (ronda 3 de la revisión)."""

from __future__ import annotations

from app.modules.data_query.application.query_parser import parse_semantic_query
from app.modules.data_query.application.run_semantic_query import (
    _labels_for,  # pyright: ignore[reportPrivateUsage]
)
from app.modules.data_query.infrastructure.catalog import get_entity


def _labels(lado: str | None) -> dict[str, str]:
    entity = get_entity("cartera")
    assert entity is not None
    filtros = [{"campo": "lado", "op": "contiene", "valor": lado}] if lado else []
    query = parse_semantic_query(
        {"entidad": "cartera", "modo": "detalle", "campos": ["tercero"], "filtros": filtros}
    )
    return _labels_for(query, entity, {"tercero": "Cliente o proveedor", "saldo": "Saldo"})


def test_receivables_say_client() -> None:
    assert _labels("clientes") == {"tercero": "Cliente", "saldo": "Saldo"}
    assert _labels("Notas")["tercero"] == "Cliente"


def test_payables_say_supplier() -> None:
    assert _labels("proveedores")["tercero"] == "Proveedor"


def test_without_a_side_it_stays_mixed() -> None:
    assert _labels(None)["tercero"] == "Cliente o proveedor"
