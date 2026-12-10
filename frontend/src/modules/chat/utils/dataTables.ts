import type { ResultColumnKind } from '../services/resultSetService'

const numberFormat = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 })
const centsFormat = new Intl.NumberFormat('es-CO', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

/** "Mostrando 8 de 214 filas", "214 filas" o "Mostrando 30 de más de 10.000 filas". */
export function rowCountLabel(shown: number, total: number, lowerBound: boolean): string {
  const totalText = `${lowerBound ? 'más de ' : ''}${numberFormat.format(total)}`
  if (shown >= total && !lowerBound) return `${totalText} ${total === 1 ? 'fila' : 'filas'}`
  return `Mostrando ${numberFormat.format(shown)} de ${totalText} filas`
}

const DATE_STYLE = { DAY: 'day', MONTH: 'month', YEAR: 'year' } as const
const CELL_STYLE = { ...DATE_STYLE, CENTS: 'cents' } as const
export type CellStyle = (typeof CELL_STYLE)[keyof typeof CELL_STYLE]

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

function dateParts(value: unknown): [string, string, string] | null {
  if (typeof value !== 'string') return null
  const [year, month, day] = value.slice(0, 10).split('-')
  return year && month && day ? [year, month, day] : null
}

/**
 * Cómo mostrar cada columna, mirando la columna entera:
 * - fechas: una consulta agrupada por mes o por año trae el primer día del
 *   periodo (2025-11-01), que se muestra "nov 2025" o "2025" en lugar de
 *   "01/11/2025". Igual que en los PDF.
 * - números: si algún valor tiene centavos, todos se muestran con dos
 *   decimales, para que la columna se lea pareja ("311.443.610,60", no
 *   "311.443.610,6" al lado de "483.967.224,17").
 */
export function columnStyles(
  kinds: readonly ResultColumnKind[],
  rows: readonly (readonly unknown[])[],
): CellStyle[] {
  return kinds.map((kind, index) => {
    if (kind === 'number') {
      const hasCents = rows.some((row) => {
        const value = row[index]
        return typeof value === 'number' && !Number.isInteger(value)
      })
      return hasCents ? CELL_STYLE.CENTS : CELL_STYLE.DAY
    }
    if (kind !== 'date') return DATE_STYLE.DAY
    const parts = rows.map((row) => dateParts(row[index])).filter((p) => p !== null)
    if (!parts.length || parts.some(([, , day]) => day !== '01')) return DATE_STYLE.DAY
    const allJanuary = parts.length > 1 && parts.every(([, month]) => month === '01')
    return allJanuary ? DATE_STYLE.YEAR : DATE_STYLE.MONTH
  })
}

export function formatPreviewCell(
  value: unknown,
  kind: ResultColumnKind,
  style: CellStyle = DATE_STYLE.DAY,
): string {
  if (value === null || value === undefined) return '—'
  if (kind === 'number' && typeof value === 'number') {
    return (style === CELL_STYLE.CENTS ? centsFormat : numberFormat).format(value)
  }
  if (kind === 'date' && typeof value === 'string') {
    const parts = dateParts(value)
    if (!parts) return value
    const [year, month, day] = parts
    if (style === DATE_STYLE.YEAR) return year
    if (style === DATE_STYLE.MONTH) return `${MONTHS[Number(month) - 1] ?? month} ${year}`
    return `${day}/${month}/${year}`
  }
  return String(value)
}
