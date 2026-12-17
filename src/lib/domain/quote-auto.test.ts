// node --experimental-strip-types src/lib/domain/quote-auto.test.ts
import assert from 'node:assert/strict'
import { alternativesFor, asksForPrice, autoQuote } from './quote-auto.ts'
import { conditionLine, isOptions, optionTotals, quoteCaption, quoteTotals } from './presupuesto.ts'
import type { CatalogEntry } from './sale-catalog.ts'

let ok = 0
let failed = 0
function test(name: string, fn: () => void) {
  try { fn(); ok++; console.log('PASS ', name) } catch (e) { failed++; console.log('FAIL ', name, '\n     ', (e as Error).message) }
}

function entry(model: string, storage: string, condition: 'new' | 'used', price: number, extra: Partial<CatalogEntry> = {}): CatalogEntry {
  const vk = `iphone|${model.toLowerCase().replace(/\s+/g, '-')}|${storage.toLowerCase()}`
  return {
    key: `${vk}|${condition}`, variant_key: vk, label: `${model} ${storage}`, category: 'iphone', model, storage, condition,
    inStock: 0, stockColors: [], stockPriceUsd: null, stockIds: [], offerId: 'o', offerSupplierId: 's', offerCostUsd: price - 60,
    offerPriceUsd: price, offerColors: ['Titanio natural'], offersCount: 1, battery: condition === 'used' ? 89 : null, priceUsd: price, ...extra,
  }
}

const CATALOG: CatalogEntry[] = [
  entry('iPhone 16 Pro', '128GB', 'new', 1190),
  entry('iPhone 16 Pro', '256GB', 'new', 1290),
  entry('iPhone 16 Pro', '128GB', 'used', 930),
  entry('iPhone 15 Pro', '128GB', 'new', 1010),
  entry('iPhone 15 Pro', '256GB', 'new', 1110),
  entry('iPhone 15 Pro', '512GB', 'new', 1250),
  entry('iPhone 15 Pro', '128GB', 'used', 780),
  entry('iPhone 15 Pro', '256GB', 'used', 840),
  entry('iPhone 15', '128GB', 'new', 820),
]
const fixed = { keyOf: (_: CatalogEntry, i: number) => `k${i}` }

test('un modelo: nuevo, usado y una capacidad más, en ese orden', () => {
  const q = autoQuote(CATALOG, ['Hola! precio del 15 pro?'], fixed)!
  assert.equal(q.mode, 'options')
  assert.deepEqual(q.items.map((i) => `${i.title} ${i.condition}`), ['iPhone 15 Pro 128GB new', 'iPhone 15 Pro 128GB used', 'iPhone 15 Pro 256GB new'])
  assert.equal(q.about, 'iPhone 15 Pro')
  assert.equal(q.items[1].battery, 89)
})

test('respeta la capacidad que pidió', () => {
  const q = autoQuote(CATALOG, ['el 15 pro de 256 cuanto sale'], fixed)!
  assert.equal(q.items[0].title, 'iPhone 15 Pro 256GB')
  assert.equal(q.items[1].title, 'iPhone 15 Pro 256GB', 'el usado de la misma capacidad')
  assert.equal(q.items[1].condition, 'used')
  assert.equal(q.items[2].title, 'iPhone 15 Pro 512GB')
})

test('si pidió usado, los usados van primero', () => {
  const q = autoQuote(CATALOG, ['busco un 15 pro usado'], fixed)!
  assert.deepEqual(q.items.map((i) => `${i.title} ${i.condition}`), ['iPhone 15 Pro 128GB used', 'iPhone 15 Pro 256GB used', 'iPhone 15 Pro 128GB new'])
})

test('dos modelos: uno al lado del otro, y sus usados si entran', () => {
  const q = autoQuote(CATALOG, ['tenés el 15 pro o el 16 pro?'], fixed)!
  assert.deepEqual(q.items.map((i) => `${i.model} ${i.condition}`), ['iPhone 15 Pro new', 'iPhone 16 Pro new', 'iPhone 15 Pro used', 'iPhone 16 Pro used'])
  assert.equal(q.about, 'iPhone 15 Pro y iPhone 16 Pro')
})

test('el mensaje más nuevo manda; lo que viene después de «mi» es su equipo, no lo que busca', () => {
  const q = autoQuote(CATALOG, ['hola', 'tengo mi iphone 15 y quiero el 16 pro'], fixed)!
  assert.equal(q.items[0].model, 'iPhone 16 Pro')
  assert.ok(q.items.every((i) => i.model === 'iPhone 16 Pro'))
})

test('si sólo hay una versión, es un presupuesto común (no opciones)', () => {
  const q = autoQuote(CATALOG, ['precio del iphone 15 de 128'], fixed)!
  assert.equal(q.mode, 'total')
  assert.equal(q.items.length, 1)
})

test('nada del catálogo → no hay presupuesto (se pregunta)', () => {
  assert.equal(autoQuote(CATALOG, ['hola, a qué hora abren?'], fixed), null)
  assert.equal(autoQuote([], ['precio del 15 pro'], fixed), null)
})

test('pide precio', () => {
  assert.ok(asksForPrice('Precio del 15 pro?'))
  assert.ok(asksForPrice('cuánto sale el 16'))
  assert.ok(asksForPrice('tenés el 13?'))
  assert.ok(!asksForPrice('gracias, nos vemos mañana'))
})

test('cada opción con su total: el canje se descuenta de cada una', () => {
  const q = autoQuote(CATALOG, ['precio del 15 pro?'], fixed)!
  const draft = { items: q.items, tradeIn: { title: 'iPhone 13 128GB', valueUsd: 300 }, discountUsd: 0, customerName: 'Sofía', note: '', mode: q.mode }
  const plans = [{ name: '12 cuotas', installments: 12, surcharge_pct: 60 }]
  const opts = optionTotals(draft, 1500, plans)
  assert.equal(opts.length, 3)
  assert.equal(opts[0].total, 710)
  assert.equal(opts[1].total, 480)
  assert.equal(opts[0].totalArs, 710 * 1500)
  assert.equal(opts[0].cuotas[0].installments, 12)
  assert.ok(isOptions(draft))
  assert.ok(!isOptions({ ...draft, items: q.items.slice(0, 1) }))
  const caption = quoteCaption(draft, quoteTotals(draft, 1500, plans), { firstName: 'Sofía', number: 12, validText: 'Precio válido hasta hoy a las 20:00', options: opts })
  assert.match(caption, /^Sofía, te paso las opciones \(presupuesto #12\)/)
  assert.match(caption, /2\. iPhone 15 Pro 128GB, usado · batería 89 %: \*USD 480\*/)
  assert.match(caption, /Ya con tu iPhone 13 128GB tomado en USD 300\./)
  assert.match(caption, /Todas en hasta 12 cuotas\./)
})

test('el estado en pocas palabras', () => {
  assert.equal(conditionLine({ condition: 'new' }), 'Nuevo · sellado')
  assert.equal(conditionLine({ condition: 'used', battery: 88.6 }), 'Usado · batería 89 %')
  assert.equal(conditionLine({ condition: 'used' }), 'Usado')
  assert.equal(conditionLine({ condition: 'cpo' }), 'Reacondicionado')
})

test('alternativas para sumar: el otro estado y otra capacidad, sin repetir', () => {
  const q = autoQuote(CATALOG, ['el 15 pro de 256'], { ...fixed, max: 1 })!
  assert.equal(q.items.length, 1)
  const alts = alternativesFor(CATALOG, q.items)
  assert.deepEqual(alts.map((a) => a.label), ['Usado', '512 GB', '128 GB'])
  const more = alternativesFor(CATALOG, [...q.items, ...autoQuote(CATALOG, ['15 pro usado de 256'], { ...fixed, max: 1 })!.items])
  assert.ok(!more.some((a) => a.entry.condition === 'used' && a.entry.storage === '256GB'), 'no repite lo que ya está')
})

console.log(`\n${ok} passed, ${failed} failed`)
if (failed) process.exit(1)
