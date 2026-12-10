// Utilidades compartidas para capturar pantallas anotadas de SAVI.
const path = require('path')
const { chromium } = require('C:/Users/hikig/Documents/Proyectos/savi-ia/frontend/node_modules/@playwright/test')

const BASE = process.env.SAVI_URL || 'http://localhost:5173'
const OUT = path.join(__dirname, '..', 'imagenes')

async function abrir(opts = {}) {
  const browser = await chromium.launch()
  const context = await browser.newContext({
    viewport: { width: 1366, height: 860 },
    deviceScaleFactor: opts.scale || 1.5,
    locale: 'es-CO',
  })
  // Oculta las herramientas de desarrollo de Vue para que no salgan en las capturas.
  await context.addInitScript(() => {
    const st = document.createElement('style')
    st.textContent = '#vue-inspector-container,#__vue-devtools-container__,.vue-devtools__anchor{display:none!important}' + '.app-version{visibility:hidden!important}' + '.sidebar__group:nth-of-type(n+3){display:none!important}' + '.sidebar__group>*:nth-child(n+6){display:none!important}'
    document.addEventListener('DOMContentLoaded', () => document.head.appendChild(st))
  })
  // Nombres de clientes, servidores y usuarios reales no salen en un manual:
  // se reemplazan en pantalla por valores de ejemplo (texto visible y opciones).
  await context.addInitScript(() => {
    const MAP = [
      [/farmacias_similares/gi, (m) => (m === m.toUpperCase() ? 'CLIENTE01' : 'cliente01')],
      [/frami/gi, (m) => (m === m.toUpperCase() ? 'CLIENTE02' : 'cliente02')],
      [/sur_andina/gi, (m) => (m === m.toUpperCase() ? 'CLIENTE03' : 'cliente03')],
      [/localhost:5432/g, () => '192.168.1.50:5432'],
      [/\bpostgres\b/g, () => 'savi_lectura'],
      // Títulos de conversaciones de prueba: en el manual salen ejemplos de uso real.
      [/Ganador del Mundial 202\d?:?/g, () => 'Ventas del trimestre'],
      [/Qué es la UVT/g, () => 'Productos por vencer'],
      [/Definición de UVT/g, () => 'Stock de la bodega'],
      [/Consulta sobre la fotosínt\w*/g, () => 'Valor del inventario'],
      [/Definición de deudor solid\w*/g, () => 'Cartera por edades'],
      [/Aportes parafiscales en C\w*/g, () => 'Compras del mes'],
    ]
    const fix = (t) => MAP.reduce((acc, [re, f]) => acc.replace(re, f), t)
    const walk = (root) => {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      let n
      while ((n = w.nextNode())) {
        const v = fix(n.nodeValue)
        if (v !== n.nodeValue) n.nodeValue = v
      }
    }
    const start = () => {
      walk(document.body)
      new MutationObserver(() => walk(document.body)).observe(document.body, {
        childList: true, subtree: true, characterData: true,
      })
    }
    if (document.body) start()
    else document.addEventListener('DOMContentLoaded', start)
  })
  const page = await context.newPage()
  return { browser, context, page }
}

async function login(page, usuario = 'SAVIQA', clave = '123') {
  await page.goto(BASE + '/login')
  await page.getByPlaceholder('Tu código de usuario').fill(usuario)
  await page.getByPlaceholder('••••••••').fill(clave)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20000 })
  await page.waitForTimeout(1200)
}

// Inyecta marcos rojos y círculos numerados. items: [{ sel | text | box:{x,y,w,h}, n, side }]
async function anotar(page, items) {
  await page.evaluate((items) => {
    document.querySelectorAll('.__anot').forEach((e) => e.remove())
    const layer = document.createElement('div')
    layer.className = '__anot'
    layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647'
    document.body.appendChild(layer)
    for (const it of items) {
      let r = it.box
      if (!r) {
        let el = null
        if (it.sel) el = document.querySelector(it.sel)
        if (!el && it.text) {
          const all = [...document.querySelectorAll(it.tag || 'button,a,label,h1,h2,h3,p,span,th,td,div,input,textarea,li')]
          const cand = all.filter((e) => (e.innerText || e.value || e.placeholder || e.getAttribute('aria-label') || '').trim().startsWith(it.text) && e.getBoundingClientRect().width > 0)
          cand.sort((a, b) => a.getBoundingClientRect().width * a.getBoundingClientRect().height - b.getBoundingClientRect().width * b.getBoundingClientRect().height)
          el = cand[0]
        }
        if (!el) { console.warn('anotar: no encontrado', JSON.stringify(it)); continue }
        const b = el.getBoundingClientRect()
        r = { x: b.x, y: b.y, w: b.width, h: b.height }
      }
      const pad = it.pad ?? 4
      const box = document.createElement('div')
      box.style.cssText = `position:absolute;left:${r.x - pad}px;top:${r.y - pad}px;width:${r.w + 2 * pad}px;height:${r.h + 2 * pad}px;border:3px solid #d90429;border-radius:10px;box-shadow:0 0 0 2px rgba(255,255,255,.85)`
      layer.appendChild(box)
      const badge = document.createElement('div')
      const s = 26
      let bx = r.x - pad - s / 2, by = r.y - pad - s / 2
      if (it.side === 'right') { bx = r.x + r.w + pad + 6; by = r.y + r.h / 2 - s / 2 }
      if (it.side === 'left') { bx = r.x - pad - s - 8; by = r.y + r.h / 2 - s / 2 }
      if (it.side === 'top') { bx = r.x + r.w / 2 - s / 2; by = r.y - pad - s - 4 }
      if (it.side === 'bottom') { bx = r.x + r.w / 2 - s / 2; by = r.y + r.h + pad + 4 }
      badge.textContent = String(it.n)
      badge.style.cssText = `position:absolute;left:${bx}px;top:${by}px;width:${s}px;height:${s}px;border-radius:50%;background:#d90429;color:#fff;font:700 15px/${s}px Arial,sans-serif;text-align:center;box-shadow:0 0 0 2px #fff,0 2px 6px rgba(0,0,0,.35)`
      layer.appendChild(badge)
    }
  }, items)
}

async function quitarAnotaciones(page) {
  await page.evaluate(() => document.querySelectorAll('.__anot').forEach((e) => e.remove()))
}

async function blur(page, selector) {
  await page.evaluate((s) => document.querySelectorAll(s).forEach((e) => (e.style.filter = 'blur(7px)')), selector)
}

async function shot(page, name, opts = {}) {
  const file = path.join(OUT, name + '.png')
  await page.screenshot({ path: file, ...opts })
  console.log('captura', name)
  return file
}

const API = process.env.SAVI_API || 'http://127.0.0.1:8000'
const fs = require('fs')
const REGISTRO = process.env.SAVI_REGISTRO || path.join(__dirname, '.conversaciones-creadas.json')

// Registra las conversaciones creadas por la captura para borrarlas al final.
function registrar(usuario, id) {
  let r = []
  try { r = JSON.parse(fs.readFileSync(REGISTRO, 'utf8')) } catch {}
  if (!r.find((x) => x.id === id)) r.push({ usuario, id })
  fs.writeFileSync(REGISTRO, JSON.stringify(r))
}

async function idActual(page, usuario) {
  const m = page.url().match(/\/c\/([0-9a-f-]{36})/)
  if (m) registrar(usuario, m[1])
  return m && m[1]
}

// Borra todo lo registrado (inicia sesión con cada usuario por la interfaz).
async function limpiarConversaciones(browser) {
  let r = []
  try { r = JSON.parse(fs.readFileSync(REGISTRO, 'utf8')) } catch {}
  const porUsuario = {}
  for (const x of r) (porUsuario[x.usuario] ||= []).push(x.id)
  for (const [u, ids] of Object.entries(porUsuario)) {
    const context = await browser.newContext()
    const page = await context.newPage()
    await login(page, u, '123')
    const tok = await page.evaluate(() => localStorage.getItem('savi-agent-access-token'))
    for (const id of ids) {
      const res = await fetch(`${API}/conversations/${id}`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + tok } })
      console.log('borrar', u, id, res.status)
    }
    await context.close()
  }
  fs.writeFileSync(REGISTRO, '[]')
}

module.exports = { registrar, idActual, limpiarConversaciones, API, abrir, login, anotar, quitarAnotaciones, blur, shot, BASE, OUT }
