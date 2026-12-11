"""Entidad de cartera: saldos pendientes por documento.

Tabla `Cartera.FacturaTercero` (ver docs/DB_MAP.md §2.4). Cubre las dos
puntas de la deuda: lo que los clientes le deben a la empresa y lo que la
empresa les debe a sus proveedores.

POR QUÉ ESTA ENTIDAD EXISTE
---------------------------
Antes de modelarla, "¿cuál es nuestra cartera vencida?" se resolvía con
`consultar_libre` y cada proveedor de IA escribía su propio SQL. Medido en
la batería de validación: Gemini respondió $2.211 M (solo clientes) y
OpenAI $10.906 M (todo junto) — ambos "correctos" para su interpretación,
con 5x de diferencia, y sin decirle al usuario cuál habían usado.

Modelarla fija tres cosas:
- El SQL lo escribimos nosotros: misma pregunta, mismo número, siempre.
- Queda disponible para usuarios comunes. `consultar_libre` es solo para
  administradores, así que hasta ahora esta pregunta era incontestable
  para un usuario normal.
- La ambigüedad se vuelve visible: la dimensión `tipo` traduce el entero a
  una etiqueta legible, así la respuesta dice de qué está hablando.

EL MAPEO DE `tipoDocumento`
---------------------------
No es una FK: es un enum de la aplicación. Los valores se dedujeron
cruzando los saldos reales contra `General.Documento`:

| Valor | Documentos que agrupa                                  | Lado      |
|-------|--------------------------------------------------------|-----------|
| 2     | Factura de venta electrónica                           | Cliente   |
| 3     | Factura proveedor, acreedores, ajustes CxP, soporte    | Proveedor |
| 7     | Comprobantes de pago a proveedores                     | Proveedor |
| 9     | Notas de contabilidad, legalización de costos, NC compras | Proveedor |
| 13    | Devolución en compras (visto en frami)                 | Proveedor |
| 14    | Notas crédito de facturación (CEDIS)                   | Cliente   |
| 15    | Factura proveedor otros acreedores, documento soporte 2 | Proveedor |

OJO CON LAS NOTAS CRÉDITO (tipo 14): tienen `valorSaldo` positivo, pero
conceptualmente REDUCEN lo que el cliente debe. Por eso no se suman a la
cartera de clientes: quedan en su propia categoría, visibles en el
desglose. Lo mismo vale para las devoluciones en compras (tipo 13), que
reducen lo que se le debe al proveedor. Si el negocio define que deben
restar, se cambia acá y en un solo lugar — que es precisamente la ventaja
de modelarlo.
"""

from __future__ import annotations

from app.modules.data_query.domain.semantic_model import (
    DimensionDef,
    FieldDef,
    FilterDef,
    JoinDef,
    MetricDef,
    RowScope,
    SemanticEntity,
)
from app.modules.data_query.domain.semantic_query import FilterOp
from app.modules.data_query.infrastructure.catalog._names import (
    tercero_display_name,
    tercero_search_text,
)
from app.modules.data_query.infrastructure.catalog._tercero_fields import (
    contact_dimensions,
    contact_fields,
    municipality_sql,
)

_TERCERO_NAME = tercero_display_name()

_DATE_OPS = (FilterOp.BETWEEN, FilterOp.GTE, FilterOp.LTE, FilterOp.EQ)

# Traducción del enum a lenguaje de negocio. Se emite como dimensión para
# que el modelo NO tenga que interpretar el entero — y para que la
# respuesta al usuario diga de qué lado de la deuda está hablando.
_TIPO_LABEL = """CASE ft."tipoDocumento"
        WHEN 2 THEN 'Por cobrar a clientes'
        WHEN 14 THEN 'Notas crédito a clientes'
        WHEN 3 THEN 'Por pagar a proveedores'
        WHEN 7 THEN 'Pagos a proveedores'
        WHEN 9 THEN 'Otros por pagar (contable)'
        WHEN 13 THEN 'Devoluciones a proveedores'
        WHEN 15 THEN 'Otros por pagar (acreedores)'
        ELSE 'Sin clasificar'
    END"""

# Agrupación gruesa, para responder "cuánto nos deben" contra "cuánto
# debemos" sin que el usuario tenga que conocer los seis tipos.
#
# Las notas crédito (14) van en su PROPIO bucket y no dentro de Clientes:
# tienen saldo positivo pero reducen la deuda del cliente, así que
# sumarlas ahí infla lo por cobrar (~$97 M sobre ~$2.194 M medidos). Que
# aparezcan aparte obliga a mirarlas en vez de esconderlas en un total.
_LADO_LABEL = """CASE
        WHEN ft."tipoDocumento" = 2 THEN 'Por cobrar a clientes'
        WHEN ft."tipoDocumento" = 14 THEN 'Notas crédito a clientes'
        WHEN ft."tipoDocumento" = 13 THEN 'Devoluciones a proveedores'
        WHEN ft."tipoDocumento" IN (3, 7, 9, 15) THEN 'Por pagar a proveedores'
        ELSE 'Sin clasificar'
    END"""

# Clave del filtro `lado`. Mismos buckets que `_LADO_LABEL`, pero con
# palabras que no se contienen entre sí: 'clientes' solo matchea lo por
# cobrar.
_LADO_KEY = """CASE
        WHEN ft."tipoDocumento" = 2 THEN 'clientes'
        WHEN ft."tipoDocumento" = 14 THEN 'notas'
        WHEN ft."tipoDocumento" = 13 THEN 'devoluciones'
        WHEN ft."tipoDocumento" IN (3, 7, 9, 15) THEN 'proveedores'
        ELSE 'sin clasificar'
    END"""

_VENCIDA = 'ft."fechaVencimientoCuota" < NOW()'


CARTERA = SemanticEntity(
    name="cartera",
    base_table='"Cartera"."FacturaTercero" ft',
    # Cartera = deuda VIVA. Un documento saldado no es cartera, igual que
    # una factura anulada no es una venta.
    base_filters=('ft."valorSaldo" > 0',),
    # Cada punta con el módulo que la muestra en el ERP. Un cajero con Ventas
    # ve lo que deben los clientes; las deudas con proveedores, solo quien
    # tiene Cuentas por Pagar. Los tipos sin clasificar, solo un administrador.
    row_scopes=(
        RowScope(
            'ft."tipoDocumento" IN (2, 14)',
            ("CUENTACOBRAR", "VENTA"),
            "lo que deben los clientes (y sus notas crédito)",
        ),
        RowScope(
            'ft."tipoDocumento" IN (3, 7, 9, 13, 15)',
            ("CUENTAPAGAR",),
            "lo que se debe a proveedores",
        ),
    ),
    description=(
        "Saldos pendientes de cobro y de pago. Úsala para 'cartera "
        "vencida', 'cuánto nos deben los clientes', 'cuánto le debemos a "
        "proveedores' y antigüedad de la deuda. Los anticipos NO están aquí "
        "(usa 'anticipos'): sin cartera, un tercero puede tener anticipos.\n"
        "REGLA OBLIGATORIA: esta entidad mezcla DOS deudas opuestas — lo "
        "que los clientes deben a la empresa y lo que la empresa debe a "
        "sus proveedores. Un total sin separar suma las dos y NO significa "
        "nada. Siempre: (a) agrupa por la dimensión 'lado', o (b) filtra "
        "por 'lado' si el usuario pidió una sola punta. Si la pregunta no "
        "aclara cuál quiere, devuelve el desglose por 'lado' y que elija.\n"
        "El filtro 'lado' usa SIEMPRE el operador 'contiene', con una "
        "de estas palabras: 'clientes' (lo que nos deben), 'proveedores' "
        "(lo que debemos), 'notas' (notas crédito) o 'devoluciones'. 'clientes' NO "
        "incluye las notas crédito: si el usuario las quiere, pídelas "
        "aparte o agrupa por 'lado'.\n"
        "Para las ventas facturadas usa 'ventas', que es otra cosa."
    ),
    joins={
        "tercero": JoinDef(
            "tercero",
            'JOIN "Tercero"."Tercero" t ON t."idTercero" = ft."idTercero"',
        ),
    },
    metrics={
        "saldo": MetricDef("saldo", 'SUM(ft."valorSaldo")', "Saldo pendiente"),
        "saldo_vencido": MetricDef(
            "saldo_vencido",
            f'SUM(CASE WHEN {_VENCIDA} THEN ft."valorSaldo" ELSE 0 END)',
            "Saldo vencido",
        ),
        "documentos": MetricDef("documentos", "COUNT(*)", "Cantidad de documentos"),
        "valor_original": MetricDef("valor_original", 'SUM(ft."valorDocumento")', "Valor original"),
        "valor_pagado": MetricDef("valor_pagado", 'SUM(ft."valorPagado")', "Valor pagado"),
    },
    dimensions={
        **contact_dimensions(requires=("tercero",)),
        "lado": DimensionDef("lado", _LADO_LABEL, "Clientes o proveedores"),
        "tipo": DimensionDef("tipo", _TIPO_LABEL, "Tipo de documento"),
        "tercero": DimensionDef(
            "tercero", _TERCERO_NAME, "Cliente o proveedor", requires=("tercero",)
        ),
        "mes_vencimiento": DimensionDef(
            "mes_vencimiento",
            "DATE_TRUNC('month', ft.\"fechaVencimientoCuota\")",
            "Mes de vencimiento",
        ),
    },
    fields={
        **contact_fields(requires=("tercero",)),
        "municipio": FieldDef(
            "municipio", municipality_sql(), "Municipio", requires=("tercero",), default=False
        ),
        "numero": FieldDef("numero", 'ft."numero"', "Número"),
        "cuota": FieldDef("cuota", 'ft."cuota"', "Cuota"),
        "fecha_factura": FieldDef("fecha_factura", 'ft."fechaFactura"', "Fecha del documento"),
        "fecha_vencimiento": FieldDef(
            "fecha_vencimiento", 'ft."fechaVencimientoCuota"', "Vencimiento"
        ),
        "saldo": FieldDef("saldo", 'ft."valorSaldo"', "Saldo"),
        "tipo": FieldDef("tipo", _TIPO_LABEL, "Tipo de documento"),
        "tercero": FieldDef("tercero", _TERCERO_NAME, "Cliente o proveedor", requires=("tercero",)),
    },
    filters={
        "fecha_vencimiento": FilterDef(
            "fecha_vencimiento",
            'ft."fechaVencimientoCuota"',
            _DATE_OPS,
            value_type="date",
        ),
        "fecha_factura": FilterDef(
            "fecha_factura", 'ft."fechaFactura"', _DATE_OPS, value_type="date"
        ),
        # Filtrar por `lado` es lo primero que intenta el modelo cuando el
        # usuario pide una sola punta ("cuánto nos deben los clientes").
        # Sin este filtro tenía que conocer los enteros de `tipoDocumento`,
        # y terminaba devolviendo el total mezclado.
        #
        # SOLO 'contiene', nunca '=': los valores son etiquetas largas
        # ("Por pagar a proveedores") y el modelo filtraba por 'proveedores'
        # a secas. Con '=' eso devolvía CERO EN SILENCIO — medido con
        # gpt-6-luna, que respondió "no hay facturas pendientes a
        # proveedores" habiendo $9.120 millones. Un filtro que no matchea
        # tiene que fallar fuerte, no devolver vacío: sin '=' el compilador
        # rechaza con la lista de operadores válidos y el modelo corrige.
        #
        # Y se compara contra una CLAVE corta, no contra la etiqueta: la
        # etiqueta "Notas crédito a clientes" contiene 'clientes', así que
        # "cuánto nos deben los clientes" sumaba las notas crédito a lo por
        # cobrar — medido en farmacias_similares: $2.291 M en vez de
        # $2.194 M. Es el error que el bucket propio de las NC quería evitar.
        "lado": FilterDef(
            "lado",
            f"({_LADO_KEY})",
            (FilterOp.CONTAINS,),
            title_by_value=(
                ("clientes", "Por cobrar a clientes"),
                ("notas", "Notas crédito a clientes"),
                ("devoluciones", "Devoluciones a proveedores"),
                ("proveedores", "Por pagar a proveedores"),
            ),
            labels_by_value=(
                ("clientes", (("tercero", "Cliente"),)),
                ("notas", (("tercero", "Cliente"),)),
                ("devoluciones", (("tercero", "Proveedor"),)),
                ("proveedores", (("tercero", "Proveedor"),)),
            ),
        ),
        "tipo_documento": FilterDef(
            "tipo_documento",
            'ft."tipoDocumento"',
            (FilterOp.EQ, FilterOp.IN),
            value_type="number",
        ),
        "tercero_id": FilterDef(
            "tercero_id", 'ft."idTercero"', (FilterOp.EQ, FilterOp.IN), value_type="number"
        ),
        "tercero": FilterDef(
            "tercero", tercero_search_text(), (FilterOp.CONTAINS,), requires=("tercero",)
        ),
        # `vencida=true` es el filtro que se quiere el 90% de las veces, y
        # ahorra que el modelo tenga que calcular la fecha de hoy.
        "vencida": FilterDef("vencida", f"({_VENCIDA})", (FilterOp.EQ,), value_type="bool"),
    },
    # El compilador RECHAZA un agregado que no separe por alguna de estas.
    # La regla escrita en `description` no alcanzaba: medido con la misma
    # pregunta, Gemini y OpenAI la respetaban y Claude devolvía el total
    # mezclado igual. Acá no depende de que el modelo haga caso.
    #
    # Cualquiera de las tres desambigua: `lado` es la gruesa, `tipo` es más
    # fina, y `tipo_documento` acota a una sola clase de documento.
    require_dimensions=("lado", "tipo", "tipo_documento"),
    detail_max_rows=30,
)
