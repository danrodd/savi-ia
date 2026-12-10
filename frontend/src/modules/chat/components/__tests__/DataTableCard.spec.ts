import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { columnStyles, formatPreviewCell, rowCountLabel } from '../../utils/dataTables'

const serviceMock = vi.hoisted(() => ({ preview: vi.fn(), export: vi.fn() }))
vi.mock('../../services/resultSetService', () => ({ resultSetService: serviceMock }))
const downloadMock = vi.hoisted(() => vi.fn())
vi.mock('@/lib/download', () => ({ triggerDownload: downloadMock }))

import DataTableCard from '../DataTableCard.vue'

const TABLE = {
  id: 'rs-1',
  title: 'Ventas por producto · producto contiene LLANTAS0183',
  total_rows: 214,
  total_is_lower_bound: false,
}

function preview(rows: number) {
  return {
    id: 'rs-1',
    title: TABLE.title,
    columns: [
      { key: 'cliente', label: 'Cliente', kind: 'text' },
      { key: 'celular', label: 'Celular', kind: 'text' },
      { key: 'unidades', label: 'Unidades', kind: 'number' },
    ],
    rows: Array.from({ length: rows }, (_, i) => [`Cliente ${i + 1}`, '3001234567', 1000 + i]),
    total_rows: 214,
    total_is_lower_bound: false,
    created_at: '2026-11-11T21:30:00Z',
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  globalThis.URL.createObjectURL = vi.fn(() => 'blob:x')
  globalThis.URL.revokeObjectURL = vi.fn()
})

describe('DataTableCard', () => {
  it('muestra una vista previa corta y dice cuántas filas hay en total', async () => {
    serviceMock.preview.mockResolvedValue(preview(30))

    const wrapper = mount(DataTableCard, { props: { table: TABLE } })
    await flushPromises()

    expect(wrapper.findAll('tbody tr')).toHaveLength(8)
    expect(wrapper.text()).toContain('Mostrando 8 de 214 filas')
    expect(wrapper.text()).toContain('Para ver todas las filas, use Exportar.')

    await wrapper.find('.data-card__more').trigger('click')
    expect(wrapper.findAll('tbody tr')).toHaveLength(30)
  })

  it('Exportar pide el archivo al servidor y lo descarga', async () => {
    serviceMock.preview.mockResolvedValue(preview(3))
    serviceMock.export.mockResolvedValue(new Blob(['x']))
    const wrapper = mount(DataTableCard, { props: { table: TABLE }, attachTo: document.body })
    await flushPromises()

    await (wrapper.vm as unknown as { exportAs: (f: string) => Promise<void> }).exportAs('xlsx')

    expect(serviceMock.export).toHaveBeenCalledWith('rs-1', 'xlsx')
    expect(downloadMock).toHaveBeenCalledWith(
      'blob:x',
      'Ventas por producto · producto contiene LLANTAS0183.xlsx',
    )
    wrapper.unmount()
  })

  it('si los datos vencieron, lo dice', async () => {
    const { HttpRequestError } = await import('@/lib/HttpClient')
    serviceMock.preview.mockRejectedValue(new HttpRequestError('no existe', 404))

    const wrapper = mount(DataTableCard, { props: { table: TABLE } })
    await flushPromises()

    expect(wrapper.text()).toContain('ya no están disponibles')
  })
})

describe('dataTables utils', () => {
  it('arma la leyenda de filas', () => {
    expect(rowCountLabel(8, 214, false)).toBe('Mostrando 8 de 214 filas')
    expect(rowCountLabel(3, 3, false)).toBe('3 filas')
    expect(rowCountLabel(30, 10000, true)).toBe('Mostrando 30 de más de 10.000 filas')
  })

  it('formatea números y fechas de la vista previa', () => {
    expect(formatPreviewCell(1234567.5, 'number')).toBe('1.234.567,5')
    expect(formatPreviewCell('2026-11-11', 'date')).toBe('11/11/2026')
    expect(formatPreviewCell(null, 'text')).toBe('—')
  })

  it('muestra los periodos agrupados como mes o año', () => {
    const rows = [
      ['2025-01-01T00:00:00-05:00', '2025-11-01T00:00:00-05:00', '2025-11-14', 10],
      ['2026-01-01T00:00:00-05:00', '2025-12-01T00:00:00-05:00', '2025-12-01', 20],
    ]

    const styles = columnStyles(['date', 'date', 'date', 'number'], rows)

    expect(styles).toEqual(['year', 'month', 'day', 'day'])
    expect(formatPreviewCell(rows[0]?.[0], 'date', styles[0])).toBe('2025')
    expect(formatPreviewCell(rows[0]?.[1], 'date', styles[1])).toBe('nov 2025')
    expect(formatPreviewCell(rows[0]?.[2], 'date', styles[2])).toBe('14/11/2025')
  })

  it('una columna con centavos los muestra en todas sus filas', () => {
    // Revisión del 2026-12-10: la misma columna de saldos mostraba
    // "311.443.610,6" y "172.104.189" junto a "483.967.224,17".
    const rows = [
      ['A', 483967224.17, 3],
      ['B', 311443610.6, 4],
      ['C', 172104189, 5],
    ]

    const styles = columnStyles(['text', 'number', 'number'], rows)

    expect(formatPreviewCell(rows[1]?.[1], 'number', styles[1])).toBe('311.443.610,60')
    expect(formatPreviewCell(rows[2]?.[1], 'number', styles[1])).toBe('172.104.189,00')
    // Una columna de enteros (cantidades) sigue sin decimales.
    expect(formatPreviewCell(rows[0]?.[2], 'number', styles[2])).toBe('3')
  })
})
