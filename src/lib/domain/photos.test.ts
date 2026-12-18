// node --experimental-strip-types src/lib/domain/photos.test.ts
// Los nombres son los que aparecen de verdad en las listas de los proveedores.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { IPHONES } from './devices.ts'
import { PHOTOS } from './photos-data.ts'
import { devicesInText, hueOf, modelColors, photoOf, photoPath, readDevice, toneOf, type PhotoSize, type PhotoView } from './photos.ts'

let ok = 0
let failed = 0
function test(name: string, fn: () => void) {
  try { fn(); ok++; console.log('PASS ', name) } catch (e) { failed++; console.log('FAIL ', name, '\n     ', (e as Error).message) }
}
const slug = (model: string, color: string | null) => {
  const p = photoOf(model, color)
  return p ? (p.known ? p.color : `(${p.color})`) : null
}

test('el mismo nombre es otra foto según el modelo', () => {
  assert.equal(slug('iPhone 15', 'Azul'), 'azul')
  assert.equal(slug('iPhone 15 Pro', 'Azul'), 'titanio-azul')
  assert.equal(slug('iPhone 17', 'Azul'), 'azul-neblina')
  assert.equal(slug('iPhone 17 Pro', 'Azul'), 'azul-oscuro')
  assert.equal(slug('iPhone 16', 'Azul'), 'azul-ultramar')
  assert.equal(slug('iPhone 13 Pro', 'Azul'), 'azul-alpino')
  assert.equal(slug('iPhone 18 Pro Max', 'Azul'), 'azul-glacial')
  assert.notEqual(toneOf('iPhone 15', 'Azul'), toneOf('iPhone 17 Pro', 'Azul'))
})

test('como lo escribe cada proveedor', () => {
  const cases: [string, string, string][] = [
    ['iPhone 18 Pro', 'Burdeos', 'burdeos'], ['iPhone 18 Pro', 'Borgoña', 'burdeos'], ['iPhone 18 Pro', 'Glaciar', 'azul-glacial'],
    ['iPhone 17', 'Celeste', 'azul-neblina'], ['iPhone 17', 'Verde', 'verde-salvia'], ['iPhone 17', 'Lavanda', 'lavanda'],
    ['iPhone Air', 'Dorado', 'dorado-claro'], ['iPhone Air', 'Celeste', 'azul-cielo'], ['iPhone Air', 'Negro', 'negro-espacial'],
    ['iPhone 17 Pro Max', 'Naranja', 'naranja-cosmico'], ['iPhone 17e', 'Rosa', 'rosa-palo'],
    ['iPhone 16 Pro', 'Desierto', 'titanio-color-desierto'], ['iPhone 16 Pro', 'Natural', 'titanio-natural'], ['iPhone 16', 'Ultramar', 'azul-ultramar'],
    ['iPhone 16', 'Verde', 'verde-azulado'], ['iPhone 15 Pro Max', 'Negro espacial', 'titanio-negro'], ['iPhone 15 Pro', 'Gris', 'titanio-natural'],
    ['iPhone 14 Pro', 'Púrpura profundo', 'morado-oscuro'], ['iPhone 14 Pro', 'Lavanda', 'morado-oscuro'], ['iPhone 14 Pro', 'Blanco', 'plata'],
    ['iPhone 14', 'Negro', 'medianoche'], ['iPhone 14', 'Celeste', 'azul'], ['iPhone 14 Plus', 'Rojo', 'product-red'], ['iPhone 14', 'Violeta', 'purpura'],
    ['iPhone 13', 'Blanco', 'blanco-estrella'], ['iPhone 13', 'Blanco estelar', 'blanco-estrella'], ['iPhone 13 Pro Max', 'Verde', 'verde-alpino'],
    ['iPhone 13 Pro', 'Azul sierra', 'azul-alpino'], ['iPhone Duo', 'Blanco', 'blanco-estelar'], ['iPhone Duo', 'Cielo nocturno', 'cielo-nocturno'],
  ]
  for (const [m, c, want] of cases) assert.equal(slug(m, c), want, `${m} · ${c}`)
})

test('sin color (o con uno que no existe en ese modelo) va uno neutro y lo avisa', () => {
  assert.equal(slug('iPhone 17 Pro', null), '(plata)')
  assert.equal(slug('iPhone 17 Pro', 'Amarillo'), '(plata)')
  assert.equal(slug('iPhone 16 Pro', null), '(titanio-negro)')
  assert.equal(photoOf('iPhone 17 Pro', null, { cover: true })?.color, 'naranja-cosmico')
})

test('lo que no tiene foto devuelve null (se dibuja)', () => {
  for (const m of ['iPhone 12', 'iPhone 11 Pro', 'iPad 10', 'AirPods Pro 3', 'Samsung S24', '', null]) assert.equal(photoOf(m, 'Negro'), null, String(m))
  assert.equal(toneOf('iPhone 12', 'Verde'), '#a8dcc5')
})

test('en cada modelo hay un solo color por familia', () => {
  for (const [model, d] of Object.entries(PHOTOS)) {
    const hues = d.colors.map((c) => hueOf(c[1]))
    assert.ok(hues.every(Boolean), `${model}: ${d.colors.map((c, i) => `${c[1]}=${hues[i]}`).join(', ')}`)
    assert.equal(new Set(hues).size, hues.length, `${model}: ${d.colors.map((c, i) => `${c[1]}=${hues[i]}`).join(', ')}`)
  }
})

test('los colores del catálogo coinciden uno a uno con las fotos', () => {
  for (const d of IPHONES) {
    if (!PHOTOS[d.name]) continue
    const list = modelColors(d.name)
    assert.equal(list.length, PHOTOS[d.name].colors.length, `${d.name}: ${list.map((c) => c.name).join(', ')}`)
    assert.deepEqual(list.map((c) => c.name), d.colors, d.name)
  }
  for (const name of Object.keys(PHOTOS)) assert.ok(IPHONES.some((d) => d.name === name), `falta ${name} en devices.ts`)
})

test('todas las fotos están en su lugar', () => {
  for (const [model, d] of Object.entries(PHOTOS)) {
    for (const c of d.colors) {
      const p = photoOf(model, c[1])!
      for (const v of ['duo', 'back', 'front'] as PhotoView[]) {
        for (const s of ['s', 'm', 'l'] as PhotoSize[]) {
          const file = `public${photoPath(p, v, s).split('?')[0]}`
          assert.ok(existsSync(new URL(`../../../${file}`, import.meta.url)), file)
        }
      }
    }
  }
})

test('leer el título de una venta', () => {
  assert.deepEqual(readDevice('iPhone 17 Pro 256GB Azul'), { model: 'iPhone 17 Pro', color: 'azul' })
  assert.deepEqual(readDevice('iPhone 17 Pro Max 256GB'), { model: 'iPhone 17 Pro Max', color: null })
  assert.deepEqual(readDevice('iPhone 16e 128GB Blanco'), { model: 'iPhone 16e', color: 'blanco' })
  assert.deepEqual(readDevice('iPhone 13 128GB Medianoche'), { model: 'iPhone 13', color: 'medianoche' })
  assert.equal(readDevice('Funda MagSafe + vidrio templado'), null)
  assert.equal(readDevice('AirPods Pro 2'), null)
  assert.equal(readDevice(null), null)
})

test('leer un turno: qué se lleva y qué entrega', () => {
  assert.deepEqual(devicesInText('iPhone 17 Pro 256GB Azul · entrega su 13'), { takes: { model: 'iPhone 17 Pro', color: 'azul' }, gives: 'iPhone 13' })
  assert.deepEqual(devicesInText('iPhone 17 256GB · entrega su 14 pro max'), { takes: { model: 'iPhone 17', color: null }, gives: 'iPhone 14 Pro Max' })
  assert.deepEqual(devicesInText('iPhone 16e'), { takes: { model: 'iPhone 16e', color: null }, gives: null })
  assert.deepEqual(devicesInText('Cambio de batería'), { takes: null, gives: null })
  assert.deepEqual(devicesInText(null), { takes: null, gives: null })
})

console.log(`\n${ok} passed, ${failed} failed`)
if (failed) process.exit(1)
