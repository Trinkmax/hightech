// =============================================================================
// Lo que pasa DESPUÉS de guardar un mensaje entrante nuevo. Corre en segundo
// plano: a Meta ya se le contestó 200 y el mensaje ya está en la base, así que
// nada de esto puede hacer que se pierda.
//
//  1. Medios de WhatsApp → Storage (bucket fonos-media).
//  2. Si responde a otro mensaje, se enlaza (reply_to_id).
//  3. Chat de un proveedor → ¿es una lista de precios? Se interpreta y se guarda.
//     En el chat donde la gente del local REENVÍA listas de varios proveedores
//     (reads_lists) se deduce de quién es; si no se puede, se pregunta por ahí mismo.
//  4. Chat de un cliente → si tocó un botón de un turno (confirmar, elegir un
//     horario, cambiarlo), lo atiende fonos-agenda y nada más. Si no:
//     automatizaciones, los horarios libres si pide un turno (cuando el local lo
//     prendió) y, con IA activada: etiquetas, intención y (en modo automático) la
//     respuesta. Si pide hablar con una persona, la IA no contesta: ese chat
//     queda esperando al equipo.
//
// Lo pesado se le pide a otra función con un pedido interno firmado: la IA a
// fonos-ai, leer listas a fonos-ingest y los turnos a fonos-agenda. Así ésta no carga el SDK de Anthropic,
// los prompts, el catálogo ni el intérprete, y arranca rápido aunque Meta mande
// muchos eventos juntos.
// =============================================================================
import { loadOrg, localClock, type OrgRow } from '../_shared/catalog.ts'
import { AI_KEY_SECRET, type Db, getSecret } from '../_shared/clients.ts'
import { errText, FetchGuardError, isUuid } from '../_shared/http.ts'
import { callInternal } from '../_shared/internal.ts'
import {
  type ChannelRef,
  type ConversationRef,
  deliver,
  deliverText,
  type DownloadedMedia,
  downloadMetaUrl,
  downloadWhatsAppMedia,
  extensionFor,
  MAX_TEXT,
  MEDIA_BUCKET,
  pathSegment,
  signMedia,
} from '../_shared/meta.ts'
import { buttonWord, messagePayloads, replyIdOf } from '../_shared/meta-payload.ts'
import type { Echo, Inbound } from './payload.ts'

export interface AfterContext {
  orgId: string
  channel: ChannelRef
  inbound: Inbound
  conversationId: string
  messageId: string
  /** customer | supplier | group */
  kind: string
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Un pedido a fonos-ai en nombre de la organización (que ya fue validada al recibir el evento). */
function askAi<T>(ctx: AfterContext, action: string, extra: Record<string, unknown>, timeoutMs: number): Promise<T> {
  return callInternal<T>('fonos-ai', { action, org_id: ctx.orgId, ...extra }, timeoutMs)
}

/** Cada paso es independiente: si uno falla se registra y siguen los demás. */
async function step(name: string, ctx: AfterContext, run: () => Promise<unknown>): Promise<void> {
  try {
    await run()
  } catch (err) {
    console.error(`webhook: falló «${name}»`, JSON.stringify({ org: ctx.orgId, message: ctx.messageId }), errText(err))
  }
}

export async function afterInbound(db: Db, ctx: AfterContext): Promise<void> {
  const { inbound } = ctx
  if (inbound.mediaId || inbound.mediaUrl) {
    await step('medio', ctx, () =>
      storeMedia(db, {
        orgId: ctx.orgId, channel: ctx.channel, messageId: ctx.messageId,
        // WhatsApp puede no mandar el número: la carpeta lleva entonces el id de usuario.
        who: inbound.from ?? inbound.userId ?? 'sin-id',
        externalId: inbound.externalId, type: inbound.type, mediaId: inbound.mediaId, mediaUrl: inbound.mediaUrl, filename: inbound.filename, meta: inbound.meta,
      }))
  }
  if (inbound.replyTo) await step('cita', ctx, () => linkReply(db, ctx))
  // Una reacción o un aviso no se contestan ni se leen como lista.
  if (inbound.type === 'system') return
  if (ctx.kind === 'supplier') await step('lista de proveedor', ctx, () => supplierFlow(db, ctx))
  else if (ctx.kind === 'customer') await step('cliente', ctx, () => customerFlow(db, ctx))
}

// ── Ecos: lo que el negocio contestó desde su teléfono ───────────────────────

export interface EchoJob {
  orgId: string
  channel: ChannelRef
  echo: Echo
}

// Meta avisa como eco también lo que sale por fonOS, y ese aviso puede llegar
// antes de que deliver() termine de guardar el id que le devolvió Meta. Se
// espera un poco para que la base lo reconozca y no lo guarde dos veces.
const ECHO_WAIT_MS = 6000

/**
 * Guarda los ecos de un evento. No disparan automatizaciones ni IA: sólo quedan
 * en el chat. La excepción es el chat donde se reenvían listas: si el celular
 * del local está en las comunidades de los proveedores, las reenvía desde ahí.
 */
export async function afterEchoes(db: Db, jobs: EchoJob[]): Promise<void> {
  await sleep(ECHO_WAIT_MS)
  for (const job of jobs) {
    try {
      await recordEcho(db, job)
    } catch (err) {
      console.error('webhook: eco', JSON.stringify({ org: job.orgId }), errText(err))
    }
  }
}

async function recordEcho(db: Db, { orgId, channel, echo }: EchoJob): Promise<void> {
  const { data, error } = await db.rpc('record_echo', {
    p_platform: echo.platform,
    p_channel_external: echo.channelExternal,
    p_to: echo.to,
    p_user_id: echo.userId,
    p_type: echo.type,
    p_body: echo.body,
    p_external_id: echo.externalId,
    p_media_url: echo.mediaUrl,
    p_media_mime: echo.mediaMime,
    p_meta: echo.meta,
    // Siempre la hora del evento: es cuándo lo mandó la persona, no cuándo nos enteramos.
    p_at: echo.sentAtMs !== null ? new Date(echo.sentAtMs).toISOString() : null,
  })
  if (error) throw new Error(`record_echo: ${errText(error)}`)
  const result = (data ?? {}) as { ok?: boolean; org_id?: string; conversation_id?: string; message_id?: string | null; duplicate?: boolean; reason?: string }
  if (!result.ok || result.org_id !== orgId) {
    console.warn('webhook: eco no guardado', JSON.stringify({ org: orgId, reason: result.reason ?? 'otra_organizacion' }))
    return
  }
  // Ya estaba (salió por fonOS, o Meta repitió el aviso): no hay nada más que hacer.
  if (result.duplicate || !result.message_id) return
  if (echo.mediaId || echo.mediaUrl) {
    await storeMedia(db, {
      orgId, channel, messageId: result.message_id, who: echo.to ?? echo.userId ?? 'sin-id',
      externalId: echo.externalId, type: echo.type, mediaId: echo.mediaId, mediaUrl: echo.mediaUrl, filename: echo.filename, meta: echo.meta,
    })
  }
  if (echo.type === 'text' && result.conversation_id) {
    await listInbox(db, { orgId, conversationId: result.conversation_id, messageId: result.message_id, replyTo: null }, echo.body)
  }
}

// ── 1. Medios ────────────────────────────────────────────────────────────────

const GUESSED_MIME: Record<string, string> = { image: 'image/jpeg', video: 'video/mp4', audio: 'audio/mp4' }

interface MediaJob {
  orgId: string
  channel: ChannelRef
  messageId: string
  /** De quién es el chat (número, id de usuario o id de Instagram): es la carpeta del archivo. */
  who: string
  externalId: string
  type: string
  mediaId: string | null
  mediaUrl: string | null
  filename: string | null
  meta: Record<string, unknown> | null
}

/**
 * Copia el adjunto al bucket. WhatsApp manda un id (se baja con el token del
 * canal); Instagram, una URL de su CDN que vence a los pocos días: mientras
 * tanto el mensaje la muestra, y cuando termina la copia pasa a apuntar al bucket.
 * Vale igual para lo que entra y para lo que el negocio mandó desde su teléfono.
 */
async function storeMedia(db: Db, m: MediaJob): Promise<void> {
  const { orgId, channel, messageId } = m
  const meta = m.meta ?? {}
  // Si no se puede bajar, queda anotado el motivo (y en WhatsApp, media_meta.media_id para reintentar a mano).
  const giveUp = async (reason: string) => {
    await db.from('messages').update({ media_meta: { ...meta, media_error: reason } }).eq('id', messageId).eq('org_id', orgId)
  }

  try {
    let media: DownloadedMedia
    if (m.mediaId) {
      const token = await getSecret(db, orgId, `channel:${channel.id}:token`)
      if (!token) return await giveUp('sin_token')
      media = await downloadWhatsAppMedia(channel, token, m.mediaId)
    } else {
      media = await downloadMetaUrl(m.mediaUrl!)
      // Instagram no dice el tipo: si el CDN tampoco, se deduce del tipo de mensaje para que el navegador lo pueda mostrar.
      if (media.mime === 'application/octet-stream') media.mime = GUESSED_MIME[m.type] ?? media.mime
    }
    // <org>/<con quién es el chat>/<id del mensaje>.<ext> — el primer tramo es la organización: de eso depende quién puede leerlo.
    const path = `${orgId}/${pathSegment(m.who)}/${pathSegment(m.externalId)}.${extensionFor(media.mime, m.filename)}`
    const upload = await db.storage.from(MEDIA_BUCKET).upload(path, media.bytes, { contentType: media.mime, upsert: true })
    if (upload.error) throw new Error(`storage: ${upload.error.message}`)
    const { error } = await db
      .from('messages')
      .update({ media_url: `${MEDIA_BUCKET}/${path}`, media_mime: media.mime, media_meta: { ...meta, size: media.bytes.byteLength } })
      .eq('id', messageId)
      .eq('org_id', orgId)
    if (error) throw new Error(`messages: ${errText(error)}`)
  } catch (err) {
    console.warn('webhook: no se pudo guardar el medio', JSON.stringify({ org: orgId, message: messageId }), errText(err))
    await giveUp(err instanceof FetchGuardError ? err.reason : 'error')
  }
}

// ── 2. Citas ─────────────────────────────────────────────────────────────────

async function linkReply(db: Db, ctx: AfterContext): Promise<void> {
  const quoted = await db.from('messages').select('id').eq('org_id', ctx.orgId).eq('external_id', ctx.inbound.replyTo!).maybeSingle()
  if (!quoted.data?.id) return
  await db.from('messages').update({ reply_to_id: quoted.data.id }).eq('id', ctx.messageId).eq('org_id', ctx.orgId)
}

// ── 3. Listas de proveedores ─────────────────────────────────────────────────

async function supplierFlow(db: Db, ctx: AfterContext): Promise<void> {
  const body = ctx.inbound.type === 'text' ? (ctx.inbound.body ?? '').trim() : ''
  if (looksLikeList(body)) {
    const found = await db
      .from('supplier_sources')
      .select('id, supplier_id')
      .eq('org_id', ctx.orgId)
      .eq('kind', 'whatsapp')
      .eq('conversation_id', ctx.conversationId)
      .eq('is_active', true)
      .eq('auto_parse', true)
      .order('created_at')
      .limit(1)
    if (found.error) throw new Error(`supplier_sources: ${errText(found.error)}`)
    const source = found.data?.[0]
    if (source) {
      // El chat de UN proveedor. Interpretarla (reglas y, si hace falta, IA) y
      // guardarla es trabajo de fonos-ingest. Como guarda él, la lista no se pierde
      // aunque a esta función se le acabe el tiempo esperando la respuesta.
      const payload = { action: 'supplier_message', org_id: ctx.orgId, source_id: String(source.id), message_id: ctx.messageId, text: body }
      const saved = await callInternal<{ items?: number; parser?: string }>('fonos-ingest/internal', payload, 145_000)
      if (saved.items) console.log('webhook: lista de proveedor guardada', JSON.stringify({ org: ctx.orgId, items: saved.items, parser: saved.parser }))
      return
    }
  }

  // Sin fuente propia: puede ser el chat donde la gente del local reenvía las listas.
  await listInbox(db, { orgId: ctx.orgId, conversationId: ctx.conversationId, messageId: ctx.messageId, replyTo: ctx.inbound.replyTo }, body)
}

// Una lista trae precios: un «dale, mañana te paso» no vale ni la consulta.
const looksLikeList = (body: string) => body.length >= 30 && /\d{3}/.test(body)
// Un nombre de proveedor: corto, de un solo renglón y sin números largos.
const looksLikeName = (body: string) => body.length > 0 && body.length <= 60 && !/[\r\n]/.test(body) && !/\d{3}/.test(body)

interface ListContext {
  orgId: string
  conversationId: string
  messageId: string
  /** El mensaje al que responde (id de Meta). */
  replyTo: string | null
}

const REPLY_WINDOW_MS = 24 * 60 * 60 * 1000

/**
 * El chat donde la gente del local reenvía las listas que le llegan por
 * comunidades y grupos. Ahí no hay remitente que diga de quién son. Vale lo que
 * entra y también lo que se manda desde el celular del local.
 */
async function listInbox(db: Db, ctx: ListContext, text: string | null): Promise<void> {
  const body = (text ?? '').trim()
  const isList = looksLikeList(body)
  if (!isList && !looksLikeName(body)) return
  const chat = await db
    .from('conversations')
    .select('id, org_id, channel_id, contact_id, platform, kind, reads_lists, last_inbound_at')
    .eq('id', ctx.conversationId)
    .eq('org_id', ctx.orgId)
    .maybeSingle()
  if (chat.error) throw new Error(`conversations: ${errText(chat.error)}`)
  if (!chat.data || chat.data.kind !== 'supplier' || chat.data.reads_lists !== true) return
  const conv = chat.data as ConversationRef
  const reply = isList ? await forwardedList(ctx, body) : await assignList(ctx, body)
  if (!reply) return
  // Si esa persona no escribió en el último día, WhatsApp no deja contestarle: la
  // lista igual quedó cargada (o esperando dueño en Proveedores) y se ve en fonOS.
  const lastInbound = Date.parse(String(chat.data.last_inbound_at ?? ''))
  if (!Number.isFinite(lastInbound) || Date.now() - lastInbound > REPLY_WINDOW_MS) return
  // Se le contesta a quien la reenvió (es gente del local). Es un aviso automático:
  // si no se puede entregar queda como fallido, y no dispara nada más.
  const sent = await deliverText(db, conv, { body: reply.slice(0, MAX_TEXT[conv.platform]), sender: 'automation', allowSimulated: false })
  if (!sent.ok) console.warn('webhook: no se pudo avisar por la lista reenviada', JSON.stringify({ org: ctx.orgId, message: ctx.messageId }))
}

const products = (n: number) => (n === 1 ? '1 producto' : `${n} productos`)
const loaded = (n: number) => (n === 1 ? '1 producto cargado' : `${n} productos cargados`)
/** El nombre va en negrita de WhatsApp: sin los signos que la cortarían. */
const bold = (name: unknown) => `*${String(name ?? '').replace(/[*_~`\r\n]+/g, ' ').replace(/\s+/g, ' ').trim() || 'el proveedor'}*`

interface ListAnswer {
  ignored?: boolean
  held?: boolean
  unknown?: boolean
  list_id?: string
  items?: number
  supplier_name?: string
  names?: unknown
}

/** Una lista reenviada: fonos-ingest la carga si reconoce de quién es; si no, la guarda y acá se pregunta. */
async function forwardedList(ctx: ListContext, body: string): Promise<string | null> {
  const payload = { action: 'forwarded_list', org_id: ctx.orgId, conversation_id: ctx.conversationId, message_id: ctx.messageId, text: body }
  const res = await callInternal<ListAnswer>('fonos-ingest/internal', payload, 145_000)
  const count = Number(res.items ?? 0)
  if (res.held) return `No reconocí de quién es esta lista (${products(count)}). Respondeme con el nombre del proveedor y la cargo.`
  if (res.list_id) return `✅ ${bold(res.supplier_name)} · ${loaded(count)}`
  // No era una lista: en ese chat también se charla.
  return null
}

/** La respuesta a «¿de quién es?»: fonos-ingest busca la lista que esperaba y el proveedor que nombraron. */
async function assignList(ctx: ListContext, body: string): Promise<string | null> {
  const payload = { action: 'assign_list', org_id: ctx.orgId, conversation_id: ctx.conversationId, reply_to_external_id: ctx.replyTo, text: body }
  const res = await callInternal<ListAnswer>('fonos-ingest/internal', payload, 145_000)
  if (res.list_id) return `✅ ${bold(res.supplier_name)} · ${loaded(Number(res.items ?? 0))}. La próxima la reconozco sola.`
  if (res.unknown) {
    const names = (Array.isArray(res.names) ? res.names : []).map((n) => String(n ?? '').trim()).filter(Boolean).slice(0, 8)
    return `No encontré ese proveedor.${names.length ? ` Los que tenés: ${names.join(', ')}.` : ''} Si es nuevo, cargala desde fonOS.`
  }
  // No había ninguna lista esperando (o ya la resolvió otra persona): está charlando.
  return null
}

// ── 4. Clientes: automatizaciones e IA ───────────────────────────────────────

interface ConversationRow extends ConversationRef {
  kind: string
  ai_mode: string | null
}

function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

/**
 * «Fuera de horario». El horario del local es texto libre («Lunes a sábado de
 * 10 a 20 h»), así que se usa una regla fija: fuera de 9 a 20 h de lunes a
 * sábado, en la zona horaria de la organización.
 */
export function isOutsideHours(date: Date, timeZone: string): boolean {
  const { weekday, hour } = localClock(date, timeZone)
  return weekday === 0 || hour < 9 || hour >= 20
}

/** ¿Se puede contestar con IA? Sólo texto: una foto o un audio no los puede ver ni escuchar. */
function isAnswerable(inbound: Inbound): boolean {
  return (inbound.type === 'text' || inbound.type === 'interactive') && Boolean((inbound.body ?? '').trim())
}

const PERSON = '(?:persona|humano|humana|alguien|asesor|asesora|vendedor|vendedora|encargado|encargada|dueno|duena)'
const WANTS_PERSON = [
  new RegExp(`\\b(?:hablar|hablo|atiend\\w*|atender|comunic\\w*|pasame|pasas|derivame|contactar)\\b[^.?!\\n]{0,30}\\b${PERSON}\\b`),
  /\b(?:persona|humano) real\b/,
  /\b(?:sos|eres|es|estoy hablando con)\b[^.?!\n]{0,12}\b(?:un|una) (?:bot|robot|maquina|ia)\b/,
  /\bno (?:quiero|me gusta|me sirve|mas)\b[^.?!\n]{0,20}\b(?:bot|robot|maquina|ia)\b/,
]

/** ¿Pide que lo atienda una persona? Las reglas de WhatsApp exigen que siempre se pueda. */
export function wantsPerson(text: string | null): boolean {
  const t = fold(text ?? '')
  return WANTS_PERSON.some((re) => re.test(t))
}

/** La IA deja de contestar sola en ese chat (sigue sugiriendo) y queda esperando al equipo. */
async function handOver(db: Db, ctx: AfterContext): Promise<void> {
  const { error } = await db.from('conversations').update({ ai_mode: 'suggest' }).eq('id', ctx.conversationId).eq('org_id', ctx.orgId)
  if (error) throw new Error(`conversations: ${errText(error)}`)
}

// ── Turnos ───────────────────────────────────────────────────────────────────

/**
 * ¿Tocó un botón de un turno? El id viaja en el botón o en la fila de la lista
 * («turno:ok:<id>», «turno:pick:<hora>:<servicio>»…). Un botón de plantilla
 * mandado sin datos devuelve sólo su texto («Confirmo»): ése se pasa como palabra.
 */
export function turnoReply(inbound: Pick<Inbound, 'type' | 'meta'>): string | null {
  const id = replyIdOf(inbound.meta)
  if (!id) return null
  if (id.startsWith('turno:')) return id
  const word = inbound.type === 'interactive' && typeof inbound.meta?.payload === 'string' ? buttonWord(id) : null
  return word ? `turno:word:${word}` : null
}

const TURNO_WORDS = /\b(?:turno|turnos|cita|agendar|agendame|agendarme|reservar|reservame|reservarme)\b/
const TURNO_ASK = /\?|\b(?:quiero|queria|quisiera|necesito|puedo|podes|podria|podrias|tenes|tienen|hay|dame|dar|sacar|pedir|reservar|reservame|reservarme|agendar|agendame|agendarme|coordinar)\b/
const TURNO_NOT = /\bno\s+(?:quiero|necesito|hace falta)\b[^.?!\n]{0,20}\b(?:turno|cita)\b/

/** ¿Pide un turno? («¿tenés turno mañana?», «quiero agendar para ver el 17»). */
export function wantsTurno(text: string | null): boolean {
  const t = fold(text ?? '')
  return TURNO_WORDS.test(t) && TURNO_ASK.test(t) && !TURNO_NOT.test(t)
}

interface AgendaFlags {
  enabled?: boolean
  auto_offer?: boolean
  customer_booking?: string
}

async function customerFlow(db: Db, ctx: AfterContext): Promise<void> {
  const { orgId, conversationId } = ctx
  const [org, convRes] = await Promise.all([
    loadOrg(db, orgId),
    db.from('conversations').select('id, org_id, channel_id, contact_id, platform, kind, ai_mode').eq('id', conversationId).eq('org_id', orgId).maybeSingle(),
  ])
  const conv = convRes.data as ConversationRow | null
  // Se vuelve a mirar el tipo: nunca se le contesta sola a un proveedor.
  if (!org || !conv || conv.kind !== 'customer') return

  // Un botón de un turno lo atiende fonos-agenda, y ahí termina: un «Confirmo» no
  // dispara automatizaciones ni lo contesta la IA (aunque fonos-agenda falle).
  const turno = turnoReply(ctx.inbound)
  if (turno) {
    let handled = false
    await step('turno', ctx, async () => {
      const res = await callInternal<{ handled?: boolean }>(
        'fonos-agenda/internal',
        { action: 'reply', org_id: orgId, conversation_id: conversationId, message_id: ctx.messageId, reply: turno },
        60_000,
      )
      handled = res.handled === true
    })
    // Un botón con su id es de un turno siempre; una palabra suelta sólo si había un turno al que se refiere.
    if (handled || !turno.startsWith('turno:word:')) return
  }

  const ai = org.settings.ai ?? {}
  // «off» en la conversación apaga TODA la IA para ese chat.
  const aiOn = ai.enabled === true && conv.ai_mode !== 'off'
  // Sin clave cargada no tiene sentido ni molestar a fonos-ai.
  let ready: boolean | undefined
  const hasAi = async (): Promise<boolean> => {
    ready ??= aiOn ? Boolean(await getSecret(db, orgId, AI_KEY_SECRET)) : false
    return ready
  }

  let replied = false
  await step('automatizaciones', ctx, async () => {
    replied = await runAutomations(db, ctx, org, conv, hasAi)
  })

  // Pide un turno y el local quiere que se le ofrezcan los horarios solos.
  const agenda = (org.settings as { agenda?: AgendaFlags }).agenda
  if (!replied && agenda?.auto_offer === true && agenda.enabled !== false && agenda.customer_booking !== 'off' && ctx.inbound.type === 'text' && wantsTurno(ctx.inbound.body)) {
    await step('ofrecer turnos', ctx, async () => {
      const res = await callInternal<{ sent?: boolean }>('fonos-agenda/internal', { action: 'offer', org_id: orgId, conversation_id: conversationId }, 30_000)
      replied = res.sent === true
    })
  }

  if (!(await hasAi())) return
  const jobs: Promise<void>[] = []
  if (ai.auto_tag !== false) jobs.push(step('clasificar', ctx, () => classifyLater(db, ctx)))
  const mode = conv.ai_mode ?? ai.mode ?? 'suggest'
  if (mode === 'auto' && isAnswerable(ctx.inbound)) {
    if (wantsPerson(ctx.inbound.body)) jobs.push(step('pasar a una persona', ctx, () => handOver(db, ctx)))
    else if (!replied) jobs.push(step('respuesta automática', ctx, () => aiReply(db, conv, ctx, AUTO_REPLY_WAIT_MS)))
  }
  await Promise.all(jobs)
}

interface AutomationRow {
  id: string
  trigger: unknown
  actions: unknown
  runs_count: number | null
}

// La misma respuesta automática no se repite en el mismo chat por un rato: sin
// esto, cada mensaje fuera de horario dispararía otro «ahora estamos cerrados».
const SAME_REPLY_QUIET_MS = 12 * 60 * 60 * 1000

async function runAutomations(
  db: Db,
  ctx: AfterContext,
  org: OrgRow,
  conv: ConversationRow,
  hasAi: () => Promise<boolean>,
): Promise<boolean> {
  const { orgId, inbound, conversationId, messageId } = ctx
  const { data, error } = await db.from('automations').select('id, trigger, actions, runs_count').eq('org_id', orgId).eq('is_active', true).order('created_at')
  if (error) throw new Error(`automations: ${errText(error)}`)

  const body = fold(inbound.body ?? '')
  let first: boolean | undefined
  const isFirstMessage = async (): Promise<boolean> => {
    if (first === undefined) {
      // El primer mensaje entrante del chat tiene que ser ESTE (y no «hay uno
      // solo»: si entran dos juntos, los dos ya están guardados).
      const oldest = await db
        .from('messages').select('id').eq('org_id', orgId).eq('conversation_id', conversationId).eq('direction', 'inbound')
        .order('created_at').order('id').limit(1).maybeSingle()
      first = oldest.data?.id === messageId
    }
    return first
  }

  let replied = false
  for (const automation of (data ?? []) as AutomationRow[]) {
    const trigger = (automation.trigger && typeof automation.trigger === 'object' ? automation.trigger : {}) as Record<string, unknown>
    if (trigger.event !== 'message_received') continue
    if ((trigger.platform === 'whatsapp' || trigger.platform === 'instagram') && trigger.platform !== inbound.platform) continue
    const keywords = (Array.isArray(trigger.keywords) ? trigger.keywords : []).map((k) => fold(String(k ?? '')).trim()).filter(Boolean)
    if (keywords.length && !keywords.some((k) => body.includes(k))) continue
    if (trigger.outside_hours === true && !isOutsideHours(new Date(), org.timezone)) continue
    if (trigger.only_first === true && !(await isFirstMessage())) continue

    let ran = false
    for (const raw of Array.isArray(automation.actions) ? automation.actions : []) {
      const action = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
      try {
        if (action.type === 'reply') {
          const reply = typeof action.body === 'string' ? action.body.trim().slice(0, MAX_TEXT[conv.platform]) : ''
          if (!reply) continue
          const since = new Date(Date.now() - SAME_REPLY_QUIET_MS).toISOString()
          const recent = await db
            .from('messages').select('body').eq('org_id', orgId).eq('conversation_id', conversationId)
            .eq('direction', 'outbound').eq('sender', 'automation').gte('created_at', since)
            .order('created_at', { ascending: false }).limit(20)
          if ((recent.data ?? []).some((m) => m.body === reply)) continue
          const sent = await deliverText(db, conv, { body: reply, sender: 'automation', allowSimulated: false })
          replied = replied || sent.ok
          ran = true
        } else if (action.type === 'tag') {
          if (!isUuid(action.tag_id)) continue
          // La etiqueta tiene que ser de esta organización (la clave foránea sola no lo garantiza).
          const tag = await db.from('tags').select('id').eq('id', action.tag_id).eq('org_id', orgId).maybeSingle()
          if (!tag.data) continue
          await db.from('conversation_tags').upsert(
            { conversation_id: conversationId, tag_id: action.tag_id, org_id: orgId, source: 'automation' },
            { onConflict: 'conversation_id,tag_id', ignoreDuplicates: true },
          )
          ran = true
        } else if (action.type === 'ai_reply') {
          if (replied || !isAnswerable(inbound) || wantsPerson(inbound.body) || !(await hasAi())) continue
          replied = await aiReply(db, conv, ctx, 0)
          ran = true
        }
        // «notify» y cualquier otra acción todavía no hacen nada acá.
      } catch (err) {
        console.error('webhook: acción de automatización', JSON.stringify({ org: orgId, automation: automation.id, type: action.type }), errText(err))
      }
    }
    if (ran) {
      await db.from('automations').update({ runs_count: (automation.runs_count ?? 0) + 1, last_run_at: new Date().toISOString() }).eq('id', automation.id).eq('org_id', orgId)
    }
  }
  return replied
}

// La gente escribe de a varios mensajes cortos («hola» / «precio del 16?» / «en
// negro»). Antes de usar la IA se espera unos segundos y sólo sigue quien
// procesa el ÚLTIMO mensaje: una sola respuesta que tiene en cuenta todo.
const AUTO_REPLY_WAIT_MS = 7000
const CLASSIFY_WAIT_MS = 5000

async function latestMessageId(db: Db, ctx: AfterContext, onlyInbound: boolean): Promise<string | null> {
  let query = db.from('messages').select('id').eq('org_id', ctx.orgId).eq('conversation_id', ctx.conversationId)
  if (onlyInbound) query = query.eq('direction', 'inbound')
  const { data } = await query.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle()
  return data?.id ? String(data.id) : null
}

async function classifyLater(db: Db, ctx: AfterContext): Promise<void> {
  await sleep(CLASSIFY_WAIT_MS)
  if ((await latestMessageId(db, ctx, true)) !== ctx.messageId) return
  // fonos-ai clasifica y deja aplicadas la intención, el resumen y las etiquetas.
  await askAi(ctx, 'classify', { conversation_id: ctx.conversationId }, 60_000)
}

/**
 * La imagen del presupuesto que armó Tex (fonos-ai ya la dejó en el bucket):
 * sólo si está en la carpeta de presupuestos de ESTA organización.
 */
function quoteMedia(v: unknown, orgId: string): { path: string; mime: string; kind: string; meta: Record<string, unknown> | null } | null {
  if (!v || typeof v !== 'object') return null
  const m = v as Record<string, unknown>
  const path = typeof m.path === 'string' ? m.path : ''
  if (!/^[0-9a-f-]{36}\/presupuestos\/[0-9a-f-]{36}\.png$/.test(path) || !path.startsWith(`${orgId}/`)) return null
  return { path, mime: 'image/png', kind: 'image', meta: m.meta && typeof m.meta === 'object' ? (m.meta as Record<string, unknown>) : null }
}

/** Pide la respuesta (el mismo prompt de los borradores) y la manda. Devuelve si salió. */
async function aiReply(db: Db, conv: ConversationRow, ctx: AfterContext, waitMs: number): Promise<boolean> {
  if (waitMs) await sleep(waitMs)
  // Si después llegó otro mensaje, lo contesta su propio turno; si ya contestó alguien, no hace falta.
  if ((await latestMessageId(db, ctx, false)) !== ctx.messageId) return false
  const res = await askAi<{ text?: unknown; media?: unknown; quote_id?: unknown }>(ctx, 'reply', { conversation_id: ctx.conversationId }, 90_000)
  const reply = String(res.text ?? '').trim()
  const quoteId = isUuid(res.quote_id) ? res.quote_id : null
  // Escribir lleva unos segundos: se vuelve a mirar antes de mandar.
  if (!reply || (await latestMessageId(db, ctx, false)) !== ctx.messageId) {
    // El presupuesto que se armó para esta respuesta ya no sale: queda anulado.
    if (quoteId) await db.from('quotes').update({ status: 'cancelled' }).eq('id', quoteId).eq('org_id', conv.org_id)
    return false
  }
  const body = reply.slice(0, MAX_TEXT[conv.platform])
  // Si Tex armó el presupuesto, va la imagen (la plantilla del local) con la respuesta de epígrafe.
  const media = quoteMedia(res.media, conv.org_id)
  const link = media ? await signMedia(db, media.path) : null
  const sent = media && link
    ? await deliver(db, conv, { body, media: { ...media, link }, build: messagePayloads, sender: 'ai', allowSimulated: false })
    : await deliverText(db, conv, { body, sender: 'ai', allowSimulated: false })
  if (quoteId) {
    const done = media && link && sent.ok && typeof sent.row?.id === 'string'
    await db.from('quotes').update(done ? { message_id: sent.row!.id } : { status: 'cancelled' }).eq('id', quoteId).eq('org_id', conv.org_id)
  }
  return sent.ok
}
