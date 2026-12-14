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
  /**
   * wa_id o id de Instagram de quien escribe. En WhatsApp puede faltar: quien usa
   * nombre de usuario llega sólo con su id de usuario (`userId`).
   */
  from: string | null
  /** WhatsApp: el id de usuario (BSUID, «US.1349…»). Viene siempre; el número, no. */
  userId: string | null
  /** WhatsApp: el nombre de usuario, si lo tiene. */
  username: string | null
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

/**
 * Un mensaje que mandó el propio negocio y que Meta avisa como «eco»: lo que se
 * contesta desde el teléfono (app de Instagram, WhatsApp Business) y también lo
 * que sale por la API. La base descarta lo que ya tiene guardado.
 */
export interface Echo {
  platform: Platform
  channelExternal: string
  /** A quién se le escribió: wa_id o id de Instagram (en WhatsApp puede faltar). */
  to: string | null
  /** WhatsApp: el id de usuario (BSUID) del destinatario. */
  userId: string | null
  externalId: string
  type: string
  body: string | null
  sentAtMs: number | null
  mediaId: string | null
  mediaUrl: string | null
  mediaMime: string | null
  filename: string | null
  meta: Record<string, unknown> | null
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

interface Content {
  type: string
  body: string | null
  mediaId: string | null
  mediaMime: string | null
  filename: string | null
  meta: Json
  /** Un tipo que no sabemos mostrar (unsupported, ephemeral o uno que Meta agregó después). */
  unknown: boolean
}

/** El contenido de un mensaje de WhatsApp, venga de un cliente o del propio negocio. */
function whatsappContent(msg: Json, type: string): Content {
  const out: Content = { type: 'system', body: null, mediaId: null, mediaMime: null, filename: null, meta: {}, unknown: false }
  const meta = out.meta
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
    out.unknown = true
    out.body = '[Mensaje no compatible]'
    meta.original_type = type
    meta.error_code = finite(obj(arr(msg.errors)[0]).code)
  }
  return out
}

const digits = (v: unknown): string | null => (str(v) ?? '').replace(/\D/g, '') || null
/** Un id de usuario de WhatsApp (BSUID): se guarda tal cual, sin espacios. */
const userIdOf = (v: unknown): string | null => str(v)?.trim().slice(0, 160) || null

interface Names {
  /** Nombre de perfil, por número y por id de usuario. */
  names: Map<string, string>
  usernames: Map<string, string>
  /** Con un solo contacto en el evento, es el de quien escribe aunque los ids no coincidan letra por letra. */
  onlyName: string | null
  onlyUsername: string | null
}

function whatsappMessage(raw: unknown, phoneNumberId: string, who: Names): Inbound | null {
  const msg = obj(raw)
  const from = digits(msg.from)
  const userId = userIdOf(msg.from_user_id)
  const id = str(msg.id)
  const type = str(msg.type) ?? 'unknown'
  // Sin número y sin id de usuario no hay a quién atribuírselo. «request_welcome»
  // avisa que alguien abrió el chat por primera vez: no es un mensaje.
  if ((!from && !userId) || !id || type === 'request_welcome') return null

  const seconds = finite(msg.timestamp)
  const context = obj(msg.context)
  const content = whatsappContent(msg, type)
  const meta = content.meta
  if (context.forwarded === true || context.frequently_forwarded === true) meta.forwarded = true
  const referral = obj(msg.referral)
  if (str(referral.source_url) || str(referral.headline)) {
    // Llegó desde un anuncio «clic a WhatsApp»: sirve para saber de dónde vino.
    meta.referral = compact({ source_url: str(referral.source_url), headline: str(referral.headline), source_type: str(referral.source_type) })
  }
  const known = <T>(map: Map<string, T>): T | undefined => (from ? map.get(from) : undefined) ?? (userId ? map.get(userId) : undefined)

  return {
    platform: 'whatsapp',
    channelExternal: phoneNumberId,
    from,
    userId,
    username: known(who.usernames) ?? who.onlyUsername,
    name: known(who.names) ?? who.onlyName,
    externalId: id,
    type: content.type,
    body: content.body,
    sentAtMs: seconds !== null ? seconds * 1000 : null,
    mediaId: content.mediaId,
    mediaUrl: null,
    mediaMime: content.mediaMime,
    filename: content.filename,
    meta: compact(meta),
    replyTo: str(context.id),
  }
}

// Lo que no es un mensaje nuevo del negocio: borró o editó uno anterior, o reaccionó.
const ECHO_SKIPPED = new Set(['revoke', 'edit', 'reaction', 'system', 'request_welcome'])

function whatsappEcho(raw: unknown, phoneNumberId: string): Echo | null {
  const msg = obj(raw)
  const to = digits(msg.to)
  const userId = userIdOf(msg.to_user_id)
  const id = str(msg.id)
  const type = str(msg.type) ?? 'unknown'
  if ((!to && !userId) || !id || ECHO_SKIPPED.has(type)) return null
  const content = whatsappContent(msg, type)
  // Un tipo que no conocemos no se guarda como si el negocio hubiera escrito «[Mensaje no compatible]».
  if (content.unknown) return null
  const seconds = finite(msg.timestamp)
  return {
    platform: 'whatsapp',
    channelExternal: phoneNumberId,
    to,
    userId,
    externalId: id,
    type: content.type,
    body: content.body,
    sentAtMs: seconds !== null ? seconds * 1000 : null,
    mediaId: content.mediaId,
    mediaUrl: null,
    mediaMime: content.mediaMime,
    filename: content.filename,
    meta: compact(content.meta),
  }
}

/** `value` de un cambio `smb_message_echoes`: lo que el negocio mandó desde la app de WhatsApp Business. */
export function readWhatsAppEchoes(value: unknown): { phoneNumberId: string | null; echoes: Echo[] } {
  const v = obj(value)
  const phoneNumberId = str(obj(v.metadata).phone_number_id)
  const echoes: Echo[] = []
  if (!phoneNumberId) return { phoneNumberId: null, echoes }
  for (const raw of arr(v.message_echoes)) {
    const echo = whatsappEcho(raw, phoneNumberId)
    if (echo) echoes.push(echo)
  }
  return { phoneNumberId, echoes }
}

const WA_STATUSES = new Set(['sent', 'delivered', 'read', 'failed'])

/** `value` de un cambio `messages` de WhatsApp: mensajes entrantes y estados de los salientes. */
export function readWhatsApp(value: unknown): { phoneNumberId: string | null; messages: Inbound[]; statuses: StatusUpdate[] } {
  const v = obj(value)
  const phoneNumberId = str(obj(v.metadata).phone_number_id)
  const messages: Inbound[] = []
  const statuses: StatusUpdate[] = []
  if (!phoneNumberId) return { phoneNumberId: null, messages, statuses }

  const who: Names = { names: new Map(), usernames: new Map(), onlyName: null, onlyUsername: null }
  for (const c of arr(v.contacts)) {
    const contact = obj(c)
    const profile = obj(contact.profile)
    const name = str(profile.name)?.trim().slice(0, 120) ?? null
    const username = str(profile.username)?.trim().replace(/^@/, '').slice(0, 60) || null
    // A la persona se la reconoce por su número, por su id de usuario o por los dos.
    for (const key of [digits(contact.wa_id), userIdOf(contact.user_id)]) {
      if (!key) continue
      if (name) who.names.set(key, name)
      if (username) who.usernames.set(key, username)
    }
    who.onlyName ??= name
    who.onlyUsername ??= username
  }
  if (arr(v.contacts).length !== 1) {
    who.onlyName = null
    who.onlyUsername = null
  }

  for (const raw of arr(v.messages)) {
    const message = whatsappMessage(raw, phoneNumberId, who)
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

function instagramEvent(raw: unknown): Inbound | Echo | null {
  const ev = obj(raw)
  const from = str(obj(ev.sender).id)
  const to = str(obj(ev.recipient).id)
  if (!from || !to) return null
  const sentAtMs = finite(ev.timestamp)

  const base = {
    platform: 'instagram' as const,
    channelExternal: to,
    from,
    userId: null,
    username: null,
    name: null,
    sentAtMs,
    mediaId: null,
    mediaMime: null,
    filename: null,
  }

  if (ev.message) {
    const m = obj(ev.message)
    const mid = str(m.mid)
    // Los borrados no traen contenido. «is_self» es el mensaje de prueba que Meta
    // hace mandarse a uno mismo al configurar el webhook: no es de ningún cliente.
    if (!mid || m.is_deleted === true || m.is_self === true) return null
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
    const mediaUrl = mapped ? httpsUrl(obj(first.payload).url) : null
    if (m.is_echo === true) {
      // Un «eco»: lo mandó el negocio (sender) a un cliente (recipient). Lo que no sabemos mostrar no se guarda.
      if (type === 'system') return null
      return {
        platform: 'instagram', channelExternal: from, to, userId: null, externalId: mid, type, body, sentAtMs,
        mediaId: null, mediaUrl, mediaMime: null, filename: null, meta: compact(meta),
      }
    }
    return {
      ...base,
      externalId: mid,
      type,
      body,
      mediaUrl,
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
export function readInstagram(entry: unknown): { messages: Inbound[]; echoes: Echo[] } {
  const e = obj(entry)
  const events = [
    ...arr(e.messaging),
    ...arr(e.changes).map(obj).filter((c) => c.field === 'messages').map((c) => c.value),
  ]
  const messages: Inbound[] = []
  const echoes: Echo[] = []
  for (const raw of events) {
    const event = instagramEvent(raw)
    if (!event) continue
    if ('to' in event) echoes.push(event)
    else messages.push(event)
  }
  return { messages, echoes }
}
