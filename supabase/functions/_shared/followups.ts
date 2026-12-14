// ⚠️ COPIA GENERADA de src/lib/chats/followups.ts — no editar acá. Correr: npm run sync:shared
// Seguimientos («toques»): qué hacer cuando le contestamos a alguien y no
// escribió más. Código puro: lo usan la app (para mostrar cuándo es el próximo
// toque) y la función fonos-followup (para mandarlo). El «ahora» entra siempre
// por parámetro.
//
// Reglas que no se negocian:
//  · Si la persona contesta o compra, se corta solo (lo hace la base).
//  · Meta sólo deja escribir texto libre hasta 24 h después del último mensaje
//    del cliente. Pasado eso: plantilla aprobada, o lo manda una persona.
//  · Nada fuera de horario, ni a quien dijo que no, ni por un reclamo.

import { esCierreDeCharla } from './pending.ts'

export type TouchGoal = 'seen' | 'doubts' | 'goodbye' | 'own'

export interface TouchTemplate {
  /** El nombre con que Meta la aprobó. */
  name: string
  language: string
  /** El texto aprobado, para mostrarlo en el chat. {{1}} = nombre, {{2}} = producto. */
  body: string
}

export interface TouchStep {
  /** Horas desde nuestro último mensaje. */
  hours: number
  goal: TouchGoal
  /** Sólo con goal «own»: el texto del dueño. {nombre} y {producto} se completan solos. */
  text?: string
  template?: TouchTemplate | null
}

/** Como se guarda en organizations.settings.followups. */
export interface FollowUpSettings {
  enabled?: boolean
  /** 'review': cada toque se aprueba en Por responder. 'auto': sale solo. */
  mode?: 'review' | 'auto'
  steps?: TouchStep[]
  /** Horario permitido, en horas locales (10.5 = 10:30). */
  from?: number
  to?: number
  sundays?: boolean
}

export interface FollowUpConfig {
  enabled: boolean
  mode: 'review' | 'auto'
  steps: TouchStep[]
  from: number
  to: number
  sundays: boolean
}

export const MAX_STEPS = 5
export const DEFAULT_STEPS: TouchStep[] = [
  { hours: 3, goal: 'seen' },
  { hours: 21, goal: 'doubts' },
  { hours: 72, goal: 'goodbye' },
]

export const GOAL_LABEL: Record<TouchGoal, string> = {
  seen: 'Preguntar si pudo verlo',
  doubts: 'Sacarle las dudas',
  goodbye: 'Último toque, sin insistir',
  own: 'Un mensaje tuyo',
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
const WINDOW = 24 * HOUR
/** Aire antes de que se cierre la ventana de Meta. */
const WINDOW_MARGIN = 20 * MINUTE
/** Entre un toque y el siguiente, como mínimo. */
const MIN_GAP = 2 * HOUR
/** La tarea corre cada 10 minutos: lo que vence antes de la próxima vuelta ya se puede mandar. */
const TOLERANCE = 12 * MINUTE

const clamp = (n: unknown, min: number, max: number, fallback: number) => {
  const v = Number(n)
  return Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback
}

/** Lo guardado, completo y dentro de lo razonable (viene de un jsonb: puede faltar cualquier cosa). */
export function followUpConfig(s: FollowUpSettings | null | undefined): FollowUpConfig {
  const raw = Array.isArray(s?.steps) ? s.steps : DEFAULT_STEPS
  const steps = raw
    .filter((x): x is TouchStep => !!x && Number.isFinite(Number(x.hours)))
    .map((x) => ({
      hours: clamp(x.hours, 1, 24 * 30, 3),
      goal: x.goal in GOAL_LABEL ? x.goal : ('seen' as const),
      ...(x.text?.trim() ? { text: x.text.trim() } : {}),
      ...(x.template?.name?.trim() ? { template: x.template } : {}),
    }))
    .sort((a, b) => a.hours - b.hours)
    .slice(0, MAX_STEPS)
  const from = clamp(s?.from, 0, 22, 10)
  return {
    enabled: s?.enabled === true && steps.length > 0,
    mode: s?.mode === 'auto' ? 'auto' : 'review',
    steps,
    from,
    to: Math.max(from + 1, clamp(s?.to, 1, 24, 20)),
    sundays: s?.sundays === true,
  }
}

// ── La hora del local ────────────────────────────────────────────────────────
const formats = new Map<string, Intl.DateTimeFormat>()
function parts(ms: number, tz: string) {
  let f = formats.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    })
    formats.set(tz, f)
  }
  const p: Record<string, number> = {}
  for (const x of f.formatToParts(ms)) if (x.type !== 'literal') p[x.type] = Number(x.value)
  return p
}
function offset(ms: number, tz: string): number {
  const p = parts(ms, tz)
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000
}
interface Local { y: number; m: number; d: number; weekday: number; hours: number }
function local(ms: number, tz: string): Local {
  const p = parts(ms, tz)
  return {
    y: p.year, m: p.month, d: p.day,
    weekday: new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay(),
    hours: p.hour + p.minute / 60 + p.second / 3600,
  }
}
/** El instante en que en esa zona son las `hours` del día `d` (que puede pasarse del mes: 32 = 1 del otro). */
export function atLocal(y: number, m: number, d: number, hours: number, tz: string): number {
  const guess = Date.UTC(y, m - 1, d) + Math.round(hours * HOUR)
  return guess - offset(guess - offset(guess, tz), tz)
}

type Hours = Pick<FollowUpConfig, 'from' | 'to' | 'sundays'>

/** El primer momento permitido a partir de `ms`. */
export function nextOpen(ms: number, h: Hours, tz: string): number {
  let t = ms
  for (let i = 0; i < 10; i++) {
    const l = local(t, tz)
    if (l.weekday === 0 && !h.sundays) t = atLocal(l.y, l.m, l.d + 1, h.from, tz)
    else if (l.hours < h.from) return atLocal(l.y, l.m, l.d, h.from, tz)
    else if (l.hours > h.to) t = atLocal(l.y, l.m, l.d + 1, h.from, tz)
    else return t
  }
  return t
}

/** El último momento permitido hasta `ms`. */
export function lastOpen(ms: number, h: Hours, tz: string): number {
  let t = ms
  for (let i = 0; i < 10; i++) {
    const l = local(t, tz)
    if (l.weekday === 0 && !h.sundays) t = atLocal(l.y, l.m, l.d - 1, h.to, tz)
    else if (l.hours > h.to) return atLocal(l.y, l.m, l.d, h.to, tz)
    else if (l.hours < h.from) t = atLocal(l.y, l.m, l.d - 1, h.to, tz)
    else return t
  }
  return t
}

// ── Cuándo es el próximo toque ───────────────────────────────────────────────
export interface FollowUpState {
  /** Índice del próximo toque (0 = todavía no salió ninguno). */
  step: number
  /** Nuestro último mensaje, el que quedó sin respuesta. */
  anchor_at: string
  last_touch_at: string | null
  /** Una fecha elegida a mano manda sobre los pasos. */
  next_at: string | null
}

export interface TouchPlan {
  step: number
  total: number
  goal: TouchGoal
  at: number
  /** Ya se puede mandar. */
  due: boolean
  /** direct: texto libre · template: plantilla de Meta · manual: sólo a mano, desde el teléfono. */
  channel: 'direct' | 'template' | 'manual'
}

const time = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN)

export function planTouch(
  s: FollowUpState, lastInboundAt: string | null, platform: string, cfg: FollowUpConfig, tz: string, now: number,
): TouchPlan | null {
  const step = cfg.steps[s.step]
  const manual = time(s.next_at)
  if (!step && !Number.isFinite(manual)) return null

  const anchor = time(s.anchor_at)
  const inbound = time(lastInboundAt)
  const closes = Number.isFinite(inbound) ? inbound + WINDOW - WINDOW_MARGIN : -Infinity
  const touched = time(s.last_touch_at)
  const gap = Number.isFinite(touched) ? touched + MIN_GAP : -Infinity

  let at: number
  if (Number.isFinite(manual)) {
    at = Math.max(manual, now)
  } else {
    const wanted = Math.max(anchor + step.hours * HOUR, gap)
    at = nextOpen(Math.max(wanted, now), cfg, tz)
    if (at > closes && wanted <= closes + WINDOW_MARGIN) {
      // El horario lo empuja fuera de las 24 h: mejor un rato antes que perder la ventana.
      const before = lastOpen(closes, cfg, tz)
      if (before >= Math.max(gap, anchor + HOUR, now)) at = before
    }
  }
  const channel = at <= closes ? 'direct' : step?.template && platform === 'whatsapp' ? 'template' : 'manual'
  return { step: s.step, total: cfg.steps.length, goal: step?.goal ?? 'seen', at, due: at - now <= TOLERANCE, channel }
}

/** El mismo toque, pero porque una persona lo quiere hacer ya: el canal depende de esta hora, no de la prevista. */
export function planNow(
  s: FollowUpState, lastInboundAt: string | null, platform: string, cfg: FollowUpConfig, tz: string, now: number,
): TouchPlan {
  return planTouch({ ...s, next_at: new Date(now).toISOString() }, lastInboundAt, platform, cfg, tz, now)!
}

/** Ya pasó demasiado: se cierra sin insistir. */
export function isStale(s: FollowUpState, cfg: FollowUpConfig, now: number): boolean {
  const manual = time(s.next_at)
  if (Number.isFinite(manual)) return now > manual + 7 * DAY
  const last = cfg.steps.at(-1)?.hours ?? 0
  if (s.step >= cfg.steps.length) return now > Math.max(time(s.anchor_at), time(s.last_touch_at) || 0) + 5 * DAY
  return now > time(s.anchor_at) + last * HOUR + 7 * DAY
}

// ── A quién vale la pena seguir ──────────────────────────────────────────────
export interface ChatFacts {
  kind: string
  archived: boolean
  intent: string | null
  /** Lo último que escribió la persona y cuándo. */
  lastInbound: string | null
  lastInboundAt: string | null
  /** Lo último que le mandamos. */
  lastOutbound: string | null
  lastOutboundType: string | null
  /** Toques ya hechos: lo último que mandamos puede ser uno nuestro. */
  touches?: number
}

const fold = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const SAID_NO =
  /\b(no,? gracias|no me interesa|no estoy interesad|ya (?:lo |la |me )?compr[eo]|ya consegui|ya resolvi|no me escrib|no escriban|dejen? de (?:escrib|mand|molest)|no molest|me doy de baja|dar(?:me)? de baja|borr(?:a|en) mi numero)/
const SENT_SOMETHING = /(?:usd|u\$s|us\$|\$)\s*\d|\d\s*cuotas|\?/
const GOODBYE = /\b(gracias por (?:tu|la) compra|te esperamos|nos vemos|que lo disfrutes|a las ordenes|cualquier cosa (?:avis|escrib|decime))/
const COMMERCIAL = new Set(['consulta_precio', 'compra', 'canje', 'cuotas', 'seguimiento'])

export type Verdict = { ok: true } | { ok: false; reason: string }
const no = (reason: string): Verdict => ({ ok: false, reason })

/** Los motivos se muestran tal cual en la ficha del cliente. */
export function worthFollowing(f: ChatFacts): Verdict {
  if (f.kind !== 'customer') return no('No es un cliente')
  if (f.archived) return no('El chat está archivado')
  if (!f.lastInboundAt) return no('Nunca escribió')
  if (f.intent === 'soporte') return no('Es un tema de servicio técnico')
  const said = fold(f.lastInbound ?? '')
  if (SAID_NO.test(said)) return no('Dijo que no')
  if (esCierreDeCharla(f.lastInbound)) return no('Cerró la charla')
  // Si ya hubo un toque, el mensaje que se sigue pasó este filtro en su momento: no se juzga el toque.
  if (f.touches) return { ok: true }
  if (f.lastOutboundType && f.lastOutboundType !== 'text') return { ok: true }
  const sent = fold(f.lastOutbound ?? '')
  if (SENT_SOMETHING.test(sent)) return { ok: true }
  if (GOODBYE.test(sent)) return no('Ya nos despedimos')
  if (COMMERCIAL.has(f.intent ?? '')) return { ok: true }
  return no('Lo último que mandamos no espera respuesta')
}

// ── Qué decir (sin IA) ───────────────────────────────────────────────────────
const PRODUCT =
  /\b(?:iphone\s+(?:air|se(?:\s+\d)?|x[rs]?(?:\s+max)?|\d{1,2}e?)(?:\s+(?:pro\s+max|pro|plus|mini))?|airpods(?:\s+(?:pro|max))?(?:\s+\d\b)?|apple\s+watch(?:\s+(?:series\s+\d{1,2}|ultra(?:\s+\d)?|se))?|ipad(?:\s+(?:pro|air|mini))?|macbook(?:\s+(?:air|pro))?)(?![a-z0-9])/gi
const WORDS: Record<string, string> = { iphone: 'iPhone', airpods: 'AirPods', ipad: 'iPad', macbook: 'MacBook', se: 'SE', xr: 'XR', xs: 'XS', x: 'X', mini: 'mini' }

/** El último producto nombrado, bien escrito. Se busca primero en lo que mandamos nosotros. */
export function productIn(...texts: (string | null | undefined)[]): string | null {
  for (const t of texts) {
    const hit = [...(t ?? '').matchAll(PRODUCT)].at(-1)?.[0]
    if (hit) {
      return hit.toLowerCase().split(/\s+/).map((w) => WORDS[w] ?? (/^\d/.test(w) ? w : w[0].toUpperCase() + w.slice(1))).join(' ')
    }
  }
  return null
}

export interface TouchTextInput {
  goal: TouchGoal
  text?: string
  firstName: string | null
  product: string | null
  /** Para que no todos reciban la misma frase: el id del chat, por ejemplo. */
  seed: string
}

function pick(list: string[], seed: string): string {
  let h = 0
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return list[h % list.length]
}

/** El producto con su artículo: «el iPhone 16», «la MacBook Air», «los AirPods Pro». */
function withArticle(p: string): { the: string; of: string; to: string } {
  if (/^airpods/i.test(p)) return { the: `los ${p}`, of: `de los ${p}`, to: `a los ${p}` }
  if (/^macbook/i.test(p)) return { the: `la ${p}`, of: `de la ${p}`, to: `a la ${p}` }
  return { the: `el ${p}`, of: `del ${p}`, to: `al ${p}` }
}

/** {producto} en un texto del dueño: se acomoda a la palabra de antes para que la frase cierre. */
function fillProduct(text: string, p: string | null): string {
  const w = p ? withArticle(p) : { the: 'lo que consultaste', of: 'de lo que consultaste', to: 'a lo que consultaste' }
  return text.replace(/(?:(?<![\p{L}])(del?|al?|el|la|los|las|tus?|sus?|un|una|unos|unas|es[ea]|est[ea]|esos|estos) )?\{producto\}/giu, (_, before?: string) => {
    const b = before?.toLowerCase()
    const out =
      !b || /^(el|la|los|las)$/.test(b) ? w.the
        : /^del?$/.test(b) ? w.of
          : /^al?$/.test(b) ? w.to
            : `${b} ${p ?? (/a$/.test(b) ? 'consulta' : 'equipo')}`
    return before && before[0] !== before[0].toLowerCase() ? out[0].toUpperCase() + out.slice(1) : out
  })
}

/** El toque por reglas: es lo que sale si el local no cargó su clave de IA. */
export function touchText(i: TouchTextInput): string {
  const n = i.firstName?.trim() || null
  const p = i.product?.trim() || null
  const w = p ? withArticle(p) : null
  const of = w ? ` ${w.of}` : ''
  const the = w?.the ?? null
  const hi = n ? `¡Hola ${n}!` : '¡Hola!'

  if (i.goal === 'own' && i.text?.trim()) {
    return fillProduct(i.text.replace(/\s*\{nombre\}/gi, (m) => (n ? m.replace(/\{nombre\}/i, n) : '')), p).trim()
  }
  if (i.goal === 'doubts') {
    return pick([
      `${hi} ¿Te quedó alguna duda${the ? ` con ${the}` : ''}? Si querés, vemos juntos la forma de pago que más te sirva.`,
      `${hi} ¿Cómo venís${the ? ` con ${the}` : ' con lo que estuvimos viendo'}? Si te falta algún dato para decidir, decime y te lo paso.`,
    ], i.seed)
  }
  if (i.goal === 'goodbye') {
    return pick([
      `${hi} No te quiero molestar: te dejo la info por acá y cuando quieras la retomamos. ¡Gracias por escribirnos!`,
      `${hi} Te escribo por última vez para no molestarte. Si más adelante te ${the?.startsWith('los ') ? 'interesan' : 'interesa'}${the ? ` ${the}` : ''}, avisame y lo vemos.`,
    ], i.seed)
  }
  return pick([
    `${hi} ¿Pudiste ver lo que te pasé${of}? Cualquier duda te la respondo por acá.`,
    `${hi} ¿Llegaste a ver lo que te mandé${of}? Si te quedó alguna duda, decime.`,
    `${hi} ¿Pudiste mirar lo que te pasé${of}? Estoy por acá por lo que necesites.`,
  ], i.seed)
}

/** Las variables de la plantilla, en orden: {{1}} nombre, {{2}} producto. Sólo las que el texto usa. */
export function templateValues(body: string, firstName: string | null, product: string | null): string[] {
  const all = [firstName?.trim() || 'cómo estás', product?.trim() || 'lo que consultaste']
  const used = [...body.matchAll(/\{\{(\d)\}\}/g)].map((m) => Number(m[1]))
  return all.slice(0, Math.min(all.length, Math.max(0, ...used)))
}

export function renderTemplate(body: string, values: string[]): string {
  return body.replace(/\{\{(\d)\}\}/g, (_, d) => values[Number(d) - 1] ?? '')
}
