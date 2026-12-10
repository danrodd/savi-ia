// Capturas de las pantallas de Administración: proveedores, bases de datos y conocimiento.
const path = require('path')
const L = require('./lib.cjs')

async function dialogo(page, pad = 14) {
  const r = await page.evaluate(() => {
    const d = document.querySelector('[role=dialog],[role=alertdialog]')
    const b = d.getBoundingClientRect()
    return { x: b.x, y: b.y, width: b.width, height: b.height }
  })
  const W = 1366, H = 860
  const x = Math.max(0, r.x - pad), y = Math.max(0, r.y - pad)
  return { x, y, width: Math.min(W, r.x + r.width + pad) - x, height: Math.min(H, r.y + r.height + pad) - y }
}

async function conAdmin() {
  const { browser, page } = await L.abrir()
  await L.login(page, 'SAVIQA', '123')
  return { browser, page }
}

async function proveedores() {
  const { browser, page } = await conAdmin()
  // Menú lateral del chat -> Administración
  await page.goto(L.BASE + '/'); await page.waitForTimeout(1500)
  await L.anotar(page, [{ text: 'Administración', tag: 'button', n: 1, side: 'right' }])
  await L.shot(page, 'prov-01-administracion', { clip: { x: 0, y: 640, width: 420, height: 220 } })
  await L.quitarAnotaciones(page)

  await page.goto(L.BASE + '/admin/proveedores-ia'); await page.waitForTimeout(2500)
  await L.anotar(page, [
    { sel: '.provider-card:nth-of-type(1) .status', n: 1, side: 'bottom' },
    { sel: '.provider-card:nth-of-type(3) .status', n: 2, side: 'left' },
    { sel: '.provider-card:nth-of-type(1) .provider-card__group', n: 3, side: 'left' },
    { sel: '.provider-card:nth-of-type(1) .provider-card__status-row', n: 4, side: 'left' },
    { sel: '.provider-card:nth-of-type(1) .provider-card__actions button:nth-of-type(1)', n: 5, side: 'bottom' },
    { sel: '.provider-card:nth-of-type(1) .provider-card__actions span button', n: 6, side: 'bottom' },
  ])
  await L.shot(page, 'prov-02-lista', { clip: { x: 272, y: 0, width: 1094, height: 660 } })
  await L.quitarAnotaciones(page)

  // Editar Claude
  await page.locator('.provider-card').nth(0).getByRole('button', { name: 'Editar' }).click()
  await page.waitForTimeout(9000)
  await L.anotar(page, [
    { sel: '[role=dialog] select', n: 1, side: 'right' },
    { sel: '[role=dialog] input[type=password]', n: 2, side: 'right' },
    { text: 'Probar conexión', tag: '[role=dialog] button', n: 3, side: 'bottom' },
    { sel: '[role=dialog] .form__models', n: 4, side: 'left' },
    { sel: '[role=dialog] summary', n: 5, side: 'right' },
    { text: 'Guardar', tag: '[role=dialog] button', n: 6, side: 'right' },
  ])
  await L.shot(page, 'prov-03-editar-claude', { clip: await dialogo(page) })
  await L.quitarAnotaciones(page)
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await page.waitForTimeout(500)

  // Editar Gemini con una clave de ejemplo (nunca se guarda)
  await page.locator('.provider-card').nth(1).getByRole('button', { name: 'Editar' }).click()
  await page.waitForTimeout(3000)
  await page.locator('[role=dialog] input[type=password]').fill('EJEMPLO-clave-falsa-que-no-existe-0000000000')
  await page.waitForTimeout(3000)
  await page.locator('[role=dialog]').getByRole('button', { name: 'Probar conexión' }).click()
  await page.waitForTimeout(4000)
  await L.anotar(page, [
    { sel: '[role=dialog] input[type=password]', n: 1, side: 'right' },
    { text: 'Probar conexión', tag: '[role=dialog] button', n: 2, side: 'bottom' },
    { sel: '[data-testid=provider-test-detail]', n: 3, side: 'right' },
  ])
  await L.shot(page, 'prov-04-clave-invalida', { clip: await dialogo(page) })
  await L.quitarAnotaciones(page)
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await page.waitForTimeout(500)

  // Editar OpenAI: modelos y precios
  await page.locator('.provider-card').nth(2).getByRole('button', { name: 'Editar' }).click()
  await page.waitForTimeout(3500)
  await L.anotar(page, [
    { sel: '[role=dialog] .form__models', n: 1, side: 'left' },
    { sel: '[role=dialog] .form__recommendation', n: 2, side: 'right' },
  ])
  await L.shot(page, 'prov-05-modelos', { clip: await dialogo(page) })
  await L.quitarAnotaciones(page)
  await page.locator('[role=dialog] summary').click()
  await page.waitForTimeout(500)
  await page.locator('[role=dialog] .pricing').scrollIntoViewIfNeeded()
  await L.anotar(page, [{ sel: '[role=dialog] .pricing', n: 1, side: 'left' }])
  await L.shot(page, 'prov-06-precios', { clip: await dialogo(page) })
  await L.quitarAnotaciones(page)
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await page.waitForTimeout(500)

  // Diálogo de activación (se cancela siempre)
  await page.locator('.provider-card').nth(0).getByRole('button', { name: 'Activar' }).click()
  await page.waitForTimeout(700)
  await L.anotar(page, [
    { sel: '[role=dialog] .activate__warning', n: 1, side: 'left' },
    { sel: '[role=dialog] .activate__note', n: 2, side: 'left' },
    { text: 'Cancelar', tag: '[role=dialog] button', n: 3, side: 'bottom' },
    { text: 'Activar', tag: '[role=dialog] button', n: 4, side: 'bottom' },
  ])
  await L.shot(page, 'prov-07-activar', { clip: await dialogo(page) })
  await L.quitarAnotaciones(page)
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await browser.close()
}

async function bases() {
  const { browser, page } = await conAdmin()
  await page.goto(L.BASE + '/admin/bases-datos'); await page.waitForTimeout(2000)
  await L.anotar(page, [
    { text: 'Nueva base', tag: 'button', n: 1, side: 'top' },
    { text: 'Importar', tag: 'button', n: 2, side: 'top' },
    { text: 'Exportar', tag: 'button', n: 3, side: 'top' },
    { sel: '.dbtable thead', n: 4, side: 'left' },
    { sel: 'tbody tr:nth-child(2) .dbtable__actions', n: 5, side: 'left' },
  ])
  await L.shot(page, 'bases-01-lista', { clip: { x: 272, y: 0, width: 1094, height: 520 } })
  await L.quitarAnotaciones(page)

  // Nueva base con datos de ejemplo
  await page.getByRole('button', { name: 'Nueva base' }).click()
  await page.waitForTimeout(600)
  const d = page.locator('[role=dialog]')
  const campos = d.locator('input')
  await campos.nth(0).fill('CLIENTE01')
  await campos.nth(1).fill('Empresa de ejemplo S.A.S.')
  await campos.nth(2).fill('192.168.1.50')
  await campos.nth(3).fill('5432')
  await campos.nth(4).fill('erp_cliente')
  await campos.nth(5).fill('savi_lectura')
  await campos.nth(6).fill('xxxxxxxxxxxx')
  await page.waitForTimeout(300)
  const cajas = await page.evaluate(() => [...document.querySelectorAll('[role=dialog] .dbform__field')].map((e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y + 14, w: b.width, h: b.height - 14 } }))
  await L.anotar(page, cajas.slice(0, 8).map((b, i) => ({ box: b, n: i + 1, side: 'left', pad: 2 })))
  await L.shot(page, 'bases-02-nueva', { clip: await dialogo(page) })
  await L.quitarAnotaciones(page)

  // Error: el servidor no responde
  await d.getByRole('button', { name: 'Probar conexión' }).click()
  // El motivo ya viene completo (una sola frase): se espera el recuadro, no un texto fijo.
  await d.locator('.dbform__result').waitFor({ timeout: 40000 }).catch(() => {})
  await page.waitForTimeout(500)
  await L.anotar(page, [
    { text: 'Probar conexión', tag: '[role=dialog] button', n: 1, side: 'bottom' },
    { sel: '.dbform__result', n: 2, side: 'left' },
  ])
  await L.shot(page, 'bases-03-error-servidor', { clip: await dialogo(page) })
  console.log('detalle servidor:', await page.locator('.dbform__result').innerText())
  await L.quitarAnotaciones(page)

  // Error: usuario o contraseña (contra el servidor local, con un usuario que no existe)
  await campos.nth(2).fill('localhost')
  await campos.nth(5).fill('usuario_inexistente')
  await d.getByRole('button', { name: 'Probar conexión' }).click()
  await page.waitForTimeout(7000)
  await L.anotar(page, [{ sel: '.dbform__result', n: 1, side: 'left' }])
  await L.shot(page, 'bases-04-error-usuario', { clip: await dialogo(page) })
  await L.quitarAnotaciones(page)
  console.log('detalle usuario:', await page.locator('.dbform__result').innerText())

  // Error: puerto cerrado
  await campos.nth(3).fill('5999')
  await d.getByRole('button', { name: 'Probar conexión' }).click()
  await page.waitForTimeout(7000)
  console.log('detalle puerto:', await page.locator('.dbform__result').innerText())
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await page.waitForTimeout(500)

  // Confirmación de eliminar (se cancela)
  await page.locator('tbody tr').nth(2).getByRole('button', { name: 'Eliminar' }).click()
  await page.waitForTimeout(600)
  await L.anotar(page, [{ text: 'Cancelar', tag: '[role=dialog] button, [role=alertdialog] button', n: 1, side: 'bottom' }])
  await L.shot(page, 'bases-05-confirmar', { clip: await dialogo(page) })
  await L.quitarAnotaciones(page)
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await page.waitForTimeout(400)

  // Exportar (se cierra sin exportar)
  await page.getByRole('button', { name: 'Exportar' }).click()
  await page.waitForTimeout(500)
  await L.shot(page, 'bases-06-exportar', { clip: await dialogo(page) })
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await browser.close()
}

module.exports = { proveedores, bases, dialogo, conAdmin }
