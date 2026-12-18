// Pruebas del intérprete de listas de precios. Sin framework:
//   node --experimental-strip-types src/lib/domain/price-list-parser.test.ts
// Imprime PASS/FAIL por caso y sale con código 1 si alguno falla.
//
// Cubre las cuatro listas del modo demo (src/lib/demo/list-texts.ts) y los
// formatos que aparecen en listas reales de proveedores.
import { DEMO_LISTS } from '../demo/list-texts.ts'
import { csvToText, normalizeColor, parsePriceList, variantKey } from './price-list-parser.ts'
import type { Condition, ParsedItem, ParseResult } from './price-list-parser.ts'

let passed = 0
let failed = 0

function test(name: string, fn: () => void): void {
  try {
    fn()
    passed++
    console.log(`PASS  ${name}`)
  } catch (e) {
    failed++
    console.log(`FAIL  ${name}\n      ${e instanceof Error ? e.message : String(e)}`)
  }
}

function eq(actual: unknown, expected: unknown, what = 'valor'): void {
  const a = JSON.stringify(actual)
  const b = JSON.stringify(expected)
  if (a !== b) throw new Error(`${what}: esperaba ${b} y salió ${a}`)
}

function ok(cond: boolean, what: string): void {
  if (!cond) throw new Error(what)
}

type Opts = { defaultCondition?: Condition; arsThreshold?: number }
/** Lo que importa de cada oferta: [variant_key, storage, colors, condition, price_usd, price_ars]. */
type Row = [string, string | null, string[], Condition, number | null, number | null]

const row = (i: ParsedItem): Row => [i.variant_key, i.storage, i.colors, i.condition, i.price_usd, i.price_ars]

/** Compara fila por fila para que el mensaje diga cuál falló. */
function eqRows(input: ParseResult | string, expected: Row[], opts?: Opts): void {
  const got = (typeof input === 'string' ? parsePriceList(input, opts) : input).items.map(row)
  for (let i = 0; i < Math.max(got.length, expected.length); i++) eq(got[i], expected[i], `oferta ${i + 1}`)
}

/** Una sola línea → su única oferta. */
function one(line: string, opts?: Opts): ParsedItem {
  const r = parsePriceList(line, opts)
  if (r.items.length !== 1) throw new Error(`«${line}»: esperaba 1 oferta y salieron ${r.items.length}`)
  return r.items[0]
}

/** Varias formas de escribir lo mismo tienen que dar la misma clave. */
function sameKey(lines: string[], key: string): void {
  for (const line of lines) eq(one(line).variant_key, key, `«${line}»`)
}

function demo(key: string): ParseResult {
  const list = DEMO_LISTS.find((l) => l.key === key)
  if (!list) throw new Error(`no existe la lista demo «${key}»`)
  return parsePriceList(list.origin === 'sheet' ? csvToText(list.text) : list.text)
}

// ── Las cuatro listas del modo demo ─────────────────────────────────────────

test('demo tecno: lista de sellados con títulos y renglones que heredan el modelo (17)', () => {
  const r = demo('tecno')
  eqRows(r, [
    ['iphone-17-pro-max-256', '256GB', ['Plata', 'Naranja', 'Azul'], 'new', 1340, null],
    ['iphone-17-pro-max-512', '512GB', ['Plata', 'Naranja'], 'new', 1540, null],
    ['iphone-17-pro-max-1tb', '1TB', ['Plata'], 'new', 1750, null],
    ['iphone-17-pro-256', '256GB', ['Azul', 'Naranja', 'Plata'], 'new', 1240, null],
    ['iphone-17-pro-512', '512GB', ['Azul'], 'new', 1440, null],
    ['iphone-17-256', '256GB', ['Negro', 'Azul', 'Lavanda', 'Verde'], 'new', 920, null],
    ['iphone-17-512', '512GB', ['Negro'], 'new', 1110, null],
    ['iphone-air-256', '256GB', ['Celeste', 'Negro', 'Dorado'], 'new', 1040, null],
    ['iphone-16-pro-max-256', '256GB', ['Desierto', 'Natural'], 'new', 1190, null],
    ['iphone-16-pro-128', '128GB', ['Natural', 'Negro'], 'new', 990, null],
    ['iphone-16-pro-256', '256GB', ['Desierto', 'Negro'], 'new', 1080, null],
    ['iphone-16-128', '128GB', ['Negro', 'Blanco', 'Rosa', 'Ultramar'], 'new', 790, null],
    ['iphone-16-256', '256GB', ['Negro', 'Rosa'], 'new', 890, null],
    ['iphone-16e-128', '128GB', ['Negro', 'Blanco'], 'new', 585, null],
    ['iphone-15-128', '128GB', ['Negro', 'Azul', 'Rosa'], 'new', 700, null],
    ['iphone-15-256', '256GB', ['Negro'], 'new', 790, null],
    ['iphone-13-128', '128GB', ['Medianoche', 'Blanco'], 'new', 520, null],
  ])
  eq(r.stats, { lines: 31, priced: 17, currency: 'USD' })
  eq(r.ignored.length, 14, 'ignoradas')
  eq(r.items[0].variant_label, 'iPhone 17 Pro Max 256GB')
  eq(r.items[0].raw_line, '256GB Plata / Naranja / Azul — U$S 1.340')
  eq(r.items[7].model, 'iPhone Air')
  ok(r.items.every((i) => i.category === 'iphone' && i.battery === null), 'todo iPhone y sin batería')
})

test('demo ipoint: planilla de Google con todo el ecosistema (18)', () => {
  const r = demo('ipoint')
  eqRows(r, [
    ['iphone-17-pro-max-256', '256GB', ['Plata', 'Naranja'], 'new', 1350, null],
    ['iphone-17-pro-256', '256GB', ['Azul', 'Plata'], 'new', 1245, null],
    ['iphone-17-256', '256GB', ['Negro', 'Blanco'], 'new', 915, null],
    ['iphone-air-256', '256GB', ['Celeste', 'Blanco'], 'new', 1050, null],
    ['iphone-16-pro-256', '256GB', ['Natural'], 'new', 1095, null],
    ['iphone-16-128', '128GB', ['Negro', 'Verde'], 'new', 795, null],
    ['iphone-16e-128', '128GB', ['Negro', 'Blanco'], 'new', 590, null],
    ['iphone-15-128', '128GB', ['Negro', 'Verde'], 'new', 705, null],
    ['ipad-11-a16-128', '128GB', ['Plata', 'Azul'], 'new', 390, null],
    ['ipad-air-11-m3-128', '128GB', ['Gris espacial'], 'new', 620, null],
    ['macbook-air-13-m4-16-256', '16GB/256GB', ['Medianoche'], 'new', 1050, null],
    ['apple-watch-se-2-44mm', null, ['Medianoche'], 'new', 260, null],
    ['apple-watch-series-10-46mm', null, ['Negro'], 'new', 420, null],
    ['apple-watch-ultra-2-49mm', null, ['Natural'], 'new', 780, null],
    ['airpods-4', null, [], 'new', 140, null],
    ['airpods-4-anc', null, [], 'new', 185, null],
    ['airpods-pro-2', null, [], 'new', 215, null],
    ['airpods-max', null, ['Azul'], 'new', 520, null],
  ])
  eq(r.ignored, ['Producto | Capacidad | Color | Precio USD'], 'sólo se ignora el encabezado')
  eq(r.items.map((i) => i.category).slice(8), ['ipad', 'ipad', 'mac', 'watch', 'watch', 'watch', 'airpods', 'airpods', 'airpods', 'airpods'])
  eq([r.items[8].model, r.items[9].model, r.items[10].model], ['iPad 11" A16', 'iPad Air 11" M3', 'MacBook Air 13" M4'])
  eq(r.items[10].variant_label, 'MacBook Air 13" M4 16GB/256GB')
  eq(r.items[17].notes, 'USB-C')
})

test('demo cba: usados con batería (13)', () => {
  const r = demo('cba')
  eqRows(r, [
    ['iphone-11-64', '64GB', ['Blanco'], 'used', 215, null],
    ['iphone-11-128', '128GB', ['Negro'], 'used', 250, null],
    ['iphone-12-128', '128GB', ['Azul'], 'used', 300, null],
    ['iphone-13-128', '128GB', ['Medianoche'], 'used', 390, null],
    ['iphone-13-128', '128GB', ['Rosa'], 'used', 400, null],
    ['iphone-13-pro-128', '128GB', ['Grafito'], 'used', 480, null],
    ['iphone-14-128', '128GB', ['Azul'], 'used', 490, null],
    ['iphone-14-pro-128', '128GB', ['Violeta'], 'used', 610, null],
    ['iphone-14-pro-max-256', '256GB', ['Dorado'], 'used', 720, null],
    ['iphone-15-128', '128GB', ['Negro'], 'used', 610, null],
    ['iphone-15-pro-256', '256GB', ['Natural'], 'used', 850, null],
    ['iphone-15-pro-max-256', '256GB', ['Natural'], 'used', 940, null],
    ['iphone-16-pro-128', '128GB', ['Desierto'], 'used', 900, null],
  ])
  eq(r.items.map((i) => i.battery), [84, 87, 86, 89, 91, 87, 90, 90, 88, 94, 92, 91, 98], 'baterías')
  eq(r.ignored.length, 3, 'ignoradas')
  eq(r.stats, { lines: 16, priced: 13, currency: 'USD' })
})

test('demo zone: viñetas, colores entre paréntesis, «$» y accesorios (14)', () => {
  const r = demo('zone')
  eqRows(r, [
    ['iphone-17-pro-max-256', '256GB', ['Plata', 'Naranja'], 'new', 1345, null],
    ['iphone-17-pro-256', '256GB', ['Azul', 'Naranja'], 'new', 1235, null],
    ['iphone-17-256', '256GB', ['Negro', 'Lavanda', 'Verde'], 'new', 925, null],
    ['iphone-air-256', '256GB', ['Celeste', 'Negro'], 'new', 1050, null],
    ['iphone-16-pro-max-256', '256GB', ['Desierto'], 'new', 1190, null],
    ['iphone-16-pro-256', '256GB', ['Desierto', 'Natural'], 'new', 1090, null],
    ['iphone-16-128', '128GB', ['Blanco', 'Rosa'], 'new', 785, null],
    ['iphone-15-128', '128GB', ['Negro', 'Azul'], 'new', 695, null],
    ['iphone-13-128', '128GB', ['Medianoche'], 'new', 515, null],
    ['airpods-pro-2', null, [], 'new', 210, null],
    ['airpods-4', null, [], 'new', 138, null],
    ['cargador-20w-original', null, [], 'new', 20, null],
    ['apple-watch-series-10-46mm', null, [], 'new', 415, null],
    ['ps5-slim-digital', null, [], 'new', 540, null],
  ])
  eq(r.items.slice(9).map((i) => i.category), ['airpods', 'airpods', 'accessory', 'watch', 'console'])
  eq(r.items[11].model, 'Cargador 20W original')
  eq(r.items[12].notes, 'GPS')
  eq(r.ignored.length, 4, 'ignoradas')
})

test('demo: la lista de ayer da las mismas variantes con otros precios', () => {
  for (const list of DEMO_LISTS) {
    if (!list.previous) continue
    const today = parsePriceList(list.text).items
    const before = parsePriceList(list.previous).items
    eq(before.map((i) => i.variant_key), today.map((i) => i.variant_key), `${list.key}: variantes`)
    ok(before.some((b, n) => b.price_usd !== today[n].price_usd), `${list.key}: algún precio cambió`)
  }
})

// ── API: variantKey, normalizeColor, csvToText ──────────────────────────────

test('variantKey: claves canónicas de cada familia', () => {
  eq(variantKey('iphone', 'iPhone 16 Pro Max', '256GB'), 'iphone-16-pro-max-256')
  eq(variantKey('iphone', 'iPhone 13', '128GB'), 'iphone-13-128')
  eq(variantKey('iphone', 'iPhone 16 Pro Max', '1TB'), 'iphone-16-pro-max-1tb')
  eq(variantKey('ipad', 'iPad Air 11" M2', '128GB'), 'ipad-air-11-m2-128')
  eq(variantKey('mac', 'MacBook Air 13" M3', '8GB/256GB'), 'macbook-air-13-m3-8-256')
  eq(variantKey('watch', 'Apple Watch Series 10 46mm', null), 'apple-watch-series-10-46mm')
  eq(variantKey('airpods', 'AirPods Pro 2', null), 'airpods-pro-2')
})

test('variantKey: sin modelo usa el título; la capacidad se normaliza', () => {
  eq(variantKey('other', null, null, 'Dron DJI Mini 4 Pro'), 'dron-dji-mini-4-pro')
  eq(variantKey('accessory', null, null, 'Cargador 20W'), 'cargador-20w')
  eq(variantKey('other', null, null), 'other')
  eq(variantKey('iphone', 'iPhone 16 Pro Max', '256 gb'), 'iphone-16-pro-max-256')
  eq(variantKey('iphone', 'IPHONE 16 PRO MAX', '256Gb'), 'iphone-16-pro-max-256')
})

test('normalizeColor: castellano, inglés y nombres de Apple', () => {
  const cases: [string, string | null][] = [
    ['space black', 'Negro espacial'],
    ['negro espacial', 'Negro espacial'],
    ['NATURAL', 'Natural'],
    ['Titanio Natural', 'Natural'],
    ['black', 'Negro'],
    ['Black Titanium', 'Negro'],
    ['midnight', 'Medianoche'],
    ['Medianoche', 'Medianoche'],
    ['white', 'Blanco'],
    ['White Titanium', 'Blanco'],
    ['starlight', 'Blanco estelar'],
    ['blanco estelar', 'Blanco estelar'],
    ['blue', 'Azul'],
    ['ultramarine', 'Ultramar'],
    ['ultramar', 'Ultramar'],
    ['sierra', 'Azul'],
    ['pacific', 'Azul'],
    ['mist blue', 'Azul'],
    ['pink', 'Rosa'],
    ['green', 'Verde'],
    ['teal', 'Verde'],
    ['alpine', 'Verde'],
    ['sage', 'Verde'],
    ['yellow', 'Amarillo'],
    ['(PRODUCT)RED', 'Rojo'],
    ['red', 'Rojo'],
    ['purple', 'Violeta'],
    ['deep purple', 'Violeta'],
    ['lavender', 'Lavanda'],
    ['lila', 'Lavanda'],
    ['desert', 'Desierto'],
    ['titanio desierto', 'Desierto'],
    ['gold', 'Dorado'],
    ['oro', 'Dorado'],
    ['silver', 'Plata'],
    ['plateado', 'Plata'],
    ['graphite', 'Grafito'],
    ['space gray', 'Gris espacial'],
    ['gris espacial', 'Gris espacial'],
    ['gris', 'Gris'],
    ['orange', 'Naranja'],
    ['cosmic orange', 'Naranja'],
    ['celeste', 'Celeste'],
    ['sky blue', 'Celeste'],
    ['coral', 'Coral'],
    ['  Azul  ', 'Azul'],
    ['fucsia fosforescente', null],
    ['', null],
    ['256', null],
  ]
  for (const [raw, expected] of cases) eq(normalizeColor(raw), expected, `«${raw}»`)
})

test('csvToText: celdas con comas, saltos de línea y "" escapadas', () => {
  const csv = 'Modelo,Capacidad,Color,Precio USD\r\n"iPhone 15, sellado",128GB,"Negro ""mate""",780\r\n,256GB,"Azul\nRosa",880\r\n,,,\r\n'
  eq(csvToText(csv), 'Modelo | Capacidad | Color | Precio USD\niPhone 15, sellado | 128GB | Negro "mate" | 780\n256GB | Azul Rosa | 880')
  eq(csvToText('a,,b\n  c  ,d,'), 'a | b\nc | d')
  eq(csvToText(''), '')
  eq(csvToText('"MacBook Air 13"" M4",16GB/256GB,"1.050,00"'), 'MacBook Air 13" M4 | 16GB/256GB | 1.050,00')
})

// ── Precios y moneda ────────────────────────────────────────────────────────

test('precios: todos los formatos de dólares', () => {
  const cases: [string, number][] = [
    ['USD 1.390', 1390],
    ['U$S 1390', 1390],
    ['US$ 1,390', 1390],
    ['u$d 1390', 1390],
    ['$1150', 1150],
    ['1150 usd', 1150],
    ['1.150 dls', 1150],
    ['1150 dólares', 1150],
    ['→ 720', 720],
    ['= 720', 720],
    ['🔥 780', 780],
    ['580', 580],
  ]
  for (const [price, expected] of cases) {
    const item = one(`iPhone 15 128GB ${price}`)
    eq([item.variant_key, item.price_usd, item.price_ars], ['iphone-15-128', expected, null], `«${price}»`)
  }
  eq(one('iPhone 13 128 midnight 580').price_usd, 580, 'número suelto al final')
})

test('precios: «1.390» son mil trescientos noventa, no 1,39', () => {
  eq(one('iPhone 16 Pro 256GB 1.390').price_usd, 1390)
  eq(one('iPhone 16 Pro 256GB 1,390').price_usd, 1390)
  eq(one('iPhone 16 Pro 256GB USD 1.390,00').price_usd, 1390)
  eq(one('iPhone 16 Pro 256GB USD 1,390.00').price_usd, 1390)
})

test('precios: pesos por marca explícita y por magnitud', () => {
  const cases: [string, number][] = [
    ['$ 1.250.000', 1250000],
    ['1250000 pesos', 1250000],
    ['ARS 950.000', 950000],
    ['1.250.000', 1250000],
    ['1250000', 1250000],
    ['ARS 25.000', 25000],
  ]
  for (const [price, expected] of cases) {
    const item = one(`iPhone 15 128GB ${price}`)
    eq([item.price_usd, item.price_ars], [null, expected], `«${price}»`)
  }
  // La marca de dólares le gana a la magnitud.
  eq(one('MacBook Pro 16 M4 Max 64/2TB USD 45.000').price_usd, 45000)
  eq(parsePriceList('iPhone 15 128GB $ 1.250.000').stats.currency, 'ARS')
})

test('precios: arsThreshold mueve el corte entre dólares y pesos', () => {
  eq(one('iPhone 15 128GB 29999').price_usd, 29999)
  eq(one('iPhone 15 128GB 30000').price_ars, 30000)
  eq(one('iPhone 15 128GB 1500', { arsThreshold: 2000 }).price_usd, 1500)
  eq(one('iPhone 15 128GB 2500', { arsThreshold: 2000 }).price_ars, 2500)
})

test('precios: dólares y pesos en la misma línea', () => {
  const r = parsePriceList('iPhone 15 128GB USD 780 / $ 890.000')
  eqRows(r, [['iphone-15-128', '128GB', [], 'new', 780, 890000]])
  eq(r.stats, { lines: 1, priced: 1, currency: 'mixed' })
})

test('precios: el tachado es el precio viejo', () => {
  eq(one('iPhone 15 128GB ~1200~ 1150').price_usd, 1150)
  eq(one('iPhone 15 128GB ~USD 1.200~ USD 1.150').price_usd, 1150)
  eq(one('iPhone 15 128GB 1150 ~1200~').price_usd, 1150)
})

test('precios: gana el último número, y antes el que trae moneda', () => {
  eq(one('iPhone 15 128GB 800 780').price_usd, 780)
  eq(one('iPhone 15 128GB USD 780 lista 820').price_usd, 780)
})

test('no son precios: cantidades, fechas, teléfonos, batería y pulgadas', () => {
  const cases: string[] = [
    'iPhone 15 128GB 780 x2',
    'iPhone 15 128GB 780 (3 unidades)',
    'iPhone 15 128GB 780 stock: 4',
    'iPhone 15 128GB 780 - 12 unidades',
    'iPhone 15 128GB 780 ingreso 12/12',
    'iPhone 15 128GB 780 - 11 5555-1234',
    'iPhone 15 128GB 780 +54 9 11 5555 1234',
    'iPhone 15 128GB 6.1" 780',
    'iPhone 15 128GB 780 en 12 cuotas',
  ]
  for (const line of cases) eq(one(line).price_usd, 780, `«${line}»`)
  const used = one('iPhone 13 128GB 780 bat 88%')
  eq([used.price_usd, used.battery], [780, 88])
})

test('sin stock, agotado, consultar, vendido y precio 0 no dan oferta', () => {
  const lines = [
    'iPhone 15 128GB SIN STOCK',
    'iPhone 15 256GB 880 AGOTADO',
    'iPhone 15 512GB CONSULTAR',
    'iPhone 16 128GB $0',
    'iPhone 16 256GB 0',
    'iPhone 16 512GB USD 1.100 (vendido)',
    'iPhone 16 Pro 128GB 1000 reservado',
  ]
  const r = parsePriceList(lines.join('\n'))
  eq(r.items.length, 0, 'ofertas')
  eq(r.ignored, lines, 'ignoradas')
  eq(r.stats, { lines: 7, priced: 0, currency: 'none' })
})

// ── Modelos de iPhone ───────────────────────────────────────────────────────

test('iPhone: tres proveedores, la misma variante', () => {
  sameKey(['IPHONE 16 PRO MAX 256GB 1390', '16 pro max 256 1390', 'iPhone16ProMax 256 gb 1390'], 'iphone-16-pro-max-256')
  eq(one('16 pro max 256 1390').model, 'iPhone 16 Pro Max')
})

test('iPhone: formas desprolijas de escribirlo', () => {
  const cases: [string, string][] = [
    ['ip 15 pm 256 1100', 'iphone-15-pro-max-256'],
    ['15pm 256 1100', 'iphone-15-pro-max-256'],
    ['16 promax 256 1390', 'iphone-16-pro-max-256'],
    ['iphone16 128 800', 'iphone-16-128'],
    ['IPH 14 PRO 128 650', 'iphone-14-pro-128'],
    ['i15 plus 128 720', 'iphone-15-plus-128'],
    ['13 mini 128 400', 'iphone-13-mini-128'],
    ['14 plus 256gb 600', 'iphone-14-plus-256'],
  ]
  for (const [line, key] of cases) eq(one(line).variant_key, key, `«${line}»`)
})

test('iPhone: sufijos y modelos viejos', () => {
  const cases: [string, string, string][] = [
    ['iPhone 13 mini 128 400', 'iphone-13-mini-128', 'iPhone 13 mini'],
    ['iPhone 16e 128 590', 'iphone-16e-128', 'iPhone 16e'],
    ['iPhone 16 Plus 128 850', 'iphone-16-plus-128', 'iPhone 16 Plus'],
    ['iPhone 17 Air 256 1050', 'iphone-air-256', 'iPhone Air'],
    ['17 air 256 1045', 'iphone-air-256', 'iPhone Air'],
    ['iPhone Air 256 1050', 'iphone-air-256', 'iPhone Air'],
    ['iPhone SE 3 64 250', 'iphone-se-3-64', 'iPhone SE 3'],
    ['iPhone SE 2022 64 250', 'iphone-se-3-64', 'iPhone SE 3'],
    ['iPhone SE 2 64 180', 'iphone-se-2-64', 'iPhone SE 2'],
    ['iPhone SE 2020 64 180', 'iphone-se-2-64', 'iPhone SE 2'],
    ['iPhone SE 64 150', 'iphone-se-64', 'iPhone SE'],
    ['iPhone X 64 150', 'iphone-x-64', 'iPhone X'],
    ['iPhone XR 64 180', 'iphone-xr-64', 'iPhone XR'],
    ['iPhone XS 64 190', 'iphone-xs-64', 'iPhone XS'],
    ['iPhone XS Max 256 230', 'iphone-xs-max-256', 'iPhone XS Max'],
    ['iPhone 8 Plus 64 120', 'iphone-8-plus-64', 'iPhone 8 Plus'],
    ['iPhone 19 Pro Max 512 2100', 'iphone-19-pro-max-512', 'iPhone 19 Pro Max'],
    ['iPhone 16 Pro Max 1TB 1750', 'iphone-16-pro-max-1tb', 'iPhone 16 Pro Max'],
    ['iPhone 16 Pro Max 1 tb 1750', 'iphone-16-pro-max-1tb', 'iPhone 16 Pro Max'],
  ]
  for (const [line, key, model] of cases) {
    const item = one(line)
    eq([item.category, item.variant_key, item.model], ['iphone', key, model], `«${line}»`)
  }
})

// ── Colores ─────────────────────────────────────────────────────────────────

test('colores: separadores «/», «,», « - », « y », «|» y nombres en inglés', () => {
  eq(one('iPhone 15 Pro 256GB Natural / Black Titanium, blanco y azul - 1100').colors, ['Natural', 'Negro', 'Blanco', 'Azul'])
  eq(one('iPhone 15 128 negro|blanco|rosa 780').colors, ['Negro', 'Blanco', 'Rosa'])
  eq(one('iPhone 15 128 negro - azul - verde 780').colors, ['Negro', 'Azul', 'Verde'])
  eq(one('iPhone 14 128GB (PRODUCT)RED 500').colors, ['Rojo'])
  eq(one('iPhone 13 Pro 128 sierra blue 450').colors, ['Azul'])
  eq(one('iPhone 12 Pro 128 pacific 380').colors, ['Azul'])
  eq(one('iPhone 13 Pro 128 alpine 460').colors, ['Verde'])
  eq(one('iPhone 13 128 starlight / midnight 420').colors, ['Blanco estelar', 'Medianoche'])
  eq(one('iPhone 16 Pro 256 desert titanium 1100').colors, ['Desierto'])
  eq(one('iPhone 15 128 negro / black / Negro 780').colors, ['Negro'], 'sin repetir')
})

test('colores: nunca son parte del modelo ni de la clave', () => {
  const a = one('iPhone 16 Pro Max 256GB Natural 1390')
  const b = one('iPhone 16 Pro Max 256GB Desert Titanium 1390')
  eq([a.model, a.variant_key, a.variant_label], ['iPhone 16 Pro Max', 'iphone-16-pro-max-256', 'iPhone 16 Pro Max 256GB'])
  eq(b.variant_key, a.variant_key)
  const funda = one('Funda silicona iPhone 15 Pro Max negra $10')
  eq([funda.model, funda.colors], ['Funda silicona iPhone 15 Pro Max', ['Negro']])
})

// ── Varias capacidades en un renglón ────────────────────────────────────────

test('varias capacidades con su precio en el mismo renglón', () => {
  eqRows('iPhone 15 128 780 / 256 880', [
    ['iphone-15-128', '128GB', [], 'new', 780, null],
    ['iphone-15-256', '256GB', [], 'new', 880, null],
  ])
  eqRows('iPhone 15\n128gb $780 - 256gb $880 - 512gb $1080', [
    ['iphone-15-128', '128GB', [], 'new', 780, null],
    ['iphone-15-256', '256GB', [], 'new', 880, null],
    ['iphone-15-512', '512GB', [], 'new', 1080, null],
  ])
  eqRows('iPhone 13 128/256 → 580/650', [
    ['iphone-13-128', '128GB', [], 'new', 580, null],
    ['iphone-13-256', '256GB', [], 'new', 650, null],
  ])
})

test('dos capacidades sin precio son un título, no una oferta', () => {
  eq(parsePriceList('iPhone 15 128/256').items.length, 0)
  eq(parsePriceList('iPhone 15 128gb').items.length, 0)
  // Pero «64 256» sí: el segundo número es el precio.
  eq(row(one('iPhone 11 64 256')), ['iphone-11-64', '64GB', [], 'new', 256, null])
})

// ── Contexto: títulos y renglones que heredan ───────────────────────────────

test('contexto: el título fija el modelo y los renglones lo heredan', () => {
  const text = ['📱 IPHONE 16 PRO MAX', '256GB Natural / Black — U$S 1.390', '512 → 1590', '1TB desierto 1.850', '', '*iPhone 15*', '128 negro 780', '256 880'].join('\n')
  const r = parsePriceList(text)
  eqRows(r, [
    ['iphone-16-pro-max-256', '256GB', ['Natural', 'Negro'], 'new', 1390, null],
    ['iphone-16-pro-max-512', '512GB', [], 'new', 1590, null],
    ['iphone-16-pro-max-1tb', '1TB', ['Desierto'], 'new', 1850, null],
    ['iphone-15-128', '128GB', ['Negro'], 'new', 780, null],
    ['iphone-15-256', '256GB', [], 'new', 880, null],
  ])
  eq(r.ignored, ['📱 IPHONE 16 PRO MAX', '*iPhone 15*'])
  ok(r.items[0].confidence > r.items[1].confidence, 'con moneda explícita hay más confianza que con un número suelto')
})

test('contexto: un título sin la palabra iPhone («16 Pro Max», «—— 16 PRO ——»)', () => {
  const text = ['IPHONE 17', '256 920', '16 Pro Max', '256 1190', '—— 16 PRO ——', '128 natural 990', '15pm', '256 940'].join('\n')
  const r = parsePriceList(text)
  eqRows(r, [
    ['iphone-17-256', '256GB', [], 'new', 920, null],
    ['iphone-16-pro-max-256', '256GB', [], 'new', 1190, null],
    ['iphone-16-pro-128', '128GB', ['Natural'], 'new', 990, null],
    ['iphone-15-pro-max-256', '256GB', [], 'new', 940, null],
  ])
  eq(r.ignored, ['IPHONE 17', '16 Pro Max', '—— 16 PRO ——', '15pm'])
})

test('contexto: un renglón con modelo también lo fija para los que siguen', () => {
  eqRows('iPhone 15 128 negro 780\n256 azul 880\n512 1080\niPhone 16 128 800\n256 900', [
    ['iphone-15-128', '128GB', ['Negro'], 'new', 780, null],
    ['iphone-15-256', '256GB', ['Azul'], 'new', 880, null],
    ['iphone-15-512', '512GB', [], 'new', 1080, null],
    ['iphone-16-128', '128GB', [], 'new', 800, null],
    ['iphone-16-256', '256GB', [], 'new', 900, null],
  ])
})

test('contexto: un título desconocido corta la herencia', () => {
  const text = ['📱 IPHONE 16 PRO MAX', '256GB Natural 1390', 'Transferencia +3%', '512GB Natural 1590', '', 'OTROS PRODUCTOS', '128 negro 500', 'Parlante JBL negro $50'].join('\n')
  const r = parsePriceList(text)
  eqRows(r, [
    ['iphone-16-pro-max-256', '256GB', ['Natural'], 'new', 1390, null],
    ['iphone-16-pro-max-512', '512GB', ['Natural'], 'new', 1590, null],
    ['parlante-jbl', null, ['Negro'], 'new', 50, null],
  ])
  eq(r.items[2].category, 'other')
  ok(r.ignored.includes('128 negro 500'), 'un renglón huérfano no se inventa el modelo')
})

test('contexto: un producto con nombre propio no hereda el modelo de arriba', () => {
  const r = parsePriceList('📱 IPHONE 13\n128 negro 520\nParlante JBL Flip 6 negro 120')
  eq(r.items.map((i) => i.category), ['iphone', 'other'])
  eq([r.items[1].model, r.items[1].price_usd], ['Parlante JBL Flip 6', 120])
})

test('contexto: sublíneas debajo de un título («Pro Max 256 → 1200»)', () => {
  eqRows('IPHONE 16\n128 → 800\nPlus 128 → 900\nPro 128 → 1000\nPro Max 256 → 1200', [
    ['iphone-16-128', '128GB', [], 'new', 800, null],
    ['iphone-16-plus-128', '128GB', [], 'new', 900, null],
    ['iphone-16-pro-128', '128GB', [], 'new', 1000, null],
    ['iphone-16-pro-max-256', '256GB', [], 'new', 1200, null],
  ])
})

test('contexto: en una lista de iPhone, «13 128 580» es un iPhone 13', () => {
  eqRows('USADOS\niPhone 11 64 bat 85% 200\n12 128 bat 88% 300\n13 pro 128 bat 90% 450\n14 256gb 🔋91% 520', [
    ['iphone-11-64', '64GB', [], 'used', 200, null],
    ['iphone-12-128', '128GB', [], 'used', 300, null],
    ['iphone-13-pro-128', '128GB', [], 'used', 450, null],
    ['iphone-14-256', '256GB', [], 'used', 520, null],
  ])
})

// ── Estado y batería ────────────────────────────────────────────────────────

test('estado: los títulos de sección lo fijan y la línea puede pisarlo', () => {
  const text = [
    'USADOS', 'iPhone 13 128 negro 520', 'iPhone 13 256 sellado 650',
    'SELLADOS', 'iPhone 16 128 800', 'iPhone 15 128 usado 600',
    'OPEN BOX', 'iPhone 15 Pro 256 950',
    'CPO / REACONDICIONADOS', 'iPhone 14 128 480', 'iPhone 14 256 nuevo 620',
  ].join('\n')
  const r = parsePriceList(text)
  eq(r.items.map((i) => i.condition), ['used', 'new', 'new', 'used', 'openbox', 'cpo', 'new'])
  eq(r.ignored, ['USADOS', 'SELLADOS', 'OPEN BOX', 'CPO / REACONDICIONADOS'])
})

test('estado: palabras en la línea', () => {
  const cases: [string, Condition][] = [
    ['iPhone 12 64 caja abierta 280', 'openbox'],
    ['iPhone 12 64 open box 280', 'openbox'],
    ['iPhone 12 128 seminuevo 300', 'used'],
    ['iPhone 12 128 used 300', 'used'],
    ['iPhone 11 64 como nuevo 200', 'used'],
    ['iPhone 12 Pro 128 reacondicionado 350', 'cpo'],
    ['iPhone 12 Pro 128 CPO 350', 'cpo'],
    ['iPhone 12 Pro 128 refurbished 350', 'cpo'],
    ['iPhone 16 128 sealed 800', 'new'],
    ['iPhone 16 128 new 800', 'new'],
    ['iPhone 16 128 800', 'new'],
  ]
  for (const [line, expected] of cases) eq(one(line).condition, expected, `«${line}»`)
  eq(one('iPhone 16 128 800', { defaultCondition: 'used' }).condition, 'used', 'defaultCondition')
})

test('batería: implica usado salvo que la línea diga sellado o nuevo', () => {
  const cases: [string, Condition, number | null][] = [
    ['iPhone 13 128 negro bat 88% 520', 'used', 88],
    ['iPhone 12 64 🔋100% 300', 'used', 100],
    ['iPhone 11 64 blanco 85% 200', 'used', 85],
    ['iPhone 13 128 batería 91 520', 'used', 91],
    ['iPhone 13 128 🔋89 520', 'used', 89],
    ['iPhone 13 128 sellado 🔋100% 450', 'new', 100],
    ['iPhone 13 256 nuevo 100% 500', 'new', 100],
    ['iPhone 13 128 520', 'new', null],
  ]
  for (const [line, condition, battery] of cases) {
    const item = one(line)
    eq([item.condition, item.battery, item.variant_key.startsWith('iphone-1')], [condition, battery, true], `«${line}»`)
  }
  // Un recargo no es una batería.
  eq(one('iPhone 13 128 520 transferencia +10%').battery, null)
})

// ── Familias ────────────────────────────────────────────────────────────────

test('iPad: generación, mini, Air y Pro (el chip puede ir antes o después del tamaño)', () => {
  const cases: [string, string, string, string | null][] = [
    ['iPad 10ma gen 64 wifi 350', 'ipad-10-64', 'iPad 10', 'Wi-Fi'],
    ['iPad 10 64GB wifi 350', 'ipad-10-64', 'iPad 10', 'Wi-Fi'],
    ['iPad A16 128 400', 'ipad-11-a16-128', 'iPad 11" A16', null],
    ['iPad 11 A16 128GB 400', 'ipad-11-a16-128', 'iPad 11" A16', null],
    ['iPad 11" A16 128GB 400', 'ipad-11-a16-128', 'iPad 11" A16', null],
    ['iPad 11 128 400', 'ipad-11-a16-128', 'iPad 11" A16', null],
    ['iPad mini 7 128 520', 'ipad-mini-7-128', 'iPad mini 7', null],
    ['iPad mini A17 Pro 128 520', 'ipad-mini-7-128', 'iPad mini 7', null],
    ['iPad Air 11 M2 128 wifi 650', 'ipad-air-11-m2-128', 'iPad Air 11" M2', 'Wi-Fi'],
    ['iPad Air 11" M2 128GB 650', 'ipad-air-11-m2-128', 'iPad Air 11" M2', null],
    ['iPad Air M2 11" 128GB 650', 'ipad-air-11-m2-128', 'iPad Air 11" M2', null],
    ['iPad Air 13" M3 256 cellular 980', 'ipad-air-13-m3-256', 'iPad Air 13" M3', 'Cellular'],
    ['iPad Pro 11 M4 256 5G 1100', 'ipad-pro-11-m4-256', 'iPad Pro 11" M4', 'Cellular'],
    ['iPad Pro 12.9 M2 256 wifi 900', 'ipad-pro-12-9-m2-256', 'iPad Pro 12.9" M2', 'Wi-Fi'],
    ['iPad Pro 13 M5 512 1500', 'ipad-pro-13-m5-512', 'iPad Pro 13" M5', null],
    ['iPad Air 256GB M2 700', 'ipad-air-m2-256', 'iPad Air M2', null],
  ]
  for (const [line, key, model, notes] of cases) {
    const item = one(line)
    eq([item.category, item.variant_key, item.model, item.notes], ['ipad', key, model, notes], `«${line}»`)
  }
})

test('Mac: pantalla y chip en cualquier orden, RAM/SSD en todas sus formas', () => {
  const cases: [string, string, string | null][] = [
    ['MacBook Air 13 M3 8/256 1050', 'macbook-air-13-m3-8-256', '8GB/256GB'],
    ['MacBook Air 13" M3 8/256 1050', 'macbook-air-13-m3-8-256', '8GB/256GB'],
    ['MacBook Air M3 13" 8/256 1050', 'macbook-air-13-m3-8-256', '8GB/256GB'],
    ['MacBook Air M3 13 8/256 1050', 'macbook-air-13-m3-8-256', '8GB/256GB'],
    ['MacBook Air 13 M3 8gb 256gb 1050', 'macbook-air-13-m3-8-256', '8GB/256GB'],
    ['MacBook Air 13 M3 8GB RAM 256GB SSD USD 1.050', 'macbook-air-13-m3-8-256', '8GB/256GB'],
    ['MacBook Air 13" M4 16GB/256GB Medianoche 1050', 'macbook-air-13-m4-16-256', '16GB/256GB'],
    ['MacBook Pro 14 M3 Pro 18gb 512gb 2100', 'macbook-pro-14-m3-pro-18-512', '18GB/512GB'],
    ['MacBook Pro 14" M3 Pro 18/512 2100', 'macbook-pro-14-m3-pro-18-512', '18GB/512GB'],
    ['MBA 15 M4 16/512 1400', 'macbook-air-15-m4-16-512', '16GB/512GB'],
    ['MacBook Pro 16" M4 Max 36/1TB 3900', 'macbook-pro-16-m4-max-36-1tb', '36GB/1TB'],
    ['MacBook Air M2 16/256 900', 'macbook-air-m2-16-256', '16GB/256GB'],
    ['MacBook Air 13 M3 256GB 950', 'macbook-air-13-m3-256', '256GB'],
    ['iMac 24 M4 16/256 1500', 'imac-24-m4-16-256', '16GB/256GB'],
    ['Mac mini M4 16/256 650', 'mac-mini-m4-16-256', '16GB/256GB'],
  ]
  for (const [line, key, storage] of cases) {
    const item = one(line)
    eq([item.category, item.variant_key, item.storage], ['mac', key, storage], `«${line}»`)
  }
  const air = one('MacBook Air M1 8/256 gris espacial 650')
  eq([air.model, air.colors, air.price_usd, air.variant_label], ['MacBook Air M1', ['Gris espacial'], 650, 'MacBook Air M1 8GB/256GB'])
})

test('Apple Watch: serie, SE, Ultra y tamaño (también sin la palabra «watch»)', () => {
  const cases: [string, string, string | null][] = [
    ['Apple Watch Series 10 46mm GPS 420', 'apple-watch-series-10-46mm', 'GPS'],
    ['Apple Watch S10 46mm negro 420', 'apple-watch-series-10-46mm', null],
    ['Apple Watch 10 46mm 420', 'apple-watch-series-10-46mm', null],
    ['Watch Series 10 46 mm GPS+Cellular 520', 'apple-watch-series-10-46mm', 'GPS+Cellular'],
    ['Apple Watch Series 10 negro 46mm 420', 'apple-watch-series-10-46mm', null],
    ['Series 10 42mm rosa 400', 'apple-watch-series-10-42mm', null],
    ['AW S9 45mm 330', 'apple-watch-series-9-45mm', null],
    ['Apple Watch SE 2 40mm 250', 'apple-watch-se-2-40mm', null],
    ['Apple Watch SE 40mm medianoche 250', 'apple-watch-se-40mm', null],
    ['Apple Watch Ultra 2 49mm GPS+Cellular 800', 'apple-watch-ultra-2-49mm', 'GPS+Cellular'],
    ['Apple Watch Ultra 49mm 650', 'apple-watch-ultra-49mm', null],
  ]
  for (const [line, key, notes] of cases) {
    const item = one(line)
    eq([item.category, item.variant_key, item.storage, item.notes], ['watch', key, null, notes], `«${line}»`)
  }
  eq(one('Apple Watch Series 10 46mm GPS 420').model, 'Apple Watch Series 10 46mm')
  eq(one('Apple Watch SE 40mm medianoche 250').colors, ['Medianoche'])
})

test('AirPods: generación, Pro, Max y cancelación de ruido', () => {
  const cases: [string, string, number, string | null][] = [
    ['AirPods 4 180', 'airpods-4', 180, null],
    ['AirPods 4 ANC 180', 'airpods-4-anc', 180, null],
    ['AirPods 4 con cancelación de ruido 180', 'airpods-4-anc', 180, null],
    ['AirPods Pro 2 USB-C 220', 'airpods-pro-2', 220, 'USB-C'],
    ['AirPods Pro 2da gen 220', 'airpods-pro-2', 220, null],
    ['AirPods Pro 3 260', 'airpods-pro-3', 260, null],
    ['AirPods Max USB-C 520', 'airpods-max', 520, 'USB-C'],
    ['AirPods 2 95', 'airpods-2', 95, null],
    ['Airpods 3ra generación 150', 'airpods-3', 150, null],
    ['AirPods 150', 'airpods', 150, null],
  ]
  for (const [line, key, price, notes] of cases) {
    const item = one(line)
    eq([item.category, item.variant_key, item.price_usd, item.notes], ['airpods', key, price, notes], `«${line}»`)
  }
})

test('accesorios: el nombre es la línea sin precio ni color', () => {
  const cases: [string, string, string, number][] = [
    ['Cargador 20W original 15', 'cargador-20w-original', 'Cargador 20W original', 15],
    ['Cargador 20W USB-C U$S 15', 'cargador-20w-usb-c', 'Cargador 20W USB-C', 15],
    ['Cable USB-C a Lightning 1m 12', 'cable-usb-c-a-lightning-1m', 'Cable USB-C a Lightning 1m', 12],
    ['Cable USB-C 8', 'cable-usb-c', 'Cable USB-C', 8],
    ['AirTag x1 30', 'airtag-x1', 'AirTag x1', 30],
    ['AirTag pack x4 95', 'airtag-pack-x4', 'AirTag pack x4', 95],
    ['Apple Pencil Pro 120', 'apple-pencil-pro', 'Apple Pencil Pro', 120],
    ['Apple Pencil 2 110', 'apple-pencil-2', 'Apple Pencil 2', 110],
    ['Apple Pencil USB-C 85', 'apple-pencil-usb-c', 'Apple Pencil USB-C', 85],
    ['MagSafe Charger 1m 40', 'magsafe-charger-1m', 'MagSafe Charger 1m', 40],
    ['Vidrio templado iPhone 16 $5', 'vidrio-templado-iphone-16', 'Vidrio templado iPhone 16', 5],
  ]
  for (const [line, key, model, price] of cases) {
    const item = one(line)
    eq([item.category, item.variant_key, item.model, item.storage, item.price_usd], ['accessory', key, model, null, price], `«${line}»`)
  }
})

test('accesorios: «Funda iPhone 15» es una funda, no un iPhone a 10 dólares', () => {
  const funda = one('Funda silicona iPhone 15 Pro Max negra 10')
  eq([funda.category, funda.variant_key, funda.price_usd, funda.storage], ['accessory', 'funda-silicona-iphone-15-pro-max', 10, null])
  const teclado = one('Magic Keyboard iPad Pro 11 M4 290')
  eq([teclado.category, teclado.variant_key, teclado.price_usd], ['accessory', 'magic-keyboard-ipad-pro-11-m4', 290])
  eq(one('Funda AirPods Pro 2 $8').category, 'accessory')
  // Sin precio no hay oferta: el 15 del modelo no es un precio.
  eq(parsePriceList('Funda iPhone 15').items.length, 0)
  eq(parsePriceList('Fundas silicona iPhone 16 Pro').items.length, 0)
  // Y al revés: un equipo que menciona un accesorio sigue siendo el equipo.
  eq(one('iPhone 15 128 con funda de regalo 780').variant_key, 'iphone-15-128')
  eq(one('AirPods Pro 2 MagSafe USB-C 220').variant_key, 'airpods-pro-2')
})

test('consolas: PS5, Switch y Xbox', () => {
  const cases: [string, string, string, string | null][] = [
    ['PS5 Slim Digital 1TB 480', 'ps5-slim-digital-1tb', 'PS5 Slim Digital', '1TB'],
    ['PS5 Slim Digital $540', 'ps5-slim-digital', 'PS5 Slim Digital', null],
    ['PS5 Pro 2TB 780', 'ps5-pro-2tb', 'PS5 Pro', '2TB'],
    ['PS5 Slim Disc 520', 'ps5-slim-con-lectora', 'PS5 Slim con lectora', null],
    ['Play 5 slim con lectora 520', 'ps5-slim-con-lectora', 'PS5 Slim con lectora', null],
    ['PlayStation 5 Slim Digital 500', 'ps5-slim-digital', 'PS5 Slim Digital', null],
    ['Nintendo Switch 2 450', 'nintendo-switch-2', 'Nintendo Switch 2', null],
    ['Nintendo Switch OLED 310', 'nintendo-switch-oled', 'Nintendo Switch OLED', null],
    ['Switch OLED 310', 'nintendo-switch-oled', 'Nintendo Switch OLED', null],
    ['Nintendo Switch Lite 190', 'nintendo-switch-lite', 'Nintendo Switch Lite', null],
    ['Xbox Series S 512GB 330', 'xbox-series-s-512', 'Xbox Series S', '512GB'],
    ['Xbox Series X 1TB 560', 'xbox-series-x-1tb', 'Xbox Series X', '1TB'],
  ]
  for (const [line, key, model, storage] of cases) {
    const item = one(line)
    eq([item.category, item.variant_key, item.model, item.storage], ['console', key, model, storage], `«${line}»`)
  }
})

test('Android: la misma variante aunque cambie cómo se escribe la marca', () => {
  sameKey(['Samsung Galaxy S24 Ultra 256GB negro 900', 'Samsung S24 Ultra 256 900', 'S24 Ultra 256 900', 'S24 Ultra 12/256 900', 'Galaxy S24 Ultra 256gb 900'], 'samsung-s24-ultra-256')
  sameKey(['Galaxy A55 5G 8/256 330', 'Samsung A55 256gb 330', 'A55 256 330'], 'samsung-a55-256')
  sameKey(['Z Flip 6 256 700', 'Galaxy Z Flip 6 256GB 700', 'Samsung Z Flip6 256 700'], 'samsung-z-flip-6-256')
  sameKey(['Redmi Note 13 Pro 8/256 250', 'Xiaomi Redmi Note 13 Pro 256GB 250'], 'redmi-note-13-pro-256')
  sameKey(['Poco X6 Pro 12/512 320', 'Xiaomi Poco X6 Pro 512GB 320'], 'poco-x6-pro-512')
  sameKey(['Moto G84 256 210', 'Motorola Moto G84 256GB 210'], 'moto-g84-256')
  sameKey(['Motorola Edge 50 256 380'], 'motorola-edge-50-256')
  const s24 = one('S24 Ultra 12/256 negro 900')
  eq([s24.category, s24.model, s24.storage, s24.colors, s24.price_usd, s24.notes], ['android', 'Samsung S24 Ultra', '256GB', ['Negro'], 900, '12GB RAM'])
  // Un título de Android sin precio no es una oferta de 13 dólares.
  eq(parsePriceList('Redmi Note 13 Pro').items.length, 0)
})

test('otros: con precio pero sin familia conocida quedan con confianza baja', () => {
  const dron = one('Dron DJI Mini 4 Pro 850')
  eq([dron.category, dron.model, dron.variant_key, dron.price_usd], ['other', 'Dron DJI Mini 4 Pro', 'dron-dji-mini-4-pro', 850])
  ok(dron.confidence <= 0.5, `confianza ${dron.confidence}`)
  const parlante = one('Parlante JBL Flip 6 USD 120')
  eq([parlante.category, parlante.variant_key, parlante.price_usd], ['other', 'parlante-jbl-flip-6', 120])
  ok(one('iPhone 15 128GB USD 780').confidence >= 0.9, 'un iPhone con moneda explícita es confiable')
})

// ── Notas ───────────────────────────────────────────────────────────────────

test('notas: lo que vale la pena conservar', () => {
  const cases: [string, string | null][] = [
    ['iPhone 15 Pro 256 eSIM 1000', 'eSIM'],
    ['iPhone 15 Pro 256 LL/A 1000', 'LL/A'],
    ['iPhone 15 Pro 256 LL/A eSIM 1000', 'eSIM · LL/A'],
    ['iPhone 14 128 ZP/A 480', 'ZP/A'],
    ['iPhone 13 128 sin Face ID 300', 'sin Face ID'],
    ['iPhone 12 64 caja abierta 280', 'caja abierta'],
    ['iPhone 15 128 780', null],
  ]
  for (const [line, notes] of cases) eq(one(line).notes, notes, `«${line}»`)
  eq(one('iPhone 15 Pro 256 LL/A 1000').variant_key, 'iphone-15-pro-256')
})

// ── Ruido y formato de WhatsApp ─────────────────────────────────────────────

test('ruido: saludos, formas de pago, direcciones y teléfonos no dan ofertas', () => {
  const lines = [
    'Hola! Buen día 👋',
    'Buenas tardes, les paso la lista',
    'LISTA ACTUALIZADA 12/12',
    'Precios en USD billete',
    'Transferencia +3%',
    'Av. Corrientes 1234, CABA',
    'Tel: 11 5555-1234',
    '+54 9 11 5555-1234',
    '📞 351 555-1234',
    'WhatsApp 1155551234',
    '🔥🔥🔥',
    '———————',
    '==========',
    'CONSULTAR',
    'Envíos a todo el país $5000',
    'Horario: lunes a viernes de 10 a 18 hs',
    'Garantía 30 días',
    'Dólar blue hoy 1250',
    'Seña 50 usd',
    'Mínimo de compra 3 unidades',
    'Gracias por su compra!',
    '@tecnoimport - www.tecnoimport.com',
  ]
  const r = parsePriceList(lines.join('\n'))
  eq(r.items.map((i) => i.raw_line), [], 'ofertas')
  eq(r.stats, { lines: 21, priced: 0, currency: 'none' })
  eq(r.ignored.length, 21, 'ignoradas')
})

test('WhatsApp: negrita, cursiva, monoespaciado, viñetas, emojis y caracteres invisibles', () => {
  const zw = String.fromCharCode(0x200b)
  const vs = String.fromCharCode(0xfe0f)
  const lines = [
    '*iPhone 15* _128GB_ ```negro``` 780',
    '• iPhone 15 256GB 880',
    '- iPhone 15 512GB 1080',
    `▪${vs} iPhone 16 128GB 800`,
    '✅ iPhone 16 256GB 900',
    '🔹 iPhone 16 512GB 1100',
    '1) iPhone 16 Pro 128GB 1000',
    '2. iPhone 16 Pro 256GB 1100',
    `iPh${zw}one 16 Pro 512GB 1300`,
    `1${vs}${String.fromCharCode(0x20e3)} iPhone 16 Pro Max 256GB 🔥1200🔥`,
  ]
  const r = parsePriceList(lines.join('\n'))
  eq(
    r.items.map((i) => [i.variant_key, i.price_usd]),
    [
      ['iphone-15-128', 780], ['iphone-15-256', 880], ['iphone-15-512', 1080], ['iphone-16-128', 800], ['iphone-16-256', 900],
      ['iphone-16-512', 1100], ['iphone-16-pro-128', 1000], ['iphone-16-pro-256', 1100], ['iphone-16-pro-512', 1300], ['iphone-16-pro-max-256', 1200],
    ],
  )
  eq(r.items[0].colors, ['Negro'])
  eq(r.items[4].raw_line, '✅ iPhone 16 256GB 900', 'raw_line conserva los emojis')
  eq(parsePriceList('   \t  🔹 iPhone 16 512GB 1100   ').items[0].raw_line, '🔹 iPhone 16 512GB 1100', 'raw_line recortada')
})

// ── Planillas ───────────────────────────────────────────────────────────────

test('planilla: el encabezado se ignora y las filas sin modelo heredan el de arriba', () => {
  const csv = ['Modelo,Capacidad,Color,Precio USD,Stock', 'iPhone 15,128GB,Negro,780,5', ',256GB,Azul,880,2', ',,Rosa,890,1', 'iPhone 16,128GB,"Blanco, Negro",800,12', ',256GB,Ultramar,"1.000,00",3'].join('\n')
  const r = parsePriceList(csvToText(csv))
  eqRows(r, [
    ['iphone-15-128', '128GB', ['Negro'], 'new', 780, null],
    ['iphone-15-256', '256GB', ['Azul'], 'new', 880, null],
    ['iphone-15-256', '256GB', ['Rosa'], 'new', 890, null],
    ['iphone-16-128', '128GB', ['Blanco', 'Negro'], 'new', 800, null],
    ['iphone-16-256', '256GB', ['Ultramar'], 'new', 1000, null],
  ])
  eq(r.ignored, ['Modelo | Capacidad | Color | Precio USD | Stock'])
})

// ── Listas completas ────────────────────────────────────────────────────────

test('lista completa: ecosistema Apple mezclado con consolas y Android', () => {
  const text = [
    '🍏 *MUNDO APPLE* — lista del día 12/12',
    'Precios en dólares billete. Transferencia +3%',
    '',
    '💻 MACBOOK',
    'MacBook Air 13" M3 8/256 Medianoche — USD 1.050',
    'MacBook Air M3 13" 16/512 Plata — USD 1.290',
    'MacBook Pro 14" M4 Pro 24/512 Negro espacial — USD 2.150',
    '',
    '📱 IPAD',
    'iPad A16 128 wifi azul — USD 390',
    'iPad Air 11" M3 128GB wifi gris espacial — USD 620',
    'iPad Pro 13" M4 256GB wifi + cellular — USD 1.450',
    '',
    '⌚ APPLE WATCH',
    'Series 10 42mm GPS rosa — USD 390',
    'Series 10 46mm GPS negro — USD 420',
    'SE 2 40mm medianoche — USD 250',
    'Ultra 2 49mm natural — USD 780',
    '',
    '🎧 AIRPODS',
    'AirPods 4 — USD 140',
    'AirPods 4 ANC — USD 185',
    'AirPods Pro 2 USB-C — USD 215',
    '',
    '🎮 CONSOLAS',
    'PS5 Slim Digital 1TB — USD 480',
    'PS5 Pro 2TB — USD 780',
    'Nintendo Switch 2 — USD 450',
    '',
    '📲 ANDROID',
    'Samsung S24 Ultra 12/256 negro — USD 900',
    'Moto G84 256 — USD 210',
    '',
    '🔌 ACCESORIOS',
    'Cargador 20W original — USD 15',
    'Funda silicona iPhone 16 Pro Max negra — USD 10',
    'AirTag pack x4 — USD 95',
    '',
    '📍 Av. Cabildo 2040 local 15 — WhatsApp 11 5555-1234',
  ].join('\n')
  const r = parsePriceList(text)
  eqRows(r, [
    ['macbook-air-13-m3-8-256', '8GB/256GB', ['Medianoche'], 'new', 1050, null],
    ['macbook-air-13-m3-16-512', '16GB/512GB', ['Plata'], 'new', 1290, null],
    ['macbook-pro-14-m4-pro-24-512', '24GB/512GB', ['Negro espacial'], 'new', 2150, null],
    ['ipad-11-a16-128', '128GB', ['Azul'], 'new', 390, null],
    ['ipad-air-11-m3-128', '128GB', ['Gris espacial'], 'new', 620, null],
    ['ipad-pro-13-m4-256', '256GB', [], 'new', 1450, null],
    ['apple-watch-series-10-42mm', null, ['Rosa'], 'new', 390, null],
    ['apple-watch-series-10-46mm', null, ['Negro'], 'new', 420, null],
    ['apple-watch-se-2-40mm', null, ['Medianoche'], 'new', 250, null],
    ['apple-watch-ultra-2-49mm', null, ['Natural'], 'new', 780, null],
    ['airpods-4', null, [], 'new', 140, null],
    ['airpods-4-anc', null, [], 'new', 185, null],
    ['airpods-pro-2', null, [], 'new', 215, null],
    ['ps5-slim-digital-1tb', '1TB', [], 'new', 480, null],
    ['ps5-pro-2tb', '2TB', [], 'new', 780, null],
    ['nintendo-switch-2', null, [], 'new', 450, null],
    ['samsung-s24-ultra-256', '256GB', ['Negro'], 'new', 900, null],
    ['moto-g84-256', '256GB', [], 'new', 210, null],
    ['cargador-20w-original', null, [], 'new', 15, null],
    ['funda-silicona-iphone-16-pro-max', null, ['Negro'], 'new', 10, null],
    ['airtag-pack-x4', null, [], 'new', 95, null],
  ])
  eq(r.items.map((i) => i.category), ['mac', 'mac', 'mac', 'ipad', 'ipad', 'ipad', 'watch', 'watch', 'watch', 'watch', 'airpods', 'airpods', 'airpods', 'console', 'console', 'console', 'android', 'android', 'accessory', 'accessory', 'accessory'])
  eq(r.stats, { lines: 31, priced: 21, currency: 'USD' })
  eq(r.ignored.length, 10, 'ignoradas')
})

test('lista completa: usados sin la palabra iPhone en cada renglón, en pesos y dólares', () => {
  const text = [
    '♻️ USADOS PREMIUM ♻️',
    '_todos con caja y cable_',
    '',
    '11 64gb negro bat 82% — 190',
    '12 128gb azul bat 85% — 290 (2 unidades)',
    '13 128gb medianoche 🔋88% — 380',
    '13 pro 256gb sierra 🔋86% — 500',
    '14 pro max 256gb deep purple 🔋90% sin Face ID — 620',
    '15 pro 256gb natural 100% sellado — 950',
    'XR 64gb rojo bat 79% — $ 180.000',
    '',
    'Se toman usados en parte de pago, consultar',
  ].join('\n')
  const r = parsePriceList(text)
  eqRows(r, [
    ['iphone-11-64', '64GB', ['Negro'], 'used', 190, null],
    ['iphone-12-128', '128GB', ['Azul'], 'used', 290, null],
    ['iphone-13-128', '128GB', ['Medianoche'], 'used', 380, null],
    ['iphone-13-pro-256', '256GB', ['Azul'], 'used', 500, null],
    ['iphone-14-pro-max-256', '256GB', ['Violeta'], 'used', 620, null],
    ['iphone-15-pro-256', '256GB', ['Natural'], 'new', 950, null],
    ['iphone-xr-64', '64GB', ['Rojo'], 'used', null, 180000],
  ])
  eq(r.items.map((i) => i.battery), [82, 85, 88, 86, 90, 100, 79])
  eq(r.items[4].notes, 'sin Face ID')
  eq(r.stats, { lines: 10, priced: 7, currency: 'mixed' })
})

// ── Casos finos que ya rompieron alguna vez ─────────────────────────────────

test('varias capacidades: tres en fila con sus tres precios', () => {
  eqRows('iPhone 15 128/256/512 → 700/800/950', [
    ['iphone-15-128', '128GB', [], 'new', 700, null],
    ['iphone-15-256', '256GB', [], 'new', 800, null],
    ['iphone-15-512', '512GB', [], 'new', 950, null],
  ])
  eqRows('iPhone 16 Pro\n256gb/512gb/1tb $1100/$1300/$1500', [
    ['iphone-16-pro-256', '256GB', [], 'new', 1100, null],
    ['iphone-16-pro-512', '512GB', [], 'new', 1300, null],
    ['iphone-16-pro-1tb', '1TB', [], 'new', 1500, null],
  ])
  // Si las cuentas no dan, no se inventa el reparto: queda la primera capacidad, con menos confianza.
  const doubtful = one('iPhone 15 128/256 780')
  eq(row(doubtful), ['iphone-15-128', '128GB', [], 'new', 780, null])
  ok(doubtful.confidence < one('iPhone 15 128 780').confidence, 'dos capacidades y un solo precio bajan la confianza')
})

test('la moneda antes o después del número: «Pencil 2 USD 110» son 110', () => {
  const pencil = one('Apple Pencil 2 USD 110')
  eq([pencil.model, pencil.price_usd], ['Apple Pencil 2', 110])
  eq(one('Parlante JBL Flip 6 U$S 120').price_usd, 120)
  eq(one('iPhone 15 128GB 780 USD').price_usd, 780)
  eq(one('iPhone 15 128GB 780 usd / 890000 pesos').price_ars, 890000)
})

test('«iPad (A16)», la norma IP68 y otros parecidos engañosos', () => {
  eq(one('iPad (A16) 128GB wifi 390').variant_key, 'ipad-11-a16-128')
  const reloj = one('Smartwatch IP68 negro $30')
  eq([reloj.category, reloj.model, reloj.colors], ['other', 'Smartwatch IP68', ['Negro']])
  // «8 pm» es una hora, no un iPhone 8 Pro Max.
  eq(parsePriceList('8 pm retiro por local').items.length, 0)
  eq(one('AirPods 150').model, 'AirPods', 'el 1 de 150 no es la generación')
  eq(one('iPhone SE 64 150').model, 'iPhone SE', 'el 6 de 64 no es la generación')
  eq(one('Apple Watch SE 44mm 240').model, 'Apple Watch SE 44mm', 'el 4 de 44mm no es la generación')
  eq(one('iPad Air 256GB M2 700').storage, '256GB', 'el 25 de 256 no son pulgadas')
})

test('el nombre de un producto libre no repite la capacidad ni el precio', () => {
  const notebook = one('Notebook Lenovo IdeaPad 16/512 gris 600')
  eq([notebook.category, notebook.model, notebook.storage, notebook.variant_key, notebook.colors], ['other', 'Notebook Lenovo IdeaPad', '16GB/512GB', 'notebook-lenovo-ideapad-16-512', ['Gris']])
  const tablet = one('Tablet Lenovo M11 128GB gris USD 180')
  eq([tablet.category, tablet.model, tablet.storage, tablet.variant_key, tablet.variant_label], ['other', 'Tablet Lenovo M11', '128GB', 'tablet-lenovo-m11-128', 'Tablet Lenovo M11 128GB'])
  // Una sublínea suelta («Pro 128») no tiene nombre con qué alinearse.
  eq(parsePriceList('Pro 128 → 1000').items.length, 0)
})

test('contexto: «Sellados» y «Usados» como subtítulos debajo de un mismo modelo', () => {
  const text = ['*IPHONE 15 PRO MAX*', '_Sellados_', '256gb natural 1150', '512gb natural 1350', '_Usados_', '256gb natural bat 90% 950', 'sellado 1tb azul 1500'].join('\n')
  eqRows(text, [
    ['iphone-15-pro-max-256', '256GB', ['Natural'], 'new', 1150, null],
    ['iphone-15-pro-max-512', '512GB', ['Natural'], 'new', 1350, null],
    ['iphone-15-pro-max-256', '256GB', ['Natural'], 'used', 950, null],
    ['iphone-15-pro-max-1tb', '1TB', ['Azul'], 'new', 1500, null],
  ])
})

test('contexto: una aclaración no corta la herencia; un producto desconocido con número sí', () => {
  const text = ['📱 IPHONE 16 PRO', 'entrega inmediata', '(incluye cable original)', 'COLORES A ELECCIÓN', '128GB natural 990', '', '*XIAOMI PAD 6*', '128GB gris 250', '256GB gris 300'].join('\n')
  const r = parsePriceList(text)
  eqRows(r, [['iphone-16-pro-128', '128GB', ['Natural'], 'new', 990, null]])
  ok(r.ignored.includes('128GB gris 250') && r.ignored.includes('256GB gris 300'), 'los renglones de un producto desconocido no se le cargan al iPhone de arriba')
})

test('contexto: la capacidad del título (o de la fila de arriba) también se hereda', () => {
  const r = parsePriceList('iPhone 15 128GB\nNegro 780\nAzul 790\n256GB\nNegro 880')
  eqRows(r, [
    ['iphone-15-128', '128GB', ['Negro'], 'new', 780, null],
    ['iphone-15-128', '128GB', ['Azul'], 'new', 790, null],
    ['iphone-15-256', '256GB', ['Negro'], 'new', 880, null],
  ])
  ok(r.items[0].confidence < one('iPhone 15 128GB negro 780').confidence, 'heredar la capacidad baja la confianza')
})

test('un equipo a 8 dólares es un accesorio mal ubicado: no se ofrece', () => {
  const lines = ['FUNDAS SILICONA', 'iPhone 15 Pro Max $8', 'iPhone 16 → 8', 'Negra $10', 'iPhone 15 128GB USD 12']
  const r = parsePriceList(lines.join('\n'))
  eq(r.items.length, 0, 'ofertas')
  eq(r.ignored, lines, 'ignoradas')
  // En pesos el número chico no existe: 25.000 pesos sí es un precio escrito a propósito.
  eq(one('iPhone 15 128GB ARS 25.000').price_ars, 25000)
})

test('planilla con columna de stock al final: el precio no es el stock', () => {
  const csv = ['Modelo,Capacidad,Color,Precio,Stock', 'iPhone 15,128GB,Negro,780,45', ',256GB,Azul,880,12', 'AirPods 4,,,140,60'].join('\n')
  eqRows(parsePriceList(csvToText(csv)), [
    ['iphone-15-128', '128GB', ['Negro'], 'new', 780, null],
    ['iphone-15-256', '256GB', ['Azul'], 'new', 880, null],
    ['airpods-4', null, [], 'new', 140, null],
  ])
})

test('una fila de capacidades no es un precio; «64 256» sale, pero con duda', () => {
  eq(parsePriceList('iPhone 15 128 256 512').items.length, 0)
  const doubtful = one('iPhone 11 64 256')
  ok(doubtful.confidence < one('iPhone 11 64 250').confidence, 'un precio que parece capacidad baja la confianza')
  // Dos equipos en un renglón con la batería en el medio: no se reparte bien, así que queda marcado.
  ok(one('iPhone 13 128 (88%) 400 / 256 (90%) 480').confidence <= 0.6, 'renglón ambiguo con confianza baja')
})

test('Mac sin unidades, rangos, letras de fantasía y modelos viejos', () => {
  const air = one('MacBook Air M2 16 512 900')
  eq([air.model, air.storage, air.variant_key], ['MacBook Air M2', '16GB/512GB', 'macbook-air-m2-16-512'])
  eq(one('MacBook Pro 16 M3 Pro 18/512 2100').model, 'MacBook Pro 16" M3 Pro', 'acá el 16 sí es la pantalla')
  // Un rango de precios no es un teléfono: queda el último valor.
  eq(one('iPhone 15 128GB 1150-1250').price_usd, 1250)
  // Negritas «de fantasía» de Unicode, como las arman algunas difusiones.
  const fancy = (t: string) =>
    [...t].map((ch) => (/[A-Z]/.test(ch) ? String.fromCodePoint(0x1d5d4 + ch.charCodeAt(0) - 65) : /[0-9]/.test(ch) ? String.fromCodePoint(0x1d7ec + ch.charCodeAt(0) - 48) : ch)).join('')
  eq(row(one(fancy('IPHONE 16 PRO 256GB 1100'))), ['iphone-16-pro-256', '256GB', [], 'new', 1100, null])
  eq(one('iPhone 6s Plus 64 90').model, 'iPhone 6s Plus')
  const tab = parsePriceList('Samsung A55 256 330\nTab S9 128 400').items[1]
  eq([tab.category, tab.model, tab.storage, tab.variant_key], ['other', 'Tab S9', '128GB', 'tab-s9-128'])
})

// ── Robustez ────────────────────────────────────────────────────────────────

const CATEGORIES = ['iphone', 'ipad', 'mac', 'watch', 'airpods', 'accessory', 'console', 'android', 'other']
const CONDITIONS = ['new', 'used', 'cpo', 'openbox']

/** El contrato que tiene que cumplir cualquier resultado, venga de donde venga. Devuelve cuántas ofertas trajo. */
function checkContract(r: ParseResult): number {
  eq(r.stats.priced, r.items.length, 'stats.priced')
  ok(r.stats.lines >= r.ignored.length, 'stats.lines cuenta al menos las ignoradas')
  const usd = r.items.some((i) => i.price_usd !== null)
  const ars = r.items.some((i) => i.price_ars !== null)
  eq(r.stats.currency, usd && ars ? 'mixed' : usd ? 'USD' : ars ? 'ARS' : 'none', 'stats.currency')
  for (const i of r.items) {
    const where = `«${i.raw_line}»`
    ok(i.raw_line.length > 0 && i.raw_line === i.raw_line.trim(), `raw_line recortada ${where}`)
    ok(CATEGORIES.includes(i.category) && CONDITIONS.includes(i.condition), `categoría y estado válidos ${where}`)
    ok(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(i.variant_key), `clave en slug: «${i.variant_key}» ${where}`)
    ok(i.variant_label === i.variant_label.trim(), `etiqueta recortada ${where}`)
    ok(i.price_usd !== null || i.price_ars !== null, `tiene precio ${where}`)
    for (const p of [i.price_usd, i.price_ars]) ok(p === null || (Number.isFinite(p) && p > 0), `precio positivo ${where}`)
    ok(i.storage === null || /^(?:\d+GB\/)?\d+(?:GB|TB)$/.test(i.storage), `capacidad «${i.storage}» ${where}`)
    ok(i.confidence > 0 && i.confidence <= 1, `confianza ${i.confidence} ${where}`)
    ok(new Set(i.colors).size === i.colors.length && i.colors.every((c) => normalizeColor(c) === c), `colores canónicos sin repetir ${where}`)
    ok(i.battery === null || (i.battery >= 50 && i.battery <= 100), `batería ${i.battery} ${where}`)
    ok(i.notes === null || i.notes.length > 0, `notas ${where}`)
  }
  return r.items.length
}

test('fuzz: 4000 renglones armados al azar no tiran ni rompen el contrato', () => {
  const vocab = [
    'iPhone', 'iphone', 'ip', 'i15', '16', '15', '13', '8', 'Pro', 'Max', 'pro max', 'pm', 'Plus', 'mini', 'SE', 'XR', '16e', 'Air',
    'iPad', 'M2', 'M4', 'A16', '11"', '12.9', '10ma gen', 'MacBook', 'mba', 'iMac', '8/256', '16/1tb', '16gb', '512gb', '1TB', '1 tb', 'ram', 'ssd',
    'Apple Watch', 'Series 10', 'S9', 'SE 2', 'Ultra', '46mm', '40 mm', 'AirPods', 'ANC', 'PS5', 'Slim', 'Digital', 'Switch', 'OLED', 'Xbox Series X',
    'Samsung', 'Galaxy', 'S24', 'A55', 'Z Flip 6', 'Redmi', 'Note', 'Poco', 'X6', 'Moto', 'G84', 'Funda', 'Cargador', '20W', 'Cable', 'USB-C', 'AirTag', 'x4', 'Pencil',
    '64', '128', '256', '512', '128/256', '128GB', '256 gb', 'gb', 'negro', 'Natural', 'black', 'space black', 'titanio desierto', '(PRODUCT)RED',
    '/', '-', '|', ',', 'y', 'USD', 'U$S', 'us$', 'u$d', '$', 'ars', 'pesos', 'dls', '1.390', '1,390', '1.390,00', '780', '25', '1250000', '$ 1.250.000', '1150', '0', '12',
    '88%', 'bat', 'bat 91', '🔋', '100%', 'usado', 'sellado', 'como nuevo', 'open box', 'cpo', 'sin stock', 'consultar', 'vendido', 'x2', '(3 unidades)', 'stock: 4',
    '12/12', '11 5555-1234', '+54 9 11 5555-1234', '~1200~', '*', '_', '`', '→', '=', '🔥', '✅', '•', '1)', '2.', 'Hola', 'lista', 'Transferencia +3%', 'garantía',
    'LL/A', 'eSIM', 'wifi', 'GPS', 'cellular', '5G', 'sin Face ID', 'caja abierta', '(', ')', '"', "''", '%', '+', ':', '.', '—', '2022', 'ACCESORIOS', 'USADOS',
  ]
  // Generador fijo: el mismo «azar» en cada corrida.
  let seed = 20261212
  const rnd = (n: number): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed % n
  }
  const lines: string[] = []
  for (let n = 0; n < 4000; n++) lines.push(Array.from({ length: 1 + rnd(9) }, () => vocab[rnd(vocab.length)]).join(rnd(6) ? ' ' : ''))
  let offers = 0
  for (const line of lines) offers += checkContract(parsePriceList(line))
  // Y todos juntos, para que también jueguen los títulos y la herencia.
  offers += checkContract(parsePriceList(lines.join('\n')))
  offers += checkContract(parsePriceList(csvToText(lines.map((l) => l.replace(/ /g, ',')).join('\n'))))
  ok(offers > 1000, `el fuzz tiene que producir ofertas para probar algo (salieron ${offers})`)
})

test('nunca tira con entradas raras', () => {
  const weird: unknown[] = ['', '   \n\n\t', '\n', '$$$ ??? ///', '%%%', '0', '.,.,.,', 'a'.repeat(5000), '9'.repeat(400), '🔥'.repeat(200), '|||', '~~~', null, undefined, 42, {}]
  for (const input of weird) {
    const r = parsePriceList(input as string)
    ok(Array.isArray(r.items) && Array.isArray(r.ignored), 'devuelve un resultado')
    ok(r.items.every((i) => typeof i.variant_key === 'string' && i.variant_key.length > 0), 'toda oferta tiene clave')
  }
  eq(parsePriceList(''), { items: [], ignored: [], stats: { lines: 0, priced: 0, currency: 'none' } })
  eq(csvToText(null as unknown as string), '')
  eq(normalizeColor(null as unknown as string), null)
  eq(variantKey('other', '', ''), 'other')
})

test('toda oferta respeta el contrato de ParsedItem', () => {
  const text = DEMO_LISTS.map((l) => (l.origin === 'sheet' ? csvToText(l.text) : l.text)).join('\n')
  const r = parsePriceList(text)
  eq(r.items.length, 62, 'ofertas de las cuatro listas juntas')
  for (const i of r.items) {
    ok(i.raw_line === i.raw_line.trim() && i.raw_line.length > 0, 'raw_line recortada')
    ok(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(i.variant_key), `clave en slug: ${i.variant_key}`)
    ok(i.variant_label.length > 0 && !i.variant_label.includes('  '), `etiqueta: ${i.variant_label}`)
    ok(i.price_usd !== null || i.price_ars !== null, 'tiene precio')
    ok(i.confidence > 0 && i.confidence <= 1, `confianza ${i.confidence}`)
    ok(new Set(i.colors).size === i.colors.length, 'colores sin repetir')
    ok(i.colors.every((c) => normalizeColor(c) === c), `colores canónicos: ${i.colors.join(', ')}`)
    ok(i.battery === null || (i.battery >= 50 && i.battery <= 100), `batería ${i.battery}`)
  }
})

test('los modelos y colores de 2026: iPhone Duo, Burdeos, Azul glacial, Morado', () => {
  const r = parsePriceList([
    'iPhone 18 Pro 256 burdeos/negro/plata 1480', '18 pro max 512 borgoña glaciar USD 1890', 'iPhone Duo 256 cielo nocturno $2190',
    'iPhone Duo 512 Blanco estelar 2390', 'iPhone 14 Pro 128 morado oscuro bat 88 590', 'iPhone 14 128 púrpura 480',
  ].join('\n'))
  eq(r.items.map((i) => [i.model, i.storage, i.colors, i.price_usd]), [
    ['iPhone 18 Pro', '256GB', ['Burdeos', 'Negro', 'Plata'], 1480],
    ['iPhone 18 Pro Max', '512GB', ['Burdeos', 'Azul'], 1890],
    ['iPhone Duo', '256GB', ['Cielo nocturno'], 2190],
    ['iPhone Duo', '512GB', ['Blanco estelar'], 2390],
    ['iPhone 14 Pro', '128GB', ['Violeta'], 590],
    ['iPhone 14', '128GB', ['Violeta'], 480],
  ])
})

console.log(`\n${passed} passed, ${failed} failed (${passed + failed} casos)`)
if (failed > 0) process.exit(1)
