"""Tool MCP `consultar_datos` — consulta semántica de la BD del ERP.

El LLM NO escribe SQL: arma un objeto de consulta (entidad + modo +
métricas/dimensiones/campos/filtros) que un compilador determinístico
traduce a SQL parametrizado. Ver docs/DB_ACCESS_DESIGN.md.

La descripción de la tool se genera desde el catálogo semántico para que
el LLM sepa exactamente qué entidades y campos puede pedir, sin
desincronizarse del modelo.
"""

from __future__ import annotations

from collections.abc import Collection
from typing import Any, cast
from uuid import UUID

from app.modules.chat.infrastructure.llm.tools.result_sets import FULL_FETCH, make_recorder
from app.modules.data_query.application.permission_text import user_message
from app.modules.data_query.application.run_semantic_query import run_semantic_query
from app.modules.data_query.infrastructure.catalog import denied_entities, list_entities


def build_description(modules: Collection[str] | None = None) -> str:
    """Genera la descripción de la tool desde el catálogo vigente.

    Solo lista las entidades que el usuario puede consultar: si el modelo ni
    las ve, no promete datos que después le serían negados.
    """
    lines: list[str] = [
        "Consulta datos del ERP del cliente. NO escribes SQL: armas un "
        "objeto de consulta y el sistema lo traduce de forma segura.",
        "",
        "El argumento `consulta` es un objeto con esta forma:",
        "{",
        '  "entidad": "<nombre>",',
        '  "modo": "agregado" | "detalle" | "registro",',
        '  "metricas": ["..."],      // solo modo agregado',
        '  "dimensiones": ["..."],   // agrupar por (modo agregado)',
        '  "campos": ["..."],        // columnas (modo detalle/registro)',
        '  "filtros": [{"campo": "...", "op": "=", "valor": ...}],',
        '  "orden": {"campo": "...", "dir": "desc"},',
        '  "limite": 20',
        "}",
        "",
        "Operadores de filtro: =, !=, >, >=, <, <=, entre (valor=[a,b]), "
        "contiene (texto), en (valor=[...]).",
        "",
        "Modos:",
        "- agregado: métricas agrupadas por dimensiones (totales, conteos).",
        "- detalle: lista de filas. Tú ves hasta ~30 y el total; el usuario recibe la "
        "lista completa (hasta 10.000 filas) para exportarla en Excel, PDF o CSV.",
        "- registro: un único registro identificado por su clave.",
        "",
        'Reglas: para un listado largo ("la base de clientes", "todos los que '
        'compraron X") usa modo detalle o agregado sin achicar el límite: el usuario '
        "recibe todas las filas. Para totales usa agregados. Para buscar un cliente "
        "por nombre usa entidad 'terceros', modo 'detalle', filtro {campo:'nombre', op:'contiene', "
        "valor:'<texto>'} y obtén su 'id', luego filtra ventas por "
        "{campo:'cliente_id', op:'=', valor:<id>}.",
        "",
        "=== Entidades disponibles ===",
    ]

    for full in list_entities(modules):
        # Lo que este usuario puede pedir: sin los campos que exigen un módulo
        # que no tiene. Si el modelo no los ve, no los promete.
        ent = full.scoped_for(modules)
        hidden = full.restricted_names(modules)
        lines.append(f"\n## {ent.name}")
        if ent.description:
            lines.append(ent.description)
        visible = ent.visible_scopes(modules)
        if modules is not None and ent.row_scopes and len(visible) < len(ent.row_scopes):
            # Sin esto el modelo pedía "el lado proveedores", recibía vacío y
            # contestaba que no había deudas, cuando lo que no hay es permiso.
            labels = " y ".join(s.label for s in visible)
            lines.append(
                f"PERMISOS: este usuario solo puede ver {labels}. Si pregunta por "
                "el resto, dile que no tiene acceso a esa información en el ERP."
            )
        if hidden:
            needed = tuple(dict.fromkeys(m for required in hidden.values() for m in required))
            lines.append(
                f"PERMISOS: este usuario no puede ver {', '.join(hidden)}. Si los pide, "
                "entrega lo demás y dile exactamente esto, sin intentar conseguirlos: "
                f'"{user_message(needed)}"'
            )
        if ent.metrics:
            metricas = ", ".join(f"{m.name} ({m.label})" for m in ent.metrics.values())
            lines.append(f"- métricas: {metricas}")
        if ent.dimensions:
            dims = ", ".join(f"{d.name} ({d.label})" for d in ent.dimensions.values())
            lines.append(f"- dimensiones: {dims}")
        if ent.fields:
            campos = ", ".join(f"{c.name} ({c.label})" for c in ent.fields.values())
            lines.append(f"- campos (detalle/registro): {campos}")
        if ent.filters:
            filtros = ", ".join(ent.filters)
            lines.append(f"- filtros: {filtros}")

    denied = denied_entities(modules)
    if denied:
        # Sin esto el modelo no sabía que existían y contestaba "no puedo consultar
        # eso desde aquí", sin decirle al usuario que es un tema de permisos.
        lines += [
            "",
            "=== Sin permiso para este usuario ===",
            "Estas existen en el ERP, pero el usuario no tiene el permiso. Si pregunta "
            "por algo de ellas, NO lo busques por otro camino: dile exactamente la frase "
            "indicada.",
        ]
        for ent in denied:
            topic = ent.description.split(".")[0].strip()
            about = f" ({topic})" if topic else ""
            lines.append(f'- {ent.name}{about}: "{user_message(ent.access_modules)}"')

    return "\n".join(lines)


async def consultar_datos_impl(
    args: dict[str, Any],
    *,
    erp_database_id: UUID | None = None,
    modules: Collection[str] | None = None,
    conversation_id: UUID | None = None,
    viewer_id: int | None = None,
) -> dict[str, Any]:
    consulta = args.get("consulta")
    if not isinstance(consulta, dict):
        return {
            "content": [
                {
                    "type": "text",
                    "text": (
                        "El argumento 'consulta' debe ser un objeto con la forma "
                        "{entidad, modo, ...}."
                    ),
                }
            ],
            "isError": True,
        }
    text = await run_semantic_query(
        cast(dict[str, Any], consulta),
        erp_database_id=erp_database_id,
        modules=modules,
        recorder=make_recorder(conversation_id),
        full_fetch=FULL_FETCH,
        viewer_id=viewer_id,
    )
    return {"content": [{"type": "text", "text": text}]}
