// =============================================================================
// fonos-followup — los «toques» a quien preguntó, le contestamos y no escribió
// más (verify_jwt: false; quién llama se comprueba acá)
//
//  · GET o POST {} — la vuelta programada (pg_cron, cada 10 minutos). Es una
//    dirección abierta: no acepta parámetros, corre como mucho una vez por
//    minuto y sólo hace lo que las reglas ya decidieron.
//      → { ok, orgs, sent, closed, skipped }     (+ throttled: true si no corrió)
//    `skipped` = toques que tocaban ahora y no salieron solos (modo revisión,
//    pausado, fuera de las 24 h sin plantilla, canal sin conectar, topes…).
//    Por cada organización que prendió los seguimientos:
//      - cierra los que ya no tienen sentido (pasó demasiado, dijo que no…);
//      - en modo «auto», manda los toques que tocan ahora.
//
//  · POST { action: 'draft', id, previous? } con la sesión de un miembro
//      → { ok: true, send, text, origin: 'ia' | 'reglas', reason? }
//    El texto sugerido para la tarjeta. No manda nada.
//
//  · POST { action: 'send', id, step, text } con la sesión de un miembro
//      → como fonos-send: { ok, row } · { ok, simulated: true, row } · { ok: false, message, row }
//
// Cuándo toca cada toque, a quién no hay que escribirle y qué decir sin IA lo
// resuelve _shared/followups.ts, el mismo código que usa la app. Abrir, contar
// y cortar los seguimientos lo hace la base con sus disparadores.
// =============================================================================
import { aiFailure, anthropicFor, getAiKey } from '../_shared/ai.ts'
import { DEFAULT_TZ, loadOrg, type OrgRow } from '../_shared/catalog.ts'
import { type Caller, type Db, getSecret, requireUser, runInBackground, serviceClient } from '../_shared/clients.ts'
import { preflight } from '../_shared/cors.ts'
import { writeTouch } from '../_shared/followup-ai.ts'
import {
  type FollowUpConfig,
  followUpConfig,
  type FollowUpSettings,
  isStale,
  planNow,
  planTouch,
  productIn,
  renderTemplate,
  templateValues,
  type TouchPlan,
  type TouchStep,
  type TouchTemplate,
  touchText,
  type Verdict,
  worthFollowing,
} from '../_shared/followups.ts'
import { errText, fail, HttpError, installRejectionGuard, isUuid, json, parseJsonObject, readBody, text } from '../_shared/http.ts'
import { type PayloadBuilder, type Platform, textPayloads } from '../_shared/meta-payload.ts'
import { type ConversationRef, deliver, type DeliverResult, MAX_TEXT } from '../_shared/meta.ts'
import { nombreDePila } from '../_shared/pending.ts'

installRejectionGuard()

// ── Lo que se lee de la base ─────────────────────────────────────────────────

/** Una fila de fonos.follow_ups, con lo que hace falta para decidir. */
interface Row {
  id: string
  conversation_id: string
  status: string
  step: number
  touches: number
  anchor_at: string
  last_touch_at: string | null
  next_at: string | null
}

interface Message {
  direction: string
  type: string | null
  body: string | null
  created_at: string
}

/** El chat del seguimiento, con su hilo corto (los últimos 14 mensajes, como en la pantalla). */
interface Chat {
  id: string
  org_id: string
  channel_id: string | null
  contact_id: string
  platform: Platform
  kind: string
  archived: boolean
  intent: string | null
  summary: string | null
  last_inbound_at: string | null
  waiting_since: string | null
  ai_mode: string | null
  contactName: string | null
  thread: Message[]
}

const ROW_COLUMNS = 'id, org_id, conversation_id, status, step, touches, anchor_at, last_touch_at, next_at'
const THREAD = 14

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
const platformOf = (v: unknown): Platform => (v === 'instagram' ? 'instagram' : 'whatsapp')

function toRow(r: Record<string, unknown>): Row {
  return {
    id: String(r.id),
    conversation_id: String(r.conversation_id),
    status: String(r.status),
    step: Number(r.step ?? 0),
    touches: Number(r.touches ?? 0),
    anchor_at: String(r.anchor_at),
    last_touch_at: str(r.last_touch_at),
    next_at: str(r.next_at),
  }
}

function toThread(v: unknown): Message[] {
  return (Array.isArray(v) ? v : []).map((m) => {
    const x = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>
    return { direction: String(x.direction ?? ''), type: str(x.type), body: str(x.body), created_at: String(x.created_at ?? '') }
  })
}

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

/**
 * Los seguimientos en curso de una organización, con su chat. Sale del mismo
 * tablero que usa la pantalla (follow_ups_board): así se decide sobre lo mismo
 * que ve la persona. El tablero no trae lo que sólo importa para mandar (canal,
 * si nos están esperando, si la IA está apagada en ese chat): eso se suma acá.
 */
async function loadBoard(db: Db, orgId: string): Promise<{ row: Row; chat: Chat }[]> {
  const board = await db.rpc('follow_ups_board', { p_org: orgId })
  if (board.error) throw new Error(`follow_ups_board: ${errText(board.error)}`)
  const items = (Array.isArray(board.data) ? board.data : []) as Record<string, unknown>[]
  if (!items.length) return []

  const extra = new Map<string, Record<string, unknown>>()
  // De a tandas: doscientos ids no entran en una sola dirección.
  for (const ids of chunks(items.map((i) => String(i.conversation_id)), 80)) {
    const { data, error } = await db.from('conversations').select('id, channel_id, contact_id, waiting_since, ai_mode').eq('org_id', orgId).in('id', ids)
    if (error) throw new Error(`conversations: ${errText(error)}`)
    for (const c of data ?? []) extra.set(String(c.id), c)
  }

  const out: { row: Row; chat: Chat }[] = []
  for (const item of items) {
    const c = (item.conversation && typeof item.conversation === 'object' ? item.conversation : null) as Record<string, unknown> | null
    const e = extra.get(String(item.conversation_id))
    if (!c || !e) continue
    out.push({
      row: toRow(item),
      chat: {
        id: String(item.conversation_id),
        org_id: orgId,
        channel_id: str(e.channel_id),
        contact_id: String(e.contact_id),
        platform: platformOf(c.platform),
        kind: String(c.kind ?? ''),
        archived: c.archived === true,
        intent: str(c.intent),
        summary: str(c.summary),
        last_inbound_at: str(c.last_inbound_at),
        waiting_since: str(e.waiting_since),
        ai_mode: str(e.ai_mode),
        contactName: str((c.contact as { name?: unknown } | null)?.name),
        thread: toThread(c.thread),
      },
    })
  }
  return out
}

/** El chat de UN seguimiento (para escribir o mandar un toque a mano), siempre dentro de su organización. */
async function loadChat(db: Db, orgId: string, conversationId: string): Promise<Chat> {
  const conv = await db
    .from('conversations')
    .select('id, channel_id, contact_id, platform, kind, archived, intent, summary, last_inbound_at, waiting_since, ai_mode')
    .eq('id', conversationId)
    .eq('org_id', orgId)
    .maybeSingle()
  if (conv.error) throw new Error(`conversations: ${errText(conv.error)}`)
  if (!conv.data) throw new HttpError('no_encontrada', 'No encontramos ese chat.')
  const c = conv.data as Record<string, unknown>
  const [contact, thread] = await Promise.all([
    db.from('contacts').select('name').eq('id', c.contact_id).eq('org_id', orgId).maybeSingle(),
    db.from('messages').select('direction, type, body, created_at').eq('org_id', orgId).eq('conversation_id', conversationId)
      .order('created_at', { ascending: false }).limit(THREAD),
  ])
  if (thread.error) throw new Error(`messages: ${errText(thread.error)}`)
  return {
    id: conversationId,
    org_id: orgId,
    channel_id: str(c.channel_id),
    contact_id: String(c.contact_id),
    platform: platformOf(c.platform),
    kind: String(c.kind ?? ''),
    archived: c.archived === true,
    intent: str(c.intent),
    summary: str(c.summary),
    last_inbound_at: str(c.last_inbound_at),
    waiting_since: str(c.waiting_since),
    ai_mode: str(c.ai_mode),
    contactName: str(contact.data?.name),
    thread: toThread(thread.data),
  }
}

// ── Las reglas, aplicadas a un chat ──────────────────────────────────────────

interface Facts {
  firstName: string | null
  product: string | null
  lastInbound: string | null
  lastOutbound: string | null
  lastOutboundType: string | null
}

/**
 * Lo que se mira del hilo. Es la misma cuenta que hace la pantalla
 * (src/lib/data/followups.ts): si no, la app mostraría una cosa y acá se
 * decidiría otra.
 */
function read(chat: Chat): Facts {
  const thread = [...chat.thread].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
  const sent = thread.findLast((m) => m.direction === 'outbound')
  const said = thread.findLast((m) => m.direction === 'inbound')
  return {
    firstName: nombreDePila(chat.contactName?.trim() ?? ''),
    product: productIn(...thread.filter((m) => m.direction === 'outbound').map((m) => m.body).reverse(), said?.body, chat.summary),
    lastInbound: said?.body ?? null,
    lastOutbound: sent?.body ?? null,
    lastOutboundType: sent?.type ?? null,
  }
}

const state = (r: Row) => ({ step: r.step, anchor_at: r.anchor_at, last_touch_at: r.last_touch_at, next_at: r.next_at })

function verdict(row: Row, chat: Chat, f: Facts): Verdict {
  // Con fecha elegida a mano lo decidió una persona: sólo se corta si el chat
  // dejó de ser de un cliente o lo archivaron. El resto de las reglas no opina.
  if (row.next_at) {
    return worthFollowing({
      kind: chat.kind, archived: chat.archived, intent: null, lastInbound: null, lastInboundAt: row.anchor_at, lastOutbound: null, lastOutboundType: 'a mano',
    })
  }
  return worthFollowing({
    kind: chat.kind, archived: chat.archived, intent: chat.intent, lastInbound: f.lastInbound, lastInboundAt: chat.last_inbound_at,
    lastOutbound: f.lastOutbound, lastOutboundType: f.lastOutboundType,
    // Después de un toque, lo último que mandamos es nuestro propio texto: no se lo juzga.
    touches: row.touches,
  })
}

function settingsOf(org: OrgRow): FollowUpConfig {
  return followUpConfig((org.settings as { followups?: FollowUpSettings }).followups)
}

// ── Qué decir ────────────────────────────────────────────────────────────────

interface Written {
  send: boolean
  text: string
  origin: 'ia' | 'reglas'
  reason?: string
}

function templateText(t: TouchTemplate, f: Facts): { text: string; values: string[] } {
  const body = typeof t.body === 'string' ? t.body : ''
  const values = templateValues(body, f.firstName, f.product)
  return { text: renderTemplate(body, values).trim() || `[Plantilla ${t.name}]`, values }
}

/**
 * El texto del toque: la plantilla aprobada si ya pasaron las 24 h; si no, lo
 * escribe la IA (cuando el local la tiene prendida y cargó su clave) o salen
 * las frases por reglas.
 */
async function write(db: Db, org: OrgRow, row: Row, chat: Chat, f: Facts, plan: TouchPlan, step: TouchStep | undefined, previous: string | null): Promise<Written> {
  if (plan.channel === 'template' && step?.template) return { send: true, text: templateText(step.template, f).text, origin: 'reglas' }
  const rules = (): Written => ({
    send: true,
    // La misma semilla que usa la app: sin IA, la tarjeta y lo que sale dicen lo mismo.
    text: touchText({ goal: plan.goal, text: step?.text, firstName: f.firstName, product: f.product, seed: `${row.id}${row.step}${previous ?? ''}` }),
    origin: 'reglas',
  })
  // El texto del dueño sale tal cual: no pasa por la IA.
  if (plan.goal === 'own' || org.settings.ai?.enabled !== true) return rules()
  const key = await getAiKey(db, org.id)
  if (!key) return rules()
  try {
    const out = await writeTouch(db, anthropicFor(key), org, {
      conversationId: chat.id,
      number: plan.step + 1,
      total: Math.max(plan.total, plan.step + 1),
      goal: plan.goal,
      firstName: f.firstName,
      product: f.product,
      previous,
    })
    return out.send ? { send: true, text: out.text, origin: 'ia' } : { send: false, text: '', origin: 'ia', reason: out.reason }
  } catch (err) {
    // La IA es un extra: si no responde, el toque sale igual con el texto por reglas.
    const mapped = aiFailure(org.id, err)
    console.warn('followup: la IA no escribió el toque:', mapped.code, JSON.stringify({ org: org.id, follow_up: row.id }))
    return rules()
  }
}

/** El pedido a la Cloud API para una plantilla aprobada. Las variables van en orden: {{1}}, {{2}}. */
function templatePayloads(t: TouchTemplate, values: string[]): PayloadBuilder {
  // Meta rechaza las variables con saltos de línea o tabulaciones.
  const parameters = values.map((v) => ({ type: 'text', text: v.replace(/\s+/g, ' ').trim().slice(0, 60) || '-' }))
  return (_platform, to) => [{
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'template',
    template: {
      name: t.name.trim(),
      language: { code: (typeof t.language === 'string' && t.language.trim()) || 'es_AR' },
      ...(parameters.length ? { components: [{ type: 'body', parameters }] } : {}),
    },
  }]
}

/** Instagram mide en bytes: se corta sin partir una letra. */
function fit(body: string, platform: Platform): string {
  const max = MAX_TEXT[platform]
  if (platform !== 'instagram') return body.slice(0, max)
  let out = body
  while (new TextEncoder().encode(out).length > max) out = out.slice(0, -1)
  return out
}

// ── Mandar ───────────────────────────────────────────────────────────────────

interface Touch {
  body: string
  build: PayloadBuilder
  sender: 'user' | 'ai' | 'automation'
  sentBy?: string | null
  allowSimulated: boolean
}

/**
 * Reserva el toque y lo manda. La reserva va JUSTO antes de mandar: la base
 * cuenta como toque el próximo mensaje saliente de ese chat (hasta 5 minutos
 * después), así que entre una cosa y la otra no puede haber nada lento.
 * Devuelve null si el toque ya no era nuestro (salió por otro lado o se cortó).
 */
async function sendTouch(db: Db, row: Row, chat: Chat, touch: Touch): Promise<DeliverResult | null> {
  const claim = await db.rpc('claim_follow_up', { p_id: row.id, p_step: row.step })
  if (claim.error) throw new Error(`claim_follow_up: ${errText(claim.error)}`)
  if (claim.data !== true) return null

  const conv: ConversationRef = { id: chat.id, org_id: chat.org_id, channel_id: chat.channel_id, contact_id: chat.contact_id, platform: chat.platform }
  let result: DeliverResult
  try {
    result = await deliver(db, conv, touch)
  } catch (err) {
    // deliver sólo falla así antes de guardar el mensaje: no salió nada, se devuelve el lugar.
    const back = await db.rpc('release_follow_up', { p_id: row.id })
    if (back.error) console.error('followup: release_follow_up', errText(back.error))
    throw err
  }
  if (!result.ok && result.row?.status === 'failed') {
    // Si Meta lo rechazó, el disparador de la base ya cortó el seguimiento y esto no toca nada. Cubre el
    // caso en que el mensaje se guardó directamente como fallido (el canal se desconectó recién): ahí
    // la base lo contó como toque y no hay disparador que lo corrija.
    const stop = await db
      .from('follow_ups')
      .update({ status: 'stopped', reason: 'El toque no salió', ended_at: new Date().toISOString(), claimed_at: null, touches: row.touches })
      .eq('id', row.id)
      .eq('org_id', chat.org_id)
      .in('status', ['active', 'paused'])
    if (stop.error) console.error('followup: cortar', errText(stop.error))
  }
  return result
}

// ── La vuelta programada ─────────────────────────────────────────────────────

const THROTTLE_MS = 60_000
const BUDGET_MS = 100_000
const PER_ORG = 20
const PER_RUN = 60

interface Summary {
  ok: boolean
  orgs: number
  sent: number
  closed: number
  skipped: number
}

/** Cierra un seguimiento que sigue en curso. Devuelve 1 si lo cerró y 0 si justo cambió (contestó, compró…). */
async function close(db: Db, orgId: string, id: string, status: 'done' | 'stopped', reason: string): Promise<number> {
  const { data, error } = await db
    .from('follow_ups')
    .update({ status, reason: reason.slice(0, 120), ended_at: new Date().toISOString(), claimed_at: null })
    .eq('id', id)
    .eq('org_id', orgId)
    .in('status', ['active', 'paused'])
    .select('id')
  if (error) throw new Error(`follow_ups: ${errText(error)}`)
  return data?.length ?? 0
}

/**
 * Lo último antes de mandar solo: que nada haya cambiado mientras se escribía
 * el texto (alguien le escribió, lo pausaron, contestó) y que haya a dónde mandar.
 */
async function stillDue(db: Db, row: Row, chat: Chat): Promise<boolean> {
  const [f, c, k] = await Promise.all([
    db.from('follow_ups').select('status, step, anchor_at, next_at').eq('id', row.id).eq('org_id', chat.org_id).maybeSingle(),
    db.from('conversations').select('waiting_since, ai_mode, archived').eq('id', chat.id).eq('org_id', chat.org_id).maybeSingle(),
    db.from('contacts').select('wa_id, wa_user_id, ig_id').eq('id', chat.contact_id).eq('org_id', chat.org_id).maybeSingle(),
  ])
  if (f.error || c.error || k.error || !f.data || !c.data || !k.data) return false
  const same = (a: unknown, b: string | null) => (typeof a === 'string' && a ? Date.parse(a) : null) === (b ? Date.parse(b) : null)
  if (f.data.status !== 'active' || Number(f.data.step) !== row.step || !same(f.data.anchor_at, row.anchor_at) || !same(f.data.next_at, row.next_at)) return false
  if (c.data.waiting_since || c.data.ai_mode === 'off' || c.data.archived === true) return false
  // En WhatsApp alcanza con el número o con el id de usuario (quien usa nombre de usuario puede no mostrar el número).
  return Boolean(chat.platform === 'whatsapp' ? k.data.wa_id || k.data.wa_user_id : k.data.ig_id)
}

async function runOrg(db: Db, org: OrgRow, cfg: FollowUpConfig, s: Summary, deadline: number): Promise<void> {
  const items = await loadBoard(db, org.id)
  if (!items.length) return

  // Por dónde se puede mandar: canal conectado, de esa plataforma y con su token cargado.
  let channels: Map<string, Record<string, unknown>> | null = null
  const canSend = async (chat: Chat): Promise<boolean> => {
    if (!channels) {
      const { data, error } = await db.from('channels').select('id, platform, external_id, status').eq('org_id', org.id)
      if (error) throw new Error(`channels: ${errText(error)}`)
      channels = new Map((data ?? []).map((c) => [String(c.id), c]))
    }
    const channel = chat.channel_id ? channels.get(chat.channel_id) : undefined
    if (!channel || channel.status !== 'connected' || channel.platform !== chat.platform || !channel.external_id) return false
    return Boolean(await getSecret(db, org.id, `channel:${chat.channel_id}:token`))
  }

  let sentHere = 0
  for (const { row, chat } of items) {
    const now = Date.now()
    const f = read(chat)

    if (isStale(state(row), cfg, now)) {
      s.closed += await close(db, org.id, row.id, 'done', row.touches > 0 ? 'Sin respuesta' : 'Pasó demasiado tiempo')
      continue
    }
    const v = verdict(row, chat, f)
    if (!v.ok) {
      s.closed += await close(db, org.id, row.id, 'stopped', v.reason)
      continue
    }

    const plan = planTouch(state(row), chat.last_inbound_at, chat.platform, cfg, org.timezone, now)
    if (!plan?.due) continue

    // Hay un toque que toca ahora. Sale solo únicamente si se cumple todo esto;
    // si no, queda para una persona (o para la próxima vuelta).
    const alone = cfg.mode === 'auto' && row.status === 'active' && plan.channel !== 'manual' && !chat.waiting_since && chat.ai_mode !== 'off'
    if (!alone || sentHere >= PER_ORG || s.sent >= PER_RUN || now > deadline || !(await canSend(chat))) {
      s.skipped++
      continue
    }

    try {
      const step = cfg.steps[plan.step]
      const written = await write(db, org, row, chat, f, plan, step, null)
      if (!written.send) {
        // La IA leyó la charla y recomienda no insistir (dijo que no, ya compró, está reclamando).
        s.closed += await close(db, org.id, row.id, 'stopped', written.reason || 'No hace falta insistir')
        continue
      }
      if (!(await stillDue(db, row, chat))) {
        s.skipped++
        continue
      }
      const template = plan.channel === 'template' ? step?.template : null
      const result = await sendTouch(db, row, chat, {
        body: fit(written.text, chat.platform),
        build: template ? templatePayloads(template, templateText(template, f).values) : textPayloads,
        sender: written.origin === 'ia' ? 'ai' : 'automation',
        allowSimulated: false,
      })
      if (result?.ok) {
        s.sent++
        sentHere++
        console.log('followup: toque', JSON.stringify({ org: org.id, follow_up: row.id, step: row.step, channel: plan.channel, origin: written.origin }))
      } else {
        s.skipped++
        if (result) console.warn('followup: el toque no salió', JSON.stringify({ org: org.id, follow_up: row.id, step: row.step }))
      }
    } catch (err) {
      // Un toque que falla no frena a los demás.
      s.skipped++
      console.error('followup: toque', JSON.stringify({ org: org.id, follow_up: row.id }), errText(err))
    }
  }
}

async function run(db: Db): Promise<Summary> {
  const started = Date.now()
  const s: Summary = { ok: true, orgs: 0, sent: 0, closed: 0, skipped: 0 }
  // Sólo las organizaciones que los prendieron: de las demás no se lee nada.
  const { data, error } = await db
    .from('organizations')
    .select('id, name, timezone, settings')
    .eq('settings->followups->>enabled', 'true')
    .order('created_at')
    .limit(500)
  if (error) throw new Error(`organizations: ${errText(error)}`)

  for (const raw of data ?? []) {
    if (Date.now() - started > BUDGET_MS) break
    const org: OrgRow = {
      id: String(raw.id),
      name: String(raw.name ?? ''),
      timezone: String(raw.timezone ?? '') || DEFAULT_TZ,
      settings: raw.settings && typeof raw.settings === 'object' ? raw.settings : {},
    }
    const cfg = settingsOf(org)
    if (!cfg.enabled) continue
    s.orgs++
    try {
      await runOrg(db, org, cfg, s, started + BUDGET_MS)
    } catch (err) {
      // Una organización que falla no frena a las demás.
      s.ok = false
      console.error('followup: organización', JSON.stringify({ org: org.id }), errText(err))
    }
  }
  console.log('followup:', JSON.stringify({ ...s, ms: Date.now() - started }))
  return s
}

let lastRunAt = 0
let running = false

async function scheduled(): Promise<Response> {
  const now = Date.now()
  // Dirección abierta: aunque la llamen seguido, trabaja como mucho una vez por minuto.
  if (running || now - lastRunAt < THROTTLE_MS) return json({ ok: true, orgs: 0, sent: 0, closed: 0, skipped: 0, throttled: true })
  lastRunAt = now
  running = true
  const job = run(serviceClient()).finally(() => {
    running = false
  })
  // Si quien llamó (pg_net) corta antes de la respuesta, la vuelta termina igual.
  runInBackground(job)
  return json(await job)
}

// ── A mano, desde la app ─────────────────────────────────────────────────────

/** El seguimiento, sólo si quien llama puede verlo: lo decide RLS con SU sesión. */
async function loadOwn(caller: Caller, id: unknown): Promise<{ row: Row; orgId: string }> {
  if (!isUuid(id)) throw new HttpError('invalido', 'Falta indicar el seguimiento.')
  const { data, error } = await caller.db.from('follow_ups').select(ROW_COLUMNS).eq('id', id).maybeSingle()
  if (error) throw new Error(`follow_ups: ${errText(error)}`)
  if (!data) throw new HttpError('no_encontrada', 'No encontramos ese seguimiento.')
  return { row: toRow(data as Record<string, unknown>), orgId: String(data.org_id) }
}

async function prepare(caller: Caller, id: unknown) {
  const { row, orgId } = await loadOwn(caller, id)
  const db = serviceClient()
  const org = await loadOrg(db, orgId)
  if (!org) throw new HttpError('no_encontrada', 'No encontramos la organización.')
  const cfg = settingsOf(org)
  const chat = await loadChat(db, orgId, row.conversation_id)
  // Lo pide una persona, que puede querer hacer el toque YA aunque falte, o cuando ya salieron todos:
  // el canal (texto libre, plantilla o a mano) sale de esta hora, no de la prevista.
  const plan = planNow(state(row), chat.last_inbound_at, chat.platform, cfg, org.timezone, Date.now())
  return { db, org, row, chat, plan, step: cfg.steps[plan.step] as TouchStep | undefined, facts: read(chat) }
}

async function draft(caller: Caller, input: Record<string, unknown>): Promise<Response> {
  const p = await prepare(caller, input.id)
  const previous = (text(input.previous) ?? '').slice(0, 600) || null
  const written = await write(p.db, p.org, p.row, p.chat, p.facts, p.plan, p.step, previous)
  return json({ ok: true, send: written.send, text: written.text, origin: written.origin, ...(written.reason ? { reason: written.reason } : {}) })
}

async function send(caller: Caller, input: Record<string, unknown>): Promise<Response> {
  const lost = new HttpError('invalido', 'Ese toque ya salió o se cortó.')
  if (typeof input.step !== 'number' || !Number.isInteger(input.step) || input.step < 0) throw new HttpError('invalido', 'Falta indicar qué toque es.')
  const p = await prepare(caller, input.id)
  if (p.row.status !== 'active' || p.row.step !== input.step) throw lost
  if (p.plan.channel === 'manual') throw new HttpError('invalido', 'Pasaron más de 24 horas: mandalo desde tu teléfono.')

  let touch: Pick<Touch, 'body' | 'build'>
  const template = p.plan.channel === 'template' ? p.step?.template : null
  if (template) {
    // Pasadas las 24 h sólo sale la plantilla aprobada: lo que se haya escrito no se usa.
    const t = templateText(template, p.facts)
    touch = { body: t.text, build: templatePayloads(template, t.values) }
  } else {
    const body = text(input.text)
    if (!body) throw new HttpError('invalido', 'Escribí el mensaje antes de enviar.')
    if (body.length > MAX_TEXT.whatsapp) throw new HttpError('invalido', 'El mensaje es demasiado largo (máximo 4.096 caracteres).')
    if (p.chat.platform === 'instagram' && new TextEncoder().encode(body).length > MAX_TEXT.instagram) {
      throw new HttpError('invalido', 'Instagram acepta mensajes de hasta 1.000 caracteres. Mandalo en dos partes.')
    }
    touch = { body, build: textPayloads }
  }

  const result = await sendTouch(p.db, p.row, p.chat, { ...touch, sender: 'user', sentBy: caller.userId, allowSimulated: true })
  if (!result) throw lost
  return json({
    ok: result.ok,
    ...(result.simulated ? { simulated: true } : {}),
    ...(result.message ? { message: result.message } : {}),
    row: result.row,
  })
}

Deno.serve(async (req: Request) => {
  const pre = preflight(req)
  if (pre) return pre
  try {
    if (req.method !== 'GET' && req.method !== 'POST') throw new HttpError('invalido', 'Método no permitido.', 405)
    // La vuelta programada llega sin cuerpo o con «{}»; sólo las acciones de la app traen datos.
    let input: Record<string, unknown> = {}
    if (req.method === 'POST') {
      const raw = new TextDecoder().decode(await readBody(req, 16 * 1024)).trim()
      if (raw) input = parseJsonObject(raw)
    }
    if (input.action === undefined || input.action === null) return await scheduled()
    if (input.action !== 'draft' && input.action !== 'send') throw new HttpError('invalido', 'No conocemos esa acción.')
    // Antes que nada, la sesión: sin un usuario válido no se consulta nada.
    const caller = await requireUser(req)
    return input.action === 'draft' ? await draft(caller, input) : await send(caller, input)
  } catch (err) {
    return fail(err)
  }
})
