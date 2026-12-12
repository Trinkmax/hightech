// =============================================================================
// InfoDolar → lecturas del dólar.
//
// PURO: recibe el HTML de las páginas y devuelve filas listas para
// fonos.fx_readings. No toca la red ni usa APIs de Deno, así se prueba con
// node (infodolar.test.ts) contra páginas reales guardadas.
//
// InfoDolar renderiza las tablas en el servidor. No hay API pública, así que se
// lee el HTML con expresiones regulares acotadas a cada tabla (por id) y a cada
// celda (por clase). Si cambian el maquetado, esto devuelve cero filas en vez
// de inventar valores: preferimos quedarnos con la última cotización buena.
// =============================================================================

export type FxKind = 'blue' | 'mep' | 'ccl' | 'oficial' | 'mayorista' | 'tarjeta' | 'promedio'

export interface FxReading {
  source: 'infodolar'
  kind: FxKind
  /** nacional | cordoba | buenos-aires | capital-federal | … */
  region: string
  buy: number | null
  sell: number | null
  /** La hora que informa InfoDolar, en ISO UTC. */
  quoted_at: string
}

export const INFODOLAR_HOME = 'https://www.infodolar.com/'
export const INFODOLAR_BLUE = 'https://www.infodolar.com/cotizacion-dolar-blue.aspx'

const TABLE_NACIONAL = 'DolarPromedio'
const TABLE_PROVINCIAS = 'cotizacionesBlueProvincias'

// Sólo las cotizaciones genéricas. Las filas de marcas (Fiwind, Nexo…) y las
// que no conocemos («Dólar turista extranjeros») se descartan a propósito.
const KIND_BY_NAME: Record<string, FxKind> = {
  'dolar blue': 'blue',
  'dolar mep': 'mep',
  'dolar bolsa': 'mep',
  'dolar ccl': 'ccl',
  'dolar contado con liqui': 'ccl',
  'dolar promedio': 'promedio',
  'dolar tarjeta': 'tarjeta',
  'dolar mayorista': 'mayorista',
  'dolar oficial': 'oficial',
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', Uuml: 'Ü',
}

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
    }
    return NAMED_ENTITIES[body] ?? whole
  })
}

/** El texto visible de un fragmento de HTML: sin etiquetas, con entidades resueltas y espacios colapsados. */
export function cellText(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
}

function plain(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

/** «Córdoba» → cordoba · «Buenos Aires» → buenos-aires · «Santiago del Estero» → santiago-del-estero */
export function slugify(name: string): string {
  return plain(name).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}

/**
 * El primer importe de un texto: «$ 1.665,00» → 1665. InfoDolar usa formato
 * argentino (punto de miles, coma decimal); se tolera también «1665.50».
 * Cero o vacío → null (una cotización en cero no es una cotización).
 */
export function parseMoney(text: string): number | null {
  const m = /\d[\d.,]*/.exec(text)
  if (!m) return null
  const raw = m[0].replace(/[.,]+$/, '')
  const comma = raw.lastIndexOf(',')
  const dot = raw.lastIndexOf('.')
  let normalized = raw
  if (comma >= 0) {
    normalized = raw.slice(0, comma).replace(/[.,]/g, '') + '.' + raw.slice(comma + 1)
  } else if (dot >= 0) {
    const decimals = raw.length - dot - 1
    const dots = raw.split('.').length - 1
    // «1.665» son miles; «1665.50» trae decimales con punto.
    if (dots > 1 || decimals === 3) normalized = raw.replace(/\./g, '')
  }
  const n = Number(normalized)
  if (!Number.isFinite(n) || n <= 0) return null
  return Math.round(n * 100) / 100
}

/**
 * La hora de la cotización (atributo `title` del <abbr>). Cuando viene sin
 * desplazamiento es hora argentina: UTC−3 todo el año, sin horario de verano.
 */
export function parseQuoteTime(raw: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/i.exec(raw.trim())
  if (!m) return null
  let offset = m[7] ?? '-03:00'
  if (offset === 'z') offset = 'Z'
  if (offset !== 'Z' && !offset.includes(':')) offset = offset.slice(0, 3) + ':' + offset.slice(3)
  const t = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? '00'}${offset}`)
  return Number.isNaN(t) ? null : new Date(t).toISOString()
}

/** El HTML de la tabla con ese id (sin incluir otras tablas de la página). */
export function extractTable(html: string, id: string): string | null {
  const open = new RegExp(`<table\\b[^>]*\\bid\\s*=\\s*["']${id}["'][^>]*>`, 'i').exec(html)
  if (!open) return null
  const from = open.index + open[0].length
  const rest = html.slice(from)
  const close = /<\/table\s*>/i.exec(rest)
  return close ? rest.slice(0, close.index) : rest
}

interface RawRow {
  name: string
  buy: number | null
  sell: number | null
  quoted_at: string | null
}

function tdByClass(cls: string, flags: string): RegExp {
  return new RegExp(`<td\\b[^>]*\\bclass\\s*=\\s*["'][^"']*\\b${cls}\\b[^"']*["'][^>]*>([\\s\\S]*?)<\\/td>`, flags)
}

/** Las filas de una tabla `cotizaciones`: nombre, compra, venta y hora. */
export function parseRows(tableHtml: string): RawRow[] {
  const rows: RawRow[] = []
  const trs = tableHtml.match(/<tr\b[^>]*>[\s\S]*?<\/tr\s*>/gi) ?? []
  for (const tr of trs) {
    const nameCell = tdByClass('colNombre', 'i').exec(tr)
    if (!nameCell) continue // encabezado u otra cosa
    const amounts: (number | null)[] = []
    for (const cell of tr.matchAll(tdByClass('colCompraVenta', 'gi'))) {
      // Dentro de la celda viene también la variación del día («$ 10,00»):
      // se corta ahí para no confundirla con el precio.
      const withoutVariation = cell[1].replace(/<span\b[^>]*variacionCompraVenta[\s\S]*$/i, '')
      amounts.push(parseMoney(cellText(withoutVariation)))
    }
    const abbr = /<abbr\b[^>]*>/i.exec(tr)?.[0] ?? ''
    const when = /\btitle\s*=\s*["']([^"']+)["']/i.exec(abbr)?.[1] ?? /\bdatetime\s*=\s*["']([^"']+)["']/i.exec(abbr)?.[1]
    rows.push({
      name: cellText(nameCell[1]),
      // La primera columna es compra y la segunda venta; cualquiera puede venir vacía.
      buy: amounts[0] ?? null,
      sell: amounts[1] ?? null,
      quoted_at: when ? parseQuoteTime(decodeEntities(when)) : null,
    })
  }
  return rows
}

/** Portada → blue, MEP, CCL, promedio, tarjeta, mayorista… a nivel país. */
export function parseNational(html: string): FxReading[] {
  const table = extractTable(html, TABLE_NACIONAL)
  if (!table) return []
  const out: FxReading[] = []
  for (const row of parseRows(table)) {
    const kind = KIND_BY_NAME[plain(row.name).replace(/\s+/g, ' ').trim()]
    if (!kind || !row.quoted_at || (row.buy === null && row.sell === null)) continue
    out.push({ source: 'infodolar', kind, region: 'nacional', buy: row.buy, sell: row.sell, quoted_at: row.quoted_at })
  }
  return dedupe(out)
}

/** Página del blue → una lectura por provincia. */
export function parseProvinces(html: string): FxReading[] {
  const table = extractTable(html, TABLE_PROVINCIAS)
  if (!table) return []
  const out: FxReading[] = []
  for (const row of parseRows(table)) {
    const region = slugify(row.name)
    if (!region || region.length > 40 || region === 'nacional') continue
    if (!row.quoted_at || (row.buy === null && row.sell === null)) continue
    out.push({ source: 'infodolar', kind: 'blue', region, buy: row.buy, sell: row.sell, quoted_at: row.quoted_at })
  }
  return dedupe(out)
}

export function dedupe(readings: FxReading[]): FxReading[] {
  const seen = new Set<string>()
  return readings.filter((r) => {
    const key = [r.kind, r.region, r.quoted_at, r.buy ?? '', r.sell ?? ''].join('|')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export function parseInfoDolar(pages: { home?: string | null; blue?: string | null }): FxReading[] {
  return dedupe([...(pages.home ? parseNational(pages.home) : []), ...(pages.blue ? parseProvinces(pages.blue) : [])])
}

const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
const MAX_AHEAD_MS = 15 * 60 * 1000

/**
 * Filtro de cordura antes de guardar. El dólar de cada organización sale del
 * último día con lecturas: una fecha futura por un error de la fuente quedaría
 * «pegada» como el día vigente, y un valor absurdo movería todos los precios en
 * pesos. Mejor saltear la lectura.
 */
export function isPlausible(r: FxReading, nowMs: number): boolean {
  const t = Date.parse(r.quoted_at)
  if (Number.isNaN(t) || t > nowMs + MAX_AHEAD_MS || t < nowMs - MAX_AGE_MS) return false
  for (const v of [r.buy, r.sell]) {
    if (v !== null && (!Number.isFinite(v) || v < 1 || v > 9_999_999)) return false
  }
  return r.buy !== null || r.sell !== null
}
