// ⚠️ COPIA GENERADA de src/lib/domain/agenda.ts — no editar acá. Correr: npm run sync:shared
// =============================================================================
// Turnos: los horarios del local, los lugares libres, cuándo sale cada
// recordatorio, los textos que le llegan al cliente por WhatsApp (con sus
// botones) y el calendario para Apple (iCalendar).
//
// PURO y compartido: lo usan la app (Agenda, el chat) y la función fonos-agenda
// (`npm run sync:shared` lo copia a supabase/functions/_shared/). El «ahora» y
// la zona horaria entran siempre por parámetro; nada lee el reloj por su cuenta.
// =============================================================================

export interface Range {
  /** «10:00» */
  from: string
  to: string
}

export interface DayHours {
  open: boolean
  ranges: Range[]
}

export interface ServiceDef {
  key: string
  name: string
  minutes: number
  /** Un color del sistema («green», «orange»…). */
  color: string
  /** bag · device · swap · wrench · star */
  icon?: string
}

export interface ReminderTemplate {
  /** El nombre con que Meta la aprobó. */
  name: string
  language: string
  /** El texto aprobado: {{1}} nombre, {{2}} local, {{3}} día, {{4}} hora. */
  body: string
}

export interface ReminderSettings {
  enabled?: boolean
  /** Un día antes (24 h). */
  day_before?: boolean
  /** Horas antes del turno; null o 0: no. */
  hours_before?: number | null
  /** Para cuando pasaron 24 h desde el último mensaje del cliente (regla de Meta). */
  template?: ReminderTemplate | null
}

export type CustomerBooking = 'off' | 'confirm' | 'approve'

/** Como se guarda en organizations.settings.agenda. */
export interface AgendaSettings {
  enabled?: boolean
  /** «0» domingo … «6» sábado. */
  hours?: Record<string, DayHours>
  /** Cada cuántos minutos empieza un turno. */
  slot?: number
  /** Cuántos turnos entran a la misma hora (la base lo respeta). */
  capacity?: number
  services?: ServiceDef[]
  /** off: sólo agenda el local · confirm: el cliente elige y confirma · approve: el cliente elige y el local lo aprueba. */
  customer_booking?: CustomerBooking
  /** Cuando alguien pide un turno por WhatsApp, se le mandan los horarios libres solos. */
  auto_offer?: boolean
  /** Cuántos días para adelante puede elegir un cliente. */
  days_ahead?: number
  /** Anticipación mínima (minutos) para que un cliente elija un horario. */
  min_notice?: number
  reminders?: ReminderSettings
}

export interface AgendaConfig {
  enabled: boolean
  hours: Record<string, DayHours>
  slot: number
  capacity: number
  services: ServiceDef[]
  customerBooking: CustomerBooking
  autoOffer: boolean
  daysAhead: number
  minNotice: number
  reminders: { enabled: boolean; dayBefore: boolean; hoursBefore: number; template: ReminderTemplate | null }
}

export const DEFAULT_SERVICES: ServiceDef[] = [
  { key: 'retiro', name: 'Retiro de compra', minutes: 20, color: 'green', icon: 'bag' },
  { key: 'visita', name: 'Ver equipos', minutes: 30, color: 'blue', icon: 'device' },
  { key: 'canje', name: 'Tasación y canje', minutes: 30, color: 'orange', icon: 'swap' },
  { key: 'tecnico', name: 'Servicio técnico', minutes: 30, color: 'pink', icon: 'wrench' },
]

const WEEK: DayHours = { open: true, ranges: [{ from: '10:00', to: '20:00' }] }
export const DEFAULT_HOURS: Record<string, DayHours> = {
  '0': { open: false, ranges: [] },
  '1': WEEK, '2': WEEK, '3': WEEK, '4': WEEK, '5': WEEK, '6': WEEK,
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/
const clampN = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback
}

/** Lo guardado, completo y dentro de lo razonable (viene de un jsonb: puede faltar cualquier cosa). */
export function agendaConfig(s: AgendaSettings | null | undefined): AgendaConfig {
  const hours: Record<string, DayHours> = {}
  for (let d = 0; d < 7; d++) {
    const raw = s?.hours?.[String(d)] ?? DEFAULT_HOURS[String(d)]
    const ranges = (Array.isArray(raw?.ranges) ? raw.ranges : [])
      .filter((r) => HHMM.test(r?.from ?? '') && HHMM.test(r?.to ?? '') && toMin(r.from) < toMin(r.to))
      .sort((a, b) => toMin(a.from) - toMin(b.from))
    hours[String(d)] = { open: raw?.open === true && ranges.length > 0, ranges }
  }
  const services = (Array.isArray(s?.services) && s.services.length ? s.services : DEFAULT_SERVICES)
    .filter((x) => x && typeof x.key === 'string' && x.key.trim() && typeof x.name === 'string' && x.name.trim())
    .map((x) => ({ key: x.key.trim().slice(0, 40), name: x.name.trim().slice(0, 40), minutes: clampN(x.minutes, 5, 240, 30), color: x.color || 'blue', icon: x.icon }))
  const r = s?.reminders ?? {}
  const template = r.template?.name?.trim() ? { name: r.template.name.trim(), language: r.template.language?.trim() || 'es_AR', body: r.template.body ?? '' } : null
  return {
    enabled: s?.enabled !== false,
    hours,
    slot: clampN(s?.slot, 5, 120, 30),
    capacity: clampN(s?.capacity, 1, 50, 1),
    services: services.length ? services : DEFAULT_SERVICES,
    customerBooking: s?.customer_booking === 'off' || s?.customer_booking === 'approve' ? s.customer_booking : 'confirm',
    autoOffer: s?.auto_offer === true,
    daysAhead: clampN(s?.days_ahead, 1, 60, 7),
    minNotice: clampN(s?.min_notice, 0, 24 * 60, 60),
    reminders: {
      // Prendidos salvo que el local los apague.
      enabled: r.enabled !== false,
      dayBefore: r.day_before !== false,
      hoursBefore: r.hours_before === null ? 0 : clampN(r.hours_before ?? 2, 0, 12, 2),
      template,
    },
  }
}

export function serviceOf(cfg: AgendaConfig, key: string | null | undefined): ServiceDef {
  return cfg.services.find((s) => s.key === key) ?? { key: key || 'visita', name: key ? key.charAt(0).toUpperCase() + key.slice(1) : 'Turno', minutes: cfg.slot, color: 'blue' }
}

// ── La hora del local ────────────────────────────────────────────────────────
export function toMin(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}
export function fromMin(min: number): string {
  const h = Math.floor(min / 60)
  const m = min % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

const formats = new Map<string, Intl.DateTimeFormat>()
export interface Wall { y: number; m: number; d: number; hh: number; mm: number; dow: number }

/** La fecha y la hora que marca un reloj del local en ese instante. */
export function wall(ms: number, tz: string): Wall {
  let f = formats.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' })
    formats.set(tz, f)
  }
  const p: Record<string, string> = {}
  for (const x of f.formatToParts(ms)) if (x.type !== 'literal') p[x.type] = x.value
  const dows: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
  return { y: Number(p.year), m: Number(p.month), d: Number(p.day), hh: Number(p.hour) % 24, mm: Number(p.minute), dow: dows[p.weekday] ?? 0 }
}

function offsetAt(ms: number, tz: string): number {
  const w = wall(ms, tz)
  return Date.UTC(w.y, w.m - 1, w.d, w.hh, w.mm) - Math.floor(ms / 60_000) * 60_000
}

/** El instante en que un reloj del local marca ese día y esa hora. */
export function zoned(day: string, hhmm: string, tz: string): number {
  const [y, m, d] = day.split('-').map(Number)
  const guess = Date.UTC(y, m - 1, d, Math.floor(toMin(hhmm) / 60), toMin(hhmm) % 60)
  const first = guess - offsetAt(guess, tz)
  const second = guess - offsetAt(first, tz)
  return second
}

/** «2026-12-18» del instante, en la hora del local. */
export function dayKey(ms: number, tz: string): string {
  const w = wall(ms, tz)
  return `${w.y}-${String(w.m).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`
}

/** 0 domingo … 6 sábado. */
export function weekday(day: string): number {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

/** El lunes de la semana de ese día. */
export function weekStart(day: string): string {
  const w = weekday(day)
  return addDays(day, w === 0 ? -6 : 1 - w)
}

// ── Palabras ─────────────────────────────────────────────────────────────────
export const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
export const DIAS_CORTOS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb']
export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)

/** «17:30» */
export function hhmm(ms: number, tz: string): string {
  const w = wall(ms, tz)
  return `${String(w.hh).padStart(2, '0')}:${String(w.mm).padStart(2, '0')}`
}

/** «hoy» · «mañana» · «el jueves 18» · «el jueves 18 de diciembre» (si es de otro mes). */
export function dayPhrase(ms: number, tz: string, now: number): string {
  const day = dayKey(ms, tz)
  const today = dayKey(now, tz)
  if (day === today) return 'hoy'
  if (day === addDays(today, 1)) return `mañana ${DIAS[weekday(day)]}`
  const w = wall(ms, tz)
  const same = wall(now, tz).m === w.m
  return `el ${DIAS[weekday(day)]} ${w.d}${same ? '' : ` de ${MESES[w.m - 1]}`}`
}

/** «mañana jueves 18 a las 17:30» */
export function whenText(ms: number, tz: string, now: number): string {
  return `${dayPhrase(ms, tz, now)} a las ${hhmm(ms, tz)}`
}

/** «Jue 18 · 17:30»: entra en los 24 caracteres de una fila de WhatsApp. */
export function slotTitle(ms: number, tz: string, now: number): string {
  const day = dayKey(ms, tz)
  const today = dayKey(now, tz)
  const name = day === today ? 'Hoy' : day === addDays(today, 1) ? 'Mañana' : `${cap(DIAS_CORTOS[weekday(day)])} ${wall(ms, tz).d}`
  return `${name} · ${hhmm(ms, tz)}`
}

/** «Jueves 18 de diciembre» */
export function longDay(day: string): string {
  const [, m, d] = day.split('-').map(Number)
  return `${cap(DIAS[weekday(day)])} ${d} de ${MESES[m - 1]}`
}

/** El próximo cierre del local: hoy si todavía falta (media hora o más); si no, el del próximo día que abre. */
export function nextClose(cfg: AgendaConfig, tz: string, now: number): number | null {
  for (let i = 0; i < 8; i++) {
    const day = addDays(dayKey(now, tz), i)
    const h = cfg.hours[String(weekday(day))]
    if (!h?.open || !h.ranges.length) continue
    const close = zoned(day, h.ranges[h.ranges.length - 1].to, tz)
    if (close > now + 30 * 60_000) return close
  }
  return null
}

// ── Lugares libres ───────────────────────────────────────────────────────────
export interface BusyLike {
  id?: string
  starts_at: string
  ends_at: string
  status: string
  hold_until?: string | null
}

/** ¿Ocupa lugar? Los confirmados, y los pendientes cuya reserva sigue vigente. */
export function occupies(a: BusyLike, now: number): boolean {
  return a.status === 'confirmed' || (a.status === 'pending' && (!a.hold_until || Date.parse(a.hold_until) > now))
}

export interface Slot {
  /** El instante en que empieza. */
  at: number
  day: string
  label: string
  /** Lugares que quedan (0 = lleno). */
  free: number
  /** Ya pasó o está demasiado cerca para que lo elija un cliente. */
  late: boolean
}

/** Los horarios de un día, con cuántos lugares le quedan a cada uno. */
export function daySlots(
  cfg: AgendaConfig, tz: string, day: string, busy: BusyLike[], now: number,
  opts: { minutes?: number; except?: string | null; notice?: number } = {},
): Slot[] {
  const hours = cfg.hours[String(weekday(day))]
  if (!hours?.open) return []
  const minutes = opts.minutes ?? cfg.slot
  const notice = (opts.notice ?? 0) * 60_000
  const live = busy.filter((a) => a.id !== opts.except && occupies(a, now))
  const out: Slot[] = []
  for (const r of hours.ranges) {
    for (let t = toMin(r.from); t + minutes <= toMin(r.to); t += cfg.slot) {
      const at = zoned(day, fromMin(t), tz)
      const end = at + minutes * 60_000
      const taken = live.filter((a) => Date.parse(a.starts_at) < end && Date.parse(a.ends_at) > at).length
      out.push({ at, day, label: fromMin(t), free: Math.max(0, cfg.capacity - taken), late: at < now + notice })
    }
  }
  return out
}

/**
 * Los próximos horarios para ofrecerle a un cliente: hasta `perDay` por día
 * (repartidos entre la mañana y la tarde) y `max` en total. WhatsApp muestra
 * como mucho 10 opciones en una lista.
 */
export function freeSlots(
  cfg: AgendaConfig, tz: string, busy: BusyLike[], now: number,
  opts: { minutes?: number; perDay?: number; max?: number; days?: number } = {},
): Slot[] {
  const perDay = opts.perDay ?? 3
  const max = opts.max ?? 10
  const days = opts.days ?? cfg.daysAhead
  const today = dayKey(now, tz)
  const out: Slot[] = []
  for (let i = 0; i <= days && out.length < max; i++) {
    const day = addDays(today, i)
    const open = daySlots(cfg, tz, day, busy, now, { minutes: opts.minutes, notice: cfg.minNotice }).filter((s) => s.free > 0 && !s.late)
    if (!open.length) continue
    // Repartidos: el primero, alguno del medio y el último, no tres seguidos.
    const pick: Slot[] = []
    const want = Math.min(perDay, open.length)
    for (let k = 0; k < want; k++) pick.push(open[Math.round((k * (open.length - 1)) / Math.max(1, want - 1))])
    for (const s of [...new Set(pick)]) if (out.length < max) out.push(s)
  }
  return out
}

// ── Recordatorios ────────────────────────────────────────────────────────────
export type ReminderKind = 'day' | 'hours'

export interface ReminderLike {
  starts_at: string
  status: string
  created_at: string
  reminded_day_at: string | null
  reminded_hours_at: string | null
}

const H = 3_600_000

/**
 * El recordatorio que toca ahora, si hay uno. El del día anterior sale desde 24 h
 * antes (si el turno se agendó con más anticipación) y el de las horas, desde
 * `hoursBefore` horas antes. Nunca de noche: entre las 21 y las 9 no sale nada.
 */
export function dueReminder(a: ReminderLike, cfg: AgendaConfig, tz: string, now: number): ReminderKind | null {
  const r = cfg.reminders
  if (!cfg.enabled || !r.enabled || a.status !== 'confirmed') return null
  const start = Date.parse(a.starts_at)
  const created = Date.parse(a.created_at)
  if (!(start > now + 10 * 60_000)) return null
  const hour = wall(now, tz).hh
  if (hour < 9 || hour >= 21) return null
  const hoursAt = r.hoursBefore > 0 ? start - r.hoursBefore * H : null
  if (hoursAt !== null && !a.reminded_hours_at && now >= hoursAt && created <= hoursAt - 60 * 60_000) return 'hours'
  if (r.dayBefore && !a.reminded_day_at && now >= start - 24 * H && created <= start - 24 * H) {
    // Si ya está muy cerca, alcanza con el de las horas.
    if (hoursAt === null || now < hoursAt - 60 * 60_000) return 'day'
  }
  return null
}

/** ¿Se le puede escribir texto libre? Meta lo deja hasta 24 h después de su último mensaje. */
export function windowOpen(lastInboundAt: string | null | undefined, now: number): boolean {
  return !!lastInboundAt && now - Date.parse(lastInboundAt) < 24 * H - 10 * 60_000
}

// ── Botones de WhatsApp ──────────────────────────────────────────────────────
// El id de cada botón o fila dice qué hacer. Lo lee el webhook cuando el cliente toca.
export type TurnoAction =
  | { kind: 'pick'; at: number; service: string }
  | { kind: 'ok'; id: string }
  | { kind: 'change'; id: string }
  | { kind: 'cancel'; id: string }
  | { kind: 'more' }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function encodeAction(a: TurnoAction): string {
  if (a.kind === 'pick') return `turno:pick:${a.at}:${a.service.replace(/[^a-z0-9_-]/gi, '').slice(0, 40)}`
  if (a.kind === 'more') return 'turno:more'
  return `turno:${a.kind}:${a.id}`
}

export function decodeAction(id: string | null | undefined): TurnoAction | null {
  const parts = (id ?? '').trim().split(':')
  if (parts[0] !== 'turno') return null
  if (parts[1] === 'pick') {
    const at = Number(parts[2])
    return Number.isFinite(at) && at > 0 ? { kind: 'pick', at, service: parts[3] || 'visita' } : null
  }
  if (parts[1] === 'more') return { kind: 'more' }
  if ((parts[1] === 'ok' || parts[1] === 'change' || parts[1] === 'cancel') && UUID.test(parts[2] ?? '')) return { kind: parts[1], id: parts[2].toLowerCase() }
  return null
}

// ── Lo que le llega al cliente ───────────────────────────────────────────────
export interface TurnoTextInput {
  firstName?: string | null
  /** «mañana jueves 18 a las 17:30» */
  when: string
  service?: string | null
  org: string
  address?: string | null
}

const hola = (n?: string | null) => (n ? `¡Hola ${n}!` : '¡Hola!')
const donde = (t: TurnoTextInput) => (t.address ? `\n📍 ${t.address}` : '')

export const TURNO_TEXT = {
  /** El local agendó: se le avisa y se le pide que confirme. */
  booked: (t: TurnoTextInput) =>
    `${hola(t.firstName)} Te agendé un turno para *${t.when}* en ${t.org}${t.service ? ` (${t.service.toLowerCase()})` : ''}.${donde(t)}\n¿Me lo confirmás?`,
  /** Eligió un horario de la lista: falta que confirme. */
  picked: (t: TurnoTextInput) => `Elegiste *${t.when}*. ¿Lo confirmamos?`,
  /** Quedó confirmado. */
  confirmed: (t: TurnoTextInput) => `¡Listo, te esperamos *${t.when}* en ${t.org}!${donde(t)}\nSi no podés venir, avisanos por acá.`,
  /** El local tiene que aprobarlo. */
  waiting: () => '¡Gracias! En un ratito te confirmamos el turno.',
  moved: (t: TurnoTextInput) => `${hola(t.firstName)} Te pasamos el turno a *${t.when}*.${donde(t)}\n¿Te queda bien?`,
  cancelled: (t: TurnoTextInput) => `${hola(t.firstName)} Cancelamos tu turno de ${t.when}. Si querés, elegimos otro horario.`,
  remindDay: (t: TurnoTextInput) => `${hola(t.firstName)} Te recordamos tu turno de *${t.when}* en ${t.org}.${donde(t)}\n¿Nos confirmás?`,
  remindHours: (t: TurnoTextInput) => `${hola(t.firstName)} Te esperamos *${t.when}* en ${t.org}.${donde(t)}`,
  offer: () => 'Elegí el horario que te quede mejor 👇',
  taken: () => 'Uy, ese horario se acaba de ocupar. Elegí otro 👇',
  none: () => 'Esta semana no nos quedan turnos libres. Escribinos y lo coordinamos.',
}

// ── Calendario (iCalendar, para el de Apple) ─────────────────────────────────
export interface IcsEvent {
  uid: string
  start: number
  end: number
  title: string
  description?: string | null
  location?: string | null
  status?: 'CONFIRMED' | 'TENTATIVE' | 'CANCELLED'
  updated?: number
  url?: string | null
}

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
const escIcs = (t: string) => t.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')

/** Corta los renglones de más de 75 bytes, como pide el formato (sin partir una letra). */
function fold(line: string): string {
  const enc = new TextEncoder()
  if (enc.encode(line).length <= 75) return line
  const out: string[] = []
  let cur = ''
  for (const ch of line) {
    if (enc.encode(cur + ch).length > (out.length ? 74 : 75)) {
      out.push(cur)
      cur = ch
    } else cur += ch
  }
  if (cur) out.push(cur)
  return out.join('\r\n ')
}

export function toIcs(name: string, events: IcsEvent[], opts: { tz?: string; refreshMinutes?: number; alarmMinutes?: number; now?: number } = {}): string {
  const now = opts.now ?? Date.now()
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//fonOS//Turnos//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${escIcs(name)}`,
    ...(opts.tz ? [`X-WR-TIMEZONE:${opts.tz}`] : []),
    `REFRESH-INTERVAL;VALUE=DURATION:PT${opts.refreshMinutes ?? 15}M`,
    `X-PUBLISHED-TTL:PT${opts.refreshMinutes ?? 15}M`,
  ]
  for (const e of events) {
    lines.push(
      'BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${stamp(e.updated ?? now)}`, `DTSTART:${stamp(e.start)}`, `DTEND:${stamp(e.end)}`,
      `SUMMARY:${escIcs(e.title)}`,
      ...(e.description ? [`DESCRIPTION:${escIcs(e.description)}`] : []),
      ...(e.location ? [`LOCATION:${escIcs(e.location)}`] : []),
      ...(e.url ? [`URL:${e.url}`] : []),
      `STATUS:${e.status ?? 'CONFIRMED'}`,
    )
    if (opts.alarmMinutes && e.status !== 'CANCELLED') {
      lines.push('BEGIN:VALARM', `TRIGGER:-PT${opts.alarmMinutes}M`, 'ACTION:DISPLAY', `DESCRIPTION:${escIcs(e.title)}`, 'END:VALARM')
    }
    lines.push('END:VEVENT')
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}
