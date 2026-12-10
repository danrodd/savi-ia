// Genera los HTML autocontenidos y los PDF de los 4 manuales de SAVI.
// Uso: node generar-pdf.cjs [html | pdf | todo]   (por defecto: todo)
// Fuente de cada manual: build/contenido/NN-nombre.html (solo el cuerpo) + build/manual.css.
const fs = require('fs')
const path = require('path')
const { chromium } = require('C:/Users/hikig/Documents/Proyectos/savi-ia/frontend/node_modules/@playwright/test')

const RAIZ = path.join(__dirname, '..')
const CONTENIDO = path.join(__dirname, 'contenido')

const MANUALES = [
  {
    archivo: '01-manual-de-uso',
    fuente: '01-uso.html',
    titulo: 'Manual de uso de SAVI',
    pie: 'Manual de uso',
    subtitulo: 'Cómo hacer preguntas, leer las respuestas y sacarle provecho al asistente.',
    para: 'Para el personal que usa SAVI todos los días.',
  },
  {
    archivo: '02-configurar-proveedores-ia',
    fuente: '02-proveedores.html',
    titulo: 'Configurar los proveedores de IA',
    pie: 'Proveedores de IA',
    subtitulo: 'Cómo conectar SAVI con Claude, Gemini u OpenAI, probar la conexión y elegir cuál usar.',
    para: 'Para administradores y personal de soporte.',
  },
  {
    archivo: '03-configurar-bases-de-datos',
    fuente: '03-bases.html',
    titulo: 'Configurar las bases de datos',
    pie: 'Bases de datos',
    subtitulo: 'Cómo registrar la base del ERP de cada cliente y dejar a SAVI listo para atenderlo.',
    para: 'Para administradores y personal de soporte.',
  },
  {
    archivo: '04-importar-conocimiento',
    fuente: '04-conocimiento.html',
    titulo: 'Importar conocimiento',
    pie: 'Importar conocimiento',
    subtitulo: 'Cómo cargar documentos y sitios web para que SAVI los use y los cite en sus respuestas.',
    para: 'Para administradores de la empresa.',
  },
  {
    archivo: '05-conectar-savi-cloud',
    fuente: '05-cloud.html',
    titulo: 'Conectar con SAVI Cloud',
    pie: 'SAVI Cloud',
    subtitulo: 'Cómo vincular la instalación con SAVI Cloud, ver su estado y qué datos se envían.',
    para: 'Para administradores de la empresa.',
  },
]

// Solo los manuales cuya fuente está en esta rama (el de Cloud es de develop).
const PRESENTES = MANUALES.filter((m) => fs.existsSync(path.join(CONTENIDO, m.fuente)))

function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// {1} -> círculo rojo numerado, igual al de las capturas.
function numeros(html) {
  return html.replace(/\{(\d{1,2})\}/g, '<span class="n">$1</span>')
}

function armar(m) {
  const css = fs.readFileSync(path.join(__dirname, 'manual.css'), 'utf8')
  let cuerpo = numeros(fs.readFileSync(path.join(CONTENIDO, m.fuente), 'utf8'))
  // Índice a partir de los <h2 id="..."> del contenido.
  const items = [...cuerpo.matchAll(/<h2 id="([^"]+)">(.*?)<\/h2>/g)].map((x) => ({ id: x[1], t: x[2].replace(/<[^>]+>/g, '') }))
  const indice = `<section class="indice"><h2>Qué va a encontrar</h2>
    <p class="intro">Toque o haga clic en un título para ir directo a esa parte.</p>
    <ol>${items.map((i) => `<li><a href="#${i.id}">${esc(i.t)}</a></li>`).join('')}</ol></section>`
  const portada = `<section class="portada">
    <img class="logo" src="imagenes/savi-logo.png" alt="SAVI">
    <div class="marca">SAVI · Asistente Virtual Inteligente</div>
    <h1>${esc(m.titulo)}</h1>
    <div class="subtitulo">${esc(m.subtitulo)}</div>
    <div class="fecha">Diciembre de 2026<div class="para">${esc(m.para)}</div></div>
  </section>`
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SAVI · ${esc(m.titulo)}</title>
<style>
${css}
</style>
</head>
<body>
${portada}
<main class="contenido">
${indice}
${cuerpo}
</main>
</body>
</html>
`
}

async function generarHtml() {
  for (const m of PRESENTES) {
    fs.writeFileSync(path.join(RAIZ, m.archivo + '.html'), armar(m), 'utf8')
    console.log('html', m.archivo + '.html')
  }
}

async function generarPdf() {
  const browser = await chromium.launch()
  for (const m of PRESENTES) {
    const page = await browser.newPage()
    const url = 'file:///' + path.join(RAIZ, m.archivo + '.html').replace(/\\/g, '/')
    await page.goto(url, { waitUntil: 'load' })
    await page.evaluate(() => Promise.all([...document.images].map((i) => (i.complete ? 1 : new Promise((r) => { i.onload = i.onerror = r })))))
    const pie = `<div style="width:100%;font-family:Segoe UI,Arial,sans-serif;font-size:8.5pt;color:#5b6470;text-align:center;padding:0 17mm">SAVI · ${esc(m.pie)} · página <span class="pageNumber"></span> de <span class="totalPages"></span></div>`
    await page.pdf({
      path: path.join(RAIZ, m.archivo + '.pdf'),
      format: 'A4',
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: pie,
    })
    await page.close()
    console.log('pdf', m.archivo + '.pdf')
  }
  await browser.close()
}

;(async () => {
  const que = process.argv[2] || 'todo'
  if (que === 'html' || que === 'todo') await generarHtml()
  if (que === 'pdf' || que === 'todo') await generarPdf()
})().catch((e) => { console.error(e); process.exit(1) })
