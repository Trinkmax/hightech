// =============================================================================
// fonos-agenda — los turnos por WhatsApp e Instagram (verify_jwt: false; quién
// llama se comprueba acá)
//
//  · GET /fonos-agenda/ics/<token>
//      El calendario de Apple (o cualquiera que acepte un enlace). Sin sesión:
//      el token es la llave y en la base sólo está su sha256. Si no existe, se
//      anuló o es de alguien que ya no está en el local → 404, sin pistas.
//
//  · POST {} — la vuelta programada (pg_cron, cada 10 minutos). Dirección
//    abierta: no acepta parámetros, corre como mucho una vez por minuto y sólo
//    hace lo que las reglas ya decidieron:
//      - suelta los horarios que un cliente eligió y no confirmó a tiempo;
//      - manda los recordatorios que tocan (dueReminder). Cada uno se reserva
//        antes con claim_appointment_reminder: nunca sale uno sin reserva.
//    → { ok, released, reminded, noted, throttled? }
//
//  · POST { action: 'notify', appointment_id, kind } con la sesión de un miembro
//      kind: booked · moved · cancelled · confirmed · remind
//    → { ok, sent, text, manual?, message? }
//  · POST { action: 'offer', conversation_id, service? } con la sesión de un miembro
//    → { ok, sent, text, slots?, manual?, message? }
//    `manual: true` = no pudo salir solo (pasaron 24 h sin plantilla, sin chat,
//    Meta lo rechazó): la app ofrece mandar `text` desde el teléfono.
//
//  · POST /fonos-agenda/internal — sólo nuestras funciones (firma interna):
//      { action: 'reply', org_id, conversation_id, message_id, reply } → { ok, handled }
//        el cliente tocó un botón o eligió un horario (lo manda el webhook);
//      { action: 'offer', org_id, conversation_id } → { ok, sent }
//        pidió un turno y el local ofrece los horarios solo (settings.agenda.auto_offer).
//
// Dentro de las 24 h del último mensaje del cliente sale con botones (o la lista
// de horarios); pasadas, sólo la plantilla de recordatorio que cargó el local, y
// si no hay, queda para mandarlo a mano. Los horarios libres, cuándo recordar y
// los textos salen de _shared/agenda.ts: el mismo código que usa la app.
// =============================================================================
import {
  agendaConfig,
  type AgendaConfig,
  type AgendaSettings,
  type BusyLike,
  dayKey,
  dayPhrase,
  daySlots,
  decodeAction,
  dueReminder,
  encodeAction,
  freeSlots,
  hhmm,
  type IcsEvent,
  type ReminderKind,
  serviceOf,
  slotTitle,
  toIcs,
  TURNO_TEXT,
  type TurnoTextInput,
  whenText,
  windowOpen,
} from '../_shared/agenda.ts'
import { type Caller, type Db, getSecret, requireUser, runInBackground, serviceClient } from '../_shared/clients.ts'
import { corsHeaders, preflight } from '../_shared/cors.ts'
import { errText, fail, HttpError, installRejectionGuard, isUuid, json, parseJsonObject, readBody, text } from '../_shared/http.ts'
import { readInternal } from '../_shared/internal.ts'
import {
  buttonWord,
  type Interactive,
  interactivePayloads,
  type Platform,
  replyIdOf,
  type TemplateParam,
  templatePayloads,
  type TemplateSpec,
  textPayloads,
} from '../_shared/meta-payload.ts'
import { type ChannelRef, type ConversationRef, deliver, type DeliverResult, graphCall, MAX_TEXT } from '../_shared/meta.ts'
import { nombreDePila } from '../_shared/pending.ts'

installRejectionGuard()

const DEFAULT_TZ = 'America/Argentina/Cordoba'
const MIN = 60_000
const H = 60 * MIN
/** Lo que se le guarda un horario a quien lo eligió y todavía no lo confirmó. */
const HOLD_MINUTES = 15
const LIVE = ['confirmed', 'pending']

// ── Lo que se lee de la base ─────────────────────────────────────────────────

interface Org {
  id: string
  name: string
  timezone: string
  settings: { agenda?: AgendaSettings; business?: { address?: string } }
}

interface Appt {
  id: string
  org_id: string
  contact_id: string | null
  conversation_id: string | null
  service: string
  product: string | null
  customer_name: string | null
  customer_phone: string | null
  starts_at: string
  ends_at: string
  status: string
  source: string
  hold_until: string | null
  customer_confirmed_at: string | null
  notified_at: string | null
  reminded_day_at: string | null
  reminded_hours_at: string | null
  reminder_note: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

const APPT =
  'id, org_id, contact_id, conversation_id, service, product, customer_name, customer_phone, starts_at, ends_at, status, source, hold_until, ' +
  'customer_confirmed_at, notified_at, reminded_day_at, reminded_hours_at, reminder_note, notes, created_at, updated_at'

/** El chat del turno, con lo que hace falta para escribirle. */
interface Chat extends ConversationRef {
  kind: string
  last_inbound_at: string | null
  contactName: string | null
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)
const iso = (ms: number) => new Date(ms).toISOString()
const minutesOf = (a: Pick<Appt, 'starts_at' | 'ends_at'>) => Math.max(5, Math.round((Date.parse(a.ends_at) - Date.parse(a.starts_at)) / MIN))
const isBusy = (e: unknown) => {
  const x = e as { hint?: unknown; message?: unknown } | null
  return x?.hint === 'ocupado' || /ocupado/i.test(String(x?.message ?? ''))
}

async function loadOrg(db: Db, orgId: string): Promise<Org | null> {
  const { data, error } = await db.from('organizations').select('id, name, timezone, settings').eq('id', orgId).maybeSingle()
  if (error) throw new Error(`organizations: ${errText(error)}`)
  if (!data) return null
  return {
    id: String(data.id),
    name: String(data.name ?? '').trim() || 'el local',
    timezone: String(data.timezone ?? '') || DEFAULT_TZ,
    settings: data.settings && typeof data.settings === 'object' ? data.settings : {},
  }
}

const configOf = (org: Org): AgendaConfig => agendaConfig(org.settings.agenda)

async function loadChat(db: Db, orgId: string, conversationId: string): Promise<Chat | null> {
  const { data, error } = await db
    .from('conversations')
    .select('id, org_id, channel_id, contact_id, platform, kind, last_inbound_at')
    .eq('id', conversationId)
    .eq('org_id', orgId)
    .maybeSingle()
  if (error) throw new Error(`conversations: ${errText(error)}`)
  if (!data) return null
  const contact = await db.from('contacts').select('name').eq('id', data.contact_id).eq('org_id', orgId).maybeSingle()
  return {
    id: String(data.id),
    org_id: orgId,
    channel_id: str(data.channel_id),
    contact_id: String(data.contact_id),
    platform: data.platform === 'instagram' ? 'instagram' : 'whatsapp',
    kind: String(data.kind ?? ''),
    last_inbound_at: str(data.last_inbound_at),
    contactName: str(contact.data?.name),
  }
}

async function loadAppt(db: Db, orgId: string, id: string): Promise<Appt | null> {
  const { data, error } = await db.from('appointments').select(APPT).eq('id', id).eq('org_id', orgId).maybeSingle()
  if (error) throw new Error(`appointments: ${errText(error)}`)
  return (data as unknown as Appt | null) ?? null
}

/** Los turnos que ocupan lugar en los próximos días (para saber qué horarios quedan). */
async function busyAround(db: Db, orgId: string, now: number, days: number): Promise<BusyLike[]> {
  const { data, error } = await db
    .from('appointments')
    .select('id, starts_at, ends_at, status, hold_until')
    .eq('org_id', orgId)
    .in('status', LIVE)
    .gte('ends_at', iso(now - 12 * H))
    .lt('starts_at', iso(now + (days + 2) * 24 * H))
    .limit(2000)
  if (error) throw new Error(`appointments: ${errText(error)}`)
  return (data ?? []) as BusyLike[]
}

/** Los horarios que este chat eligió y todavía no confirmó. */
async function holdsOf(db: Db, orgId: string, conversationId: string): Promise<Appt[]> {
  const { data, error } = await db
    .from('appointments')
    .select(APPT)
    .eq('org_id', orgId)
    .eq('conversation_id', conversationId)
    .eq('status', 'pending')
    .in('source', ['customer', 'ai'])
    .is('customer_confirmed_at', null)
    .limit(20)
  if (error) throw new Error(`appointments: ${errText(error)}`)
  return (data ?? []) as unknown as Appt[]
}

/** El próximo turno en pie de este chat (para los botones de plantilla, que no dicen cuál). */
async function nextOf(db: Db, chat: Chat, now: number): Promise<Appt | null> {
  const { data, error } = await db
    .from('appointments')
    .select(APPT)
    .eq('org_id', chat.org_id)
    .eq('conversation_id', chat.id)
    .in('status', LIVE)
    .gt('starts_at', iso(now))
    .order('starts_at')
    .limit(1)
  if (error) throw new Error(`appointments: ${errText(error)}`)
  return ((data ?? [])[0] as unknown as Appt | undefined) ?? null
}

/** ¿El turno es de este chat? (un id que llega en un botón no se cree sin mirar). */
const belongs = (a: Appt, chat: Chat) => a.org_id === chat.org_id && (a.conversation_id === chat.id || (!!a.contact_id && a.contact_id === chat.contact_id))
const upcoming = (a: Appt, now: number) => LIVE.includes(a.status) && Date.parse(a.starts_at) > now

// ── Qué se le dice ───────────────────────────────────────────────────────────

function words(org: Org, cfg: AgendaConfig, a: Pick<Appt, 'service' | 'starts_at' | 'customer_name'>, chat: Chat | null, now: number): TurnoTextInput {
  return {
    firstName: nombreDePila(chat?.contactName ?? a.customer_name ?? ''),
    when: whenText(Date.parse(a.starts_at), org.timezone, now),
    service: serviceOf(cfg, a.service).name,
    org: org.name,
    address: str(org.settings.business?.address),
  }
}

const confirmButtons = (id: string, ok = 'Confirmo'): Interactive => ({
  kind: 'buttons',
  buttons: [{ id: encodeAction({ kind: 'ok', id }), title: ok }, { id: encodeAction({ kind: 'change', id }), title: 'Cambiar horario' }],
})

/** Para cuando el local no deja que el cliente elija (customer_booking = off). */
const ASK_HUMAN = '¡Dale! Decinos qué día y horario te queda mejor y lo coordinamos por acá.'

// ── Mandar ───────────────────────────────────────────────────────────────────

interface Who {
  sender: 'user' | 'automation'
  sentBy?: string | null
  /** Sólo desde la app: un local que todavía no conectó Meta prueba igual (queda guardado como enviado). */
  allowSimulated: boolean
}

interface Msg {
  body: string
  interactive?: Interactive | null
  /** Pasadas las 24 h puede salir la plantilla de recordatorio, sobre este turno (agendado, movido, recordatorio). */
  template?: Appt | null
  /** El texto para mandar a mano si no sale solo (por defecto, `body`). */
  manualText?: string
}

interface Outcome {
  ok: boolean
  sent: boolean
  text: string
  manual?: boolean
  message?: string
  slots?: number
}

/** Instagram mide en bytes: se corta sin partir una letra. */
function fit(body: string, platform: Platform): string {
  const max = MAX_TEXT[platform]
  if (platform !== 'instagram') return body.slice(0, max)
  let out = body
  while (new TextEncoder().encode(out).length > max) out = out.slice(0, -1)
  return out
}

/** ¿El local ya configuró ese canal en Meta? (si no, deliver guarda el mensaje como enviado, para probar). */
async function configured(db: Db, orgId: string, platform: Platform): Promise<boolean> {
  const { data, error } = await db.from('channels').select('id').eq('org_id', orgId).eq('platform', platform).not('external_id', 'is', null).limit(1)
  if (error) throw new Error(`channels: ${errText(error)}`)
  return Boolean(data?.length)
}

function outcome(r: DeliverResult, text: string): Outcome {
  if (r.ok) return { ok: true, sent: true, text }
  // No salió (Meta lo rechazó, el canal se desconectó): queda el mensaje fallido en el chat y la app ofrece mandarlo a mano.
  return { ok: false, sent: false, manual: true, text, message: r.message ?? 'No se pudo enviar.' }
}

async function say(db: Db, org: Org, cfg: AgendaConfig, chat: Chat, m: Msg, who: Who): Promise<Outcome> {
  const now = Date.now()
  const body = fit(m.body, chat.platform)
  const manual = m.manualText ?? m.body
  const simulated = who.allowSimulated && !(await configured(db, org.id, chat.platform))
  if (simulated || windowOpen(chat.last_inbound_at, now)) {
    const r = m.interactive
      ? await deliver(db, chat, { body, build: interactivePayloads(m.interactive), type: 'interactive', meta: { interactive: m.interactive }, ...who })
      : await deliver(db, chat, { body, build: textPayloads, ...who })
    return outcome(r, manual)
  }
  if (chat.platform === 'whatsapp' && m.template && cfg.reminders.template) {
    const t = await reminderTemplate(db, org, cfg, chat, m.template, now)
    if ('problem' in t) return { ok: true, sent: false, manual: true, text: manual, message: t.problem }
    const r = await deliver(db, chat, {
      body: fit(t.text, 'whatsapp'),
      build: templatePayloads(t.spec),
      type: t.interactive ? 'interactive' : 'text',
      meta: { template: t.spec.name, ...(t.interactive ? { interactive: t.interactive } : {}) },
      ...who,
    })
    return outcome(r, manual)
  }
  return {
    ok: true,
    sent: false,
    manual: true,
    text: manual,
    message: chat.platform === 'instagram'
      ? 'Pasaron más de 24 h desde su último mensaje: Instagram ya no deja escribirle.'
      : m.template
      ? 'Pasaron más de 24 h desde su último mensaje y no hay una plantilla de recordatorio cargada (Ajustes → Turnos).'
      : 'Pasaron más de 24 h desde su último mensaje: WhatsApp sólo deja mandarle una plantilla.',
  }
}

// ── La plantilla de recordatorio (pasadas las 24 h) ──────────────────────────
// Se lee de Meta cómo es (texto, variables y botones) para mandar exactamente lo
// que espera: una variable o un botón de más y la rechaza entera. Si no se puede
// leer, va con el texto cargado en Ajustes y sin datos en los botones (así no
// falla aunque no tenga): el botón devuelve su texto, «Confirmo», y se entiende igual.

interface TemplateInfo {
  status: string
  body: string
  buttons: { type: string; text: string }[]
}

const templateCache = new Map<string, { at: number; checked: boolean; info: TemplateInfo | null }>()
const TEMPLATE_TTL = 10 * MIN

async function metaTemplate(db: Db, orgId: string, channelId: string | null, name: string, language: string): Promise<{ checked: boolean; info: TemplateInfo | null }> {
  if (!channelId) return { checked: false, info: null }
  const key = `${orgId}:${channelId}:${name}:${language}`
  const hit = templateCache.get(key)
  if (hit && Date.now() - hit.at < TEMPLATE_TTL) return hit
  let checked = false
  let info: TemplateInfo | null = null
  try {
    const { data: channel } = await db.from('channels').select('id, platform, external_id, waba_id, graph_version, status').eq('id', channelId).eq('org_id', orgId).maybeSingle()
    const waba = String(channel?.waba_id ?? '')
    const token = /^\d{5,30}$/.test(waba) ? await getSecret(db, orgId, `channel:${channelId}:token`) : null
    if (channel && token) {
      const res = await graphCall(channel as ChannelRef, token, 'GET', `${waba}/message_templates`, { name, fields: 'name,language,status,components', limit: '25' })
      if (res.ok) {
        checked = true
        const list = (Array.isArray(res.data.data) ? res.data.data : []) as Record<string, unknown>[]
        const found = list.find((t) => t.name === name && t.language === language) ?? list.find((t) => t.name === name)
        if (found) {
          const components = (Array.isArray(found.components) ? found.components : []) as Record<string, unknown>[]
          const body = components.find((c) => c.type === 'BODY')
          const buttons = components.find((c) => c.type === 'BUTTONS')
          info = {
            status: String(found.status ?? ''),
            body: typeof body?.text === 'string' ? body.text : '',
            buttons: ((Array.isArray(buttons?.buttons) ? buttons.buttons : []) as Record<string, unknown>[]).map((b) => ({ type: String(b.type ?? ''), text: String(b.text ?? '') })),
          }
        }
      } else {
        console.warn('agenda: no se pudo leer la plantilla', JSON.stringify({ org: orgId, code: res.error.code }))
      }
    }
  } catch (err) {
    console.warn('agenda: plantilla', errText(err))
  }
  const out = { at: Date.now(), checked, info }
  templateCache.set(key, out)
  return out
}

const PLACEHOLDER = /\{\{\s*([\p{L}\p{N}_]+)\s*\}\}/gu

/** Variables con nombre: se reconoce qué piden por la palabra. */
function byName(name: string, v: Record<string, string>): string {
  const n = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  if (/nombre|name|cliente/.test(n)) return v['1']
  if (/local|negocio|tienda|empresa|comercio/.test(n)) return v['2']
  if (/dia|fecha|date|day/.test(n)) return v['3']
  if (/hora|horario|time|hour/.test(n)) return v['4']
  if (/servicio|motivo|service/.test(n)) return v['5']
  if (/direccion|address|ubicacion/.test(n)) return v['6']
  return ''
}

type BuiltTemplate = { spec: TemplateSpec; text: string; interactive: Interactive | null } | { problem: string }

async function reminderTemplate(db: Db, org: Org, cfg: AgendaConfig, chat: Chat, a: Appt, now: number): Promise<BuiltTemplate> {
  const tpl = cfg.reminders.template!
  const meta = await metaTemplate(db, org.id, chat.channel_id, tpl.name, tpl.language)
  if (meta.checked && !meta.info) return { problem: `La plantilla «${tpl.name}» no está en tu cuenta de WhatsApp. Revisala en Ajustes → Turnos.` }
  if (meta.info?.status && meta.info.status !== 'APPROVED') return { problem: `Meta todavía no aprobó la plantilla «${tpl.name}».` }

  const start = Date.parse(a.starts_at)
  const t = words(org, cfg, a, chat, now)
  // {{1}} nombre · {{2}} local · {{3}} día · {{4}} hora (como dice Ajustes); {{5}} servicio · {{6}} dirección.
  const values: Record<string, string> = {
    '1': t.firstName ?? 'cliente',
    '2': org.name,
    '3': dayPhrase(start, org.timezone, now),
    '4': hhmm(start, org.timezone),
    '5': t.service ?? '',
    '6': t.address ?? '',
  }
  const body = meta.info?.body || tpl.body || ''
  const keys = [...new Set([...body.matchAll(PLACEHOLDER)].map((m) => m[1]))]
  const named = keys.some((k) => !/^\d+$/.test(k))
  const valueOf = (k: string) => (/^\d+$/.test(k) ? values[k] ?? '' : byName(k, values))
  const ordered = named ? keys : keys.sort((x, y) => Number(x) - Number(y))
  const params: TemplateParam[] = ordered.map((k) => ({ name: named ? k : null, text: valueOf(k) }))
  const rendered = body.replace(PLACEHOLDER, (_m, k: string) => valueOf(k) || '-').trim() || `[Plantilla ${tpl.name}]`

  // Cada botón de respuesta rápida devuelve qué hacer con ESTE turno.
  const quick = (meta.info?.buttons ?? []).map((b) => {
    if (b.type !== 'QUICK_REPLY') return null
    const word = buttonWord(b.text) ?? 'ok'
    return { id: encodeAction(word === 'change' ? { kind: 'change', id: a.id } : word === 'cancel' ? { kind: 'cancel', id: a.id } : { kind: 'ok', id: a.id }), title: b.text }
  })
  const shown = quick.filter((q): q is { id: string; title: string } => q !== null)
  return {
    spec: { name: tpl.name, language: tpl.language, body: params, quickReplies: quick.map((q) => q?.id ?? null) },
    text: rendered,
    interactive: shown.length ? { kind: 'buttons', buttons: shown } : null,
  }
}

// ── Ofrecer horarios ─────────────────────────────────────────────────────────

const defaultService = (cfg: AgendaConfig) => (cfg.services.some((s) => s.key === 'visita') ? 'visita' : cfg.services[0]?.key ?? 'visita')

interface OfferOpts {
  service?: string | null
  /** Para cambiar un turno: dura lo mismo y su propio horario cuenta como libre. */
  minutes?: number
  except?: string | null
  body?: string
  /** Sin lugares, decírselo al cliente (cuando lo pidió él); si no, sólo avisarle a la app. */
  tellNone?: boolean
}

async function offer(db: Db, org: Org, cfg: AgendaConfig, chat: Chat, o: OfferOpts, who: Who): Promise<Outcome> {
  const now = Date.now()
  const tz = org.timezone
  const svc = serviceOf(cfg, o.service || defaultService(cfg))
  const minutes = o.minutes ?? svc.minutes
  const busy = (await busyAround(db, org.id, now, cfg.daysAhead)).filter((b) => !o.except || b.id !== o.except)
  const slots = freeSlots(cfg, tz, busy, now, { minutes })
  if (!slots.length) {
    if (o.tellNone) return { ...(await say(db, org, cfg, chat, { body: TURNO_TEXT.none() }, who)), slots: 0 }
    return { ok: true, sent: false, manual: true, text: TURNO_TEXT.none(), message: 'No quedan horarios libres en los próximos días.', slots: 0 }
  }
  const rows = slots.map((s) => ({ id: encodeAction({ kind: 'pick', at: s.at, service: svc.key }), title: slotTitle(s.at, tz, now), description: `${svc.name} · ${minutes} min` }))
  const body = o.body ?? TURNO_TEXT.offer()
  const r = await say(db, org, cfg, chat, {
    body,
    interactive: { kind: 'list', button: 'Ver horarios', rows, section: 'Horarios libres' },
    // A mano no hay lista que tocar: los horarios van escritos.
    manualText: `${body.replace(/ ?👇$/u, ':')}\n${rows.map((x) => `• ${x.title}`).join('\n')}\nRespondeme con el que prefieras.`,
  }, who)
  return { ...r, slots: slots.length }
}

// ── Lo que toca el cliente ───────────────────────────────────────────────────

type Action =
  | { kind: 'pick'; at: number; service: string }
  | { kind: 'ok' | 'change' | 'cancel'; appt: Appt }
  | { kind: 'more' }

/** De un id de botón (o el texto de un botón de plantilla) a qué hacer. Null si no es de turnos o no es de este chat. */
async function actionOf(db: Db, chat: Chat, reply: string, now: number): Promise<Action | null> {
  const word = /^turno:word:(ok|change|cancel)$/.exec(reply)?.[1] as 'ok' | 'change' | 'cancel' | undefined
  if (word) {
    const appt = await nextOf(db, chat, now)
    return appt ? { kind: word, appt } : null
  }
  const act = decodeAction(reply)
  if (!act) return null
  if (act.kind === 'pick' || act.kind === 'more') return act
  const appt = await loadAppt(db, chat.org_id, act.id)
  return appt && belongs(appt, chat) ? { kind: act.kind, appt } : null
}

/**
 * ¿El horario que eligió es para cambiar un turno que ya tenía? Lo dice lo
 * último que tocó antes de elegir: «Cambiar horario» (o «Elegir otro») de un
 * turno que sigue en pie. Lo que escribió en el medio no cuenta.
 */
async function changeTarget(db: Db, chat: Chat, now: number, currentMessageId: string | null): Promise<Appt | null> {
  const { data, error } = await db
    .from('messages')
    .select('id, media_meta')
    .eq('org_id', chat.org_id)
    .eq('conversation_id', chat.id)
    .eq('direction', 'inbound')
    .gte('created_at', iso(now - 24 * H))
    .order('created_at', { ascending: false })
    .limit(15)
  if (error) throw new Error(`messages: ${errText(error)}`)
  let skipped = Boolean(currentMessageId)
  for (const m of data ?? []) {
    if (currentMessageId && m.id === currentMessageId) continue
    const id = replyIdOf(m.media_meta)
    if (!id) continue
    const reply = id.startsWith('turno:') ? id : buttonWord(id) ? `turno:word:${buttonWord(id)}` : null
    if (!reply) continue
    // Sin el id del mensaje que se está atendiendo, el primer horario elegido es ése.
    if (!skipped && reply.startsWith('turno:pick:')) {
      skipped = true
      continue
    }
    skipped = true
    const act = await actionOf(db, chat, reply, now)
    if (act?.kind === 'change' && upcoming(act.appt, now)) return act.appt
    // Antes de este horario tocó otra cosa (otro horario, confirmar): no es un cambio.
    return null
  }
  return null
}

/** «Elegiste el jueves a las 17:30. ¿Lo confirmamos?» */
async function askConfirm(db: Db, org: Org, cfg: AgendaConfig, chat: Chat, a: Appt, who: Who): Promise<void> {
  const t = words(org, cfg, a, chat, Date.now())
  await say(db, org, cfg, chat, {
    body: TURNO_TEXT.picked(t),
    interactive: { kind: 'buttons', buttons: [{ id: encodeAction({ kind: 'ok', id: a.id }), title: 'Confirmar' }, { id: encodeAction({ kind: 'change', id: a.id }), title: 'Elegir otro' }] },
  }, who)
}

async function pick(db: Db, org: Org, cfg: AgendaConfig, chat: Chat, at: number, serviceKey: string, messageId: string | null, who: Who): Promise<void> {
  const now = Date.now()
  const tz = org.timezone
  const target = await changeTarget(db, chat, now, messageId)
  const svc = serviceOf(cfg, target?.service ?? serviceKey)
  const minutes = target ? minutesOf(target) : svc.minutes
  const mine = await holdsOf(db, org.id, chat.id)

  // Tocó dos veces el mismo horario: se le renueva la reserva y se le vuelve a preguntar.
  const same = target ? undefined : mine.find((h) => Date.parse(h.starts_at) === at)
  if (same) {
    await db.from('appointments').update({ hold_until: iso(now + HOLD_MINUTES * MIN) }).eq('id', same.id).eq('org_id', org.id).eq('status', 'pending')
    return await askConfirm(db, org, cfg, chat, same, who)
  }

  // ¿Sigue libre y es un horario del local? (la lista pudo quedar vieja). Lo que este chat
  // tenía guardado sin confirmar no le quita lugar: se suelta ahora.
  const ignore = new Set([...(target ? [target.id] : []), ...mine.map((h) => h.id)])
  const busy = (await busyAround(db, org.id, now, cfg.daysAhead)).filter((b) => !ignore.has(String(b.id)))
  const slot = daySlots(cfg, tz, dayKey(at, tz), busy, now, { minutes, notice: 5 }).find((s) => s.at === at)
  const taken = () => offer(db, org, cfg, chat, { service: svc.key, minutes, except: target?.id, body: TURNO_TEXT.taken(), tellNone: true }, who)
  if (!slot || slot.late || slot.free <= 0 || at > now + (cfg.daysAhead + 1) * 24 * H) {
    await taken()
    return
  }

  // Un cliente, un horario guardado a la vez.
  const others = mine.filter((h) => h.id !== target?.id).map((h) => h.id)
  if (others.length) {
    await db.from('appointments').update({ status: 'cancelled', cancel_reason: 'Eligió otro horario', hold_until: null })
      .in('id', others).eq('org_id', org.id).eq('status', 'pending')
  }

  let appt: Appt
  if (target) {
    const moved = await db.rpc('move_appointment', { p_id: target.id, p_starts: iso(at), p_minutes: null, p_force: false })
    if (moved.error) {
      if (isBusy(moved.error)) return void (await taken())
      throw new Error(`move_appointment: ${errText(moved.error)}`)
    }
    appt = moved.data as Appt
    // Mover deja el turno sin reserva: uno que todavía no era firme sigue esperando que lo confirme.
    if (appt.status === 'pending' && appt.source !== 'staff') {
      const hold = iso(now + HOLD_MINUTES * MIN)
      await db.from('appointments').update({ hold_until: hold }).eq('id', appt.id).eq('org_id', org.id)
      appt = { ...appt, hold_until: hold }
    }
  } else {
    const booked = await db.rpc('book_appointment', {
      p: {
        org_id: org.id, starts_at: iso(at), minutes, service: svc.key, contact_id: chat.contact_id, conversation_id: chat.id,
        status: 'pending', source: 'customer', hold_minutes: HOLD_MINUTES,
      },
    })
    if (booked.error) {
      if (isBusy(booked.error)) return void (await taken())
      throw new Error(`book_appointment: ${errText(booked.error)}`)
    }
    appt = booked.data as Appt
  }
  console.log('agenda: eligió horario', JSON.stringify({ org: org.id, appointment: appt.id, moved: Boolean(target) }))
  await askConfirm(db, org, cfg, chat, appt, who)
}

async function confirm(db: Db, org: Org, cfg: AgendaConfig, chat: Chat, a: Appt, who: Who): Promise<void> {
  const now = Date.now()
  // Ya no está (lo cancelaron, se venció la reserva o ya pasó): se le ofrece otro horario.
  const gone = async () => {
    if (cfg.customerBooking === 'off') await say(db, org, cfg, chat, { body: ASK_HUMAN }, who)
    else await offer(db, org, cfg, chat, { service: a.service, body: 'Ese turno ya no está vigente. Elegí otro horario 👇', tellNone: true }, who)
  }
  if (!upcoming(a, now)) return await gone()
  // Tocó dos veces: no se le repite la respuesta.
  if (a.customer_confirmed_at && now - Date.parse(a.customer_confirmed_at) < 2 * MIN) return
  if (a.status === 'pending' && !a.customer_confirmed_at && a.hold_until && Date.parse(a.hold_until) <= now) {
    // Se le venció la reserva: si el lugar sigue libre, es suyo igual.
    const again = await db.rpc('move_appointment', { p_id: a.id, p_starts: a.starts_at, p_minutes: null, p_force: false })
    if (again.error) {
      if (!isBusy(again.error)) throw new Error(`move_appointment: ${errText(again.error)}`)
      await offer(db, org, cfg, chat, { service: a.service, minutes: minutesOf(a), body: TURNO_TEXT.taken(), tellNone: true }, who)
      return
    }
  }
  // Con «lo aprobás vos», lo que eligió el cliente espera el visto bueno del local.
  const approve = a.status === 'pending' && a.source !== 'staff' && cfg.customerBooking === 'approve'
  const { data, error } = await db
    .from('appointments')
    .update({ customer_confirmed_at: iso(now), hold_until: null, ...(a.status === 'pending' && !approve ? { status: 'confirmed' } : {}) })
    .eq('id', a.id)
    .eq('org_id', org.id)
    .in('status', LIVE)
    .select('id')
  if (error) throw new Error(`appointments: ${errText(error)}`)
  // Justo lo cancelaron: no se le confirma algo que ya no está.
  if (!data?.length) return await gone()
  console.log('agenda: confirmó', JSON.stringify({ org: org.id, appointment: a.id, approve }))
  await say(db, org, cfg, chat, { body: approve ? TURNO_TEXT.waiting() : TURNO_TEXT.confirmed(words(org, cfg, a, chat, now)) }, who)
}

async function change(db: Db, org: Org, cfg: AgendaConfig, chat: Chat, a: Appt, who: Who): Promise<void> {
  if (cfg.customerBooking === 'off') return void (await say(db, org, cfg, chat, { body: ASK_HUMAN }, who))
  // El turno sigue en pie hasta que elija otro horario: ahí se mueve (ver changeTarget).
  const live = upcoming(a, Date.now())
  await offer(db, org, cfg, chat, {
    service: a.service,
    ...(live ? { minutes: minutesOf(a), except: a.id, body: 'Elegí el nuevo horario 👇' } : {}),
    tellNone: true,
  }, who)
}

async function cancelByCustomer(db: Db, org: Org, cfg: AgendaConfig, chat: Chat, a: Appt, who: Who): Promise<void> {
  const now = Date.now()
  if (!upcoming(a, now)) return
  const { error } = await db
    .from('appointments')
    .update({ status: 'cancelled', cancel_reason: 'Lo canceló por WhatsApp', hold_until: null })
    .eq('id', a.id)
    .eq('org_id', org.id)
    .in('status', LIVE)
  if (error) throw new Error(`appointments: ${errText(error)}`)
  console.log('agenda: canceló', JSON.stringify({ org: org.id, appointment: a.id }))
  const t = words(org, cfg, a, chat, now)
  await say(db, org, cfg, chat, {
    body: TURNO_TEXT.cancelled(t),
    interactive: cfg.customerBooking === 'off' ? null : { kind: 'buttons', buttons: [{ id: encodeAction({ kind: 'more' }), title: 'Elegir otro horario' }] },
  }, who)
}

async function onReply(db: Db, input: Record<string, unknown>): Promise<Response> {
  if (!isUuid(input.org_id) || !isUuid(input.conversation_id)) throw new HttpError('invalido', 'Faltan la organización y el chat.')
  const reply = (text(input.reply) ?? '').slice(0, 256)
  const messageId = isUuid(input.message_id) ? input.message_id : null
  const chat = await loadChat(db, input.org_id, input.conversation_id)
  if (!chat || chat.kind !== 'customer' || !reply) return json({ ok: true, handled: false })
  const org = await loadOrg(db, chat.org_id)
  if (!org) return json({ ok: true, handled: false })
  const cfg = configOf(org)
  const now = Date.now()
  const act = await actionOf(db, chat, reply, now)
  if (!act) return json({ ok: true, handled: false })

  const who: Who = { sender: 'automation', allowSimulated: false }
  if (act.kind === 'pick') await pick(db, org, cfg, chat, act.at, act.service, messageId, who)
  else if (act.kind === 'more') {
    if (cfg.customerBooking === 'off') await say(db, org, cfg, chat, { body: ASK_HUMAN }, who)
    else await offer(db, org, cfg, chat, { tellNone: true }, who)
  } else if (act.kind === 'ok') await confirm(db, org, cfg, chat, act.appt, who)
  else if (act.kind === 'change') await change(db, org, cfg, chat, act.appt, who)
  else await cancelByCustomer(db, org, cfg, chat, act.appt, who)
  // Lo resolvió el bot: nadie tiene que contestarle (salvo que pida hablar con alguien).
  if (messageId && !(act.kind === 'more' && cfg.customerBooking === 'off')) await settle(db, chat, messageId)
  return json({ ok: true, handled: true })
}

/**
 * Un aviso automático no apaga «esperando respuesta» (así lo cuida la base).
 * Pero si lo único sin contestar era el botón del turno que el bot ya
 * resolvió, el chat deja de esperar: si antes había escrito otra cosa, sigue.
 */
async function settle(db: Db, chat: Chat, messageId: string): Promise<void> {
  const { data } = await db.from('messages').select('created_at').eq('id', messageId).eq('conversation_id', chat.id).maybeSingle()
  if (!data?.created_at) return
  const { error } = await db.from('conversations').update({ waiting_since: null })
    .eq('id', chat.id).eq('org_id', chat.org_id).gte('waiting_since', data.created_at)
  if (error) console.warn('[agenda] settle', chat.id, errText(error))
}

/** Pidió un turno por el chat y el local quiere que se le ofrezcan los horarios solos. */
async function onAutoOffer(db: Db, input: Record<string, unknown>): Promise<Response> {
  if (!isUuid(input.org_id) || !isUuid(input.conversation_id)) throw new HttpError('invalido', 'Faltan la organización y el chat.')
  const chat = await loadChat(db, input.org_id, input.conversation_id)
  if (!chat || chat.kind !== 'customer') return json({ ok: true, sent: false })
  const org = await loadOrg(db, chat.org_id)
  if (!org) return json({ ok: true, sent: false })
  const cfg = configOf(org)
  const now = Date.now()
  if (!cfg.enabled || !cfg.autoOffer || cfg.customerBooking === 'off' || !windowOpen(chat.last_inbound_at, now)) return json({ ok: true, sent: false })
  // Ya tiene un turno en pie: de eso se ocupan sus botones o una persona.
  if (await nextOf(db, chat, now)) return json({ ok: true, sent: false })
  // Ya se le ofrecieron horarios hace poco: no se le repite la lista.
  const recent = await db
    .from('messages')
    .select('id')
    .eq('org_id', org.id)
    .eq('conversation_id', chat.id)
    .eq('direction', 'outbound')
    .eq('type', 'interactive')
    .eq('media_meta->interactive->>kind', 'list')
    .gte('created_at', iso(now - 6 * H))
    .limit(1)
  if (recent.error) throw new Error(`messages: ${errText(recent.error)}`)
  if (recent.data?.length) return json({ ok: true, sent: false })
  const r = await offer(db, org, cfg, chat, {}, { sender: 'automation', allowSimulated: false })
  if (r.sent) console.log('agenda: horarios ofrecidos solos', JSON.stringify({ org: org.id, conversation: chat.id, slots: r.slots }))
  return json({ ok: true, sent: r.sent })
}

// ── Desde la app ─────────────────────────────────────────────────────────────

const KINDS = ['booked', 'moved', 'cancelled', 'confirmed', 'remind'] as const
type NoticeKind = (typeof KINDS)[number]

function notice(kind: NoticeKind, a: Appt, t: TurnoTextInput, cfg: AgendaConfig): Msg {
  switch (kind) {
    case 'booked':
      return { body: TURNO_TEXT.booked(t), interactive: confirmButtons(a.id), template: a }
    case 'moved':
      return { body: TURNO_TEXT.moved(t), interactive: confirmButtons(a.id), template: a }
    case 'remind':
      return { body: TURNO_TEXT.remindDay(t), interactive: confirmButtons(a.id), template: a }
    case 'confirmed':
      return { body: TURNO_TEXT.confirmed(t) }
    case 'cancelled':
      return {
        body: TURNO_TEXT.cancelled(t),
        interactive: cfg.customerBooking === 'off' ? null : { kind: 'buttons', buttons: [{ id: encodeAction({ kind: 'more' }), title: 'Elegir otro horario' }] },
      }
  }
}

async function notifyAction(caller: Caller, input: Record<string, unknown>): Promise<Response> {
  if (!isUuid(input.appointment_id)) throw new HttpError('invalido', 'Falta indicar el turno.')
  const kind = KINDS.find((k) => k === input.kind)
  if (!kind) throw new HttpError('invalido', 'No conocemos ese aviso.')
  // Con la sesión de quien llama: RLS sólo devuelve el turno si es de su local.
  const seen = await caller.db.from('appointments').select('id, org_id').eq('id', input.appointment_id).maybeSingle()
  if (seen.error) throw new Error(`appointments: ${errText(seen.error)}`)
  if (!seen.data) throw new HttpError('no_encontrada', 'No encontramos ese turno.')

  const db = serviceClient()
  const [a, org] = await Promise.all([loadAppt(db, String(seen.data.org_id), String(seen.data.id)), loadOrg(db, String(seen.data.org_id))])
  if (!a || !org) throw new HttpError('no_encontrada', 'No encontramos ese turno.')
  if (kind !== 'cancelled' && !LIVE.includes(a.status)) throw new HttpError('invalido', 'Ese turno ya no está vigente.')
  const cfg = configOf(org)
  const now = Date.now()
  const chat = a.conversation_id ? await loadChat(db, org.id, a.conversation_id) : null
  const msg = notice(kind, a, words(org, cfg, a, chat, now), cfg)
  if (!chat) return json({ ok: true, sent: false, manual: true, text: msg.body, message: 'Este turno no tiene un chat: avisale por teléfono.' })

  const r = await say(db, org, cfg, chat, msg, { sender: 'user', sentBy: caller.userId, allowSimulated: true })
  if (r.sent && kind !== 'cancelled') {
    const start = Date.parse(a.starts_at)
    const patch: Record<string, unknown> = { notified_at: iso(now) }
    // Un recordatorio a mano cuenta como el automático que venía: no se le manda dos veces.
    if (kind === 'remind') {
      if (!a.reminded_day_at && start - now < 36 * H) patch.reminded_day_at = iso(now)
      if (!a.reminded_hours_at && start - now <= (Math.max(1, cfg.reminders.hoursBefore) + 1) * H) patch.reminded_hours_at = iso(now)
    }
    const { error } = await db.from('appointments').update(patch).eq('id', a.id).eq('org_id', org.id)
    if (error) console.error('agenda: avisado', errText(error))
  }
  console.log('agenda: aviso', JSON.stringify({ org: org.id, appointment: a.id, kind, sent: r.sent, manual: r.manual ?? false }))
  return json(r)
}

async function offerAction(caller: Caller, input: Record<string, unknown>): Promise<Response> {
  if (!isUuid(input.conversation_id)) throw new HttpError('invalido', 'Falta indicar el chat.')
  const seen = await caller.db.from('conversations').select('id, org_id').eq('id', input.conversation_id).maybeSingle()
  if (seen.error) throw new Error(`conversations: ${errText(seen.error)}`)
  if (!seen.data) throw new HttpError('no_encontrada', 'No encontramos ese chat.')
  const db = serviceClient()
  const [chat, org] = await Promise.all([loadChat(db, String(seen.data.org_id), String(seen.data.id)), loadOrg(db, String(seen.data.org_id))])
  if (!chat || !org) throw new HttpError('no_encontrada', 'No encontramos ese chat.')
  const service = (text(input.service) ?? '').slice(0, 40) || null
  const r = await offer(db, org, configOf(org), chat, { service }, { sender: 'user', sentBy: caller.userId, allowSimulated: true })
  return json(r)
}

// ── La vuelta programada ─────────────────────────────────────────────────────

const THROTTLE_MS = 60_000
const BUDGET_MS = 100_000
const PER_RUN = 60
const PER_ORG = 25

/** Por qué no salió solo un recordatorio. El comienzo también dice de cuál es: así no se reintenta en cada vuelta. */
const NOTE: Record<ReminderKind, string> = {
  day: 'El recordatorio del día anterior no salió solo',
  hours: 'El recordatorio del mismo día no salió solo',
}

interface Summary {
  ok: boolean
  released: number
  reminded: number
  noted: number
}

/** ¿Se le puede escribir por ese canal ahora? (conectado, de esa plataforma y con su clave). */
async function canSend(db: Db, chat: Chat): Promise<boolean> {
  if (!chat.channel_id) return false
  const { data } = await db.from('channels').select('id, platform, external_id, status').eq('id', chat.channel_id).eq('org_id', chat.org_id).maybeSingle()
  if (!data || data.status !== 'connected' || data.platform !== chat.platform || !data.external_id) return false
  return Boolean(await getSecret(db, chat.org_id, `channel:${chat.channel_id}:token`))
}

async function remind(db: Db, org: Org, cfg: AgendaConfig, a: Appt, kind: ReminderKind, s: Summary): Promise<boolean> {
  // Primero la reserva: si otra vuelta (o un recordatorio a mano) se adelantó, no sale dos veces.
  const claim = await db.rpc('claim_appointment_reminder', { p_id: a.id, p_kind: kind })
  if (claim.error) throw new Error(`claim_appointment_reminder: ${errText(claim.error)}`)
  if (claim.data !== true) return false
  const release = () => db.from('appointments').update({ reminder_claimed_at: null }).eq('id', a.id).eq('org_id', org.id)
  const note = async (why: string) => {
    s.noted++
    await db.from('appointments').update({ reminder_note: `${NOTE[kind]}: ${why}` }).eq('id', a.id).eq('org_id', org.id)
  }

  // Se vuelve a leer: entre la lista y la reserva lo pudieron mover o cancelar.
  const now = Date.now()
  const fresh = await loadAppt(db, org.id, a.id)
  if (!fresh || dueReminder(fresh, cfg, org.timezone, now) !== kind) {
    await release()
    return false
  }
  const chat = fresh.conversation_id ? await loadChat(db, org.id, fresh.conversation_id) : null
  if (!chat) {
    await note('no tiene un chat. Recordáselo por teléfono.')
    return false
  }
  if (!(await canSend(db, chat))) {
    await note('el canal no está conectado a Meta. Mandáselo vos.')
    return false
  }
  const t = words(org, cfg, fresh, chat, now)
  const r = await say(db, org, cfg, chat, kind === 'day'
    ? { body: TURNO_TEXT.remindDay(t), interactive: confirmButtons(fresh.id), template: fresh }
    : { body: TURNO_TEXT.remindHours(t), interactive: confirmButtons(fresh.id, 'Ahí estaré'), template: fresh }, { sender: 'automation', allowSimulated: false })
  if (!r.sent) {
    await note(`${(r.message ?? 'no se pudo enviar').replace(/\.$/, '')}. Mandáselo vos.`)
    return false
  }
  const done = kind === 'day' ? { reminded_day_at: iso(now) } : { reminded_hours_at: iso(now) }
  const { error } = await db.from('appointments').update({ ...done, reminder_claimed_at: null, reminder_note: null }).eq('id', fresh.id).eq('org_id', org.id)
  if (error) console.error('agenda: recordado', errText(error))
  console.log('agenda: recordatorio', JSON.stringify({ org: org.id, appointment: fresh.id, kind }))
  return true
}

async function run(db: Db): Promise<Summary> {
  const started = Date.now()
  const s: Summary = { ok: true, released: 0, reminded: 0, noted: 0 }

  // 1. Los horarios que un cliente eligió y no confirmó a tiempo vuelven a estar libres.
  const released = await db
    .from('appointments')
    .update({ status: 'cancelled', cancel_reason: 'No confirmó a tiempo', hold_until: null })
    .eq('status', 'pending')
    .in('source', ['customer', 'ai'])
    .is('customer_confirmed_at', null)
    .not('hold_until', 'is', null)
    .lt('hold_until', iso(started))
    .select('id')
  if (released.error) {
    s.ok = false
    console.error('agenda: soltar reservas', errText(released.error))
  } else s.released = released.data?.length ?? 0

  // 2. Los recordatorios: los turnos firmes de las próximas 25 horas a los que les falta alguno.
  const { data, error } = await db
    .from('appointments')
    .select(APPT)
    .eq('status', 'confirmed')
    .gt('starts_at', iso(started + 10 * MIN))
    .lt('starts_at', iso(started + 25 * H))
    .or('reminded_day_at.is.null,reminded_hours_at.is.null')
    .order('starts_at')
    .limit(400)
  if (error) throw new Error(`appointments: ${errText(error)}`)
  const list = (data ?? []) as unknown as Appt[]
  if (!list.length) return s

  const orgs = new Map<string, Org>()
  const ids = [...new Set(list.map((a) => a.org_id))]
  const found = await db.from('organizations').select('id, name, timezone, settings').in('id', ids)
  if (found.error) throw new Error(`organizations: ${errText(found.error)}`)
  for (const o of found.data ?? []) {
    orgs.set(String(o.id), {
      id: String(o.id),
      name: String(o.name ?? '').trim() || 'el local',
      timezone: String(o.timezone ?? '') || DEFAULT_TZ,
      settings: o.settings && typeof o.settings === 'object' ? o.settings : {},
    })
  }

  const perOrg = new Map<string, number>()
  for (const a of list) {
    if (s.reminded >= PER_RUN || Date.now() - started > BUDGET_MS) break
    const org = orgs.get(a.org_id)
    if (!org || (perOrg.get(org.id) ?? 0) >= PER_ORG) continue
    const cfg = configOf(org)
    const kind = dueReminder(a, cfg, org.timezone, Date.now())
    // Ya se intentó y no salió: queda para una persona (la nota lo dice en la app).
    if (!kind || a.reminder_note?.startsWith(NOTE[kind])) continue
    try {
      if (await remind(db, org, cfg, a, kind, s)) {
        s.reminded++
        perOrg.set(org.id, (perOrg.get(org.id) ?? 0) + 1)
      }
    } catch (err) {
      // Un recordatorio que falla no frena a los demás.
      s.ok = false
      console.error('agenda: recordatorio', JSON.stringify({ org: org.id, appointment: a.id }), errText(err))
    }
  }
  return s
}

let lastRunAt = 0
let running = false

async function scheduled(): Promise<Response> {
  const now = Date.now()
  // Dirección abierta: aunque la llamen seguido, trabaja como mucho una vez por minuto.
  if (running || now - lastRunAt < THROTTLE_MS) return json({ ok: true, released: 0, reminded: 0, noted: 0, throttled: true })
  lastRunAt = now
  running = true
  const job = run(serviceClient())
    .then((s) => {
      console.log('agenda:', JSON.stringify({ ...s, ms: Date.now() - now }))
      return s
    })
    .finally(() => {
      running = false
    })
  // Si quien llamó (pg_net) corta antes de la respuesta, la vuelta termina igual.
  runInBackground(job)
  return json(await job)
}

// ── El calendario de Apple ───────────────────────────────────────────────────

const TOKEN = /^cal_[0-9a-f]{64}$/

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const STATUS_TEXT: Record<string, string> = {
  pending: 'A confirmar',
  confirmed: 'Confirmado',
  done: 'Vino',
  no_show: 'No vino',
}

async function calendar(raw: string, head: boolean): Promise<Response> {
  const missing = new Response('No encontrado', { status: 404, headers: { ...corsHeaders, 'Content-Type': 'text/plain; charset=utf-8' } })
  const token = raw.replace(/\.ics$/i, '').trim()
  if (!TOKEN.test(token)) return missing
  const db = serviceClient()
  const feed = await db.from('calendar_feeds').select('id, org_id, user_id, revoked_at, last_used_at').eq('token_hash', await sha256Hex(token)).maybeSingle()
  if (feed.error) throw new Error(`calendar_feeds: ${errText(feed.error)}`)
  if (!feed.data || feed.data.revoked_at || !feed.data.user_id) return missing
  const orgId = String(feed.data.org_id)
  // Quien dejó de ser parte del local deja de ver sus turnos, aunque conserve el enlace.
  const member = await db.from('memberships').select('user_id').eq('org_id', orgId).eq('user_id', feed.data.user_id).maybeSingle()
  if (member.error) throw new Error(`memberships: ${errText(member.error)}`)
  if (!member.data) return missing
  const org = await loadOrg(db, orgId)
  if (!org) return missing
  const cfg = configOf(org)

  const now = Date.now()
  const { data, error } = await db
    .from('appointments')
    .select(`${APPT}, contact:contacts(name, phone)`)
    .eq('org_id', orgId)
    .neq('status', 'cancelled')
    .gte('starts_at', iso(now - 60 * 24 * H))
    .lt('starts_at', iso(now + 180 * 24 * H))
    .order('starts_at')
    .limit(3000)
  if (error) throw new Error(`appointments: ${errText(error)}`)

  const address = str(org.settings.business?.address)
  const events: IcsEvent[] = ((data ?? []) as (Appt & { contact?: { name?: string | null; phone?: string | null } | null })[]).map((a) => {
    const svc = serviceOf(cfg, a.service)
    const who = str(a.contact?.name) ?? str(a.customer_name) ?? 'Cliente'
    const phone = str(a.contact?.phone) ?? str(a.customer_phone)
    return {
      uid: `${a.id}@fonos`,
      start: Date.parse(a.starts_at),
      end: Date.parse(a.ends_at),
      title: `${who} · ${svc.name}${a.status === 'pending' ? ' (a confirmar)' : ''}`,
      description: [str(a.product), phone ? `Tel.: ${phone}` : null, str(a.notes), STATUS_TEXT[a.status] ?? null].filter(Boolean).join('\n') || null,
      location: address,
      status: a.status === 'pending' ? 'TENTATIVE' : 'CONFIRMED',
      updated: Date.parse(a.updated_at),
    }
  })
  const body = toIcs(`Turnos · ${org.name}`, events, { tz: org.timezone, refreshMinutes: 15, alarmMinutes: 30, now })

  // Se anota cuándo se usó (para Ajustes), sin escribir en cada consulta.
  const last = Date.parse(String(feed.data.last_used_at ?? ''))
  if (!Number.isFinite(last) || now - last > 5 * MIN) {
    const { error: touched } = await db.from('calendar_feeds').update({ last_used_at: iso(now) }).eq('id', feed.data.id)
    if (touched) console.error('agenda: calendario', errText(touched))
  }
  return new Response(head ? null : body, {
    headers: {
      ...corsHeaders,
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'inline; filename="turnos.ics"',
      'Cache-Control': 'private, max-age=300',
    },
  })
}

// ── Entrada ──────────────────────────────────────────────────────────────────

Deno.serve(async (req: Request) => {
  const pre = preflight(req)
  if (pre) return pre
  try {
    const parts = new URL(req.url).pathname.split('/').filter(Boolean)
    const icsAt = parts.indexOf('ics')
    if (icsAt >= 0) {
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError('invalido', 'Método no permitido.', 405)
      return await calendar(parts[icsAt + 1] ?? '', req.method === 'HEAD')
    }
    if (req.method !== 'POST') throw new HttpError('invalido', 'Método no permitido.', 405)

    if (parts.at(-1) === 'internal') {
      const input = await readInternal(req, 16 * 1024)
      if (input.action === 'reply') return await onReply(serviceClient(), input)
      if (input.action === 'offer') return await onAutoOffer(serviceClient(), input)
      throw new HttpError('invalido', 'No conocemos esa acción.')
    }

    // La vuelta programada llega sin cuerpo o con «{}»; sólo las acciones de la app traen datos.
    let input: Record<string, unknown> = {}
    const raw = new TextDecoder().decode(await readBody(req, 16 * 1024)).trim()
    if (raw) input = parseJsonObject(raw)
    if (input.action === undefined || input.action === null) return await scheduled()
    if (input.action !== 'notify' && input.action !== 'offer') throw new HttpError('invalido', 'No conocemos esa acción.')
    // Antes que nada, la sesión: sin un usuario válido no se consulta nada.
    const caller = await requireUser(req)
    return input.action === 'notify' ? await notifyAction(caller, input) : await offerAction(caller, input)
  } catch (err) {
    return fail(err)
  }
})
