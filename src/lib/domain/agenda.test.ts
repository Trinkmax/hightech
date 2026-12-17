// node --experimental-strip-types src/lib/domain/agenda.test.ts
import assert from 'node:assert/strict'
import {
  addDays, agendaConfig, dayKey, daySlots, decodeAction, dueReminder, encodeAction, freeSlots, hhmm, longDay, slotTitle, toIcs,
  TURNO_TEXT, weekday, weekStart, whenText, windowOpen, zoned,
} from './agenda.ts'

const TZ = 'America/Argentina/Cordoba' // siempre UTC−3
let ok = 0
let failed = 0
function test(name: string, fn: () => void) {
  try { fn(); ok++; console.log('PASS ', name) } catch (e) { failed++; console.log('FAIL ', name, '\n     ', (e as Error).message) }
}
/** «2026-12-17 18:30» en la hora del local. El 17/12/2026 es jueves; el 20 es domingo. */
const at = (s: string) => zoned(s.slice(0, 10), s.slice(11), TZ)
const iso = (s: string) => new Date(at(s)).toISOString()
const cfg = agendaConfig(null)

test('configuración de fábrica: lunes a sábado de 10 a 20, turnos cada 30 min, recordatorios prendidos', () => {
  assert.equal(cfg.hours['0'].open, false)
  assert.equal(cfg.hours['3'].ranges[0].from, '10:00')
  assert.equal(cfg.slot, 30)
  assert.equal(cfg.capacity, 1)
  assert.equal(cfg.customerBooking, 'confirm')
  assert.equal(cfg.reminders.enabled, true)
  assert.equal(cfg.reminders.hoursBefore, 2)
  const c = agendaConfig({ slot: 3, capacity: 0, hours: { '1': { open: true, ranges: [{ from: '18:00', to: '09:00' }] } }, reminders: { hours_before: null } })
  assert.equal(c.slot, 5, 'acota lo absurdo')
  assert.equal(c.capacity, 1)
  assert.equal(c.hours['1'].open, false, 'un rango al revés no abre el día')
  assert.equal(c.reminders.hoursBefore, 0)
})

test('la hora del local no depende de la máquina', () => {
  assert.equal(iso('2026-12-17 18:30'), '2026-12-17T21:30:00.000Z')
  assert.equal(dayKey(at('2026-12-17 23:30'), TZ), '2026-12-17')
  assert.equal(hhmm(at('2026-12-17 09:05'), TZ), '09:05')
  assert.equal(new Date(zoned('2026-03-09', '10:00', 'America/New_York')).toISOString(), '2026-03-09T14:00:00.000Z', 'con horario de verano')
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(weekday('2026-12-20'), 0)
  assert.equal(weekStart('2026-12-20'), '2026-12-14', 'la semana arranca el lunes')
  assert.equal(longDay('2026-12-18'), 'Viernes 18 de diciembre')
})

test('horarios del día con lugares libres y lo que ya pasó', () => {
  const now = at('2026-12-17 12:10')
  const busy = [{ id: 'a', starts_at: iso('2026-12-17 15:00'), ends_at: iso('2026-12-17 15:30'), status: 'confirmed' }]
  const slots = daySlots(cfg, TZ, '2026-12-17', busy, now, { notice: 60 })
  assert.equal(slots.length, 20, 'de 10 a 20 cada 30 minutos')
  assert.equal(slots.find((s) => s.label === '15:00')?.free, 0)
  assert.equal(slots.find((s) => s.label === '15:30')?.free, 1)
  assert.equal(slots.find((s) => s.label === '13:00')?.late, true, 'menos de una hora de anticipación')
  assert.equal(slots.find((s) => s.label === '13:30')?.late, false)
  assert.equal(daySlots(cfg, TZ, '2026-12-17', busy, now, { except: 'a' }).find((s) => s.label === '15:00')?.free, 1, 'al moverlo, no se cuenta a sí mismo')
  assert.equal(daySlots(cfg, TZ, '2026-12-20', busy, now).length, 0, 'el domingo está cerrado')
  const long = daySlots(cfg, TZ, '2026-12-17', [], now, { minutes: 60 })
  assert.equal(long.at(-1)?.label, '19:00', 'uno de una hora no puede empezar 19:30')
  const held = [{ starts_at: iso('2026-12-17 16:00'), ends_at: iso('2026-12-17 16:30'), status: 'pending', hold_until: new Date(now - 60_000).toISOString() }]
  assert.equal(daySlots(cfg, TZ, '2026-12-17', held, now).find((s) => s.label === '16:00')?.free, 1, 'una reserva vencida libera el lugar')
})

test('horarios para ofrecer: repartidos y como mucho 10', () => {
  const now = at('2026-12-17 18:20')
  const list = freeSlots(cfg, TZ, [], now)
  assert.ok(!freeSlots(cfg, TZ, [], at('2026-12-17 18:40')).some((s) => s.day === '2026-12-17'), 'a las 18:40 ya no hay nada hoy (una hora de anticipación)')
  assert.ok(list.length <= 10)
  assert.equal(list[0].day, '2026-12-17', 'hoy todavía queda 19:30 (con una hora de anticipación)')
  assert.equal(list[0].label, '19:30')
  assert.ok(!list.some((s) => s.day === '2026-12-20'), 'el domingo no se ofrece')
  const tomorrow = list.filter((s) => s.day === '2026-12-18').map((s) => s.label)
  assert.deepEqual(tomorrow, ['10:00', '15:00', '19:30'], 'mañana, tarde y última hora')
})

test('textos de las fechas', () => {
  const now = at('2026-12-17 12:00')
  assert.equal(whenText(at('2026-12-17 17:30'), TZ, now), 'hoy a las 17:30')
  assert.equal(whenText(at('2026-12-18 17:30'), TZ, now), 'mañana viernes a las 17:30')
  assert.equal(whenText(at('2026-12-22 10:00'), TZ, now), 'el martes 22 a las 10:00')
  assert.equal(whenText(at('2027-01-05 10:00'), TZ, now), 'el martes 5 de enero a las 10:00')
  assert.equal(slotTitle(at('2026-12-22 10:00'), TZ, now), 'Mar 22 · 10:00')
  assert.ok(slotTitle(at('2026-12-18 17:30'), TZ, now).length <= 24)
})

test('recordatorios: el día antes y unas horas antes, nunca de noche', () => {
  const appt = { starts_at: iso('2026-12-19 17:30'), status: 'confirmed', created_at: iso('2026-12-17 11:00'), reminded_day_at: null, reminded_hours_at: null }
  assert.equal(dueReminder(appt, cfg, TZ, at('2026-12-18 17:00')), null, 'todavía falta más de un día')
  assert.equal(dueReminder(appt, cfg, TZ, at('2026-12-18 17:40')), 'day')
  assert.equal(dueReminder({ ...appt, reminded_day_at: iso('2026-12-18 17:40') }, cfg, TZ, at('2026-12-19 14:00')), null)
  assert.equal(dueReminder({ ...appt, reminded_day_at: iso('2026-12-18 17:40') }, cfg, TZ, at('2026-12-19 15:40')), 'hours')
  const morning = { ...appt, starts_at: iso('2026-12-19 10:00') }
  assert.equal(dueReminder(morning, cfg, TZ, at('2026-12-18 22:00')), null, 'de noche no sale')
  assert.equal(dueReminder(morning, cfg, TZ, at('2026-12-19 09:00')), 'hours', 'a la mañana sale el de las horas, no el del día')
  const late = { ...appt, created_at: iso('2026-12-19 15:00') }
  assert.equal(dueReminder(late, cfg, TZ, at('2026-12-19 15:45')), null, 'agendado hace un rato: no hace falta recordarlo')
  assert.equal(dueReminder({ ...appt, status: 'cancelled' }, cfg, TZ, at('2026-12-19 15:40')), null)
  assert.equal(dueReminder(appt, agendaConfig({ reminders: { enabled: false } }), TZ, at('2026-12-19 15:40')), null)
  assert.equal(windowOpen(iso('2026-12-18 17:00'), at('2026-12-19 10:00')), true)
  assert.equal(windowOpen(iso('2026-12-18 10:00'), at('2026-12-19 10:00')), false)
})

test('botones: ida y vuelta, y lo raro no se interpreta', () => {
  const pick = encodeAction({ kind: 'pick', at: at('2026-12-18 17:30'), service: 'retiro' })
  assert.deepEqual(decodeAction(pick), { kind: 'pick', at: at('2026-12-18 17:30'), service: 'retiro' })
  const id = '6f1c2a54-9a8b-4c3d-8e7f-0a1b2c3d4e5f'
  assert.deepEqual(decodeAction(encodeAction({ kind: 'ok', id })), { kind: 'ok', id })
  assert.equal(decodeAction('turno:ok:1 or 1=1'), null)
  assert.equal(decodeAction('otra:cosa'), null)
  assert.equal(decodeAction(null), null)
})

test('textos para el cliente', () => {
  const t = TURNO_TEXT.booked({ firstName: 'Agus', when: 'mañana viernes a las 17:30', service: 'Retiro de compra', org: 'HighTech', address: 'Av. Colón 1234' })
  assert.equal(t, '¡Hola Agus! Te agendé un turno para *mañana viernes a las 17:30* en HighTech (retiro de compra).\n📍 Av. Colón 1234\n¿Me lo confirmás?')
  assert.ok(!TURNO_TEXT.confirmed({ when: 'hoy a las 18:00', org: 'HighTech' }).includes('📍'), 'sin dirección no hay renglón vacío')
})

test('calendario de Apple: formato válido, comas escapadas y renglones cortos', () => {
  const ics = toIcs('Turnos · HighTech', [{
    uid: 'x@fonos', start: at('2026-12-18 17:30'), end: at('2026-12-18 18:00'), title: 'Agus · Retiro de compra',
    description: 'iPhone 17 Pro, 256GB; con funda\nTel: +54 9 351 555', location: 'Av. Colón 1234, Córdoba',
  }], { tz: TZ, alarmMinutes: 15, now: at('2026-12-17 12:00') })
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'))
  assert.ok(ics.includes('DTSTART:20261218T203000Z'))
  assert.ok(ics.includes('DESCRIPTION:iPhone 17 Pro\\, 256GB\\; con funda\\nTel: +54 9 351 555'))
  assert.ok(ics.includes('TRIGGER:-PT15M'))
  assert.ok(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75), 'ningún renglón pasa de 75 bytes')
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'))
})

console.log(`\n${ok} passed, ${failed} failed`)
if (failed) process.exit(1)
