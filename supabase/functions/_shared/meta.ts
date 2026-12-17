// =============================================================================
// Meta (WhatsApp Cloud API + Instagram Messaging): firma de los webhooks,
// envío de mensajes, descarga de medios y el «envío con registro» que usan
// fonos-send, las automatizaciones y la respuesta automática de la IA.
//
// Cada organización conecta SU app de Meta: el token de cada canal vive en
// Vault como `channel:<channel_id>:token`.
// =============================================================================
import { type Db, forgetSecret, getSecret } from './clients.ts'
import { errText, fetchLimited, FetchGuardError, hmacSha256Hex, HttpError, safeEqual } from './http.ts'
import { baseMime, mediaPathProblem, type Outgoing, type PayloadBuilder, type Platform, textPayloads } from './meta-payload.ts'

export { baseMime, type Platform }

export const DEFAULT_GRAPH_VERSION = 'v24.0'
export const MEDIA_BUCKET = 'fonos-media'

/** Tope de un mensaje de texto: 4096 en WhatsApp, 1000 en Instagram. */
export const MAX_TEXT: Record<Platform, number> = { whatsapp: 4096, instagram: 1000 }

const SEND_TIMEOUT_MS = 15_000
const MEDIA_MAX_BYTES = 25 * 1024 * 1024

// ── Firma ────────────────────────────────────────────────────────────────────

/**
 * X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(cuerpo CRUDO, app secret).
 * Tiene que ser el cuerpo tal como llegó (bytes): Meta firma el JSON con los
 * acentos escapados, y volver a serializarlo cambia la firma.
 */
export async function verifySignature(rawBody: BufferSource, header: string | null, appSecret: string): Promise<boolean> {
  const given = /^sha256=([0-9a-f]{64})$/i.exec((header ?? '').trim())?.[1]?.toLowerCase()
  if (!given || !appSecret) return false
  return safeEqual(await hmacSha256Hex(appSecret, rawBody), given)
}

// ── Errores de Meta en castellano ────────────────────────────────────────────

export interface MetaError {
  code: number | null
  subcode: number | null
  detail: string | null
}

/** Lo que el vendedor tiene que entender (y, si se puede, qué hacer). */
export function metaErrorText(err: MetaError, platform: Platform = 'whatsapp'): string {
  const app = platform === 'instagram' ? 'Instagram' : 'WhatsApp'
  switch (err.code) {
    case 131047:
      return 'Pasaron más de 24 h desde su último mensaje: WhatsApp sólo deja mandar una plantilla.'
    case 190:
      return 'El token de Meta venció. Reconectá el canal en Ajustes.'
    case 131026:
      return 'No se pudo entregar: ese número no tiene WhatsApp o no puede recibir mensajes.'
    case 131030:
      return 'Ese número no está en la lista de destinatarios de prueba de tu app de Meta.'
    case 131031:
      return 'Meta bloqueó la cuenta de WhatsApp del negocio. Revisala en el administrador de Meta.'
    case 131042:
      return 'Meta frenó los envíos por un problema de pago en la cuenta de WhatsApp Business.'
    case 131049:
      return 'WhatsApp no entregó el mensaje para no saturar a esa persona. Probá más tarde.'
    case 131051:
      return 'WhatsApp no acepta ese tipo de mensaje.'
    case 131062:
      return 'WhatsApp no deja mandarle ese tipo de mensaje a quien no muestra su número.'
    case 131052:
    case 131053:
      return 'WhatsApp no pudo procesar el archivo adjunto.'
    case 4:
    case 80007:
    case 130429:
    case 131048:
    case 131056:
      return `${app} está limitando los envíos. Esperá unos minutos y probá de nuevo.`
    case 10:
      // En Instagram, el código 10 con este subcódigo es la ventana de 24 h.
      if (err.subcode === 2018278) return 'Pasaron más de 24 h desde su último mensaje: Instagram ya no deja responderle.'
      return 'A la app de Meta le faltan permisos para enviar mensajes. Revisá la conexión en Ajustes.'
    case 200:
    case 299:
      return 'A la app de Meta le faltan permisos para enviar mensajes. Revisá la conexión en Ajustes.'
    case 551:
      return 'Esa persona no está disponible para recibir mensajes ahora.'
    case 368:
      return 'Meta bloqueó temporalmente los envíos de esta cuenta por sus políticas.'
    case 100:
      if (err.subcode === 2018001) return 'No encontramos a esa persona en Instagram: puede haber borrado el chat.'
      return 'Meta rechazó el mensaje: revisá que el canal esté bien conectado.'
    case 1:
    case 2:
    case 131000:
    case 131016:
      return `${app} tuvo un problema para enviar el mensaje. Probá de nuevo.`
    default:
      return err.code ? `Meta rechazó el mensaje (código ${err.code}).` : 'No se pudo enviar el mensaje. Probá de nuevo.'
  }
}

function readGraphError(payload: unknown): MetaError {
  const e = (payload as { error?: Record<string, unknown> } | null)?.error ?? {}
  const data = e.error_data as { details?: unknown } | undefined
  return {
    code: typeof e.code === 'number' ? e.code : null,
    subcode: typeof e.error_subcode === 'number' ? e.error_subcode : null,
    detail: typeof data?.details === 'string' ? data.details : null,
  }
}

// ── Graph API ────────────────────────────────────────────────────────────────

export interface ChannelRef {
  id: string
  platform: Platform
  external_id: string | null
  /** En canales de Instagram: el id de la Página de Facebook, si se conectó por ahí. */
  waba_id: string | null
  graph_version: string | null
  status: string
}

function version(channel: ChannelRef): string {
  const v = (channel.graph_version ?? '').trim()
  return /^v\d{1,2}\.\d$/.test(v) ? v : DEFAULT_GRAPH_VERSION
}

/** Las claves de «Instagram Login» empiezan con «IG»; las de Facebook (usuario del sistema, Página), con «EAA». */
export const isInstagramToken = (token: string): boolean => /^IG/.test(token.trim())

/**
 * A qué servidor de Meta se le habla. Instagram tiene tres formas de conectarse:
 *  · clave de «Instagram Login» (sin Página): graph.instagram.com.
 *  · clave de un usuario del sistema del negocio (el «inicio de sesión unificado»): graph.facebook.com, con el ID de la cuenta de Instagram.
 *  · clave de la Página de Facebook (`waba_id` es la Página): graph.facebook.com.
 * Lo decide la clave y no un dato del canal: así ninguna pantalla puede dejarlo apuntando al lado equivocado.
 */
function graphHost(channel: ChannelRef, token: string): string {
  return channel.platform === 'instagram' && !channel.waba_id && isInstagramToken(token) ? 'https://graph.instagram.com' : 'https://graph.facebook.com'
}

export type GraphAnswer = { ok: true; data: Record<string, unknown> } | { ok: false; error: MetaError; /** En inglés, para el registro. */ message: string }

/**
 * Un pedido suelto a Graph con el token del canal: probar la clave, suscribir
 * la cuenta. Los mensajes no van por acá (ver deliver). `path` sale de los
 * identificadores del canal, que carga cada local: quien llama los valida antes.
 */
export async function graphCall(
  channel: ChannelRef,
  token: string,
  method: 'GET' | 'POST',
  path: string,
  params: Record<string, string> = {},
): Promise<GraphAnswer> {
  const url = new URL(`${graphHost(channel, token)}/${version(channel)}/${path}`)
  if (method === 'GET') for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  try {
    const res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}) },
      body: method === 'POST' ? JSON.stringify(params) : undefined,
      signal: AbortSignal.timeout(12_000),
    })
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null
    if (res.ok && data && !data.error) return { ok: true, data }
    const message = (data?.error as { message?: unknown } | undefined)?.message
    return { ok: false, error: readGraphError(data), message: typeof message === 'string' ? message.slice(0, 240) : `HTTP ${res.status}` }
  } catch {
    return { ok: false, error: { code: null, subcode: null, detail: null }, message: 'sin respuesta' }
  }
}

export type SendResult =
  | { ok: true; externalId: string | null; /** El mensaje salió, pero el texto que iba aparte no. */ followUpError?: MetaError }
  | { ok: false; error: MetaError }

async function postMessage(channel: ChannelRef, token: string, payload: Record<string, unknown>): Promise<SendResult> {
  const sender = channel.platform === 'whatsapp' ? (channel.external_id ?? '') : (channel.waba_id ?? channel.external_id ?? '')
  const url = `${graphHost(channel, token)}/${version(channel)}/${encodeURIComponent(sender)}/messages`
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    })
  } catch {
    // Sin respuesta no sabemos si salió: se informa como fallo para que lo reintenten a mano.
    return { ok: false, error: { code: null, subcode: null, detail: null } }
  }
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null
  if (!res.ok || !data || data.error) return { ok: false, error: readGraphError(data) }
  const messages = data.messages as { id?: unknown }[] | undefined
  const id = channel.platform === 'whatsapp' ? messages?.[0]?.id : data.message_id
  return { ok: true, externalId: typeof id === 'string' ? id : null }
}

/**
 * Manda los pedidos en orden. El primero es el mensaje: si falla, falló todo.
 * Los que siguen (el texto que acompaña a un audio, por ejemplo) no cambian el
 * resultado: el mensaje ya salió, y se avisa que el texto no.
 */
export async function sendPayloads(channel: ChannelRef, token: string, payloads: Record<string, unknown>[]): Promise<SendResult> {
  const first = await postMessage(channel, token, payloads[0])
  if (!first.ok) return first
  for (const extra of payloads.slice(1)) {
    const next = await postMessage(channel, token, extra)
    if (!next.ok) return { ...first, followUpError: next.error }
  }
  return first
}

/** Sólo a hosts de Meta: el token viaja en el pedido y no puede terminar en otro lado. */
function isMetaHost(host: string): boolean {
  return ['facebook.com', 'fbsbx.com', 'fbcdn.net', 'whatsapp.net', 'whatsapp.com', 'instagram.com', 'cdninstagram.com'].some(
    (d) => host === d || host.endsWith(`.${d}`),
  )
}

export interface DownloadedMedia {
  bytes: Uint8Array
  mime: string
}

/**
 * Baja un medio de WhatsApp: primero se pide la URL temporal (dura minutos) y
 * después el archivo, las dos veces con el token del canal.
 */
export async function downloadWhatsAppMedia(channel: ChannelRef, token: string, mediaId: string): Promise<DownloadedMedia> {
  const headers = { Authorization: `Bearer ${token}` }
  const info = await fetchLimited(`https://graph.facebook.com/${version(channel)}/${encodeURIComponent(mediaId)}`, {
    headers,
    timeoutMs: 10_000,
    maxBytes: 64 * 1024,
    allowHost: isMetaHost,
  })
  const meta = JSON.parse(new TextDecoder().decode(info.bytes)) as { url?: unknown; mime_type?: unknown; file_size?: unknown; error?: unknown }
  if (!info.ok || typeof meta.url !== 'string') {
    const err = readGraphError(meta)
    throw new FetchGuardError('network', `Meta no dio la URL del medio${err.code ? ` (código ${err.code})` : ''}`)
  }
  if (typeof meta.file_size === 'number' && meta.file_size > MEDIA_MAX_BYTES) {
    throw new FetchGuardError('too_large', 'archivo demasiado grande')
  }
  const file = await fetchLimited(meta.url, { headers, timeoutMs: 30_000, maxBytes: MEDIA_MAX_BYTES, allowHost: isMetaHost })
  if (!file.ok) throw new FetchGuardError('network', `Meta respondió ${file.status} al bajar el medio`)
  const mime = typeof meta.mime_type === 'string' && meta.mime_type ? meta.mime_type : file.contentType
  return { bytes: file.bytes, mime: baseMime(mime) || 'application/octet-stream' }
}

/**
 * Baja un adjunto de Instagram. El webhook trae una URL del CDN de Meta que
 * vence a los pocos días: por eso se copia al bucket. Va SIN token (la URL ya
 * viene firmada) y sólo a hosts de Meta.
 */
export async function downloadMetaUrl(url: string): Promise<DownloadedMedia> {
  const file = await fetchLimited(url, { timeoutMs: 30_000, maxBytes: MEDIA_MAX_BYTES, allowHost: isMetaHost })
  if (!file.ok) throw new FetchGuardError('network', `Meta respondió ${file.status} al bajar el medio`)
  return { bytes: file.bytes, mime: baseMime(file.contentType) || 'application/octet-stream' }
}

/** Nombre y usuario de quien escribe por Instagram. Es un extra: si falla, null. */
export async function fetchInstagramProfile(
  channel: ChannelRef,
  token: string,
  userId: string,
): Promise<{ name: string | null; username: string | null } | null> {
  try {
    const url = `${graphHost(channel, token)}/${version(channel)}/${encodeURIComponent(userId)}?fields=name,username`
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(2500) })
    if (!res.ok) return null
    const data = (await res.json()) as { name?: unknown; username?: unknown }
    return {
      name: typeof data.name === 'string' && data.name.trim() ? data.name.trim().slice(0, 120) : null,
      username: typeof data.username === 'string' && data.username.trim() ? data.username.trim().slice(0, 60) : null,
    }
  } catch {
    return null
  }
}

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/heic': 'heic',
  'audio/ogg': 'ogg', 'audio/opus': 'opus', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/amr': 'amr', 'audio/wav': 'wav',
  'video/mp4': 'mp4', 'video/3gpp': '3gp', 'video/quicktime': 'mov', 'video/webm': 'webm',
  'application/pdf': 'pdf', 'text/plain': 'txt', 'text/csv': 'csv', 'application/zip': 'zip',
  'application/msword': 'doc', 'application/vnd.ms-excel': 'xls', 'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
}

/** Extensión para guardar el archivo: por tipo, si no por el nombre original, si no «bin». */
export function extensionFor(mime: string | null | undefined, filename?: string | null): string {
  const byMime = EXT_BY_MIME[baseMime(mime)]
  if (byMime) return byMime
  const fromName = /\.([a-z0-9]{1,5})$/i.exec(filename ?? '')?.[1]?.toLowerCase()
  return fromName ?? 'bin'
}

/**
 * Un tramo seguro para una ruta de Storage (los wamid traen «=», «/» y «+»).
 * Sin «..» y sin punto al principio: un tramo «..» sacaría el archivo de la carpeta de la organización.
 */
export function pathSegment(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]/g, '_').replace(/\.{2,}/g, '_').replace(/^\./, '_').slice(0, 180) || '_'
}

// ── Envío con registro ───────────────────────────────────────────────────────

export interface ConversationRef {
  id: string
  org_id: string
  channel_id: string | null
  contact_id: string
  platform: Platform
}

export interface OutgoingMedia {
  /** Ruta dentro del bucket (empieza con la organización). */
  path: string
  mime: string
  /** image | video | audio | document */
  kind: string
  /** { filename, size, width, height }: lo que haya. */
  meta: Record<string, unknown> | null
  /** URL firmada para que Meta lo baje. */
  link: string
}

export interface DeliverParams {
  /** El texto, o el epígrafe del adjunto. */
  body: string | null
  media?: OutgoingMedia | null
  /** Arma los pedidos a Meta. Va por parámetro para que quien sólo manda texto no cargue lo de los adjuntos. */
  build: PayloadBuilder
  /**
   * Sin adjunto: el tipo de la fila («interactive» para botones y listas; si no, «text»)
   * y su media_meta (los botones, para que el chat los muestre como le llegaron al cliente).
   */
  type?: 'text' | 'interactive'
  meta?: Record<string, unknown> | null
  sender: 'user' | 'ai' | 'automation'
  sentBy?: string | null
  replyToId?: string | null
  /** El id que la app ya está mostrando (mensaje optimista). Reintentar con el mismo id reenvía ESE mensaje. */
  clientId?: string | null
  /**
   * Para el local que todavía no configuró ese canal en Meta (ningún canal de
   * esa plataforma con su id cargado): el mensaje se guarda como enviado, para
   * poder probar el producto. Si ya lo configuró y no se puede mandar, falla
   * igual. Las respuestas automáticas no lo usan: lo que no sale es un fallo.
   */
  allowSimulated: boolean
}

export interface DeliverResult {
  ok: boolean
  simulated?: true
  /** Qué pasó, en castellano, cuando ok es false. */
  message?: string
  /** La fila de fonos.messages tal como quedó (null sólo si no se pudo guardar nada). */
  row: Record<string, unknown> | null
}

type Row = Record<string, unknown>

const MESSAGE_COLUMNS =
  'id, org_id, conversation_id, direction, type, body, media_url, media_mime, media_meta, status, external_id, reply_to_id, sender, sent_by, error, created_at'

const MEDIA_TYPES = new Set(['image', 'video', 'audio', 'document'])

const NOT_CONNECTED = 'El canal no está conectado a Meta: no se pudo enviar. Revisalo en Ajustes.'
const NO_ADDRESS: Record<Platform, string> = {
  whatsapp: 'Este contacto no tiene WhatsApp cargado.',
  instagram: 'Este contacto no tiene Instagram cargado.',
}

/**
 * ¿El local ya configuró ese canal en Meta? Lo dice que haya algún canal de esa
 * plataforma con su id (external_id) cargado; los de los datos de ejemplo no lo tienen.
 */
async function isConfigured(db: Db, conv: ConversationRef, channel: ChannelRef | null): Promise<boolean> {
  if (channel?.external_id && channel.platform === conv.platform) return true
  const { data, error } = await db.from('channels').select('id').eq('org_id', conv.org_id).eq('platform', conv.platform).not('external_id', 'is', null).limit(1)
  if (error) throw new Error(`channels: ${errText(error)}`)
  return Boolean(data?.length)
}

/** La URL firmada (1 hora) de un archivo del bucket, o null si no existe. */
export async function signMedia(db: Db, path: string): Promise<string | null> {
  const { data, error } = await db.storage.from(MEDIA_BUCKET).createSignedUrl(path, 3600)
  return !error && typeof data?.signedUrl === 'string' ? data.signedUrl : null
}

// ── Reintentos ───────────────────────────────────────────────────────────────
// La app reintenta un envío llamando de nuevo con el MISMO client_id. La fila
// de fonos.messages hace de candado:
//  · sent / delivered / read, o un «pending» reciente → ya salió o está saliendo: no se manda otra vez.
//  · failed, o un «pending» viejo (un envío que se cortó a mitad) → se reenvía ESA fila.
// Mientras se reintenta, external_id guarda «retry:<ms>:<id>»: dice cuándo
// empezó el intento (created_at no sirve, es de la primera vez) y vuelve
// atómico el «me lo quedo yo» entre dos pedidos simultáneos.
const RETRY_AFTER_MS = 2 * 60_000
const RETRY_MARK = /^retry:(\d{13}):/

function lastAttemptAt(row: Row): number {
  const mark = RETRY_MARK.exec(String(row.external_id ?? ''))
  return mark ? Number(mark[1]) : Date.parse(String(row.created_at))
}

/** La marca interna del reintento no es un id de Meta: no se le muestra a nadie. */
function clean(row: Row | null): Row | null {
  return row && RETRY_MARK.test(String(row.external_id ?? '')) ? { ...row, external_id: null } : row
}

function asResult(row: Row | null): DeliverResult {
  if (row?.status !== 'failed') return { ok: true, row: clean(row) }
  return { ok: false, message: String(row.error ?? 'No se pudo enviar.'), row }
}

/** Se queda con la fila para reenviarla, o null si no corresponde (o si otro pedido se adelantó). */
async function claimRetry(db: Db, orgId: string, row: Row): Promise<Row | null> {
  const stale = row.status === 'pending' && Date.now() - lastAttemptAt(row) > RETRY_AFTER_MS
  if (row.status !== 'failed' && !stale) return null
  // El «where» repite lo que se acaba de leer: si otro pedido la tomó primero, ya no coincide.
  const base = db
    .from('messages')
    .update({ status: 'pending', error: null, external_id: `retry:${Date.now()}:${row.id}` })
    .eq('id', row.id)
    .eq('org_id', orgId)
    .eq('status', row.status)
  const { data, error } = await (row.external_id == null ? base.is('external_id', null) : base.eq('external_id', row.external_id))
    .select(MESSAGE_COLUMNS)
    .maybeSingle()
  if (error) throw new Error(`messages reintento: ${errText(error)}`)
  return (data as Row | null) ?? null
}

/**
 * Manda un mensaje (texto o adjunto) por el canal de la conversación y lo deja
 * registrado.
 *
 * Primero se guarda como «pending» y recién después se llama a Meta. Así el id
 * del mensaje funciona de candado (ver «Reintentos») y, si la función se corta
 * a mitad de camino, queda rastro de que se intentó.
 */
export async function deliver(db: Db, conv: ConversationRef, p: DeliverParams): Promise<DeliverResult> {
  const orgId = conv.org_id

  const [contactRes, channelRes] = await Promise.all([
    db.from('contacts').select('wa_id, ig_id, wa_user_id').eq('id', conv.contact_id).eq('org_id', orgId).maybeSingle(),
    conv.channel_id
      ? db.from('channels').select('id, platform, external_id, waba_id, graph_version, status').eq('id', conv.channel_id).eq('org_id', orgId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ])
  if (contactRes.error) throw new Error(`contacts: ${errText(contactRes.error)}`)
  if (channelRes.error) throw new Error(`channels: ${errText(channelRes.error)}`)

  const channel = channelRes.data as ChannelRef | null
  const contact = contactRes.data
  // WhatsApp ya no siempre da el número: a quien usa nombre de usuario se le
  // escribe por su id de usuario (BSUID). Si tenemos el número, va por el número.
  const byUserId = conv.platform === 'whatsapp' && !contact?.wa_id && Boolean(contact?.wa_user_id)
  const to = conv.platform === 'whatsapp' ? contact?.wa_id || contact?.wa_user_id : contact?.ig_id
  const tokenName = channel ? `channel:${channel.id}:token` : null
  const token = channel && tokenName ? await getSecret(db, orgId, tokenName) : null
  // «error» también cuenta como conectado: es un canal real que hay que
  // intentar usar (y mostrar el fallo), no una organización de demostración.
  const live = Boolean(channel && channel.status !== 'disconnected' && channel.external_id && channel.platform === conv.platform && token && to)

  // Si no se puede mandar de verdad, el mensaje queda fallido y con el motivo.
  // La única excepción es el local que TODAVÍA no configuró ese canal (y quien
  // llama lo permite): ahí se guarda como enviado para poder probar el producto.
  // Mostrarle la tilde a quien sí tiene Meta sería decirle que llegó algo que no llegó.
  let blocked: string | null = null
  if (!live) {
    if (!p.allowSimulated) blocked = NOT_CONNECTED
    else if (await isConfigured(db, conv, channel)) blocked = to ? NOT_CONNECTED : NO_ADDRESS[conv.platform]
  }

  const first = await insertMessage(db, conv, p, blocked ? { status: 'failed', error: blocked } : live ? { status: 'pending' } : { status: 'sent' })
  let row = first.row!
  if (first.existing) {
    if (row.direction !== 'outbound') throw new HttpError('invalido', 'Ese mensaje no se puede reenviar.')
    const claimed = await claimRetry(db, orgId, row)
    if (!claimed) {
      // Ya salió, o lo está mandando otro pedido: se devuelve como está (releído, por si cambió recién).
      const now = await db.from('messages').select(MESSAGE_COLUMNS).eq('id', row.id).eq('org_id', orgId).maybeSingle()
      return asResult((now.data as Row | null) ?? row)
    }
    row = claimed
  }
  const messageId = String(row.id)
  if (blocked) {
    if (!first.existing) return asResult(row)
    // Reintento de uno que no había salido, y ahora tampoco se puede: sigue fallido, con el motivo de hoy.
    const failed = await updateMessage(db, orgId, messageId, { status: 'failed', error: blocked, external_id: null })
    return asResult(failed ?? { ...row, status: 'failed', error: blocked, external_id: null })
  }
  if (!live) {
    if (!first.existing) return { ok: true, simulated: true, row }
    const sent = await updateMessage(db, orgId, messageId, { status: 'sent', error: null, external_id: null })
    return { ok: true, simulated: true, row: sent ?? { ...row, status: 'sent', external_id: null } }
  }

  let sent: SendResult
  let problem: string | null = null
  try {
    // Se manda lo que dice la fila: en un reintento, lo mismo que muestra la burbuja.
    const out: Outgoing = { body: typeof row.body === 'string' ? row.body : null }
    // Sólo una foto, un video, un audio o un documento llevan archivo (los botones van en el builder).
    if (MEDIA_TYPES.has(String(row.type))) {
      const ref = String(row.media_url ?? '')
      // En un reintento la ruta sale de la fila, y la fila la pudo haber escrito
      // cualquier miembro: se revisa igual que la que manda la app antes de firmarla.
      const path = ref.startsWith(`${MEDIA_BUCKET}/`) && !mediaPathProblem(ref.slice(MEDIA_BUCKET.length + 1), orgId) ? ref.slice(MEDIA_BUCKET.length + 1) : ''
      const link = path && p.media?.path === path ? p.media.link : path ? await signMedia(db, path) : null
      if (!link) problem = 'Ese archivo ya no está disponible. Adjuntalo de nuevo.'
      const filename = (row.media_meta as { filename?: unknown } | null)?.filename
      out.media = { kind: row.type as 'image' | 'video' | 'audio' | 'document', link: link ?? '', filename: typeof filename === 'string' ? filename : null }
    }
    let replyTo: string | null = null
    if (!problem && row.reply_to_id && conv.platform === 'whatsapp') {
      const { data } = await db.from('messages').select('external_id').eq('id', row.reply_to_id).eq('org_id', orgId).eq('conversation_id', conv.id).maybeSingle()
      replyTo = typeof data?.external_id === 'string' && !RETRY_MARK.test(data.external_id) ? data.external_id : null
    }
    if (problem) {
      sent = { ok: false, error: { code: null, subcode: null, detail: null } }
    } else {
      const payloads = p.build(conv.platform, String(to), out, replyTo)
      // Al id de usuario se le manda con `recipient` y SIN `to` (vale para texto, adjuntos y plantillas).
      if (byUserId) {
        for (const payload of payloads) {
          delete payload.to
          payload.recipient = String(to)
        }
      }
      sent = await sendPayloads(channel!, token!, payloads)
      // El número de prueba de Meta sólo le escribe a los celulares anotados en
      // su panel, y a los argentinos los anota sin el 9 (54 351…) aunque el
      // webhook los dé con el 9 (54 9 351…): se prueba de la otra forma. Con un
      // número propio esa lista no existe y esto nunca pasa.
      if (!sent.ok && sent.error.code === 131030 && !byUserId && /^549\d{10}$/.test(String(to))) {
        for (const payload of payloads) payload.to = `54${String(to).slice(3)}`
        sent = await sendPayloads(channel!, token!, payloads)
      }
    }
  } catch (err) {
    // Pase lo que pase entre guardar y mandar, el mensaje no puede quedar colgado en «pending».
    console.error('meta: envío', errText(err))
    sent = { ok: false, error: { code: null, subcode: null, detail: null } }
  }

  if (sent.ok) {
    // El adjunto salió pero el texto que iba aparte no: queda anotado en la fila, que igual figura enviada.
    const note = sent.followUpError ? `El archivo se envió, pero el texto no: ${metaErrorText(sent.followUpError, conv.platform)}` : null
    const done = await updateMessage(db, orgId, messageId, { status: 'sent', external_id: sent.externalId, error: note })
    return { ok: true, row: done ?? { ...row, status: 'sent', external_id: sent.externalId, error: note } }
  }

  const message = problem ?? metaErrorText(sent.error, conv.platform)
  if (sent.error.code === 190 && tokenName) {
    // El token ya no sirve: se marca el canal para que Ajustes lo muestre.
    forgetSecret(orgId, tokenName)
    await db.from('channels').update({ status: 'error', last_error: message }).eq('id', channel!.id).eq('org_id', orgId)
  }
  if (!problem) console.warn('meta: envío rechazado', JSON.stringify({ org: orgId, platform: conv.platform, code: sent.error.code, subcode: sent.error.subcode }))
  const failed = await updateMessage(db, orgId, messageId, { status: 'failed', error: message, external_id: null })
  return { ok: false, message, row: failed ?? { ...row, status: 'failed', error: message, external_id: null } }
}

/** Sólo texto: lo que usan las automatizaciones y la respuesta automática de la IA. */
export function deliverText(
  db: Db,
  conv: ConversationRef,
  p: { body: string; sender: DeliverParams['sender']; allowSimulated: boolean },
): Promise<DeliverResult> {
  return deliver(db, conv, { ...p, build: textPayloads })
}

async function insertMessage(
  db: Db,
  conv: ConversationRef,
  p: DeliverParams,
  extra: { status: string; error?: string },
): Promise<{ row: Row | null; existing: boolean }> {
  const { data, error } = await db
    .from('messages')
    .insert({
      ...(p.clientId ? { id: p.clientId } : {}),
      org_id: conv.org_id,
      conversation_id: conv.id,
      direction: 'outbound',
      type: p.media ? p.media.kind : (p.type ?? 'text'),
      body: p.body,
      ...(p.media
        ? { media_url: `${MEDIA_BUCKET}/${p.media.path}`, media_mime: p.media.mime, media_meta: p.media.meta }
        : p.meta ? { media_meta: p.meta } : {}),
      sender: p.sender,
      sent_by: p.sentBy ?? null,
      reply_to_id: p.replyToId ?? null,
      ...extra,
    })
    .select(MESSAGE_COLUMNS)
    .single()
  if (!error) return { row: data as Row, existing: false }

  // 23505 = ya existe una fila con ese id: es el reintento de un envío anterior…
  if (error.code === '23505' && p.clientId) {
    const prev = await db.from('messages').select(MESSAGE_COLUMNS).eq('id', p.clientId).eq('org_id', conv.org_id).eq('conversation_id', conv.id).maybeSingle()
    if (prev.data) return { row: prev.data as Row, existing: true }
    // …o un id que ya es de otro mensaje (de otra conversación o de otra organización).
    throw new HttpError('invalido', 'Ese identificador ya está usado por otro mensaje.')
  }
  throw new Error(`messages insert: ${errText(error)}`)
}

async function updateMessage(db: Db, orgId: string, id: string, patch: Row): Promise<Row | null> {
  const { data, error } = await db.from('messages').update(patch).eq('id', id).eq('org_id', orgId).select(MESSAGE_COLUMNS).maybeSingle()
  if (error) console.error('messages update:', errText(error))
  return (data as Row | null) ?? null
}
