// =============================================================================
// Lo que pasa DESPUÉS de guardar un mensaje entrante nuevo. Corre en segundo
// plano: a Meta ya se le contestó 200 y el mensaje ya está en la base, así que
// nada de esto puede hacer que se pierda.
//
//  1. Medios de WhatsApp → Storage (bucket fonos-media).
//  2. Si responde a otro mensaje, se enlaza (reply_to_id).
//  3. Chat de un proveedor → ¿es una lista de precios? Se interpreta y se guarda.
//  4. Chat de un cliente → automatizaciones, y con IA activada: etiquetas,
//     intención y (en modo automático) la respuesta.
//
// Lo pesado se le pide a otra función con un pedido interno firmado: la IA a
// fonos-ai y leer listas a fonos-ingest. Así ésta no carga el SDK de Anthropic,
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
  deliverText,
  type DownloadedMedia,
  downloadMetaUrl,
  downloadWhatsAppMedia,
  extensionFor,
  MAX_TEXT,
  MEDIA_BUCKET,
  pathSegment,
} from '../_shared/meta.ts'
import type { Inbound } from './payload.ts'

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
  if (inbound.mediaId || inbound.mediaUrl) await step('medio', ctx, () => storeMedia(db, ctx))
  if (inbound.replyTo) await step('cita', ctx, () => linkReply(db, ctx))
  // Una reacción o un aviso no se contestan ni se leen como lista.
  if (inbound.type === 'system') return
  if (ctx.kind === 'supplier') await step('lista de proveedor', ctx, () => readSupplierList(db, ctx))
  else if (ctx.kind === 'customer') await step('cliente', ctx, () => customerFlow(db, ctx))
}

// ── 1. Medios ────────────────────────────────────────────────────────────────

const GUESSED_MIME: Record<string, string> = { image: 'image/jpeg', video: 'video/mp4', audio: 'audio/mp4' }

/**
 * Copia el adjunto al bucket. WhatsApp manda un id (se baja con el token del
 * canal); Instagram, una URL de su CDN que vence a los pocos días: mientras
 * tanto el mensaje la muestra, y cuando termina la copia pasa a apuntar al bucket.
 */
async function storeMedia(db: Db, ctx: AfterContext): Promise<void> {
  const { orgId, channel, inbound, messageId } = ctx
  const meta = inbound.meta ?? {}
  // Si no se puede bajar, queda anotado el motivo (y en WhatsApp, media_meta.media_id para reintentar a mano).
  const giveUp = async (reason: string) => {
    await db.from('messages').update({ media_meta: { ...meta, media_error: reason } }).eq('id', messageId).eq('org_id', orgId)
  }

  try {
    let media: DownloadedMedia
    if (inbound.mediaId) {
      const token = await getSecret(db, orgId, `channel:${channel.id}:token`)
      if (!token) return await giveUp('sin_token')
      media = await downloadWhatsAppMedia(channel, token, inbound.mediaId)
    } else {
      media = await downloadMetaUrl(inbound.mediaUrl!)
      // Instagram no dice el tipo: si el CDN tampoco, se deduce del tipo de mensaje para que el navegador lo pueda mostrar.
      if (media.mime === 'application/octet-stream') media.mime = GUESSED_MIME[inbound.type] ?? media.mime
    }
    // <org>/<quien escribe>/<id del mensaje>.<ext> — el primer tramo es la organización: de eso depende quién puede leerlo.
    const path = `${orgId}/${pathSegment(inbound.from)}/${pathSegment(inbound.externalId)}.${extensionFor(media.mime, inbound.filename)}`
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

async function readSupplierList(db: Db, ctx: AfterContext): Promise<void> {
  const body = ctx.inbound.type === 'text' ? (ctx.inbound.body ?? '').trim() : ''
  // Una lista trae precios: un «dale, mañana te paso» no vale ni la consulta.
  if (body.length < 30 || !/\d{3}/.test(body)) return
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
  if (!source) return

  // Interpretarla (reglas y, si hace falta, IA) y guardarla es trabajo de
  // fonos-ingest. Como guarda él, la lista no se pierde aunque a esta función
  // se le acabe el tiempo esperando la respuesta.
  const payload = { action: 'supplier_message', org_id: ctx.orgId, source_id: String(source.id), message_id: ctx.messageId, text: body }
  const saved = await callInternal<{ items?: number; parser?: string }>('fonos-ingest/internal', payload, 145_000)
  if (saved.items) console.log('webhook: lista de proveedor guardada', JSON.stringify({ org: ctx.orgId, items: saved.items, parser: saved.parser }))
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

async function customerFlow(db: Db, ctx: AfterContext): Promise<void> {
  const { orgId, conversationId } = ctx
  const [org, convRes] = await Promise.all([
    loadOrg(db, orgId),
    db.from('conversations').select('id, org_id, channel_id, contact_id, platform, kind, ai_mode').eq('id', conversationId).eq('org_id', orgId).maybeSingle(),
  ])
  const conv = convRes.data as ConversationRow | null
  // Se vuelve a mirar el tipo: nunca se le contesta sola a un proveedor.
  if (!org || !conv || conv.kind !== 'customer') return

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

  if (!(await hasAi())) return
  const jobs: Promise<void>[] = []
  if (ai.auto_tag !== false) jobs.push(step('clasificar', ctx, () => classifyLater(db, ctx)))
  const mode = conv.ai_mode ?? ai.mode ?? 'suggest'
  if (mode === 'auto' && !replied && isAnswerable(ctx.inbound)) {
    jobs.push(step('respuesta automática', ctx, () => aiReply(db, conv, ctx, AUTO_REPLY_WAIT_MS)))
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
          if (replied || !isAnswerable(inbound) || !(await hasAi())) continue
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

/** Pide la respuesta (el mismo prompt de los borradores) y la manda. Devuelve si salió. */
async function aiReply(db: Db, conv: ConversationRow, ctx: AfterContext, waitMs: number): Promise<boolean> {
  if (waitMs) await sleep(waitMs)
  // Si después llegó otro mensaje, lo contesta su propio turno; si ya contestó alguien, no hace falta.
  if ((await latestMessageId(db, ctx, false)) !== ctx.messageId) return false
  const reply = String((await askAi<{ text?: unknown }>(ctx, 'reply', { conversation_id: ctx.conversationId }, 90_000)).text ?? '').trim()
  if (!reply) return false
  // Escribir lleva unos segundos: se vuelve a mirar antes de mandar.
  if ((await latestMessageId(db, ctx, false)) !== ctx.messageId) return false
  const sent = await deliverText(db, conv, { body: reply.slice(0, MAX_TEXT[conv.platform]), sender: 'ai', allowSimulated: false })
  return sent.ok
}
