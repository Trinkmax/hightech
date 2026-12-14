// node --experimental-strip-types src/lib/domain/list-owner.test.ts
import assert from 'node:assert/strict'
import { DEMO_LISTS } from '../demo/list-texts.ts'
import { guessOwner, type ListOwner } from './list-owner.ts'
import { csvToText } from './price-list-parser.ts'

let ok = 0
let failed = 0
function test(name: string, fn: () => void) {
  try { fn(); ok++; console.log('PASS ', name) } catch (e) { failed++; console.log('FAIL ', name, '\n     ', (e as Error).message) }
}

const demo = (key: string) => DEMO_LISTS.find((l) => l.key === key)!
const textOf = (key: string) => (demo(key).origin === 'sheet' ? csvToText(demo(key).text) : demo(key).text)
const yesterday = (key: string) => demo(key).previous ?? textOf(key)
/** Sin el encabezado ni la despedida: como cuando la lista no está firmada. */
const anonymous = (text: string) => text.split('\n').filter((l) => /\d{3}/.test(l) || /iphone/i.test(l)).join('\n')
const owners = (lists: boolean): ListOwner[] => [
  { id: 'tecno', name: 'Tecno Import', lists: lists ? [yesterday('tecno')] : [] },
  { id: 'ipoint', name: 'iPoint Mayorista', lists: lists ? [textOf('ipoint')] : [] },
  { id: 'cba', name: 'CBA Cell', lists: lists ? [textOf('cba')] : [] },
  { id: 'zone', name: 'Apple Zone', lists: lists ? [yesterday('zone')] : [] },
]

test('por el nombre, aunque nunca haya mandado una lista', () => {
  assert.deepEqual(guessOwner(textOf('tecno'), owners(false)), { id: 'tecno', by: 'nombre' })
  assert.deepEqual(guessOwner(textOf('cba'), owners(false)), { id: 'cba', by: 'nombre' })
  assert.deepEqual(guessOwner(textOf('zone'), owners(false)), { id: 'zone', by: 'nombre' })
})

test('el nombre puede venir con negritas, emojis, acentos o pegado a otra palabra', () => {
  const list = [{ id: 'a', name: 'Martín Ríos', lists: [] }, { id: 'b', name: 'Importados del Sur', lists: [] }]
  assert.equal(guessOwner('🔥*MARTIN RIOS*🔥 lista del día\niPhone 16 128 U$S 790', list)?.id, 'a')
  assert.equal(guessOwner('iPhone 16 128 U$S 790\n\nSaludos, Importados del Sur 🚚', list)?.id, 'b')
  assert.equal(guessOwner('Lista importados 12/12\niPhone 16 128 U$S 790', list), null)
})

test('sin firma, por el formato de sus listas anteriores', () => {
  for (const key of ['tecno', 'cba', 'zone', 'ipoint']) {
    assert.deepEqual(guessOwner(anonymous(textOf(key)), owners(true)), { id: key, by: 'formato' }, key)
  }
})

test('aguanta que cambien todos los precios y la fecha, y que falten productos', () => {
  const next = anonymous(textOf('cba')).split('\n').filter((_, i) => i % 4 !== 1).map((l) => l.replace(/→ (\d+)/, (_, n) => `→ ${Number(n) + 15}`)).join('\n')
  assert.deepEqual(guessOwner(`Actualizada 13/12\n${next}`, owners(true)), { id: 'cba', by: 'formato' })
})

test('si no hay con qué comparar, o es de alguien nuevo, no adivina', () => {
  assert.equal(guessOwner(anonymous(textOf('tecno')), owners(false)), null)
  const other = 'Buen día! les paso precios\n16 pro max 256 natural .... 1195 usd\n16 pro 128 negro .... 985 usd\n15 128 azul .... 700 usd\n14 128 negro .... 560 usd\n13 128 blanco .... 505 usd'
  assert.equal(guessOwner(other, owners(true)), null)
  assert.equal(guessOwner('', owners(true)), null)
  assert.equal(guessOwner('hola', []), null)
})

test('dos que copian y pegan la misma lista: pregunta', () => {
  const twin: ListOwner[] = [{ id: 'a', name: 'Uno', lists: [textOf('cba')] }, { id: 'b', name: 'Dos', lists: [textOf('cba')] }]
  assert.equal(guessOwner(anonymous(textOf('cba')), twin), null)
})

test('si nombra a dos, desempata el formato', () => {
  const two: ListOwner[] = [
    { id: 'a', name: 'Grupo Delta', lists: [textOf('cba')] },
    { id: 'b', name: 'Nicolás Vera', lists: [textOf('zone')] },
  ]
  assert.deepEqual(guessOwner(`Grupo Delta y Nicolas Vera\n${anonymous(textOf('zone'))}`, two), { id: 'b', by: 'formato' })
  // El nombre entero le gana a una palabra suelta.
  assert.deepEqual(guessOwner(`Delta · Nicolas Vera\n${anonymous(textOf('cba'))}`, two), { id: 'b', by: 'nombre' })
})

test('una palabra del rubro no alcanza', () => {
  const list: ListOwner[] = [{ id: 'a', name: 'iPhone Store', lists: [] }, { id: 'b', name: 'Cell', lists: [] }, { id: 'c', name: 'Apple', lists: [] }]
  assert.equal(guessOwner('*IPHONE*\niPhone 16 128 U$S 790\napple watch 10 U$S 415\ncell 1', list), null)
})

console.log(`\n${ok} passed, ${failed} failed`)
if (failed) process.exit(1)
