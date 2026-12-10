// Captura las pantallas anotadas de los 4 manuales de SAVI.
// Uso: node capturar.cjs uso | proveedores | bases | conocimiento | limpiar | todo
// Requiere SAVI corriendo (frontend en http://localhost:5173, backend en http://127.0.0.1:8000).
const fs = require('fs')
const path = require('path')
const L = require('./lib.cjs')

const TMP = process.env.SAVI_TMP || path.join(__dirname, '.tmp')
fs.mkdirSync(TMP, { recursive: true })

async function esperarRespuesta(page, minMs = 2500) {
  await page.waitForTimeout(minMs)
  await page.waitForFunction(
    () => !document.querySelector('[aria-label="Detener"]') && document.body.innerText.includes('Regenerar'),
    null,
    { timeout: 150000 },
  )
  await page.waitForTimeout(1200)
}

async function preguntar(page, usuario, texto) {
  const ta = page.getByPlaceholder('Preguntale a SAVI…')
  await ta.fill(texto)
  await ta.press('Enter')
  await page.waitForURL(/\/c\//, { timeout: 20000 }).catch(() => {})
  await L.idActual(page, usuario)
  await esperarRespuesta(page)
}

// Rectángulo (en px CSS) que envuelve a varios selectores, con margen.
async function caja(page, sels, pad = 16) {
  return page.evaluate(
    ([sels, pad]) => {
      let x1 = 1e9, y1 = 1e9, x2 = 0, y2 = 0
      for (const s of sels) {
        const el = typeof s === 'string' ? document.querySelector(s) : null
        if (!el) continue
        const b = el.getBoundingClientRect()
        x1 = Math.min(x1, b.x); y1 = Math.min(y1, b.y); x2 = Math.max(x2, b.right); y2 = Math.max(y2, b.bottom)
      }
      const W = window.innerWidth, H = window.innerHeight
      x1 = Math.max(0, x1 - pad); y1 = Math.max(0, y1 - pad)
      return { x: x1, y: y1, width: Math.min(W, x2 + pad) - x1, height: Math.min(H, y2 + pad) - y1 }
    },
    [sels, pad],
  )
}

async function imagenFactura() {
  const file = path.join(TMP, 'factura-ejemplo.png')
  const { browser, page } = await L.abrir({ scale: 1 })
  await page.setContent(`<body style="margin:0;font-family:Arial;background:#fff;width:520px">
  <div style="padding:24px;border:2px solid #333;margin:10px">
  <h2 style="margin:0 0 6px">FACTURA DE VENTA (ejemplo)</h2><p style="margin:0 0 14px;color:#444">No. EJ-0001 · Fecha 2026-03-15</p>
  <table style="width:100%;border-collapse:collapse;font-size:15px"><tr style="background:#eee"><th align=left>Producto</th><th>Cant.</th><th align=right>Valor</th></tr>
  <tr><td>Tornillo de ejemplo 6x2</td><td align=center>10</td><td align=right>$ 50.000</td></tr>
  <tr><td>Arandela de ejemplo</td><td align=center>20</td><td align=right>$ 30.000</td></tr>
  <tr><td colspan=2 align=right><b>Total</b></td><td align=right><b>$ 80.000</b></td></tr></table></div></body>`)
  await page.screenshot({ path: file, clip: { x: 0, y: 0, width: 544, height: 250 } })
  await browser.close()
  return file
}

async function uso() {
  // --- Inicio de sesión ---
  {
    const { browser, page } = await L.abrir()
    await page.goto(L.BASE + '/login'); await page.waitForTimeout(900)
    const c = await caja(page, ['.login__card'], 24)
    await L.anotar(page, [
      { sel: 'input[placeholder="Tu código de usuario"]', n: 1, side: 'left' },
      { sel: '#login-code-hint', n: 2, side: 'left' },
      { sel: '#login-password', n: 3, side: 'left' },
      { sel: '.login__eye', n: 4, side: 'right' },
      { text: 'Entrar', tag: 'button', n: 5, side: 'left' },
    ])
    await L.shot(page, 'uso-01-login', { clip: c })
    await page.getByPlaceholder('Tu código de usuario').fill('maria@MIEMPRESA')
    await page.getByPlaceholder('••••••••').fill('xxxxxxxx')
    await L.anotar(page, [{ sel: 'input[placeholder="Tu código de usuario"]', n: 1, side: 'left' }])
    await L.shot(page, 'uso-02-login-codigo', { clip: c })
    await browser.close()
  }

  // --- Pantalla principal (usuario QAINV) ---
  const { browser, page } = await L.abrir()
  await L.login(page, 'QAINV', '123')
  await page.goto(L.BASE + '/'); await page.waitForTimeout(1800)
  await L.anotar(page, [
    { text: 'Nueva conversación', n: 1, side: 'right' },
    { sel: 'input[placeholder="Buscar conversaciones"]', n: 2, side: 'right' },
    { sel: 'nav[aria-label="Conversaciones"]', n: 3, side: 'right', pad: -2 },
    { text: 'Mi consumo', n: 4, side: 'right' },
    { sel: '.sidebar__user', n: 5, side: 'right' },
    { text: 'Apariencia', n: 6, side: 'right' },
    { sel: '.welcome__grid', n: 7, side: 'left' },
    { sel: '.dbpicker', n: 8, side: 'left' },
    { sel: '.composer', n: 9, side: 'left' },
  ])
  await L.shot(page, 'uso-03-pantalla')
  await browser.close()
}


async function usoChat() {
  const { browser, page } = await L.abrir()
  await L.login(page, 'SAVIQA', '123')
  await page.goto(L.BASE + '/'); await page.waitForTimeout(1500)

  // Selector de cliente
  await page.locator('#chat-database-picker').click().catch(() => {})
  await page.waitForTimeout(700)
  await L.anotar(page, [{ sel: '#chat-database-picker', n: 1, side: 'right' }])
  await L.shot(page, 'uso-04-cliente', { clip: await caja(page, ['.dbpicker', '.composer'], 20).then((c) => ({ ...c, y: Math.max(0, c.y - 160), height: c.height + 160 })) })
  await page.keyboard.press('Escape')

  // Escribir una pregunta y adjuntar una imagen
  const ta = page.getByPlaceholder('Preguntale a SAVI…')
  await ta.fill('¿Cómo vamos en ventas de junio de 2026 comparado con junio de 2025?')
  await page.locator('input[type=file]').first().setInputFiles(await imagenFactura())
  await page.waitForTimeout(1800)
  await L.anotar(page, [
    { sel: 'textarea', n: 1, side: 'left' },
    { sel: 'button[aria-label="Adjuntar imagen"]', n: 2, side: 'left' },
    { sel: '.composer__attachments', n: 3, side: 'right' },
    { sel: 'button[aria-label="Enviar"]', n: 4, side: 'right' },
  ])
  await L.shot(page, 'uso-05-adjuntar', { clip: await caja(page, ['.composer', '.dbpicker'], 24) })
  await L.quitarAnotaciones(page)

  // Enviar sin imagen: nueva conversación limpia
  await page.goto(L.BASE + '/'); await page.waitForTimeout(1200)
  for (let i = 0; i < 3; i++) {
    await preguntar(page, 'SAVIQA', '¿Cómo vamos en ventas de junio de 2026 comparado con junio de 2025?')
    if ((await page.getByText('Lectura:').count()) || i === 2) break
    await page.goto(L.BASE + '/'); await page.waitForTimeout(1200)
  }
  await page.locator('.assistant-message').first().hover()
  await page.waitForTimeout(500)
  await L.anotar(page, [
    { text: 'Consultó el ERP', n: 1, side: 'right' },
    { sel: 'button[aria-label="Descargar tabla"]', n: 2, side: 'left' },
    { sel: 'table', n: 3, side: 'left' },
    { text: 'Lectura:', n: 4, side: 'left' },
    { text: 'Copiar', tag: 'button', n: 5, side: 'bottom', sel: '.assistant-message button[title="Copiar"]' },
    { text: 'Regenerar', tag: 'button', n: 6, side: 'bottom', sel: '.assistant-message button[title="Regenerar respuesta"]' },
  ])
  await L.shot(page, 'uso-06-respuesta')
  await L.quitarAnotaciones(page)

  // Descargar tabla
  await page.locator('button[aria-label="Descargar tabla"]').click()
  await page.waitForTimeout(500)
  await L.anotar(page, [{ text: 'Excel (.xlsx)', n: 1, side: 'left' }, { text: 'CSV', n: 2, side: 'left' }])
  await L.shot(page, 'uso-07-descargar', { clip: await caja(page, ['table', 'button[aria-label="Descargar tabla"]', '[role=menu]'], 24) })
  await page.keyboard.press('Escape'); await page.mouse.click(700, 40)
  await L.quitarAnotaciones(page)

  // Menú de compartir mensaje
  await page.locator('.assistant-message button[aria-label="Copiar o enviar esta respuesta"]').first().click()
  await page.waitForTimeout(600)
  await L.anotar(page, [{ text: 'Copiar enlace', n: 1, side: 'left' }, { text: 'Imprimir', n: 2, side: 'left' }, { text: 'Más formatos', n: 3, side: 'left' }])
  await L.shot(page, 'uso-08-compartir')
  await page.keyboard.press('Escape'); await page.mouse.click(1000, 40)
  await L.quitarAnotaciones(page)

  // Editar el último mensaje
  await page.locator('.user-message').last().hover()
  await page.waitForTimeout(400)
  await L.anotar(page, [
    { sel: '.user-message__meta .meta-btn:nth-of-type(1)', n: 1, side: 'bottom' },
    { text: 'Editar', tag: 'button', n: 2, side: 'bottom' },
  ])
  await L.shot(page, 'uso-09-editar', { clip: await caja(page, ['.user-message', '.assistant-message'], 20) })
  await L.quitarAnotaciones(page)
  await page.locator('.user-message__meta button', { hasText: 'Editar' }).click()
  await page.waitForTimeout(500)
  await L.anotar(page, [
    { sel: '.bubble__input', n: 1, side: 'left' },
    { text: 'Cancelar', tag: 'button', n: 2, side: 'bottom' },
    { text: 'Enviar', tag: 'button', n: 3, side: 'bottom', sel: '.bubble__btn--primary' },
  ])
  await L.shot(page, 'uso-10-editando', { clip: await caja(page, ['.user-message'], 40) })
  await L.quitarAnotaciones(page)
  await page.locator('.bubble__btn--ghost').click()

  // Barra lateral: menú de la conversación
  const item = page.locator('.item-wrap').first()
  await item.hover(); await page.waitForTimeout(400)
  await item.locator('.item__more').click()
  await page.waitForTimeout(500)
  await L.anotar(page, [
    { text: 'Renombrar', tag: 'button[role=menuitem]', n: 1, side: 'right' },
    { text: 'Compartir', tag: 'button[role=menuitem]', n: 2, side: 'right' },
    { text: 'Eliminar', tag: 'button[role=menuitem]', n: 3, side: 'right' },
  ])
  await L.shot(page, 'uso-11-menu-conversacion', { clip: { x: 0, y: 0, width: 420, height: 400 } })
  await page.keyboard.press('Escape'); await page.mouse.click(900, 400)
  await L.quitarAnotaciones(page)

  // Buscar conversaciones
  await page.getByPlaceholder('Buscar conversaciones').fill('ventas')
  await page.waitForTimeout(700)
  await L.anotar(page, [{ sel: 'input[placeholder="Buscar conversaciones"]', n: 1, side: 'right' }, { sel: 'nav[aria-label="Conversaciones"]', n: 2, side: 'right', pad: -2 }])
  await L.shot(page, 'uso-12-buscar', { clip: { x: 0, y: 0, width: 420, height: 520 } })
  await page.getByPlaceholder('Buscar conversaciones').fill('')
  await L.quitarAnotaciones(page)

  // Apariencia
  await page.locator('.theme-toggle').click()
  await page.waitForTimeout(500)
  await L.anotar(page, [{ sel: '.theme-toggle', n: 1, side: 'right' }])
  await L.shot(page, 'uso-13-apariencia')
  await page.locator('.theme-toggle').click(); await page.locator('.theme-toggle').click()
  await browser.close()
}

async function usoExtra() {
  const { browser, page } = await L.abrir()
  await L.login(page, 'QAINV', '123')
  await page.goto(L.BASE + '/'); await page.waitForTimeout(1200)
  await page.getByRole('button', { name: 'Mi consumo' }).click()
  await page.waitForTimeout(3000)
  console.log('url consumo:', page.url())
  await page.evaluate(() => window.scrollTo(0, 0))
  await L.anotar(page, [
    { text: 'MÓDULOS HABILITADOS', tag: 'h2, h3, p, span, div', n: 1, side: 'left' },
    { text: 'Hoy', tag: 'button', n: 2, side: 'top' },
    { text: 'CONSULTAS REALIZADAS', tag: 'p, span, div', n: 3, side: 'left' },
  ])
  await L.shot(page, 'uso-14-consumo')
  await page.goto(L.BASE + '/sin-acceso?modulo=NOMINA'); await page.waitForTimeout(800)
  await L.shot(page, 'uso-15-sin-acceso', { clip: { x: 383, y: 200, width: 600, height: 460 } })
  await browser.close()
}

// Calificar una respuesta (👍/👎) y el panel "Feedback del piloto" del administrador.
// Deja el feedback creado borrado al final; las conversaciones las borra `limpiar`.
async function calificar() {
  const { browser, page } = await L.abrir()
  await L.login(page, 'SAVIQA', '123')
  await page.goto(L.BASE + '/'); await page.waitForTimeout(1200)
  await preguntar(page, 'SAVIQA', '¿Qué tipo de preguntas puedo hacerte sobre el ERP? Respondé en pocas líneas.')
  const convId = await L.idActual(page, 'SAVIQA')
  const tok = await page.evaluate(() => localStorage.getItem('savi-agent-access-token'))

  // Primera respuesta: 👍 guardado, para que el panel tenga las dos clases.
  await page.locator('.assistant-message').last().hover()
  await page.locator('[data-testid="feedback-up"]').last().click()
  await page.waitForTimeout(900)

  // Segunda pregunta: la barra anotada y el diálogo del 👎.
  await preguntar(page, 'SAVIQA', 'Explicame en una frase para qué sirve el módulo de inventario.')
  await page.locator('.assistant-message').last().hover()
  await page.waitForTimeout(500)
  await L.anotar(page, [
    { sel: '.assistant-message:last-of-type [data-testid="feedback-up"]', n: 1, side: 'bottom' },
    { sel: '.assistant-message:last-of-type [data-testid="feedback-down"]', n: 2, side: 'bottom' },
  ])
  await L.shot(page, 'uso-16-calificar')
  await L.quitarAnotaciones(page)

  await page.locator('[data-testid="feedback-down"]').last().click()
  await page.getByLabel('El dato es incorrecto').check()
  await page.locator('[data-testid="feedback-dialog"] textarea').fill('El dato no coincide con lo que veo en el ERP.')
  await page.waitForTimeout(400)
  await L.anotar(page, [
    { sel: '[data-testid="feedback-dialog"] fieldset', n: 1, side: 'left' },
    { sel: '[data-testid="feedback-dialog"] textarea', n: 2, side: 'left' },
    { text: 'Enviar', tag: 'button', n: 3, side: 'bottom' },
  ])
  await L.shot(page, 'uso-17-calificar-motivo', { clip: await caja(page, ['.dialog-content'], 40) })
  await L.quitarAnotaciones(page)
  await page.locator('[data-testid="feedback-dialog"]').getByRole('button', { name: 'Enviar' }).click()
  await page.waitForTimeout(1200)

  // Panel del administrador.
  await page.goto(L.BASE + '/admin/piloto')
  await page.locator('tbody tr').first().waitFor({ timeout: 20000 })
  await page.waitForTimeout(800)
  // Nombres de personas reales no salen en un manual.
  await L.blur(page, '.fp__table tbody tr td:nth-child(2)')
  await L.anotar(page, [
    { sel: '.fp__cards', n: 1, side: 'bottom' },
    { sel: '.fp__filters', n: 2, side: 'right' },
    { sel: '.fp__table-wrap', n: 3, side: 'right' },
    { text: 'Exportar CSV', tag: 'button', n: 4, side: 'bottom' },
  ])
  await L.shot(page, 'admin-feedback-piloto')
  await L.quitarAnotaciones(page)

  // Limpieza del feedback creado.
  const detalle = await (await fetch(`${L.API}/conversations/${convId}`, { headers: { Authorization: 'Bearer ' + tok } })).json()
  for (const m of detalle.messages || []) {
    if (m.feedback) {
      const r = await fetch(`${L.API}/conversations/${convId}/messages/${m.id}/feedback`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tok } })
      console.log('borrar feedback', m.id, r.status)
    }
  }
  await browser.close()
}


module.exports = { uso, calificar, esperarRespuesta, preguntar, caja, imagenFactura, TMP }

if (require.main === module) {
  const que = process.argv[2] || 'todo'
  ;(async () => {
    if (que === 'uso' || que === 'todo') await uso()
    if (que === 'usochat') await usoChat()
    if (que === 'usoextra') await usoExtra()
    if (que === 'calificar') await calificar()
    if (que === 'proveedores') await require('./capturas-admin.cjs').proveedores()
    if (que === 'bases') await require('./capturas-admin.cjs').bases()
    if (que === 'borrardemo') await require('./capturas-conocimiento.cjs').borrarDemo()
    if (que === 'vista') await require('./capturas-conocimiento.cjs').soloVista()
    if (que === 'sitios') await require('./capturas-conocimiento.cjs').sitios()
    if (que === 'conocimiento') await require('./capturas-conocimiento.cjs').conocimiento()
    if (que === 'limpiar') { const { browser } = await L.abrir(); await L.limpiarConversaciones(browser); await browser.close() }
  })().catch((e) => { console.error(e); process.exit(1) })
}
