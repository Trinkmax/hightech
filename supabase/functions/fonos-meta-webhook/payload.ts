// =============================================================================
// De lo que manda Meta a un mensaje «nuestro».
//
// PURO: sólo transforma el JSON del webhook (WhatsApp Cloud API e Instagram
// Messaging) en una forma común. No toca la base ni la red.
//
// Regla general: todo lo que llega se convierte en un mensaje visible. Lo que
// no sabemos mostrar (reacciones, tipos nuevos) queda como un mensaje de
// sistema corto, para que el vendedor vea que «algo pasó» en vez de perderlo.
// =============================================================================

export type Platform = 'whatsapp' | 'instagram'

export interface Inbound {
  platform: Platform
  /** phone_number_id (WhatsApp) o id de la cuenta de Instagram del negocio. */
  channelExternal: string
  /** wa_id o id de Instagram de quien escribe. */
  from: string
  name: string | null
  /** wamid / mid: identifica el mensaje y evita duplicados. */
  externalId: string
  /** text | image | audio | video | document | sticker | location | interactive | system */
  type: string
  body: string | null
  /** La hora que informa Meta, en milisegundos. */
  sentAtMs: number | null
  /** WhatsApp: el id del medio, para bajarlo con el token del canal. */
  mediaId: string | null
  /** Instagram: la URL directa del adjunto. */
  mediaUrl: string | null
  mediaMime: string | null
  filename: string | null
  meta: Record<string, unknown> | null
  /** El mensaje al que responde (id de Meta), si lo citó. */
  replyTo: string | null
}

export interface StatusUpdate {
  externalId: string
  status: 'sent' | 'delivered' | 'read' | 'failed'
  errorCode: number | null
}

type Json = Record<string, unknown>

function obj(v: unknown): Json {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {}
}

function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : []
}

function str(v: unknown): string | null {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  return typeof v === 'string' && v.trim() ? v : null
}

function finite(v: unknown): number | null {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}

function compact(meta: Json): Json | null {
  const out: Json = {}
  for (const [k, v] of Object.entries(meta)) if (v !== null && v !== undefined && v !== '') out[k] = v
  return Object.keys(out).length ? out : null
}

// ── WhatsApp ─────────────────────────────────────────────────────────────────

const WA_MEDIA = new Set(['image', 'video', 'audio', 'document', 'sticker'])

function whatsappMessage(raw: unknown, phoneNumberId: string, names: Map<string, string>, fallbackName: string | null): Inbound | null {
  const msg = obj(raw)
  const from = (str(msg.from) ?? '').replace(/\D/g, '')
  const id = str(msg.id)
  const type = str(msg.type) ?? 'unknown'
  // «request_welcome» avisa que alguien abrió el chat por primera vez: no es un mensaje.
  if (!from || !id || type === 'request_welcome') return null

  const seconds = finite(msg.timestamp)
  const context = obj(msg.context)
  const meta: Json = {}
  if (context.forwarded === true || context.frequently_forwarded === true) meta.forwarded = true
  const referral = obj(msg.referral)
  if (str(referral.source_url) || str(referral.headline)) {
    // Llegó desde un anuncio «clic a WhatsApp»: sirve para saber de dónde vino.
    meta.referral = compact({ source_url: str(referral.source_url), headline: str(referral.headline), source_type: str(referral.source_type) })
  }

  const out: Inbound = {
    platform: 'whatsapp',
    channelExternal: phoneNumberId,
    from,
    name: names.get(from) ?? fallbackName,
    externalId: id,
    type: 'system',
    body: null,
    sentAtMs: seconds !== null ? seconds * 1000 : null,
    mediaId: null,
    mediaUrl: null,
    mediaMime: null,
    filename: null,
    meta: null,
    replyTo: str(context.id),
  }

  if (type === 'text') {
    out.type = 'text'
    out.body = str(obj(msg.text).body)
  } else if (WA_MEDIA.has(type)) {
    const media = obj(msg[type])
    out.type = type
    out.body = str(media.caption)
    out.mediaId = str(media.id)
    out.mediaMime = str(media.mime_type)
    out.filename = str(media.filename)
    meta.media_id = out.mediaId
    meta.sha256 = str(media.sha256)
    meta.filename = out.filename
    if (type === 'audio' && media.voice === true) meta.voice = true
    if (type === 'sticker' && media.animated === true) meta.animated = true
  } else if (type === 'interactive') {
    const interactive = obj(msg.interactive)
    const reply = obj(interactive.button_reply ?? interactive.list_reply)
    out.type = 'interactive'
    out.body = str(reply.title) ?? (str(interactive.type) === 'nfm_reply' ? '[Formulario respondido]' : '[Respuesta a un botón]')
    meta.reply_id = str(reply.id)
  } else if (type === 'button') {
    const button = obj(msg.button)
    out.type = 'interactive'
    out.body = str(button.text) ?? '[Respuesta a un botón]'
    meta.payload = str(button.payload)
  } else if (type === 'location') {
    const location = obj(msg.location)
    const lat = finite(location.latitude)
    const lng = finite(location.longitude)
    out.type = 'location'
    out.body = lat !== null && lng !== null ? `📍 ${lat},${lng}` : '📍 Ubicación'
    meta.latitude = lat
    meta.longitude = lng
    meta.name = str(location.name)
    meta.address = str(location.address)
  } else if (type === 'reaction') {
    const reaction = obj(msg.reaction)
    const emoji = str(reaction.emoji)
    out.body = emoji ? `[Reacción: ${emoji}]` : '[Quitó la reacción]'
    meta.reaction_to = str(reaction.message_id)
  } else if (type === 'contacts') {
    const first = obj(arr(msg.contacts)[0])
    const name = str(obj(first.name).formatted_name)
    out.body = name ? `[Contacto compartido: ${name}]` : '[Contacto compartido]'
  } else if (type === 'order') {
    out.body = '[Pedido desde el catálogo]'
  } else if (type === 'system') {
    out.body = str(obj(msg.system).body) ?? '[Aviso de WhatsApp]'
  } else {
    // unsupported, ephemeral o un tipo que Meta agregó después.
    out.body = '[Mensaje no compatible]'
    meta.original_type = type
    meta.error_code = finite(obj(arr(msg.errors)[0]).code)
  }

  out.meta = compact(meta)
  return out
}

const WA_STATUSES = new Set(['sent', 'delivered', 'read', 'failed'])

/** `value` de un cambio `messages` de WhatsApp: mensajes entrantes y estados de los salientes. */
export function readWhatsApp(value: unknown): { phoneNumberId: string | null; messages: Inbound[]; statuses: StatusUpdate[] } {
  const v = obj(value)
  const phoneNumberId = str(obj(v.metadata).phone_number_id)
  const messages: Inbound[] = []
  const statuses: StatusUpdate[] = []
  if (!phoneNumberId) return { phoneNumberId: null, messages, statuses }

  const names = new Map<string, string>()
  let fallbackName: string | null = null
  for (const c of arr(v.contacts)) {
    const contact = obj(c)
    const name = str(obj(contact.profile).name)?.trim().slice(0, 120) ?? null
    const waId = (str(contact.wa_id) ?? '').replace(/\D/g, '')
    if (name && waId) names.set(waId, name)
    fallbackName ??= name
  }
  // Con un solo contacto el nombre es de quien escribe aunque los números no coincidan letra por letra.
  if (arr(v.contacts).length !== 1) fallbackName = null

  for (const raw of arr(v.messages)) {
    const message = whatsappMessage(raw, phoneNumberId, names, fallbackName)
    if (message) messages.push(message)
  }
  for (const raw of arr(v.statuses)) {
    const s = obj(raw)
    const id = str(s.id)
    const status = str(s.status)
    if (!id || !status || !WA_STATUSES.has(status)) continue
    statuses.push({ externalId: id, status: status as StatusUpdate['status'], errorCode: finite(obj(arr(s.errors)[0]).code) })
  }
  return { phoneNumberId, messages, statuses }
}

// ── Instagram ────────────────────────────────────────────────────────────────

// Lo que manda Instagram → el tipo con que lo mostramos y el texto si viene sin palabras.
const IG_ATTACHMENT: Record<string, { type: string; label: string | null }> = {
  image: { type: 'image', label: null },
  video: { type: 'video', label: null },
  audio: { type: 'audio', label: null },
  file: { type: 'document', label: null },
  share: { type: 'image', label: '[Publicación compartida]' },
  story_mention: { type: 'image', label: '[Mención en historia]' },
  reel: { type: 'video', label: '[Reel compartido]' },
  ig_reel: { type: 'video', label: '[Reel compartido]' },
}

function httpsUrl(v: unknown): string | null {
  const s = str(v)
  return s && /^https:\/\//i.test(s) ? s : null
}

function instagramEvent(raw: unknown): Inbound | null {
  const ev = obj(raw)
  const from = str(obj(ev.sender).id)
  const to = str(obj(ev.recipient).id)
  if (!from || !to) return null
  const sentAtMs = finite(ev.timestamp)

  const base = {
    platform: 'instagram' as const,
    channelExternal: to,
    from,
    name: null,
    sentAtMs,
    mediaId: null,
    mediaMime: null,
    filename: null,
  }

  if (ev.message) {
    const m = obj(ev.message)
    const mid = str(m.mid)
    // Los «eco» son nuestros propios envíos; los borrados no traen contenido.
    if (!mid || m.is_echo === true || m.is_deleted === true) return null
    const text = str(m.text)
    const attachments = arr(m.attachments).map(obj)
    const first = attachments[0]
    const kind = first ? str(first.type) : null
    const mapped = kind ? IG_ATTACHMENT[kind] : undefined
    const replyTo = obj(m.reply_to)
    const story = obj(replyTo.story)
    const meta: Json = {
      attachment_type: kind,
      // Con varios adjuntos, el primero es el del mensaje y el resto queda acá.
      more_attachments: attachments.length > 1 ? attachments.slice(1).map((a) => httpsUrl(obj(a.payload).url)).filter(Boolean) : null,
      quick_reply: str(obj(m.quick_reply).payload),
      story_url: httpsUrl(story.url),
    }

    let type = mapped?.type ?? 'text'
    let body = text ?? mapped?.label ?? null
    if (m.is_unsupported === true || (kind && !mapped && !text)) {
      type = 'system'
      body = '[Mensaje no compatible]'
    } else if (!body && !mapped && httpsUrl(story.url)) {
      body = '[Respuesta a tu historia]'
    }
    return {
      ...base,
      externalId: mid,
      type,
      body,
      mediaUrl: mapped ? httpsUrl(obj(first.payload).url) : null,
      meta: compact(meta),
      replyTo: str(replyTo.mid),
    }
  }

  if (ev.postback) {
    const p = obj(ev.postback)
    return {
      ...base,
      externalId: str(p.mid) ?? `${from}:boton:${sentAtMs ?? 0}`,
      type: 'interactive',
      body: str(p.title) ?? '[Respuesta a un botón]',
      mediaUrl: null,
      meta: compact({ payload: str(p.payload) }),
      replyTo: null,
    }
  }

  if (ev.reaction) {
    const r = obj(ev.reaction)
    const target = str(r.mid)
    if (!target) return null
    const emoji = str(r.emoji)
    return {
      ...base,
      // La reacción no tiene id propio (el mid es el del mensaje reaccionado): se arma uno estable.
      externalId: `${target}:reaccion:${str(r.action) ?? 'react'}:${sentAtMs ?? 0}`,
      type: 'system',
      body: str(r.action) === 'unreact' ? '[Quitó la reacción]' : `[Reacción: ${emoji ?? '❤️'}]`,
      mediaUrl: null,
      meta: compact({ reaction_to: target }),
      replyTo: null,
    }
  }

  // Acuses de lectura, entregas y demás avisos: no son mensajes.
  return null
}

/**
 * Una `entry` de Instagram. Los mensajes reales llegan en `messaging`; el botón
 * de prueba del panel de Meta los manda en `changes` (field «messages»).
 */
export function readInstagram(entry: unknown): Inbound[] {
  const e = obj(entry)
  const events = [
    ...arr(e.messaging),
    ...arr(e.changes).map(obj).filter((c) => c.field === 'messages').map((c) => c.value),
  ]
  const out: Inbound[] = []
  for (const raw of events) {
    const message = instagramEvent(raw)
    if (message) out.push(message)
  }
  return out
}
