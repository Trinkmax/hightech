// ⚠️ COPIA GENERADA de src/lib/domain/price-list-parser.ts — no editar acá. Correr: npm run sync:shared
// =============================================================================
// El intérprete de listas de precios de proveedores.
//
// Los proveedores mandan su lista como texto libre de WhatsApp (o una planilla)
// y cada uno escribe distinto. Esto la convierte en ofertas ordenadas para
// poder comparar proveedores variante por variante («iPhone 16 Pro 256GB»).
// Es determinista y rápido: lo que no entiende lo deja en `ignored` (y lo
// puede leer la IA). Prefiere no inventar: ante la duda baja `confidence`.
//
// PURO y sin imports: se copia tal cual a las Edge Functions.
// =============================================================================

export type Category = 'iphone' | 'ipad' | 'mac' | 'watch' | 'airpods' | 'accessory' | 'console' | 'android' | 'other'
export type Condition = 'new' | 'used' | 'cpo' | 'openbox'

export interface ParsedItem {
  raw_line: string
  category: Category
  model: string | null
  storage: string | null
  colors: string[]
  condition: Condition
  battery: number | null
  variant_key: string
  variant_label: string
  price_usd: number | null
  price_ars: number | null
  notes: string | null
  confidence: number
}

export interface ParseResult {
  items: ParsedItem[]
  ignored: string[]
  stats: { lines: number; priced: number; currency: 'USD' | 'ARS' | 'mixed' | 'none' }
}

const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const slug = (t: string) => fold(t).replace(/["\u201d'']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

// ── Colores (los nombres de marketing de Apple y los de la calle) ────────────
// De más largo a más corto: «space black» tiene que ganarle a «black».
const COLORS: [string, string][] = [
  ['titanio natural', 'Natural'], ['natural titanium', 'Natural'], ['titanio desierto', 'Desierto'], ['desert titanium', 'Desierto'],
  ['black titanium', 'Negro'], ['titanio negro', 'Negro'], ['white titanium', 'Blanco'], ['titanio blanco', 'Blanco'],
  ['negro espacial', 'Negro espacial'], ['space black', 'Negro espacial'], ['gris espacial', 'Gris espacial'], ['space gray', 'Gris espacial'], ['space grey', 'Gris espacial'],
  ['blanco estelar', 'Blanco estelar'], ['starlight', 'Blanco estelar'], ['estelar', 'Blanco estelar'], ['medianoche', 'Medianoche'], ['midnight', 'Medianoche'],
  ['cielo nocturno', 'Cielo nocturno'], ['night sky', 'Cielo nocturno'],
  ['deep purple', 'Violeta'], ['cosmic orange', 'Naranja'], ['mist blue', 'Azul'], ['sky blue', 'Celeste'], ['sierra blue', 'Azul'], ['pacific blue', 'Azul'],
  ['product red', 'Rojo'], ['light gold', 'Dorado'], ['cloud white', 'Blanco'], ['deep blue', 'Azul'],
  ['sierra', 'Azul'], ['pacific', 'Azul'], ['alpine', 'Verde'], ['glacial', 'Azul'], ['glaciar', 'Azul'], ['glacier', 'Azul'],
  ['burdeos', 'Burdeos'], ['borgona', 'Burdeos'], ['burgundy', 'Burdeos'], ['bordo', 'Burdeos'], ['negra', 'Negro'], ['blanca', 'Blanco'], ['roja', 'Rojo'], ['dorada', 'Dorado'], ['plateada', 'Plata'],
  ['ultramarine', 'Ultramar'], ['ultramar', 'Ultramar'], ['natural', 'Natural'], ['desierto', 'Desierto'], ['desert', 'Desierto'],
  ['negro', 'Negro'], ['black', 'Negro'], ['blanco', 'Blanco'], ['white', 'Blanco'], ['azul', 'Azul'], ['blue', 'Azul'], ['celeste', 'Celeste'],
  ['rosa', 'Rosa'], ['pink', 'Rosa'], ['verde', 'Verde'], ['green', 'Verde'], ['teal', 'Verde'], ['sage', 'Verde'], ['salvia', 'Verde'],
  ['amarillo', 'Amarillo'], ['yellow', 'Amarillo'], ['rojo', 'Rojo'], ['red', 'Rojo'], ['violeta', 'Violeta'], ['purple', 'Violeta'], ['morado', 'Violeta'], ['morada', 'Violeta'], ['purpura', 'Violeta'],
  ['lavanda', 'Lavanda'], ['lavender', 'Lavanda'], ['lila', 'Lavanda'], ['dorado', 'Dorado'], ['gold', 'Dorado'], ['oro', 'Dorado'],
  ['plata', 'Plata'], ['plateado', 'Plata'], ['silver', 'Plata'], ['grafito', 'Grafito'], ['graphite', 'Grafito'],
  ['naranja', 'Naranja'], ['orange', 'Naranja'], ['coral', 'Coral'], ['gris', 'Gris'], ['gray', 'Gris'], ['grey', 'Gris'],
]

export function normalizeColor(raw: string): string | null {
  const t = fold(String(raw ?? '')).trim()
  if (!t) return null
  for (const [k, v] of COLORS) if (t === k) return v
  for (const [k, v] of COLORS) if (new RegExp(`(^|[^a-z])${k}($|[^a-z])`).test(t)) return v
  return null
}

function extractColors(text: string): { colors: string[]; rest: string } {
  let rest = ` ${fold(text)} `
  const found: [number, string][] = []
  for (const [k, v] of COLORS) {
    const re = new RegExp(`(^|[^a-z])${k}(?=$|[^a-z])`, 'g')
    rest = rest.replace(re, (m, pre: string, offset: number) => {
      found.push([offset, v])
      return `${pre}${' '.repeat(k.length)}`
    })
  }
  const colors: string[] = []
  for (const [, v] of found.sort((a, b) => a[0] - b[0])) if (!colors.includes(v)) colors.push(v)
  return { colors, rest }
}

// ── Limpieza ─────────────────────────────────────────────────────────────────
function clean(line: string): string {
  // NFKC: las negritas «de fantasía» de Unicode (letras y números matemáticos) vuelven a ser texto común.
  return line
    .normalize('NFKC')
    .replace(/~+[^~\n]+~+/g, ' ') // precio viejo tachado
    .replace(/\u{1F50B}/gu, ' bat ') // la pila dice «batería»: se traduce antes de borrar los emojis
    .replace(/[*_`]/g, '')
    .replace(/[\u200b-\u200f\ufe0f\u2060]/g, '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}\u{25A0}-\u{25FF}\u{1F1E6}-\u{1F1FF}]/gu, ' ')
    .replace(/^\s*(?:[-\u2022\u00b7\u25aa\u25ab\u25e6\u2713\u2714]+|\d{1,2}[).](?!\d))\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

// ── Modelos ──────────────────────────────────────────────────────────────────
// `guess`: se adivinó por un número suelto («13 128 580»); vale menos confianza.
interface Hit { category: Category; model: string; span: [number, number]; guess?: boolean }

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)

// Accesorios: su nombre es el renglón mismo, sin precio ni color.
const ACCESSORY = /\b(cargador(?:es)?|charger|cables?|fundas?|case|vidrios?|templados?|protector(?:es)?|magsafe|airtags?|pencil|adaptador(?:es)?|magic (?:keyboard|mouse|trackpad)|smart folio|power ?bank|correas?|mallas?|auriculares?|joystick|dualsense)\b/

// Android: cada línea de modelos con su nombre. «Galaxy» se guarda como Samsung para que
// «S24 Ultra», «Galaxy S24 Ultra» y «Samsung Galaxy S24 Ultra» sean la misma variante.
const ANDROID: [RegExp, (m: RegExpExecArray) => string][] = [
  [/\b(?:samsung\s+)?(?:galaxy\s+)?z\s*(flip|fold)\s*(\d)\b/, (m) => `Samsung Z ${cap(m[1])} ${m[2]}`],
  [/\b(?:samsung\s+)?(?:galaxy\s+)?(s2\d|s10|a[0-7]\d)(?:\s*(ultra|plus|fe)\b)?(?![a-z0-9])/, (m) => `Samsung ${m[1].toUpperCase()}${m[2] ? ` ${m[2] === 'fe' ? 'FE' : cap(m[2])}` : ''}`],
  [/\b(?:xiaomi\s+)?(redmi|poco)\s*(note\s*)?([a-z]?\d{1,2}[a-z]?)(?:\s*(pro|plus|ultra)\b)?(?![a-z0-9])/, (m) => `${cap(m[1])}${m[2] ? ' Note' : ''} ${m[3].toUpperCase()}${m[4] ? ` ${cap(m[4])}` : ''}`],
  [/\b(?:motorola\s+)?moto\s*([ge]\s?\d{1,3})(?:\s*(power|play|plus)\b)?(?![a-z0-9])/, (m) => `Moto ${m[1].replace(/\s/g, '').toUpperCase()}${m[2] ? ` ${cap(m[2])}` : ''}`],
  [/\b(?:motorola\s+)?(edge|razr)\s*(\d{2})(?:\s*(pro|ultra|fusion|neo)\b)?(?![a-z0-9])/, (m) => `Motorola ${cap(m[1])} ${m[2]}${m[3] ? ` ${cap(m[3])}` : ''}`],
  [/\b(samsung|galaxy|xiaomi|redmi|poco|motorola|moto)\s+[a-z]?\d{1,3}[a-z]*(?:\s*(?:ultra|plus|pro|fe|lite))?/, (m) => m[0].replace(/^galaxy/, 'samsung').replace(/\b\w/g, (c) => c.toUpperCase())],
]

function detectDevice(f: string, iphoneCtx: boolean): Hit | null {
  let m: RegExpExecArray | null
  // iPhone: «iphone 16 pro max», «ip 15 pm», «16promax», «iphone air», «16e», «se 3».
  if ((m = /\b(?:iphone|iph|ip)\s*(air|duo)\b/.exec(f))) return { category: 'iphone', model: `iPhone ${cap(m[1])}`, span: [m.index, m.index + m[0].length] }
  m = /\b(?:iphone|iph|ip|i)\s*(\d{1,2}s?|x[sr]?|se)\s*(e\b|pro\s*max|promax|pm\b|pro|plus|max|mini|air)?(?:\s*(\d)(?!\d)(?:da|ra|ta|\u00b0)?\s*(?:gen)?)?/.exec(f)
  // Hasta la generación 29: «IP68» es una norma, no un iPhone 68.
  if (m && !(Number(m[1]) > 29) && (/^(?:iphone|iph)/.test(m[0]) || /\d{2}/.test(m[1]))) {
    const gen = /^\d/.test(m[1]) ? m[1] : m[1].toUpperCase()
    const v = (m[2] ?? '').replace(/\s+/g, '')
    const variant = v === 'promax' || v === 'pm' ? ' Pro Max' : v === 'pro' ? ' Pro' : v === 'plus' ? ' Plus' : v === 'max' ? ' Max' : v === 'mini' ? ' mini' : v === 'air' ? ' Air' : v === 'e' ? 'e' : ''
    const se = gen === 'SE' && m[3] ? ` ${m[3]}` : ''
    // Apple lo vende como «iPhone Air»; muchos proveedores escriben «iPhone 17 Air». Es el mismo equipo.
    const name = variant === ' Air' ? 'iPhone Air' : `iPhone ${gen}${variant}${se}`
    return { category: 'iphone', model: name, span: [m.index, m.index + (gen === 'SE' ? m[0].length : m[0].replace(/\s*\d\s*(?:da|ra|ta|\u00b0)?\s*(?:gen)?$/, (x) => (m![3] ? '' : x)).length)] }
  }
  // Sin la palabra «iPhone», al principio del renglón: «16 pro max 256», «15pm», «13 mini». Pro, Pro Max
  // y mini recién existen desde el 11 («8 pm» es una hora).
  m = /^[^a-z0-9]*(\d{1,2})\s*(pro\s*max|promax|pm|pro|plus|mini|air)\b/.exec(f)
  if (m && Number(m[1]) <= 29 && Number(m[1]) >= (m[2] === 'plus' ? 6 : m[2] === 'air' ? 17 : 11)) {
    const v = m[2].replace(/\s+/g, '')
    const name = v === 'air' ? 'iPhone Air' : `iPhone ${m[1]}${v === 'promax' || v === 'pm' ? ' Pro Max' : v === 'mini' ? ' mini' : ` ${cap(v)}`}`
    return { category: 'iphone', model: name, span: [m.index, m.index + m[0].length] }
  }
  // En una lista de iPhone alcanza con la generación y la capacidad («13 128 580») o con «XR 64».
  if (iphoneCtx && (m = /^[^a-z0-9]*(1[1-9]|2\d)(?=\s+(?:64|128|256|512|1\s*tb)(?![\d.,]))/.exec(f))) {
    return { category: 'iphone', model: `iPhone ${m[1]}`, span: [m.index, m.index + m[0].length], guess: true }
  }
  if (iphoneCtx && (m = /^[^a-z0-9]*(xs\s*max|xr|xs)\b/.exec(f))) {
    return { category: 'iphone', model: `iPhone ${m[1].length > 2 ? 'XS Max' : m[1].toUpperCase()}`, span: [m.index, m.index + m[0].length] }
  }
  if ((m = /\bipads?\s*(pro|air|mini)?/.exec(f))) {
    // Tamaño, chip y generación en cualquier orden: «iPad Air M2 11"» es el mismo que «iPad Air 11" M2».
    const line = m[1] ?? ''
    let end = m.index + m[0].length
    let size = ''
    let chip = ''
    let gen = ''
    const token = /^\s*(?:(m\d|a\d{2})\b(?:\s*pro\b)?|(\d{1,2})\s*(?:ma|va|na|ta|th|a)?\.?\s*gen(?:eracion)?\b|((?:[5-9]|1[0-3])(?:[.,]\d)?)(?![\d.,]|\s*(?:gb|g\b|tb))\s*(?:"|''|\u201d|pulgadas\b|pulg\b)?)/
    for (let t = token.exec(f.slice(end)); t; t = token.exec(f.slice(end))) {
      if (t[1]) chip = t[1].toUpperCase()
      else if (t[2]) gen = t[2]
      else size = t[3].replace(',', '.')
      end += t[0].length
    }
    if (!chip) chip = (/\b(m[1-5]|a1\d)\b/.exec(f)?.[1] ?? '').toUpperCase()
    if (!size) size = (/\b(\d{1,2}(?:[.,]\d)?)\s*(?:"|''|\u201d|pulgadas\b|pulg\b)/.exec(f)?.[1] ?? '').replace(',', '.')
    let model: string
    if (!line) {
      // El iPad «a secas»: el número es la generación (10.9" es la 10 y 10.2" la 9); el de 11" es el A16.
      const g = chip === 'A16' ? '11' : gen || (size.startsWith('10.9') ? '10' : size.startsWith('10.2') ? '9' : size)
      model = g === '11' ? 'iPad 11" A16' : g ? `iPad ${g}` : 'iPad'
    } else if (line === 'mini') {
      // En el mini el número es la generación, no las pulgadas.
      const g = gen || (/^[1-7]$/.test(size) ? size : chip === 'A17' ? '7' : chip === 'A15' ? '6' : '')
      model = g ? `iPad mini ${g}` : 'iPad mini'
    } else {
      const g = gen || (/^\d$/.test(size) ? size : '')
      model = ['iPad', cap(line), g, size && !/^\d$/.test(size) ? `${size}"` : '', chip.startsWith('M') ? chip : ''].filter(Boolean).join(' ')
    }
    return { category: 'ipad', model, span: [m.index, end] }
  }
  if ((m = /\b(mac\s*book|mbp|mba|imac|mac\s*mini|mac\s*studio)s?\s*(air|pro)?\b/.exec(f))) {
    // Pantalla y chip en cualquier orden: «MacBook Air M3 13"» es el mismo que «MacBook Air 13" M3».
    const head = m[1].replace(/\s+/g, '')
    const base = head === 'imac' ? 'iMac' : head === 'macmini' ? 'Mac mini' : head === 'macstudio' ? 'Mac Studio' : 'MacBook'
    const line = m[2] ?? (head === 'mba' ? 'air' : head === 'mbp' ? 'pro' : '')
    let end = m.index + m[0].length
    let size = ''
    let chip = ''
    // Un número seguido de «/» o de «gb» es memoria («16/512»), no pulgadas.
    const token = /^\s*(?:(m\d)\b(?:\s*(pro|max)\b)?|(1[3-6]|2[147])(?:[.,]\d)?(?![\d.,]|\s*(?:gb|g\b|tb|\/))\s*(?:"|''|\u201d|pulgadas\b|pulg\b)?)/
    for (let t = token.exec(f.slice(end)); t; t = token.exec(f.slice(end))) {
      // En un MacBook, «16 512» sin unidades es RAM y disco, no una pantalla de 16".
      if (!t[1] && base === 'MacBook' && t[3] === '16' && /^\s*(?:256|512|1024)\b/.test(f.slice(end + t[0].length))) break
      if (t[1]) chip = `${t[1].toUpperCase()}${t[2] ? ` ${cap(t[2])}` : ''}`
      else size = t[3]
      end += t[0].length
    }
    return { category: 'mac', model: [base, line ? cap(line) : '', size ? `${size}"` : '', chip].filter(Boolean).join(' '), span: [m.index, end] }
  }
  // Apple Watch: «Series 10», «S10», «SE 2», «Ultra 2» o el número solo. Sin la palabra «watch» vale
  // si el renglón trae el tamaño en mm. El 4 de «SE 40mm» no es la generación.
  const kind = String.raw`series\s*\d{1,2}|s\d{1,2}|se\b(?:\s*\d(?!\d))?|ultra\b(?:\s*\d(?!\d))?`
  m = new RegExp(String.raw`\b(?:apple\s*watch|watch|aw)\b\s*(${kind}|\d{1,2}(?!\d|\s*mm))?`).exec(f)
  if (!m && /\b\d{2}\s*mm\b/.test(f)) m = new RegExp(String.raw`\b(${kind})(?=\s)`).exec(f)
  if (m) {
    const k = m[1] ?? ''
    const n = k.replace(/\D/g, '')
    const name = !k ? '' : /^(?:series|s\d|\d)/.test(k) ? `Series ${n}` : k.startsWith('se') ? `SE${n ? ` ${n}` : ''}` : `Ultra${n ? ` ${n}` : ''}`
    const mm = /\b(\d{2})\s*mm\b/.exec(f)
    return { category: 'watch', model: ['Apple Watch', name, mm ? `${mm[1]}mm` : ''].filter(Boolean).join(' '), span: [m.index, m.index + m[0].length] }
  }
  if ((m = /\bairpods?\s*(pro|max)?\s*(\d(?!\d))?\s*(anc\b)?/.exec(f))) {
    // La cancelación de ruido distingue a los AirPods 4 (los Pro y los Max siempre la traen).
    const anc = !m[1] && (!!m[3] || /\banc\b|cancelacion de ruido|noise cancel/.test(f))
    const parts = ['AirPods', m[1] ? cap(m[1]) : '', m[2] ?? '', anc ? 'ANC' : ''].filter(Boolean)
    return { category: 'airpods', model: parts.join(' '), span: [m.index, m.index + m[0].length] }
  }
  if ((m = /\b(?:ps\s?5|play\s?station\s*5|play\s?5)\s*(slim|pro)?\s*(?:con\s+)?(digital|disco|disc|lectora)?/.exec(f))) {
    const parts = ['PS5', m[1] ? cap(m[1]) : '', m[2] ? (m[2] === 'digital' ? 'Digital' : 'con lectora') : ''].filter(Boolean)
    return { category: 'console', model: parts.join(' '), span: [m.index, m.index + m[0].length] }
  }
  if ((m = /\b(?:nintendo\s*)?switch\b(?:\s*(2(?!\d)|oled|lite)\b)?/.exec(f))) {
    return { category: 'console', model: `Nintendo Switch${m[1] ? ` ${m[1] === 'oled' ? 'OLED' : cap(m[1])}` : ''}`, span: [m.index, m.index + m[0].length] }
  }
  if ((m = /\bxbox\s*series\s*([sx])\b/.exec(f))) {
    return { category: 'console', model: `Xbox Series ${m[1].toUpperCase()}`, span: [m.index, m.index + m[0].length] }
  }
  for (const [re, name] of ANDROID) {
    if ((m = re.exec(f))) return { category: 'android', model: name(m), span: [m.index, m.index + m[0].length] }
  }
  return null
}

// «Funda iPhone 15» es una funda, no un iPhone: si el accesorio se nombra antes que el equipo, gana.
function detectModel(f: string, iphoneCtx: boolean): Hit | null {
  const hit = detectDevice(f, iphoneCtx)
  const acc = ACCESSORY.exec(f)
  return acc && (!hit || acc.index < hit.span[0]) ? { category: 'accessory', model: '', span: [acc.index, acc.index] } : hit
}

// ── Números ──────────────────────────────────────────────────────────────────
/** «1.390», «1,390», «1390», «1.390,00» → 1390 · «1.250.000» → 1250000 */
function toNumber(t: string): number {
  let s = t.replace(/\s/g, '')
  if (/^\d{1,3}([.,]\d{3})+([.,]\d{1,2})?$/.test(s)) {
    const dec = /[.,]\d{1,2}$/.exec(s)
    s = (dec ? s.slice(0, dec.index) : s).replace(/[.,]/g, '') + (dec ? `.${dec[0].slice(1)}` : '')
  } else s = s.replace(',', '.')
  const n = Number(s)
  return Number.isFinite(n) ? n : NaN
}

const NUM = String.raw`\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?`

function findPrice(f: string, arsThreshold: number, min = 10): { usd: number | null; ars: number | null; explicit: boolean; raw: string } | null {
  // Un número ANTES de la marca sólo es el precio si después no viene otro («Flip 6 USD 120» son 120).
  const marked = new RegExp(String.raw`(u\$s|us\$|u\$d|usd|dls|ars|\$)\s*(${NUM})|(${NUM})\s*(usd|u\$s|us\$|u\$d|dls|dolares|pesos|ars)\b(?!\s*\d)`, 'g')
  // Dólares y pesos pueden venir en el mismo renglón («USD 780 / $ 890.000»): queda el último de cada uno.
  let usd: { value: number; raw: string } | null = null
  let ars: { value: number; raw: string } | null = null
  let m: RegExpExecArray | null
  while ((m = marked.exec(f))) {
    const raw = m[2] ?? m[3]
    const value = toNumber(raw)
    const cur = (m[1] ?? m[4] ?? '').replace(/\s/g, '')
    if (!Number.isFinite(value) || value <= 0) continue
    // Con «$» a secas decide la magnitud; «ars» o «pesos» son pesos aunque el número sea chico.
    if (/ars|pesos/.test(cur) || (cur === '$' && value >= arsThreshold)) ars = { value, raw }
    else usd = { value, raw }
  }
  if (usd || ars) return { usd: usd ? usd.value : null, ars: ars ? ars.value : null, explicit: true, raw: (usd ?? ars)?.raw ?? '' }
  // Sin marca de moneda: el último número suelto de la línea que pueda ser un precio. Los pegados a
  // una letra («20W», «S24», «1m») son parte del nombre.
  const all = [...f.matchAll(new RegExp(String.raw`(?:^|[^a-z0-9.,])(${NUM})(?![a-z0-9]|[.,]\d)`, 'g'))]
    .map((x) => ({ raw: x[1], value: toNumber(x[1]) }))
    .filter((n) => Number.isFinite(n.value) && n.value >= min)
  const last = all[all.length - 1]
  if (!last) return null
  return last.value >= arsThreshold ? { usd: null, ars: last.value, explicit: false, raw: last.raw } : { usd: last.value, ars: null, explicit: false, raw: last.raw }
}

export function variantKey(category: Category, model: string | null, storage: string | null, fallbackTitle?: string): string {
  const base = slug(model || fallbackTitle || category)
  if (!storage) return base
  const s = fold(storage).replace(/gb/g, '').replace(/\s/g, '').replace(/\//g, '-')
  return `${base}-${s}`
}

function conditionOf(f: string): Condition | null {
  if (/\b(open ?box|caja abierta)\b/.test(f)) return 'openbox'
  if (/\b(cpo|reacondicionad|refurb)/.test(f)) return 'cpo'
  // «como nuevo» es un usado, no un sellado.
  if (/\b(usad[oa]s?|used|semi ?nuev|como nuev|casi nuev)/.test(f)) return 'used'
  if (/\b(sellad[oa]s?|nuev[oa]s?|sealed|new)\b/.test(f)) return 'new'
  return null
}

const NOISE = /\b(sin stock|agotad[oa]s?|consultar|no disponibles?|vendid[oa]s?|reservad[oa]s?|sold out)\b/

// Lo que rodea a una lista sin ser un producto: saludos, formas de pago, direcciones, horarios, contacto.
const CHATTER = /\b(hola|buen(?:os|as)? (?:dia|dias|tardes|noches)|buenas|gracias|saludos|listas?|listado|precios?|transferencias?|efectivo|billetes?|deposito|tarjetas?|cuotas|recargo|descuentos?|envios?|retiros?|direccion|av|avda|avenida|calle|local|oficina|galeria|horarios?|lunes|sabados?|domingos?|whats?app|wsp|instagram|tel|telefono|contacto|consultas?|garantia|dolar|cotizacion|cambio|sena|reservas?|minimo|mayoristas?|pedidos?)\b|@|www\.|https?:/

// Títulos de sección que no son un modelo: lo que sigue ya no pertenece al modelo de arriba.
const SECTION = /^[^a-z0-9]*(?:iphones?|celulares|smartphones?|accesorios|otros(?: productos)?|varios|android|consolas?|gaming|tablets?|notebooks?|audio|relojes)[^a-z0-9]*$/

// Un renglón que hereda el modelo de arriba empieza por un dato (capacidad, precio, color o estado), no por otro nombre.
const DATA_FIRST = new RegExp(String.raw`^[^a-z0-9$]*(?:(?:sellad[oa]s?|nuev[oa]s?|usad[oa]s?)\s+)?(?:\d|\$|u\$|us\$|usd\b|(?:${COLORS.map(([k]) => k).join('|')})(?![a-z]))`)

/** El nombre de un producto de título libre: el renglón sin su precio, su capacidad ni sus colores (un color no es parte del modelo). */
function titleOf(line: string, priceRaw: string, storage: string | null): string {
  let mask = fold(line).replace(/(?:u\$s|us\$|u\$d|usd|ars|\$)\s*[\d.,]+|[\d.,]+\s*(?:usd|u\$s|us\$|u\$d|dls|dolares|pesos|ars)\b(?!\s*\d)/g, (x) => ' '.repeat(x.length))
  // Tapa la última aparición de un número suelto: el precio sin marca de moneda, o la capacidad sin «GB».
  const drop = (raw: string) => {
    const at = raw ? mask.lastIndexOf(raw) : -1
    if (at >= 0 && !/[\d.,a-z]/.test(mask[at - 1] ?? ' ') && !/[\da-z]/.test(mask[at + raw.length] ?? ' ')) {
      mask = mask.slice(0, at) + ' '.repeat(raw.length) + mask.slice(at + raw.length)
    }
  }
  drop(priceRaw)
  // La capacidad ya va en su propio campo: no se repite en el nombre.
  if (storage) {
    mask = mask.replace(/\b\d{1,3}\s*(?:gb)?\s*[/+]\s*\d{1,4}\s*(?:gb|tb)?\b|\b\d{2,4}\s*(?:gb|g)\b|\b[12]\s*tb\b/g, (x) => ' '.repeat(x.length))
    if (!storage.includes('/')) drop(/^\d{2,}/.exec(storage)?.[0] ?? '')
  }
  mask = extractColors(mask).rest.slice(1, -1)
  // La máscara tiene el largo del original: lo tapado se saca conservando mayúsculas y tildes.
  let title = ''
  for (let i = 0; i < line.length; i++) title += mask.length === line.length && mask[i] === ' ' ? ' ' : line[i]
  return title
    .replace(/\(\s*\)|\|/g, ' ')
    .replace(/(^|\s)[-\u2013\u2014:=\u2192>,/]+(?=\s|$)/g, ' ')
    .replace(/[\s:=>,;\u2013\u2014\u2192-]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function parsePriceList(text: string, opts: { defaultCondition?: Condition; arsThreshold?: number } = {}): ParseResult {
  const arsThreshold = opts.arsThreshold ?? 30000
  const items: ParsedItem[] = []
  const ignored: string[] = []
  let section: Condition = opts.defaultCondition ?? 'new'
  let current: { category: Category; model: string } | null = null
  // La capacidad del último renglón con modelo: la hereda el que no trae la suya (celdas combinadas de una planilla).
  let currentStorage: string | null = null
  const lines = String(text ?? '').split(/\r?\n/)
  let counted = 0

  for (const raw of lines) {
    const original = raw.trim()
    const line = clean(raw)
    if (!line) {
      continue
    }
    counted++
    let f = fold(line).replace(/\|/g, ' | ').replace(/\bse\s*\(?2022\)?/, 'se 3').replace(/\bse\s*\(?2020\)?/, 'se 2')
    // En una planilla, una última celda chica después de la del precio es el stock («… | 780 | 45»).
    f = f.replace(/(\|\s*(?:u\$s|us\$|usd|\$)?\s*\d{3}[\d.,]*\s*)\|\s*\d{1,2}\s*$/, '$1')
    // Sublíneas: debajo de «IPHONE 16», «Pro Max 256 → 1200» es el iPhone 16 Pro Max.
    const gen = current && current.category === 'iphone' ? /^iPhone (\d+)/.exec(current.model) : null
    if (gen && /^(?:pro\s*max|promax|pro|plus|mini)\b/.test(f)) f = `iphone ${gen[1]} ${f}`
    const hit = detectModel(f, !current || current.category === 'iphone')
    const sectionCond = conditionOf(f)
    const family: Category | null = hit ? hit.category : current ? current.category : null

    // Lo que NO es precio se saca antes de buscar el precio.
    let work = f
    if (hit) work = `${work.slice(0, hit.span[0])} ${' '.repeat(Math.max(0, hit.span[1] - hit.span[0]))} ${work.slice(hit.span[1])}`
    // En un accesorio, el equipo que nombra («Funda iPhone 15») no aporta ni capacidad ni precio.
    const named = hit && hit.category === 'accessory' ? detectDevice(f, false) : null
    if (named) work = `${f.slice(0, named.span[0])}${' '.repeat(named.span[1] - named.span[0])}${f.slice(named.span[1])}`
    let battery: number | null = null
    work = work.replace(/(\d{2,3})\s*%/g, (_m, n: string) => {
      const v = Number(n)
      if (v >= 50 && v <= 100 && battery === null) battery = v
      return ' '
    })
    // «bat 88», «batería: 91»: sin el %, pero con la palabra (la pila ya se tradujo a «bat» al limpiar).
    work = work.replace(/\bbat(?:eria|ery)?\b\.?\s*:?\s*(\d{2,3})(?!\d)/, (all, n: string) => {
      const v = Number(n)
      if (v < 50 || v > 100 || battery !== null) return all
      battery = v
      return ' '
    })
    let storage: string | null = null
    let ram = ''
    let twoStorages = false
    if (family !== 'iphone' && family !== 'ipad') {
      // RAM + disco: «8/256», «16gb/1tb», «8gb 256gb», «8GB RAM + 256GB SSD». En Android la variante es
      // sólo el almacenamiento (la RAM queda en las notas).
      const memory = (all: string, r: string, d: string, u?: string) => {
        const tb = typeof u === 'string' && u.startsWith('t')
        const diskOk = tb ? Number(d) <= 8 : [64, 128, 256, 512, 1024, 2048].includes(Number(d)) && Number(d) > Number(r)
        if (storage || !diskOk || Number(r) > 128) return all
        ram = r
        storage = `${family === 'android' ? '' : `${r}GB/`}${d}${tb ? 'TB' : 'GB'}`
        return ' '
      }
      work = work.replace(/\b(\d{1,3})\s*(?:gb)?\s*(?:de\s+)?(?:ram\s*)?[/+]\s*(\d{1,4})\s*(gb|tb|t)?\b/, memory)
      work = work.replace(/\b(\d{1,3})\s*gb\s*(?:de\s+)?(?:ram\b)?[\s,;-]*(\d{1,4})\s*(gb|tb)\b/, memory)
      // «16 512» sin unidades (el grupo vacío mantiene la firma ram, disco, unidad).
      if (family === 'mac') work = work.replace(/\b(8|16|18|24|32|36|48|64)\s+(256|512|1024)()\b/, memory)
    } else {
      // «128/256»: dos capacidades juntas. Vale la primera; la segunda no es un precio.
      work = work.replace(/\b(64|128|256|512)\s*(?:gb)?\s*\/\s*(?:64|128|256|512|1\s*tb)\s*(?:gb)?\b/, (_m, gb: string) => {
        storage = `${gb}GB`
        twoStorages = true
        return ' '
      })
    }
    if (!storage) {
      work = work.replace(/\b(\d{2,4})\s*(?:gb|g)\b|\b([12])\s*tb\b/, (_m, gb?: string, tb?: string) => {
        // Fuera de iPhone y iPad, «16gb» a secas es la RAM.
        if (gb && Number(gb) < 64 && family !== 'iphone' && family !== 'ipad') ram = gb
        else storage = gb ? `${gb}GB` : `${tb}TB`
        return ' '
      })
    }
    if (!storage && (family === 'iphone' || family === 'ipad' || family === 'android')) {
      work = work.replace(/(^|[^\d.,$])(64|128|256|512)(?![\d.,])/, (_m, pre: string, gb: string) => {
        storage = `${gb}GB`
        return `${pre} `
      })
    }
    work = work
      .replace(/\b\d{2}\s*mm\b/g, ' ')
      .replace(/\b\d{1,2}(?:[.,]\d)?\s*(?:"|''|\u201d|pulgadas\b|pulg\b)/g, ' ')
      .replace(/\b\d{1,3}\s*w\b/g, ' ')
      .replace(/\bx\s?\d{1,2}\b|\(\s*\d+\s*(?:u|unid|unidades)\.?\s*\)|\bstock:?\s*\d+/g, ' ')
      // Teléfonos, y números con su unidad («12 cuotas», «30 días», «5 unidades»): nunca son el precio.
      .replace(/\+\d[\d\s().-]{7,}\d|\b\d{2,4}[\s-]\d{3,4}-\d{4}\b|\b\d{10,}\b/g, ' ')
      .replace(/\b\d{1,3}\s*(?:unidades|unid|uds?|cuotas|dias|meses|hs|horas)\b/g, ' ')
      .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ')
      .replace(/\+\s*\d+\b/g, ' ')
    const { colors, rest } = extractColors(work)
    // ¿Hereda el modelo de arriba? Sólo si trae capacidad o color y no empieza con otro nombre.
    const inherits = !hit && !!current && (!!storage || colors.length > 0) && DATA_FIRST.test(f)

    // Otros números con valor de capacidad en el renglón: si son todos («128 256 512»), es un título que
    // enumera capacidades y no hay precio; si es uno solo («64 256»), puede ser el precio, pero queda la duda.
    const loose = [...rest.matchAll(/(?:^|[^a-z0-9.,$])(\d+)(?![a-z0-9]|[.,]\d)/g)].map((x) => Number(x[1])).filter((n) => n >= 30)
    const sizes = storage && (family === 'iphone' || family === 'ipad') ? loose.filter((n) => [64, 128, 256, 512].includes(n)) : []
    const listsSizes = sizes.length >= 2 && sizes.length === loose.length
    if (sizes.length === 1) twoStorages = true

    // Varias capacidades con su precio en un mismo renglón: «iPhone 15 128 780 / 256 880».
    const model0 = hit && hit.model ? { category: hit.category, model: hit.model } : current
    if (model0 && !(hit && !hit.model) && !NOISE.test(f)) {
      const afterModel = hit ? f.slice(hit.span[1]) : f
      // «128/256 → 580/650», «128/256/512 → 700/800/950»: capacidades y precios en el mismo orden.
      const zip = /(?:^|[\s(])((?:64|128|256|512|[12]\s*tb)(?:\s*(?:gb)?\s*\/\s*(?:64|128|256|512|[12]\s*tb)){1,3})\s*(?:gb)?\b[^\d$]*((?:(?:u\$s|us\$|usd|\$)\s*)?\d{3,4}(?:\s*\/\s*(?:(?:u\$s|us\$|usd|\$)\s*)?\d{3,4}){1,3})(?![\d.,])/.exec(afterModel)
      const sizes = zip ? zip[1].split('/') : []
      const prices = zip ? zip[2].split('/') : []
      const pairs: string[][] = zip && sizes.length === prices.length
        ? sizes.map((s, n) => ['', s.replace(/gb/, '').trim(), prices[n].replace(/\D/g, '')])
        : [...afterModel.matchAll(/(?:^|[\s/|,;-])(64|128|256|512|[12]\s*tb)\s*(?:gb|g)?\s*[:=>\-\u2192]*\s*(?:u\$s|us\$|u\$d|usd|\$)?\s*(\d{3,4}(?:[.,]\d{3})?)(?!\s*(?:gb|g\b|tb|%|mm))/g)]
      if (pairs.length >= 2) {
        if (hit && hit.model) {
          current = { category: hit.category, model: hit.model }
          currentStorage = null
        }
        const cond: Condition = conditionOf(f) ?? (battery !== null ? 'used' : section)
        for (const p of pairs) {
          const st = /tb/.test(p[1]) ? `${p[1].replace(/\D/g, '')}TB` : `${p[1]}GB`
          const value = toNumber(p[2])
          if (!Number.isFinite(value) || value <= 0) continue
          const ars = value >= arsThreshold
          items.push({
            raw_line: original, category: model0.category, model: model0.model, storage: st, colors, condition: cond, battery,
            variant_key: variantKey(model0.category, model0.model, st), variant_label: `${model0.model} ${st}`,
            price_usd: ars ? null : value, price_ars: ars ? value : null, notes: null, confidence: 0.8,
          })
        }
        continue
      }
    }

    // Un equipo no cuesta 12 dólares: ese número suelto es una cantidad. Un accesorio sí puede costar 5.
    const min = family === 'accessory' ? 3 : (hit && hit.model) || inherits ? 30 : 10
    const price = NOISE.test(f) || listsSizes ? null : findPrice(rest, arsThreshold, min)

    // Un título sin precio: fija el modelo (o la condición) para lo que sigue.
    if (!price) {
      const words = (f.match(/[a-z]{2,}/g) ?? []).length
      if (hit && hit.model) {
        current = { category: hit.category, model: hit.model }
        currentStorage = storage
        if (sectionCond && words <= 5) section = sectionCond
      } else if (sectionCond && !hit && words <= 5) {
        // «USADOS», «SELLADOS · GARANTÍA 1 AÑO». No corta el modelo: «Sellados» y «Usados» también
        // se usan como subtítulos debajo de un mismo modelo.
        section = sectionCond
      } else if (inherits) {
        // «256GB» solo: un subtítulo de capacidad.
        if (storage) currentStorage = storage
      } else if (!CHATTER.test(f) && !NOISE.test(f) && (hit ? words <= 2 && hit.span[0] === f.search(/[a-z0-9]/) : SECTION.test(f) || (/[a-z]{3}/.test(f) && /\d/.test(rest)))) {
        // Un título que no es un modelo conocido corta la herencia: una sección («ACCESORIOS», «FUNDAS»,
        // «ANDROID») o un producto con número que no se reconoce («XIAOMI PAD 6»). Lo que sigue ya no
        // pertenece al modelo de arriba. Una aclaración sin número («entrega inmediata») no corta nada;
        // tampoco «stock: 5 unidades», porque las cantidades ya se sacaron de `rest`.
        current = null
        currentStorage = null
      }
      ignored.push(original)
      continue
    }

    // Un equipo no cuesta 8 dólares, ni con la moneda escrita: es la funda o el vidrio de ese modelo en una
    // sección de accesorios. Mejor dejarlo en `ignored` que ofrecer un iPhone a USD 8.
    if (price.usd !== null && price.ars === null && price.usd < 30 && ((hit && hit.model) || inherits)) {
      ignored.push(original)
      continue
    }

    let category: Category
    let model: string | null
    let confidence = price.explicit ? 0.95 : 0.85
    if (hit && hit.model) {
      category = hit.category
      model = hit.model
      // Un renglón con modelo también lo fija para los que siguen (en una planilla, las celdas combinadas).
      current = { category, model }
      currentStorage = storage
      if (hit.guess) confidence -= 0.15
    } else if (hit && hit.category === 'accessory') {
      category = 'accessory'
      // El nombre del accesorio: la línea sin su precio ni su color.
      model = titleOf(line, price.raw, storage)
      confidence -= 0.1
      current = null
      currentStorage = null
    } else if (current && inherits) {
      category = current.category
      model = current.model
      confidence -= 0.05
      if (storage) currentStorage = storage
      else if (currentStorage) {
        storage = currentStorage
        confidence -= 0.1
      }
    } else {
      // Tiene precio pero no se reconoce el producto: se guarda con su texto.
      const title = titleOf(line, price.raw, storage)
      // «Pro 128» suelto es la sublínea de un modelo que no está arriba: sin nombre no se puede alinear.
      if (title.length < 3 || !/[a-z]/i.test(title) || CHATTER.test(f) || /^(?:(?:pro|max|plus|mini|air|ultra|gb|tb)\b|[^a-z])+$/i.test(title)) {
        ignored.push(original)
        continue
      }
      category = 'other'
      model = title
      confidence = 0.45
      current = null
      currentStorage = null
    }
    if (twoStorages) confidence -= 0.25

    const inline = conditionOf(f)
    const condition: Condition = inline ?? (battery !== null ? 'used' : section)
    const notes: string[] = []
    if (/\be-?sim\b/.test(f)) notes.push('eSIM')
    const region = /\b(ll|zp|ch|be|lz|j|am|hn|za|vc|kh)\s?\/\s?a\b/.exec(f)
    if (region) notes.push(`${region[1].toUpperCase()}/A`)
    const sin = /\bsin (face ?id|true ?tone|touch ?id)\b/.exec(f)
    if (sin) notes.push(`sin ${sin[1].startsWith('face') ? 'Face ID' : sin[1].startsWith('true') ? 'True Tone' : 'Touch ID'}`)
    if (/\bcaja abierta\b/.test(f)) notes.push('caja abierta')
    const cellular = /\b(gps\s*\+\s*cel|cellular|celular|lte|5g)\b/.test(f)
    if (category === 'watch' && /\bgps\b/.test(f)) notes.push(cellular ? 'GPS+Cellular' : 'GPS')
    else if (cellular && (category === 'watch' || category === 'ipad')) notes.push('Cellular')
    if (/\bwi-?fi\b/.test(f) && category === 'ipad') notes.push('Wi-Fi')
    if (/\busb-?c\b/.test(f) && category === 'airpods') notes.push('USB-C')
    if (ram && (category === 'android' || !storage)) notes.push(`${ram}GB RAM`)
    const key = variantKey(category, model, storage)
    const label = `${model ?? ''}${storage ? ` ${storage}` : ''}`.trim()
    items.push({
      raw_line: original, category, model, storage, colors, condition, battery, variant_key: key, variant_label: label,
      price_usd: price.usd, price_ars: price.ars, notes: notes.length ? notes.join(' \u00b7 ') : null, confidence: Math.max(0.1, Math.round(confidence * 100) / 100),
    })
  }

  const usd = items.filter((i) => i.price_usd !== null).length
  const ars = items.filter((i) => i.price_ars !== null).length
  return { items, ignored, stats: { lines: counted, priced: items.length, currency: usd && ars ? 'mixed' : usd ? 'USD' : ars ? 'ARS' : 'none' } }
}

/** El CSV de una planilla de Google → texto: una fila por renglón, celdas unidas con « | ». */
export function csvToText(csv: string): string {
  csv = String(csv ?? '')
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i]
    if (quoted) {
      if (c === '"' && csv[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === ',' || c === ';' || c === '\t') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && csv[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += c
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows
    .map((r) => r.map((c) => c.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | '))
    .filter(Boolean)
    .join('\n')
}
