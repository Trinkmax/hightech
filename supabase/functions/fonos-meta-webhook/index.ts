// =============================================================================
// fonos-meta-webhook — WhatsApp Cloud API + Instagram Messaging (verify_jwt: false)
//
// Cada organización registra SU app de Meta con esta URL de devolución:
//   https://<proyecto>.supabase.co/functions/v1/fonos-meta-webhook/<org_id>
//
//  · GET  → verificación de la suscripción: hub.verify_token tiene que ser el
//           secreto `meta_verify_token` de la organización.
//  · POST → eventos. Se valida X-Hub-Signature-256 con `meta_app_secret`.
//
// Orden de un POST:
//   1. Firma. Sin secreto cargado o con firma mala: 401 y no se lee nada más.
//   2. Se GUARDA cada mensaje (una llamada a la base, rápida) y se aplican los
//      estados de los enviados. Si la base falla se responde 500 y Meta
//      reintenta; los mensajes no se duplican (id de Meta único).
//   3. Se responde 200 enseguida. Lo lento (bajar medios, automatizaciones, IA)
//      sigue en segundo plano.
//
// WhatsApp ya no siempre manda el número de quien escribe: quien usa nombre de
// usuario llega con su id de usuario (BSUID). Se guarda con cualquiera de los dos.
//
// También llegan los «ecos»: lo que el negocio contesta desde su teléfono (la
// app de Instagram o WhatsApp Business). Se guardan para que el chat no quede
// «esperando respuesta», en segundo plano y sin disparar nada más (salvo una
// lista reenviada en el chat que las lee: ver after.ts).
//
// Un número que sigue también en la app de WhatsApp Business manda además, una
// vez, sus chats viejos y su agenda (past.ts), y avisa si se desconecta.
// =============================================================================
import { type Db, getSecret, runInBackground, serviceClient } from '../_shared/clients.ts'
import { errText, fail, HttpError, installRejectionGuard, isUuid, readBody, safeEqual } from '../_shared/http.ts'
import { type ChannelRef, fetchInstagramProfile, metaErrorText, verifySignature } from '../_shared/meta.ts'
import { type AfterContext, afterEchoes, afterInbound, type EchoJob } from './after.ts'
import { drainSync, keepSync } from './past.ts'
import { type Echo, type Inbound, type Platform, readAccountUpdate, readInstagram, readWhatsApp, readWhatsAppEchoes, type StatusUpdate } from './payload.ts'

installRejectionGuard()

const MAX_BODY = 1024 * 1024
// Una parte del historial puede traer miles de mensajes.
const MAX_BODY_SIGNED = 16 * 1024 * 1024
// Un mensaje «recién llegado» se guarda con la hora de la base, no la de Meta
// (que viene en segundos): así queda siempre después de lo que ya hay en el
// chat y el disparador que actualiza la conversación no lo saltea. La hora de
// Meta se respeta cuando el evento llega atrasado (reintentos).
const FRESH_MS = 90_000

function orgFromUrl(url: URL): string | null {
  const last = url.pathname.split('/').filter(Boolean).pop() ?? ''
  if (isUuid(last)) return last.toLowerCase()
  const param = url.searchParams.get('org')
  return isUuid(param) ? param.toLowerCase() : null
}

// ── Verificación (GET) ───────────────────────────────────────────────────────

async function verifySubscription(db: Db, orgId: string, url: URL): Promise<Response> {
  const mode = url.searchParams.get('hub.mode')
  const token = url.searchParams.get('hub.verify_token') ?? ''
  const challenge = url.searchParams.get('hub.challenge') ?? ''
  const expected = await getSecret(db, orgId, 'meta_verify_token', { fresh: true })
  if (mode === 'subscribe' && expected && token && challenge && safeEqual(token, expected)) {
    return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  }
  return new Response('Forbidden', { status: 403 })
}

// ── Firma (POST) ─────────────────────────────────────────────────────────────

// Si la firma no coincide con el secreto en memoria, puede ser que lo acaben de
// cambiar: se relee de la base, pero como mucho una vez cada 10 s por
// organización, para que un atacante no nos haga consultar en cada pedido.
const lastFreshRead = new Map<string, number>()

async function signatureProblem(db: Db, orgId: string, raw: BufferSource, header: string | null): Promise<string | null> {
  const secret = await getSecret(db, orgId, 'meta_app_secret')
  if (!secret) return 'Esta organización no tiene cargado el secreto de su app de Meta.'
  if (await verifySignature(raw, header, secret)) return null
  if (Date.now() - (lastFreshRead.get(orgId) ?? 0) > 10_000) {
    lastFreshRead.set(orgId, Date.now())
    const fresh = await getSecret(db, orgId, 'meta_app_secret', { fresh: true })
    if (fresh && fresh !== secret && (await verifySignature(raw, header, fresh))) return null
  }
  return 'La firma del pedido no es válida.'
}

// ── Guardado ─────────────────────────────────────────────────────────────────

type Channels = Map<string, ChannelRef | null>

/**
 * El canal, sólo si es de ESTA organización. Es la barrera entre empresas: la
 * firma prueba que el pedido viene de la app de Meta de la organización de la
 * URL, pero el cuerpo podría nombrar el número de otra. Sin esto, ese mensaje
 * entraría en la bandeja ajena.
 */
async function channelFor(db: Db, cache: Channels, orgId: string, platform: Platform, externalId: string): Promise<ChannelRef | null> {
  const key = `${platform}:${externalId}`
  if (cache.has(key)) return cache.get(key) ?? null
  const { data, error } = await db
    .from('channels')
    .select('id, platform, external_id, waba_id, graph_version, status')
    .eq('org_id', orgId)
    .eq('platform', platform)
    .eq('external_id', externalId)
    .maybeSingle()
  if (error) throw new Error(`channels: ${errText(error)}`)
  const channel = (data as ChannelRef | null) ?? null
  if (!channel) console.warn('webhook: canal desconocido para la organización', JSON.stringify({ org: orgId, platform }))
  cache.set(key, channel)
  return channel
}

interface IngestResult {
  ok?: boolean
  reason?: string
  org_id?: string
  conversation_id?: string
  message_id?: string | null
  duplicate?: boolean
  kind?: string
}

/** Nombre y usuario de Instagram, sólo la primera vez que alguien escribe (o si todavía no tenemos su usuario). */
async function instagramIdentity(db: Db, orgId: string, channel: ChannelRef, userId: string) {
  const known = await db.from('contacts').select('ig_username').eq('org_id', orgId).eq('ig_id', userId).maybeSingle()
  if (known.data?.ig_username) return null
  const token = await getSecret(db, orgId, `channel:${channel.id}:token`)
  return token ? await fetchInstagramProfile(channel, token, userId) : null
}

async function ingest(db: Db, orgId: string, channel: ChannelRef, inbound: Inbound): Promise<AfterContext | null> {
  const identity = inbound.platform === 'instagram' && inbound.from ? await instagramIdentity(db, orgId, channel, inbound.from) : null
  const late = inbound.sentAtMs !== null && Date.now() - inbound.sentAtMs > FRESH_MS
  // En WhatsApp puede venir el número, el id de usuario o los dos: la base reconoce a la persona por cualquiera.
  const { data, error } = await db.rpc('receive_message', {
    p_platform: inbound.platform,
    p_channel_external: inbound.channelExternal,
    p_from: inbound.from,
    p_user_id: inbound.userId,
    p_name: inbound.name ?? identity?.name ?? null,
    p_username: inbound.username ?? identity?.username ?? null,
    p_type: inbound.type,
    p_body: inbound.body,
    p_external_id: inbound.externalId,
    p_media_url: inbound.mediaUrl,
    p_media_mime: inbound.mediaMime,
    p_meta: inbound.meta,
    p_at: late ? new Date(inbound.sentAtMs!).toISOString() : null,
  })
  if (error) throw new Error(`receive_message: ${errText(error)}`)
  const result = (data ?? {}) as IngestResult
  if (!result.ok || result.org_id !== orgId) {
    console.warn('webhook: mensaje no guardado', JSON.stringify({ org: orgId, reason: result.reason ?? 'otra_organizacion' }))
    return null
  }
  // Repetido (Meta reintenta): ya se procesó la primera vez.
  if (result.duplicate || !result.message_id || !result.conversation_id) return null
  return { orgId, channel, inbound, conversationId: result.conversation_id, messageId: result.message_id, kind: result.kind ?? 'customer' }
}

// Un estado nunca retrocede: «leído» no vuelve a «entregado» aunque los avisos lleguen desordenados.
const CAN_BECOME: Record<StatusUpdate['status'], string[]> = {
  sent: ['pending'],
  delivered: ['pending', 'sent'],
  read: ['pending', 'sent', 'delivered'],
  failed: ['pending', 'sent'],
}

async function applyStatus(db: Db, orgId: string, update: StatusUpdate): Promise<void> {
  const patch: Record<string, unknown> = { status: update.status }
  if (update.status === 'failed') patch.error = metaErrorText({ code: update.errorCode, subcode: null, detail: null })
  const { error } = await db
    .from('messages')
    .update(patch)
    .eq('org_id', orgId)
    .eq('external_id', update.externalId)
    .eq('direction', 'outbound')
    .in('status', CAN_BECOME[update.status])
  // Un estado de un mensaje que no conocemos (mandado desde otra herramienta) es normal: no es un error.
  if (error) console.error('webhook: estado', errText(error))
}

/** El número se desconectó desde el celular (o volvió): Ajustes tiene que decirlo. */
async function applyAccount(db: Db, orgId: string, value: unknown, entryId: string | null): Promise<void> {
  const change = readAccountUpdate(value, entryId)
  if (!change?.account) return
  const { error } = await db
    .from('channels')
    .update(change.connected ? { status: 'connected', last_error: null } : { status: 'error', last_error: change.text })
    .eq('org_id', orgId)
    .eq('platform', 'whatsapp')
    .eq('waba_id', change.account)
  if (error) console.error('webhook: cuenta', errText(error))
}

/** Guarda todo lo del evento y devuelve lo que queda por hacer en segundo plano. `true` si llegó una parte del historial. */
async function store(db: Db, orgId: string, payload: Record<string, unknown>, pending: AfterContext[], echoes: EchoJob[]): Promise<boolean> {
  let synced = false
  const channels: Channels = new Map()
  const entries = Array.isArray(payload.entry) ? payload.entry : []

  // Los ecos sólo se anotan acá (se guardan después de responder). Pase lo que
  // pase con uno, los mensajes entrantes del mismo evento siguen su camino.
  const note = async (platform: Platform, list: Echo[], ...ids: string[]): Promise<void> => {
    if (!list.length) return
    try {
      let channel: ChannelRef | null = null
      for (const id of ids) channel ??= id ? await channelFor(db, channels, orgId, platform, id) : null
      if (!channel?.external_id) return
      for (const echo of list) echoes.push({ orgId, channel, echo: { ...echo, channelExternal: channel.external_id } })
    } catch (err) {
      console.error('webhook: eco', JSON.stringify({ org: orgId, platform }), errText(err))
    }
  }

  if (payload.object === 'whatsapp_business_account') {
    for (const entry of entries) {
      const changes = (entry as { changes?: unknown } | null)?.changes
      for (const change of Array.isArray(changes) ? changes : []) {
        const { field, value } = (change ?? {}) as { field?: unknown; value?: unknown }
        if (field === 'smb_message_echoes') {
          // Lo que el negocio mandó desde la app de WhatsApp Business.
          const sent = readWhatsAppEchoes(value)
          if (sent.phoneNumberId) await note('whatsapp', sent.echoes, sent.phoneNumberId)
          continue
        }
        if (field === 'history' || field === 'smb_app_state_sync') {
          const number = String((value as { metadata?: { phone_number_id?: unknown } } | null)?.metadata?.phone_number_id ?? '')
          const channel = number ? await channelFor(db, channels, orgId, 'whatsapp', number) : null
          if (!channel) continue
          await keepSync(db, orgId, channel.id, field, value)
          synced = true
          continue
        }
        if (field === 'account_update') {
          await applyAccount(db, orgId, value, String((entry as { id?: unknown } | null)?.id ?? '') || null)
          continue
        }
        const { phoneNumberId, messages, statuses } = readWhatsApp(value)
        if (!phoneNumberId || (!messages.length && !statuses.length)) continue
        const channel = await channelFor(db, channels, orgId, 'whatsapp', phoneNumberId)
        if (!channel) continue
        for (const message of messages) {
          const job = await ingest(db, orgId, channel, message)
          if (job) pending.push(job)
        }
        for (const status of statuses) await applyStatus(db, orgId, status)
      }
    }
  } else if (payload.object === 'instagram') {
    for (const entry of entries) {
      const entryId = String((entry as { id?: unknown } | null)?.id ?? '')
      const { messages, echoes: sent } = readInstagram(entry)
      // En un eco el que manda es la cuenta del negocio: por ese id (o el de la entrada) se busca el canal.
      for (const business of new Set(sent.map((e) => e.channelExternal))) {
        await note('instagram', sent.filter((e) => e.channelExternal === business), business, entryId)
      }
      for (const message of messages) {
        // El destinatario es la cuenta del negocio; si no la tenemos por ese id, se prueba con el de la entrada.
        const channel =
          (await channelFor(db, channels, orgId, 'instagram', message.channelExternal)) ??
          (entryId && entryId !== message.channelExternal ? await channelFor(db, channels, orgId, 'instagram', entryId) : null)
        if (!channel?.external_id) continue
        const job = await ingest(db, orgId, channel, { ...message, channelExternal: channel.external_id })
        if (job) pending.push(job)
      }
    }
  }
  return synced
}

Deno.serve(async (req: Request) => {
  try {
    const url = new URL(req.url)
    const orgId = orgFromUrl(url)
    if (!orgId) throw new HttpError('no_encontrada', 'Falta la organización en la dirección del webhook.')
    const db = serviceClient()

    if (req.method === 'GET') return await verifySubscription(db, orgId, url)
    if (req.method !== 'POST') throw new HttpError('invalido', 'Método no permitido.', 405)

    // La firma se calcula sobre los bytes tal como llegaron: se lee el cuerpo crudo.
    // Sin una firma con la forma correcta no se acepta un cuerpo grande.
    const signature = req.headers.get('x-hub-signature-256')
    const raw = await readBody(req, /^sha256=[0-9a-f]{64}$/i.test(signature ?? '') ? MAX_BODY_SIGNED : MAX_BODY)
    const problem = await signatureProblem(db, orgId, raw, signature)
    if (problem) throw new HttpError('sin_sesion', problem)

    let payload: Record<string, unknown>
    try {
      payload = JSON.parse(new TextDecoder().decode(raw))
    } catch {
      throw new HttpError('invalido', 'El pedido no es un JSON válido.')
    }

    const pending: AfterContext[] = []
    const echoes: EchoJob[] = []
    let failure: unknown = null
    let synced = false
    try {
      synced = await store(db, orgId, payload ?? {}, pending, echoes)
    } catch (err) {
      failure = err
    }

    // Lo que sí se guardó sigue su curso aunque otro mensaje del mismo evento haya fallado.
    if (pending.length) {
      const work = Promise.allSettled(pending.map((ctx) => afterInbound(db, ctx)))
      if (!runInBackground(work)) await work
    }
    // Los ecos van siempre después de responder: no pueden demorar ni romper lo entrante.
    if (echoes.length) {
      const work = afterEchoes(db, echoes)
      if (!runInBackground(work)) await work
    }
    if (payload?.object === 'whatsapp_business_account') {
      const work = drainSync(db, orgId, synced)
      if (!runInBackground(work)) await work
    }
    if (failure) throw failure
    return new Response('EVENT_RECEIVED', { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  } catch (err) {
    return fail(err)
  }
})
