// Capturas del manual de conocimiento (documentos y sitios web).
// Sube un documento de ejemplo, lo usa en una pregunta y lo elimina al terminar.
const fs = require('fs')
const path = require('path')
const L = require('./lib.cjs')
const { dialogo, conAdmin } = require('./capturas-admin.cjs')

const TMP = process.env.SAVI_TMP || path.join(__dirname, '.tmp')
const NOMBRE = 'Politica-de-ejemplo.pdf'
const TITULO = 'Política de ejemplo: caja menor'

async function crearPdf() {
  fs.mkdirSync(TMP, { recursive: true })
  const file = path.join(TMP, NOMBRE)
  const { browser, page } = await L.abrir({ scale: 1 })
  await page.setContent(`<html><body style="font-family:Arial;font-size:14pt;line-height:1.5;margin:0">
    <h1>${TITULO}</h1>
    <p>Documento de ejemplo creado para el manual de SAVI. No describe ninguna empresa real.</p>
    <h2>1. Tope por gasto</h2>
    <p>El tope por gasto de caja menor es de 150.000 pesos. Los gastos que superen ese valor se tramitan como compra con orden de compra.</p>
    <h2>2. Reembolso</h2>
    <p>El reembolso de la caja menor se solicita dentro de los 5 días hábiles siguientes al gasto, con el soporte original.</p>
    <div style="page-break-before:always"></div>
    <h2>3. Responsable</h2>
    <p>La persona responsable de la caja menor es el área administrativa. Cada trimestre se hace un arqueo de la caja.</p>
    </body></html>`)
  await page.pdf({ path: file, format: 'A4', margin: { top: '20mm', bottom: '20mm', left: '20mm', right: '20mm' } })
  await browser.close()
  return file
}

async function menuFila(page, fila) {
  await fila.locator('button').last().click()
  await page.waitForTimeout(500)
}

async function conocimiento() {
  const archivo = await crearPdf()
  const { browser, page } = await conAdmin()
  await page.goto(L.BASE + '/admin/conocimiento'); await page.waitForTimeout(2500)

  // 1. Vista general
  await vista(page)

  // 2. Subir: elegir el archivo (todavía no se envía)
  await page.getByRole('button', { name: 'Subir documentos' }).click()
  await page.waitForTimeout(600)
  await page.locator('[role=dialog] input[type=file]').setInputFiles(archivo)
  await page.locator('[role=dialog] .docup__title').fill(TITULO)
  await page.waitForTimeout(2500)
  await L.anotar(page, [
    { sel: '[role=dialog] .docup__drop', n: 1, side: 'left' },
    { sel: '[role=dialog] .docup__title', n: 2, side: 'left' },
    { sel: '[role=dialog] .docup__reading', n: 3, side: 'right' },
    { sel: '[role=dialog] fieldset:nth-of-type(1)', n: 4, side: 'left' },
    { sel: '[role=dialog] fieldset:nth-of-type(2)', n: 5, side: 'left' },
    { sel: '[role=dialog] .docup__notice', n: 6, side: 'left' },
    { text: 'Subir', tag: '[role=dialog] button[type=submit]', n: 7, side: 'top' },
  ])
  await L.shot(page, 'con-02-subir', { clip: await dialogo(page) })
  await L.quitarAnotaciones(page)
  // 3. Subir de verdad (se borra al final)
  await page.getByRole('button', { name: /^Subir/ }).last().click()
  await page.waitForTimeout(3000)
  await page.getByPlaceholder(/Buscar por nombre/).fill('caja menor')
  await page.locator('table tbody tr').first().getByText(/Listo|No se pudo leer/).first().waitFor({ timeout: 180000 })
  await page.waitForFunction(() => !/En cola|Procesando|Leyendo/.test(document.querySelector('table')?.innerText || ''), null, { timeout: 180000 })
  await page.waitForTimeout(1000)
  const fila = page.locator('table tbody tr').first()
  await L.anotar(page, [
    { sel: 'table tbody tr:first-child td:nth-child(1)', n: 1, side: 'left' },
    { sel: 'table tbody tr:first-child td:nth-child(2)', n: 2, side: 'bottom' },
    { sel: 'table tbody tr:first-child td:nth-child(3)', n: 3, side: 'bottom' },
    { sel: 'table tbody tr:first-child td:nth-child(4)', n: 4, side: 'bottom' },
    { sel: 'table tbody tr:first-child td:last-child button', n: 5, side: 'left' },
  ])
  await L.shot(page, 'con-04-documento-listo', { clip: { x: 272, y: 180, width: 1094, height: 320 } })
  await L.quitarAnotaciones(page)
  console.log('fila:', (await fila.innerText()).replace(/\s+/g, ' '))

  // menú de la fila
  await menuFila(page, fila)
  await L.anotar(page, [
    { text: 'Editar', tag: '[role=menuitem]', n: 1, side: 'left' },
    { text: 'Reemplazar archivo', tag: '[role=menuitem]', n: 2, side: 'left' },
    { text: 'Leer con IA', tag: '[role=menuitem]', n: 3, side: 'left' },
    { text: 'Eliminar', tag: '[role=menuitem]', n: 4, side: 'left' },
  ])
  await L.shot(page, 'con-05-menu-documento', { clip: { x: 640, y: 180, width: 726, height: 430 } })
  await L.quitarAnotaciones(page)
  await page.keyboard.press('Escape')
  await page.mouse.click(700, 120)

  // 4. Probar qué encuentra SAVI
  await page.getByRole('button', { name: 'Probar qué encuentra SAVI' }).click()
  await page.waitForTimeout(600)
  const d = page.locator('[role=dialog]')
  await d.locator('textarea, input[type=text], input:not([type])').first().fill('tope por gasto de caja menor')
  await d.getByRole('button', { name: 'Probar', exact: true }).click()
  await page.waitForTimeout(6000)
  await L.anotar(page, [
    { sel: '[role=dialog] textarea, [role=dialog] input:not([type=checkbox])', n: 1, side: 'left' },
    { sel: '[role=dialog] select', n: 2, side: 'left' },
    { text: 'Probar', tag: '[role=dialog] button', n: 3, side: 'top' },
  ])
  await L.shot(page, 'con-06-probar', { clip: await dialogo(page) })
  await L.quitarAnotaciones(page)
  await page.locator('button.dialog-close').click()
  await page.waitForTimeout(400)

  // 5. Configuración
  await page.getByRole('button', { name: 'Configuración' }).click()
  await page.waitForTimeout(800)
  await page.locator('[role=dialog] summary').click()
  await page.waitForTimeout(500)
  await L.anotar(page, [
    { sel: '[role=dialog] [role=switch], [role=dialog] input[type=checkbox]', n: 1, side: 'left' },
    { sel: '[role=dialog] .ulimit', n: 2, side: 'left' },
  ])
  await L.shot(page, 'con-07-configuracion', { clip: await dialogo(page) })
  await L.quitarAnotaciones(page)
  await page.locator('button.dialog-close').click()
  await page.waitForTimeout(400)

  // 6. Pregunta en el chat que usa el documento
  const { page: chat, context } = { page: await (await browser.newContext({ viewport: { width: 1366, height: 860 }, deviceScaleFactor: 1.5, locale: 'es-CO' })).newPage() }
  await chat.context().addInitScript(() => {
    const st = document.createElement('style')
    st.textContent = '#vue-inspector-container,#__vue-devtools-container__{display:none!important}'
    document.addEventListener('DOMContentLoaded', () => document.head.appendChild(st))
  })
  await L.login(chat, 'SAVIQA', '123')
  await chat.goto(L.BASE + '/'); await chat.waitForTimeout(1500)
  const ta = chat.getByPlaceholder('Preguntale a SAVI…')
  await ta.fill('Según la política de ejemplo de caja menor, ¿cuál es el tope por gasto y en cuántos días se pide el reembolso?')
  await ta.press('Enter')
  await chat.waitForURL(/\/c\//, { timeout: 20000 })
  await L.idActual(chat, 'SAVIQA')
  await chat.waitForTimeout(2500)
  await chat.waitForFunction(() => !document.querySelector('[aria-label="Detener"]') && document.body.innerText.includes('Regenerar'), null, { timeout: 150000 })
  await chat.waitForTimeout(1500)
  console.log('respuesta:', (await chat.locator('.assistant-message').first().innerText()).replace(/\s+/g, ' '))
  await L.anotar(chat, [
    { sel: '.sources', n: 1, side: 'left' },
    { text: 'Consultó los documentos', n: 2, side: 'right' },
  ])
  await L.shot(chat, 'con-08-cita')
  await L.quitarAnotaciones(chat)

  // 7. Eliminar el documento de ejemplo
  await page.getByPlaceholder(/Buscar por nombre/).fill('caja menor')
  await page.waitForTimeout(1200)
  await menuFila(page, page.locator('table tbody tr').first())
  await page.getByRole('menuitem', { name: 'Eliminar' }).click()
  await page.waitForTimeout(700)
  await L.anotar(page, [{ text: 'Eliminar', tag: '[role=dialog] button, [role=alertdialog] button', n: 1, side: 'bottom' }])
  await L.shot(page, 'con-09-eliminar', { clip: await dialogo(page) })
  await L.quitarAnotaciones(page)
  await page.locator('[role=dialog] button, [role=alertdialog] button').filter({ hasText: /^Eliminar$/ }).last().click()
  await page.waitForTimeout(2500)
  console.log('tras borrar:', (await page.locator('main').innerText()).slice(0, 300).replace(/\s+/g, ' '))
  await page.getByPlaceholder(/Buscar por nombre/).fill('')

  // 8. Sitios web
  await page.getByText('Sitios web', { exact: true }).first().click()
  await page.waitForTimeout(1500)
  await L.anotar(page, [
    { text: 'Agregar sitio o página', tag: 'button', n: 1, side: 'bottom' },
    { text: 'Sitios web', tag: 'button, [role=tab]', n: 2, side: 'bottom' },
  ])
  await L.shot(page, 'con-10-sitios', { clip: { x: 272, y: 0, width: 1094, height: 560 } })
  await L.quitarAnotaciones(page)

  await page.getByRole('button', { name: 'Agregar sitio o página' }).click()
  await page.waitForTimeout(600)
  await page.getByPlaceholder('www.empresa.com').fill('example.com')
  await page.locator('[role=dialog] input[type=radio][value=page]').check()
  await page.waitForTimeout(300)
  await L.anotar(page, [
    { sel: '[role=dialog] input[type=url]', n: 1, side: 'left' },
    { sel: '[role=dialog] fieldset', n: 2, side: 'left' },
    { text: 'Revisar', tag: '[role=dialog] button[type=submit]', n: 3, side: 'top' },
  ])
  await L.shot(page, 'con-11-sitio-agregar', { clip: await dialogo(page) })
  await L.quitarAnotaciones(page)
  await page.getByRole('button', { name: 'Revisar' }).click()
  await page.waitForTimeout(12000)
  await L.anotar(page, [
    { sel: '[role=dialog] .wadd__preview', n: 1, side: 'left' },
    { text: 'Agregar', tag: '[role=dialog] button[type=submit]', n: 2, side: 'top' },
  ])
  await L.shot(page, 'con-12-sitio-revisar', { clip: await dialogo(page) })
  await L.quitarAnotaciones(page)
  console.log('preview:', (await page.locator('[role=dialog]').innerText()).slice(0, 700).replace(/\s+/g, ' '))
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await page.waitForTimeout(500)

  await browser.close()
  console.log('listo (revisá que el documento de ejemplo se haya borrado)')
}

// Borra por API los documentos y sitios de ejemplo (por si una captura quedó a medias).
async function borrarDemo() {
  const { browser, page } = await conAdmin()
  const tok = await page.evaluate(() => localStorage.getItem('savi-agent-access-token'))
  const h = { Authorization: 'Bearer ' + tok }
  const docs = await (await fetch(L.API + '/admin/company-documents?limit=200', { headers: h })).json()
  const lista = Array.isArray(docs) ? docs : docs.items || []
  for (const d of lista) {
    if (/Pol[ií]tica de ejemplo|Politica-de-ejemplo/i.test(d.title + ' ' + (d.original_filename || ''))) {
      const r = await fetch(L.API + '/admin/company-documents/' + d.id, { method: 'DELETE', headers: h })
      console.log('borrado documento', d.title, r.status)
    }
  }
  await browser.close()
}


async function vista(page) {
  await L.anotar(page, [
    { text: 'Configuración', tag: 'button', n: 1, side: 'left' },
    { text: 'Probar qué encuentra SAVI', tag: 'button', n: 2, side: 'bottom' },
    { text: 'Subir documentos', tag: 'button', n: 3, side: 'right' },
    { text: 'Documentos', tag: '[role=tab], button', n: 4, side: 'left' },
    { sel: 'input[placeholder^="Buscar por nombre"]', n: 5, side: 'left' },
    { sel: 'table', n: 6, side: 'left' },
  ])
  await L.shot(page, 'con-01-vista', { clip: { x: 272, y: 0, width: 1094, height: 640 } })
  await L.quitarAnotaciones(page)
}

async function soloVista() {
  const { browser, page } = await conAdmin()
  await page.goto(L.BASE + '/admin/conocimiento'); await page.waitForTimeout(2500)
  await vista(page)
  await browser.close()
}

async function sitios() {
  const { browser, page } = await conAdmin()
  await page.goto(L.BASE + '/admin/conocimiento'); await page.waitForTimeout(2000)
  await page.getByText('Sitios web', { exact: true }).first().click()
  await page.waitForTimeout(1500)
  await page.locator('button[aria-label*="cciones"], button:has-text("…"), button:has-text("...")').first().click().catch(async () => {
    await page.locator('main button').filter({ hasText: /^$/ }).last().click()
  })
  await page.waitForTimeout(600)
  await L.anotar(page, [
    { text: 'Ver páginas', tag: '[role=menuitem]', n: 1, side: 'left' },
    { text: 'Editar', tag: '[role=menuitem]', n: 2, side: 'left' },
    { text: 'Leer ahora', tag: '[role=menuitem]', n: 3, side: 'left' },
    { text: 'Eliminar', tag: '[role=menuitem]', n: 4, side: 'left' },
  ])
  await L.shot(page, 'con-13-menu-sitio', { clip: { x: 272, y: 100, width: 1094, height: 420 } })
  await L.quitarAnotaciones(page)
  await page.getByRole('menuitem', { name: 'Ver páginas' }).click()
  await page.waitForTimeout(2500)
  console.log((await page.locator('[role=dialog]').innerText()).slice(0, 900).replace(/\s+/g, ' '))
  // con-14-paginas: no se genera (muestra nombres de terceros y no se usa).
  await browser.close()
}

module.exports = { soloVista, sitios, conocimiento, crearPdf, borrarDemo }
