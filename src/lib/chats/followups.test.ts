// node --experimental-strip-types src/lib/chats/followups.test.ts
import assert from 'node:assert/strict'
import {
  atLocal, followUpConfig, isStale, lastOpen, nextOpen, planNow, planTouch, productIn, renderTemplate, templateValues, touchText, worthFollowing,
  type ChatFacts, type FollowUpState,
} from './followups.ts'

const TZ = 'America/Argentina/Cordoba' // siempre UTC−3
const H = 3_600_000
let ok = 0
let failed = 0
function test(name: string, fn: () => void) {
  try { fn(); ok++; console.log('PASS ', name) } catch (e) { failed++; console.log('FAIL ', name, '\n     ', (e as Error).message) }
}
/** «2026-12-09 18:30» en la hora del local. 9/12/2026 es miércoles; el 13 es domingo. */
const at = (s: string) => {
  const [d, t] = s.split(' ')
  const [y, m, day] = d.split('-').map(Number)
  const [hh, mm] = t.split(':').map(Number)
  return atLocal(y, m, day, hh + mm / 60, TZ)
}
const iso = (s: string) => new Date(at(s)).toISOString()
const show = (ms: number) => new Date(ms - 3 * H).toISOString().slice(0, 16).replace('T', ' ')
const cfg = followUpConfig({ enabled: true })
const state = (o: Partial<FollowUpState> & { anchor_at: string }): FollowUpState => ({ step: 0, last_touch_at: null, next_at: null, ...o })

test('configuración: completa lo que falta y acota lo absurdo', () => {
  assert.deepEqual(followUpConfig(null), { enabled: false, mode: 'review', steps: cfg.steps, from: 10, to: 20, sundays: false })
  const c = followUpConfig({ enabled: true, mode: 'auto', steps: [{ hours: 50, goal: 'doubts' }, { hours: 0, goal: 'x' as never }], from: 21, to: 3 })
  assert.deepEqual(c.steps, [{ hours: 1, goal: 'seen' }, { hours: 50, goal: 'doubts' }])
  assert.equal(c.to, 22)
  assert.equal(followUpConfig({ enabled: true, steps: [] }).enabled, false, 'sin toques no hay nada que prender')
})

test('la hora del local no depende de la máquina', () => {
  assert.equal(new Date(at('2026-12-09 18:30')).toISOString(), '2026-12-09T21:30:00.000Z')
  // Una zona con horario de verano: Nueva York pasa de −5 a −4 el 8/3/2026.
  assert.equal(new Date(atLocal(2026, 3, 7, 10, 'America/New_York')).toISOString(), '2026-03-07T15:00:00.000Z')
  assert.equal(new Date(atLocal(2026, 3, 9, 10, 'America/New_York')).toISOString(), '2026-03-09T14:00:00.000Z')
  assert.equal(new Date(atLocal(2026, 12, 32, 10, TZ)).toISOString(), '2027-01-01T13:00:00.000Z', 'el día 32 es el 1 del mes siguiente')
})

test('horario: abre, cierra y saltea el domingo', () => {
  assert.equal(show(nextOpen(at('2026-12-09 08:00'), cfg, TZ)), '2026-12-09 10:00')
  assert.equal(show(nextOpen(at('2026-12-09 12:00'), cfg, TZ)), '2026-12-09 12:00')
  assert.equal(show(nextOpen(at('2026-12-12 21:00'), cfg, TZ)), '2026-12-14 10:00', 'sábado a la noche → lunes')
  assert.equal(show(nextOpen(at('2026-12-12 21:00'), { ...cfg, sundays: true }, TZ)), '2026-12-13 10:00')
  assert.equal(show(lastOpen(at('2026-12-14 09:00'), cfg, TZ)), '2026-12-12 20:00', 'lunes temprano → sábado al cierre')
})

test('primer toque: a las 3 h, texto libre', () => {
  const p = planTouch(state({ anchor_at: iso('2026-12-09 11:00') }), iso('2026-12-09 10:55'), 'whatsapp', cfg, TZ, at('2026-12-09 11:05'))!
  assert.deepEqual([show(p.at), p.channel, p.due, p.step, p.total, p.goal], ['2026-12-09 14:00', 'direct', false, 0, 3, 'seen'])
  assert.equal(planTouch(state({ anchor_at: iso('2026-12-09 11:00') }), iso('2026-12-09 10:55'), 'whatsapp', cfg, TZ, at('2026-12-09 14:01'))!.due, true)
})

test('si cae de noche pasa a la mañana, mientras entre en las 24 h', () => {
  const p = planTouch(state({ anchor_at: iso('2026-12-09 19:00') }), iso('2026-12-09 18:50'), 'whatsapp', cfg, TZ, at('2026-12-09 19:05'))!
  assert.deepEqual([show(p.at), p.channel], ['2026-12-10 10:00', 'direct'])
})

test('segundo toque: si el horario lo saca de la ventana, sale antes y no se pierde', () => {
  // Escribió 9:55, contestamos 10:00: a las 21 h son las 7:00 y a las 10 la ventana ya cerró.
  const s = state({ step: 1, anchor_at: iso('2026-12-09 10:00'), last_touch_at: iso('2026-12-09 13:00') })
  const p = planTouch(s, iso('2026-12-09 09:55'), 'whatsapp', cfg, TZ, at('2026-12-09 15:00'))!
  assert.deepEqual([show(p.at), p.channel], ['2026-12-09 20:00', 'direct'])
  // La tarea pasa cada 10 minutos: la vuelta de las 19:50 ya lo tiene que tomar.
  assert.equal(planTouch(s, iso('2026-12-09 09:55'), 'whatsapp', cfg, TZ, at('2026-12-09 19:50'))!.due, true)
})

test('nunca dos toques pegados', () => {
  const c = followUpConfig({ enabled: true, steps: [{ hours: 3, goal: 'seen' }, { hours: 4, goal: 'doubts' }] })
  const p = planTouch(state({ step: 1, anchor_at: iso('2026-12-09 10:00'), last_touch_at: iso('2026-12-09 13:30') }), iso('2026-12-09 10:00'), 'whatsapp', c, TZ, at('2026-12-09 13:40'))!
  assert.equal(show(p.at), '2026-12-09 15:30')
})

test('pasadas las 24 h: plantilla si hay, y si no a mano', () => {
  const s = state({ step: 2, anchor_at: iso('2026-12-09 12:00'), last_touch_at: iso('2026-12-10 10:00') })
  const now = at('2026-12-12 12:30')
  assert.deepEqual([planTouch(s, iso('2026-12-09 11:50'), 'whatsapp', cfg, TZ, now)!.channel, planTouch(s, iso('2026-12-09 11:50'), 'whatsapp', cfg, TZ, now)!.due], ['manual', true])
  const t = followUpConfig({ enabled: true, steps: [{ hours: 3, goal: 'seen' }, { hours: 21, goal: 'doubts' }, { hours: 72, goal: 'goodbye', template: { name: 'retomar', language: 'es_AR', body: 'Hola {{1}}' } }] })
  assert.equal(planTouch(s, iso('2026-12-09 11:50'), 'whatsapp', t, TZ, now)!.channel, 'template')
  assert.equal(planTouch(s, iso('2026-12-09 11:50'), 'instagram', t, TZ, now)!.channel, 'manual', 'Instagram no tiene plantillas')
})

test('una fecha elegida a mano manda, aunque sea domingo o no queden pasos', () => {
  const p = planTouch(state({ step: 9, anchor_at: iso('2026-12-11 12:00'), next_at: iso('2026-12-13 11:00') }), iso('2026-12-12 18:00'), 'whatsapp', cfg, TZ, at('2026-12-12 18:30'))!
  assert.deepEqual([show(p.at), p.channel, p.due], ['2026-12-13 11:00', 'direct', false])
  assert.equal(planTouch(state({ step: 3, anchor_at: iso('2026-12-09 12:00') }), null, 'whatsapp', cfg, TZ, at('2026-12-10 12:00')), null, 'sin pasos ni fecha no hay toque')
})

test('hacerlo ya: cuenta la hora de ahora, no la prevista', () => {
  const now = at('2026-12-09 12:00')
  // El tercer toque sería dentro de 3 días (a mano), pero ahora todavía se puede escribir directo.
  const s = state({ anchor_at: iso('2026-12-09 11:00'), step: 2 })
  const inbound = iso('2026-12-09 10:50')
  assert.equal(planTouch(s, inbound, 'whatsapp', cfg, TZ, now)?.channel, 'manual')
  const p = planNow(s, inbound, 'whatsapp', cfg, TZ, now)
  assert.deepEqual([p.channel, p.due, p.goal, p.at], ['direct', true, 'goodbye', now])
  // Fuera de horario también: lo decidió una persona.
  assert.equal(planNow(s, inbound, 'whatsapp', cfg, TZ, at('2026-12-09 23:30')).at, at('2026-12-09 23:30'))
  // Ya salieron todos, o ya cerró la ventana.
  assert.equal(planNow({ ...s, step: 3 }, inbound, 'whatsapp', cfg, TZ, now).channel, 'direct')
  assert.equal(planNow(s, inbound, 'whatsapp', cfg, TZ, at('2026-12-11 12:00')).channel, 'manual')
})

test('se cierra solo cuando pasa demasiado tiempo', () => {
  const s = state({ step: 3, anchor_at: iso('2026-12-01 12:00'), last_touch_at: iso('2026-12-04 12:00') })
  assert.equal(isStale(s, cfg, at('2026-12-08 12:00')), false, 'todavía puede contestar')
  assert.equal(isStale(s, cfg, at('2026-12-10 12:00')), true)
  assert.equal(isStale(state({ step: 1, anchor_at: iso('2026-12-01 12:00') }), cfg, at('2026-12-12 12:00')), true)
})

const facts = (o: Partial<ChatFacts>): ChatFacts => ({
  kind: 'customer', archived: false, intent: null, lastInbound: 'Cuánto sale el 16 pro?', lastInboundAt: iso('2026-12-09 10:00'),
  lastOutbound: 'El 16 Pro está USD 1.160', lastOutboundType: 'text', ...o,
})
const why = (o: Partial<ChatFacts>) => { const v = worthFollowing(facts(o)); return v.ok ? 'sí' : v.reason }

test('a quién se sigue y a quién no', () => {
  assert.equal(why({}), 'sí')
  assert.equal(why({ lastOutbound: '¿Lo querés en negro o en blanco?' }), 'sí')
  assert.equal(why({ lastOutbound: null, lastOutboundType: 'image' }), 'sí', 'le mandamos una foto')
  assert.equal(why({ lastInbound: 'No gracias, ya compré' }), 'Dijo que no')
  assert.equal(why({ lastInbound: 'No me escriban más' }), 'Dijo que no')
  assert.equal(why({ lastInbound: 'ya lo compre en otro lado' }), 'Dijo que no')
  assert.equal(why({ lastInbound: 'Genial, gracias!' }), 'Cerró la charla')
  assert.equal(why({ intent: 'soporte' }), 'Es un tema de servicio técnico')
  assert.equal(why({ archived: true }), 'El chat está archivado')
  assert.equal(why({ kind: 'supplier' }), 'No es un cliente')
  assert.equal(why({ lastInboundAt: null }), 'Nunca escribió')
  assert.equal(why({ intent: 'compra', lastOutbound: 'Dale, te esperamos mañana!' }), 'Ya nos despedimos')
  assert.equal(why({ intent: null, lastOutbound: 'Estamos en Colón 1234' }), 'Lo último que mandamos no espera respuesta')
  assert.equal(why({ lastInbound: 'no me convence el color, hay otro?' }), 'sí', 'un «no» cualquiera no es un rechazo')
})

test('después de un toque no se juzga el toque: se sigue hasta que conteste', () => {
  const facts: ChatFacts = {
    kind: 'customer', archived: false, intent: null, lastInbound: 'hola, tenés el 16?', lastInboundAt: iso('2026-12-09 10:00'),
    lastOutbound: 'No te quiero molestar: te dejo la info por acá. ¡Gracias por escribirnos!', lastOutboundType: 'text',
  }
  assert.equal(worthFollowing(facts).ok, false)
  assert.equal(worthFollowing({ ...facts, touches: 1 }).ok, true)
  // Pero si dijo que no, se corta igual.
  assert.equal(worthFollowing({ ...facts, touches: 1, lastInbound: 'no gracias, ya compré' }).ok, false)
})

test('reconoce de qué producto se hablaba', () => {
  assert.equal(productIn('El iphone 16 pro max 256 está USD 1.300'), 'iPhone 16 Pro Max')
  assert.equal(productIn('Tengo el iPhone 15 y el iPhone 16e en negro'), 'iPhone 16e')
  assert.equal(productIn('Los airpods pro 2 salen USD 275'), 'AirPods Pro 2')
  assert.equal(productIn('iPhone air 256GB'), 'iPhone Air')
  assert.equal(productIn('iphone 13 mini'), 'iPhone 13 mini')
  assert.equal(productIn(null, 'tenes el apple watch series 10?'), 'Apple Watch Series 10')
  assert.equal(productIn('Estamos en Colón 1234'), null)
  assert.equal(productIn('iPhone 16 en stock'), 'iPhone 16')
})

test('el texto por reglas suena bien con y sin datos', () => {
  for (const goal of ['seen', 'doubts', 'goodbye'] as const) {
    for (const firstName of ['Sofía', null]) for (const product of ['iPhone 16 Pro', 'AirPods Pro 2', 'MacBook Air', null]) for (const seed of ['a', 'b', 'c', 'dd', 'ee']) {
      const t = touchText({ goal, firstName, product, seed })
      assert.ok(!/undefined|null|  | ,|\{|\}/.test(t), t)
      assert.ok(!/del AirPods|el AirPods|interesa los|el MacBook/.test(t), t)
      assert.ok(t.length < 190, t)
    }
  }
  assert.match(touchText({ goal: 'seen', firstName: 'Sofía', product: 'iPhone 16 Pro', seed: 'x' }), /^Hola Sofía! \S.*del iPhone 16 Pro\?/)
  // Como se escribe en el chat: sólo los signos de cierre.
  for (const goal of ['seen', 'doubts', 'goodbye'] as const) {
    for (const seed of ['a', 'b', 'c', 'd']) assert.doesNotMatch(touchText({ goal, firstName: 'Sofía', product: 'iPhone 16 Pro', seed }), /[¡¿]/)
  }
  assert.equal(touchText({ goal: 'own', text: 'Hola {nombre}, ¿seguimos con {producto}?', firstName: null, product: null, seed: 'x' }), 'Hola, ¿seguimos con lo que consultaste?')
  assert.equal(touchText({ goal: 'own', text: 'Hola {nombre}, ¿seguimos con {producto}?', firstName: 'Leo', product: 'iPhone 15', seed: 'x' }), 'Hola Leo, ¿seguimos con el iPhone 15?')
})

test('un texto del dueño cierra con cualquier producto, o sin ninguno', () => {
  const say = (text: string, product: string | null) => touchText({ goal: 'own', text, firstName: null, product, seed: 'x' })
  assert.equal(say('¿Viste el precio del {producto}?', 'MacBook Air'), '¿Viste el precio de la MacBook Air?')
  assert.equal(say('¿Viste el precio de {producto}?', 'AirPods Pro'), '¿Viste el precio de los AirPods Pro?')
  assert.equal(say('¿Viste el precio del {producto}?', null), '¿Viste el precio de lo que consultaste?')
  assert.equal(say('El {producto} sigue disponible.', 'AirPods Max'), 'Los AirPods Max sigue disponible.')
  assert.equal(say('{producto}: te lo reservo', 'iPhone 16'), 'el iPhone 16: te lo reservo')
  assert.equal(say('¿Venís por tu {producto}?', 'iPhone 16'), '¿Venís por tu iPhone 16?')
  assert.equal(say('¿Venís por tu {producto}?', null), '¿Venís por tu equipo?')
  assert.equal(say('¿Le sumamos una funda al {producto}?', 'iPhone 16'), '¿Le sumamos una funda al iPhone 16?')
  assert.equal(say('Panel {producto}', 'iPhone 16'), 'Panel el iPhone 16')
})

test('plantillas: sólo las variables que usa, en orden', () => {
  assert.deepEqual(templateValues('Hola {{1}}, ¿seguís buscando {{2}}?', 'Leo', null), ['Leo', 'lo que consultaste'])
  assert.deepEqual(templateValues('Hola {{1}}!', 'Leo', 'iPhone 15'), ['Leo'])
  assert.deepEqual(templateValues('Hola!', 'Leo', 'iPhone 15'), [])
  assert.equal(renderTemplate('Hola {{1}}, ¿{{2}}?', ['Leo', 'iPhone 15']), 'Hola Leo, ¿iPhone 15?')
})

console.log(`\n${ok} passed, ${failed} failed`)
if (failed) process.exit(1)
