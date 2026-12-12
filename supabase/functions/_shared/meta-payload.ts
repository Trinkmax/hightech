// =============================================================================
// Qué se le manda a Meta por cada mensaje saliente (texto o adjunto).
//
// Módulo puro: sin Deno, sin red, sin imports. Así se puede probar con node
// (meta-payload.test.ts) y lo usa cualquier función sin cargar nada más.
// =============================================================================

export type Platform = 'whatsapp' | 'instagram'
export type MediaKind = 'image' | 'video' | 'audio' | 'document'

/** «audio/ogg; codecs=opus» → «audio/ogg» */
export function baseMime(mime: string | null | undefined): string {
  return (mime ?? '').split(';')[0].trim().toLowerCase()
}

// Sólo los formatos que WhatsApp acepta como foto, video o audio. Cualquier
// otro (un webp, un mov, un pdf) viaja como documento: llega igual, como archivo.
const KIND_BY_MIME: Record<string, MediaKind> = {
  'image/jpeg': 'image',
  'image/png': 'image',
  'video/mp4': 'video',
  'video/3gpp': 'video',
  'audio/aac': 'audio',
  'audio/mp4': 'audio',
  'audio/mpeg': 'audio',
  'audio/amr': 'audio',
  'audio/ogg': 'audio',
}

export function mediaKind(mime: string | null | undefined): MediaKind {
  return KIND_BY_MIME[baseMime(mime)] ?? 'document'
}

/**
 * ¿Sirve esta ruta del bucket como adjunto de un mensaje de la organización?
 * Devuelve qué tiene de malo, o null. El primer tramo TIENE que ser la
 * organización: es lo único que impide mandar un archivo de otra.
 */
export function mediaPathProblem(path: unknown, orgId: string): string | null {
  if (typeof path !== 'string' || !path || path.length > 400) return 'Falta el archivo adjunto.'
  if (!path.startsWith(`${orgId}/`) || path.length <= orgId.length + 1) return 'Ese archivo no es de tu organización.'
  // La ruta viaja dentro de una URL, y ahí «..» sube de carpeta. También lo hace
  // «%2e%2e» (por eso no se acepta ningún «%») y la barra invertida. Sin esto se
  // podría firmar el archivo de otra organización empezando la ruta con la propia.
  // deno-lint-ignore no-control-regex
  if (path.includes('..') || path.split('/').some((part) => !part || part === '.') || /[\x00-\x1f\x7f\\?#%]/.test(path)) {
    return 'La ruta del archivo no es válida.'
  }
  return null
}

export interface Outgoing {
  /** El texto, o el epígrafe cuando hay adjunto. */
  body: string | null
  media?: { kind: MediaKind; /** URL firmada, de vida corta, que Meta baja. */ link: string; filename?: string | null } | null
}

/** Uno o dos pedidos a la API de mensajes: el primero es EL mensaje; el segundo, el texto que no entró en él. */
export type PayloadBuilder = (platform: Platform, to: string, out: Outgoing, replyTo?: string | null) => Record<string, unknown>[]

// WhatsApp corta los epígrafes en 1024 caracteres.
const WA_CAPTION_MAX = 1024

function whatsappText(to: string, body: string): Record<string, unknown> {
  return { messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'text', text: { body, preview_url: true } }
}

function instagramText(to: string, body: string): Record<string, unknown> {
  return { recipient: { id: to }, message: { text: body } }
}

/** Sólo texto. Aparte de messagePayloads para que quien nunca manda adjuntos (el webhook) no cargue ese código. */
export const textPayloads: PayloadBuilder = (platform, to, out, replyTo) => {
  const body = out.body ?? ''
  if (platform === 'instagram') return [instagramText(to, body)]
  return [{ ...whatsappText(to, body), ...(replyTo ? { context: { message_id: replyTo } } : {}) }]
}

/** Texto o adjunto (con su epígrafe). */
export const messagePayloads: PayloadBuilder = (platform, to, out, replyTo) => {
  const media = out.media
  if (!media) return textPayloads(platform, to, out, replyTo)
  const caption = (out.body ?? '').trim()

  if (platform === 'instagram') {
    // Instagram no tiene epígrafes: el texto va como un segundo mensaje.
    const type = media.kind === 'document' ? 'file' : media.kind
    const first = { recipient: { id: to }, message: { attachment: { type, payload: { url: media.link } } } }
    return caption ? [first, instagramText(to, caption)] : [first]
  }

  // WhatsApp: fotos, videos y documentos llevan epígrafe; los audios no (y un
  // epígrafe demasiado largo tampoco entra): ahí el texto sale después, aparte.
  const fits = media.kind !== 'audio' && caption.length <= WA_CAPTION_MAX
  const first = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: media.kind,
    [media.kind]: {
      link: media.link,
      ...(caption && fits ? { caption } : {}),
      ...(media.kind === 'document' && media.filename ? { filename: media.filename } : {}),
    },
    ...(replyTo ? { context: { message_id: replyTo } } : {}),
  }
  return caption && !fits ? [first, whatsappText(to, caption)] : [first]
}
