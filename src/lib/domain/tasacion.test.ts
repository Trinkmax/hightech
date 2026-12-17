// node --experimental-strip-types src/lib/domain/tasacion.test.ts
import assert from 'node:assert/strict'
import { appraise, detectTradeIn, questionsFor, tradeInBase, tradeInConfig, tradeInMessage } from './tasacion.ts'
import { deviceArt, artToSvg } from './device-art.ts'
import { findModel, guessCategory } from './devices.ts'

let ok = 0
let failed = 0
function test(name: string, fn: () => void) {
  try { fn(); ok++; console.log('PASS ', name) } catch (e) { failed++; console.log('FAIL ', name, '\n     ', (e as Error).message) }
}
const cfg = tradeInConfig(null)

test('configuración: margen de 15 % y redondeo de a 5 si no dice nada', () => {
  assert.equal(cfg.margin, 0.15)
  assert.equal(cfg.roundTo, 5)
  assert.equal(tradeInConfig({ margin_pct: 90 }).margin, 0.6, 'acota el margen')
  assert.deepEqual(tradeInConfig({ values: { 'iphone-13-128': 300, x: -1 } }).values, { 'iphone-13-128': 300 })
})

test('valor de base: la tabla del dueño gana; después las listas, el stock y el sellado', () => {
  const own = tradeInConfig({ values: { 'iphone-13-128': 310 } })
  assert.equal(tradeInBase({ variantKey: 'iphone-13-128', usedCost: 390 }, own).usd, 310)
  const lists = tradeInBase({ variantKey: 'iphone-13-128', usedCost: 390, newCost: 700 }, cfg)
  assert.equal(lists.source, 'listas')
  assert.equal(lists.usd, 330, '390 − 15 % = 331,5 → 330')
  assert.equal(tradeInBase({ variantKey: 'x', stockUsedCost: 400 }, cfg).source, 'stock')
  const est = tradeInBase({ variantKey: 'x', newCost: 1000, year: 2024 }, cfg, new Date('2026-12-17T12:00:00Z'))
  assert.equal(est.source, 'sellado')
  assert.equal(est.usd, 490, '1000 × 0,58 (dos años) − 15 % = 493 → 490')
  assert.equal(tradeInBase({ variantKey: 'x' }, cfg).source, null)
})

test('un equipo impecable vale la base y es «Como nuevo»', () => {
  const a = appraise('iphone', { pantalla: 'impecable', tapa: 'impecable', marco: 'impecable', bateria: 93, biometria: 'anda', camaras: 'anda' }, 330, cfg)
  assert.equal(a.offer, 330)
  assert.equal(a.grade, 'A+')
  assert.equal(a.blocked, null)
  assert.equal(a.confidence, 1)
})

test('cada detalle descuenta y queda explicado', () => {
  const a = appraise('iphone', { pantalla: 'detalles', bateria: 86, extras: ['caja'] }, 400, cfg)
  // 4 % + 3 % − 2 % = 5 % → 380
  assert.equal(a.offer, 380)
  assert.deepEqual(a.steps.map((s) => s.key), ['pantalla.detalles', 'bateria', 'extras.caja'])
  assert.equal(a.steps[0].usd, -16)
  assert.equal(a.grade, 'A')
})

test('pantalla rota y Face ID que no anda: para repuesto, con piso', () => {
  const a = appraise('iphone', { pantalla: 'rota', biometria: 'falla', bateria: 75 }, 400, cfg)
  assert.equal(a.grade, 'D')
  // 35 + 30 + 12 = 77 % → 92 → 90
  assert.equal(a.offer, 90)
  const worst = appraise('iphone', { pantalla: 'rota', tapa: 'rota', biometria: 'falla', camaras: 'falla', agua: 'si' }, 400, cfg)
  assert.equal(worst.offer, 60, 'nunca menos que el 15 % (para repuesto)')
})

test('lo que no se puede tomar: iCloud, IMEI denunciado', () => {
  const a = appraise('iphone', { pantalla: 'impecable', bloqueos: ['icloud'] }, 400, cfg)
  assert.equal(a.offer, 0)
  assert.ok(a.blocked?.includes('iCloud'))
  assert.ok(appraise('android', { bloqueos: ['cuenta'] }, 200, cfg).blocked?.includes('Google'))
})

test('los porcentajes del local mandan', () => {
  const own = tradeInConfig({ deductions: { 'pantalla.rota': 0.5 } })
  assert.equal(appraise('iphone', { pantalla: 'rota' }, 400, own).offer, 200)
})

test('cada equipo con sus preguntas', () => {
  assert.equal(questionsFor('iphone', { biometric: 'touchid' }).find((q) => q.key === 'biometria')?.title, 'Touch ID')
  assert.ok(!questionsFor('mac').some((q) => q.key === 'biometria'))
  assert.ok(questionsFor('mac').find((q) => q.key === 'fallas')?.choices.some((c) => c.value === 'teclado'))
  assert.ok(!questionsFor('iphone').find((q) => q.key === 'fallas')?.choices.some((c) => c.value === 'teclado'))
  assert.equal(questionsFor('console').find((q) => q.key === 'tapa')?.title, 'Carcasa')
})

test('lo que dice el chat', () => {
  const d = detectTradeIn(['Holaa vi la publi del 17 pro 😍', 'Toman mi 13 en parte de pago? Es de 128, batería 87%'])
  assert.equal(d.model, 'iPhone 13')
  assert.equal(d.storage, '128GB')
  assert.equal(d.battery, 87)
  assert.equal(d.answers.bateria, 87)
  const e = detectTradeIn(['Tengo un iphone 14 pro max de 256 con la pantalla rota, me lo toman por el 16 pro de 512?'])
  assert.equal(e.model, 'iPhone 14 Pro Max')
  assert.equal(e.storage, '256GB', 'la capacidad del suyo, no la del que quiere')
  assert.equal(e.answers.pantalla, 'rota')
  assert.equal(e.wants, '16 pro de 512')
  assert.equal(detectTradeIn(['Precio del 16 pro?']).model, null, 'sin «mi» no es su equipo')
})

test('el mensaje para el cliente', () => {
  const t = tradeInMessage({ device: 'iPhone 13 128 GB', battery: 87, offer: 300, wants: { label: 'iPhone 17 Pro 256GB', priceUsd: 1310 }, differenceArs: 1714000, firstName: 'Marti' })
  assert.equal(t, 'Marti, tu iPhone 13 128 GB con batería al 87 % lo tomamos en *USD 300* como parte de pago.\nPara el iPhone 17 Pro 256GB (USD 1.310) te queda una diferencia de *USD 1.010* ($ 1.714.000 al cambio de hoy).\nEl valor final lo confirmamos cuando lo revisamos en el local.')
})

test('modelos y siluetas', () => {
  assert.equal(findModel('iphone 16 PRO max')?.camera, 'pro')
  assert.equal(guessCategory('Samsung Galaxy S24'), 'android')
  for (const model of ['iPhone 17 Pro', 'iPhone Air', 'iPhone 16', 'iPhone SE 3', 'iPad Air 11" M3', 'MacBook Air 13" M4', 'Apple Watch Ultra 2', 'AirPods Pro 2', 'PS5 Slim Digital', 'Galaxy S24', 'Funda MagSafe']) {
    for (const view of ['back', 'front'] as const) {
      const svg = artToSvg(deviceArt({ model, view, damage: { screen: 'rota', back: 'rota', frame: 'golpes', lens: true } }))
      assert.ok(svg.startsWith('<svg') && svg.endsWith('</svg>'), model)
      assert.ok(!svg.includes('NaN') && !svg.includes('undefined'), `${model} ${view}: números válidos`)
    }
  }
  assert.ok(artToSvg(deviceArt({ model: 'iPhone 15', color: '"><script>' })).indexOf('<script') === -1, 'un color raro no entra al SVG')
})

console.log(`\n${ok} passed, ${failed} failed`)
if (failed) process.exit(1)
