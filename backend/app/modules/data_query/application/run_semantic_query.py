"""Use case: ejecuta una consulta semántica de punta a punta.

Flujo: dict del LLM → parse → validar entidad → compilar → ejecutar →
formatear a texto legible. Captura errores de dominio y los devuelve como
texto accionable (el LLM lo usa para corregir o explicar al usuario);
nunca propaga stack traces ni detalle de la BD.
"""

from __future__ import annotations

import logging
from collections.abc import Awaitable, Callable, Collection, Sequence
from dataclasses import dataclass, replace
from decimal import Decimal
from typing import Any, cast
from uuid import UUID

from app.modules.data_query.application.permission_text import permission_denied_text
from app.modules.data_query.application.query_compiler import (
    compile_query,
    search_terms,
    widen_limit,
)
from app.modules.data_query.application.query_parser import parse_semantic_query
from app.modules.data_query.domain.exceptions import (
    SemanticQueryError,
    UnknownEntityError,
)
from app.modules.data_query.domain.query_result import QueryResult
from app.modules.data_query.domain.semantic_model import SemanticEntity
from app.modules.data_query.domain.semantic_query import (
    FilterOp,
    QueryFilter,
    QueryMode,
    SemanticQuery,
)
from app.modules.data_query.infrastructure.catalog import entity_names, get_entity
from app.modules.data_query.infrastructure.erp_query_executor import (
    count_compiled,
    execute_compiled,
)
from app.modules.documents.domain.result_set import CARD_MIN_ROWS, card_note

log = logging.getLogger(__name__)
audit_log = logging.getLogger("savi.audit")


# Recibe el resultado completo para guardarlo: título, columnas, etiquetas,
# filas y si trae datos personales. Lo arma la capa del chat; acá no se sabe
# dónde se guarda.
RowsRecorder = Callable[
    [str, list[str], dict[str, str], list[dict[str, Any]], bool, int | None], Awaitable[str]
]

_TITLES = {
    "ventas": "Ventas",
    "ventas_detalle": "Ventas por producto",
    "terceros": "Terceros",
    "cartera": "Cartera",
    "inventario": "Inventario",
    "inventario_rotacion": "Rotación de inventario",
    "compras": "Compras",
    "compras_detalle": "Compras por producto",
    "devoluciones_venta": "Devoluciones en venta",
    "devoluciones_compra": "Devoluciones en compra",
    "anticipos": "Anticipos",
}


def _value_text(value: object) -> str:
    if isinstance(value, list):
        return " y ".join(str(v) for v in cast(list[object], value))
    return str(value)


# Cómo se lee cada operador en el título (que también es el nombre del archivo).
_OP_WORDS = {
    "=": "",
    "!=": "distinto de",
    ">": "mayor a",
    ">=": "desde",
    "<": "menor a",
    "<=": "hasta",
    "entre": "entre",
    "contiene": "con",
    "en": "en",
}


def _labels_for(
    query: SemanticQuery, entity: SemanticEntity, labels: dict[str, str]
) -> dict[str, str]:
    """Los encabezados, ajustados a los filtros que acotan su significado."""
    adjusted = dict(labels)
    for f in query.filtros:
        filter_def = entity.filters.get(f.campo)
        if filter_def is None or not isinstance(f.valor, str):
            continue
        for column, label in dict(filter_def.labels_by_value).get(f.valor.strip().lower(), ()):
            if column in adjusted:
                adjusted[column] = label
    return adjusted


def _title(query: SemanticQuery, entity: SemanticEntity) -> str:
    """Título legible: "Rotación de inventario · Días sin venta desde 365"."""
    base = _TITLES.get(query.entidad, query.entidad.replace("_", " ").capitalize())
    parts: list[str] = []
    for f in query.filtros:
        if f.campo == "id" or f.campo.endswith("_id"):
            # Un id interno no le dice nada al usuario ("Tercero id 41").
            continue
        named = (
            dict(filter_def.title_by_value) if (filter_def := entity.filters.get(f.campo)) else {}
        )
        if isinstance(f.valor, str) and f.valor.strip().lower() in named:
            parts.append(named[f.valor.strip().lower()])
            continue
        field = entity.fields.get(f.campo)
        label = field.label if field is not None else f.campo.replace("_", " ").capitalize()
        if isinstance(f.valor, bool):
            # "Pendiente", no "Pendiente True".
            parts.append(label if f.valor else f"Sin {label.lower()}")
            continue
        words = _OP_WORDS.get(f.op.value, f.op.value)
        parts.append(" ".join(p for p in (label, words, _value_text(f.valor)) if p))
    return f"{base} · {', '.join(parts)}"[:150] if parts else base


async def run_semantic_query(
    raw: dict[str, Any],
    *,
    erp_database_id: UUID | None = None,
    modules: Collection[str] | None = None,
    recorder: RowsRecorder | None = None,
    full_fetch: int | None = None,
    viewer_id: int | None = None,
) -> str:
    """Devuelve texto markdown listo para que el LLM lo presente, o un
    mensaje de error accionable (también texto).

    Con `recorder` y `full_fetch`, la consulta lee hasta `full_fetch` filas: el
    modelo recibe las de su límite y el total, y `recorder` guarda todas.
    """
    try:
        query = parse_semantic_query(raw)
        entity = get_entity(query.entidad)
        if entity is None:
            raise UnknownEntityError(query.entidad, entity_names())
        denied = _denied_names(query, entity.restricted_names(modules))
        if denied:
            return permission_denied_text(denied)
        entity = entity.scoped_for(modules, viewer_id)
        if not entity.allowed_for(modules):
            # Defensa en profundidad: la descripción de la tool ya la marca sin permiso.
            return permission_denied_text({entity.name: entity.access_modules})
        compiled = compile_query(query, entity)
        labels = _labels_for(query, entity, compiled.select_labels)
    except SemanticQueryError as e:
        return f"No pude armar la consulta: {e}"

    keep_all = recorder is not None and full_fetch is not None and query.modo != QueryMode.RECORD
    shown_limit = compiled.limit
    try:
        if keep_all and full_fetch is not None:
            full = await execute_compiled(
                widen_limit(compiled, full_fetch),
                query.entidad,
                query.modo,
                erp_database_id=erp_database_id,
                max_rows=full_fetch,
            )
            result = replace(
                full,
                rows=full.rows[:shown_limit] if shown_limit else full.rows,
                row_count=min(len(full.rows), shown_limit or len(full.rows)),
                truncated=shown_limit is not None and len(full.rows) > shown_limit,
            )
        else:
            full = None
            result = await execute_compiled(
                compiled, query.entidad, query.modo, erp_database_id=erp_database_id
            )
    except Exception:
        log.exception("semantic_query_execution_failed entity=%s", query.entidad)
        return (
            "Hubo un problema técnico al consultar la información. "
            "Intenta reformular la pregunta o pide menos detalle."
        )

    if _is_empty(result):
        hint = _narrower_search_hint(query.filtros)
        if hint:
            return hint
        return _format_result(result, labels)
    _audit_personal_data(query, entity, erp_database_id, result.row_count)
    total: _Total | None = None
    saved_id: str | None = None
    if full is not None and recorder is not None and full_fetch is not None:
        exact: int | None = None
        if len(full.rows) >= full_fetch:
            # Más que lo que se guarda: se cuenta el total real.
            try:
                exact = await count_compiled(compiled, erp_database_id=erp_database_id)
            except Exception:  # noqa: BLE001 — sin el conteo, se informa "más de"
                log.warning("semantic_query_count_failed entity=%s", query.entidad, exc_info=True)
        total = (
            _Total(rows=exact, more=False)
            if exact is not None
            else _Total(rows=min(len(full.rows), full_fetch - 1), more=len(full.rows) >= full_fetch)
        )
        if len(full.rows) >= 2:
            personal = any(
                (item := entity.fields.get(c) or entity.dimensions.get(c)) is not None
                and item.required_modules
                for c in full.columns
            )
            try:
                saved_id = await recorder(
                    _title(query, entity),
                    full.columns,
                    labels,
                    full.rows,
                    personal,
                    exact,
                )
            except Exception:  # noqa: BLE001 — guardar no puede tumbar la respuesta
                log.exception("result_set_record_failed entity=%s", query.entidad)
                total = None
    note = await _mixed_matches_note(query, entity, erp_database_id)
    if saved_id:
        note += (
            f"\n\n_(Conjunto de datos: {saved_id}. Si el usuario quiere estos datos en un "
            "archivo o en un informe, usa entregar_archivo con este conjunto.)_"
        )
    return _format_result(result, labels, total) + note


@dataclass(frozen=True)
class _Total:
    rows: int
    more: bool


def _audit_personal_data(
    query: SemanticQuery, entity: SemanticEntity, erp_database_id: UUID | None, rows: int
) -> None:
    """Deja constancia de cada consulta que devolvió datos personales o bancarios.

    Quién, qué entidad, qué campos y cuántas filas; nunca los valores. El SQL
    libre ya queda en su propia tabla de auditoría.
    """
    sensitive = [
        name
        for name in (*query.campos, *query.dimensiones)
        if (item := entity.fields.get(name) or entity.dimensions.get(name)) is not None
        and item.required_modules
    ]
    if sensitive:
        audit_log.info(
            "personal_data_access erp_database_id=%s entity=%s fields=%s rows=%s",
            erp_database_id,
            entity.name,
            ",".join(sensitive),
            rows,
        )


def _denied_names(
    query: SemanticQuery, restricted: dict[str, tuple[str, ...]]
) -> dict[str, tuple[str, ...]]:
    """Lo que la consulta pide y el usuario no puede ver, con su módulo."""
    if not restricted:
        return {}
    asked = [*query.campos, *query.dimensiones, *(f.campo for f in query.filtros)]
    if query.orden is not None:
        asked.append(query.orden.campo)
    return {name: restricted[name] for name in asked if name in restricted}


# Cuántos valores distintos se nombran en el aviso de coincidencias mezcladas.
_MIXED_MATCHES_SHOWN = 10


async def _mixed_matches_note(
    query: SemanticQuery, entity: SemanticEntity, erp_database_id: UUID | None
) -> str:
    """Avisa cuando un total sin desglose suma varias cosas que el usuario
    nombró como una sola.

    "contiene" exige todas las palabras, no la frase: "tornillo MAD 6 2"
    coincide con 6 * 2", 6 * 1 1/2" y ZINCADO 6 * 1/2. Medido con
    Gemini: respondió 27.115 unidades "del tornillo MAD 6 * 2" sumando cinco
    productos, cuando ese producto tiene 18.183. Se verifica acá con una
    segunda consulta, con el mismo filtro, agrupada por el campo buscado.

    Agrupar por otra cosa no alcanza: por sucursal, "TORNILLO MAD 6 * 2\""
    dio 28.883 en Bodega, que son el 6 * 2" y el 6 * 1 1/2" juntos.
    """
    if query.modo != QueryMode.AGGREGATE:
        return ""
    flt = next(
        (
            f
            for f in query.filtros
            if f.op == FilterOp.CONTAINS
            and f.campo in entity.dimensions
            and f.campo not in query.dimensiones
        ),
        None,
    )
    if flt is None:
        return ""
    probe = replace(query, dimensiones=[flt.campo], orden=None, limite=_MIXED_MATCHES_SHOWN + 1)
    try:
        compiled = compile_query(probe, entity)
        result = await execute_compiled(
            compiled, probe.entidad, probe.modo, erp_database_id=erp_database_id
        )
    except Exception:
        # El aviso es una ayuda: si falla, la respuesta principal sigue sirviendo.
        log.exception("mixed_matches_probe_failed entity=%s", query.entidad)
        return ""
    names = [_fmt_value(row.get(flt.campo)) for row in result.rows]
    if len(names) <= 1:
        return ""
    shown = ", ".join(names[:_MIXED_MATCHES_SHOWN])
    more = " y otros" if len(names) > _MIXED_MATCHES_SHOWN else ""
    return (
        f"\n\n_(Nota: la búsqueda '{flt.valor}' en '{flt.campo}' coincidió con "
        f"varios valores distintos ({shown}{more}) y este total los SUMA a todos. "
        "Si el usuario preguntó por uno en particular, NO presentes este total "
        f"como suyo: repite la consulta con '{flt.campo}' en 'dimensiones' y "
        "responde solo el que corresponde, o muéstrale las opciones.)_"
    )


def _is_empty(result: QueryResult) -> bool:
    """Sin filas, o un agregado sin coincidencias: `SUM` sobre nada da una
    fila con todo en NULL, y el modelo la leía como "no se puede saber"."""
    return not result.rows or all(value is None for row in result.rows for value in row.values())


def _narrower_search_hint(filters: Sequence[QueryFilter]) -> str | None:
    """Una búsqueda por nombre con muchas palabras exige TODAS: "acetaminofen
    500 mg 10 tabletas" no encuentra "ACETAMINOFEN 500MG 10TAB". Medido: el
    modelo, en vez de reintentar, le preguntaba al usuario cómo se llamaba el
    producto. La indicación va en el resultado porque es donde el modelo
    decide qué hacer después; en la descripción de la tool no alcanzó."""
    for flt in filters:
        if flt.op != FilterOp.CONTAINS:
            continue
        terms = search_terms(str(flt.valor))
        if len(terms) >= 3:
            # El nombre y el primer número ("acetaminofen 500", "tornillo 6"):
            # la presentación y las unidades son lo que más cambia de escritura.
            number = next((t for t in terms[1:] if any(c.isdigit() for c in t)), None)
            keywords = f"{terms[0]} {number}" if number else terms[0]
            return (
                f"No hubo coincidencias con TODAS estas palabras en '{flt.campo}': "
                f"{', '.join(terms)}. El nombre en el ERP suele estar abreviado "
                f"(ej. '10TAB', '500MG'). Reintenta la consulta con 1 o 2 palabras "
                f"clave, por ejemplo '{keywords}', antes de responder que no existe."
            )
    return None


def _fmt_value(v: Any) -> str:
    if v is None:
        return "—"
    if isinstance(v, bool):
        return "Sí" if v else "No"
    if isinstance(v, Decimal | float):
        # Montos/números: separador de miles, sin decimales si es entero.
        num = float(v)
        if num == int(num):
            return f"{int(num):,}"
        return f"{num:,.2f}"
    return str(v)


def _format_result(result: QueryResult, labels: dict[str, str], total: _Total | None = None) -> str:
    if not result.rows:
        return "No encontré datos que coincidan con esa consulta."

    headers = [labels.get(c, c) for c in result.columns]

    if result.modo == QueryMode.RECORD or (
        result.row_count == 1 and result.modo != QueryMode.DETAIL
    ):
        # Formato clave-valor para un registro único.
        row = result.rows[0]
        lines = [f"- **{labels.get(c, c)}**: {_fmt_value(row[c])}" for c in result.columns]
        return "\n".join(lines)

    # Tabla markdown para agregados y detalle.
    sep = " | "
    out = [sep.join(headers), sep.join("---" for _ in headers)]
    for row in result.rows:
        out.append(sep.join(_fmt_value(row[c]) for c in result.columns))
    table = "\n".join(out)

    note = ""
    if total is not None and result.truncated:
        # El usuario tiene la tabla completa: el modelo lo dice y no la copia.
        # Separador de miles colombiano solo en el número: la frase lleva comas.
        number = f"{total.rows:,}".replace(",", ".")
        count = f"más de {number}" if total.more else number
        note = (
            f"\n\n_(Mostrando {result.row_count} de {count} filas. NO sumes estas filas "
            "para dar un total: para totales usa modo 'agregado' con métricas. La tabla "
            f"completa ({count} filas) ya le aparece al usuario debajo de tu respuesta, "
            "con el botón Exportar para bajarla en Excel, PDF o CSV: díselo con el total "
            "exacto y no copies todas las filas. Si el usuario pidió un número concreto "
            'de filas ("los 12 que más"), lista ese número.)_'
        )
    elif total is not None and total.rows >= CARD_MIN_ROWS:
        note = f"\n\n_({card_note(str(total.rows))})_"
    elif result.truncated:
        # El aviso tiene que decir QUÉ HACER, no solo que se cortó: sin la
        # instrucción, el modelo sumaba las filas visibles y presentaba ese
        # subtotal como el total del negocio.
        note = (
            f"\n\n_(Se cortó en {result.row_count} filas y hay más. NO sumes "
            "estas filas para dar un total: ese número sería solo de esta "
            "página. Para totales usa modo 'agregado' con métricas, o afina "
            "los filtros para acotar la búsqueda.)_"
        )
    return table + note
