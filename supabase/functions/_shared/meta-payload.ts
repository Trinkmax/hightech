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

// ── Botones, listas y plantillas ─────────────────────────────────────────────
// Lo que usan los turnos: el cliente toca un botón o elige un horario de una
// lista y el id de lo que tocó vuelve en el webhook. Los topes son los de Meta:
// si se pasan, rechaza el mensaje entero.

export interface ReplyButton {
  /** Vuelve tal cual en el webhook (`turno:ok:<id>`…). */
  id: string
  title: string
}

export interface ListRow {
  id: string
  title: string
  description?: string | null
}

/** Como se guarda en messages.media_meta.interactive (y como la app lo dibuja). */
export type Interactive =
  | { kind: 'buttons'; buttons: ReplyButton[] }
  | { kind: 'list'; button: string; rows: ListRow[]; section?: string | null }

/** Corta sin partir una letra ni un emoji. */
export function clip(text: string, max: number): string {
  const chars = [...text.trim()]
  return chars.length <= max ? chars.join('') : chars.slice(0, Math.max(1, max - 1)).join('') + '…'
}

// WhatsApp: el texto de un mensaje con botones o lista entra en 1024 caracteres.
const WA_INTERACTIVE_BODY = 1024

/** Instagram mide en bytes (1000): se corta sin partir una letra. */
function igText(text: string): string {
  let out = text
  while (new TextEncoder().encode(out).length > 1000) out = [...out].slice(0, -1).join('')
  return out
}

/**
 * Un mensaje con botones de respuesta o con una lista para elegir. En WhatsApp
 * son los mensajes interactivos (hasta 3 botones, o una lista de hasta 10
 * filas); en Instagram, respuestas rápidas debajo del texto (hasta 13).
 */
export function interactivePayloads(i: Interactive): PayloadBuilder {
  return (platform, to, out) => {
    const body = (out.body ?? '').trim()
    const options = i.kind === 'buttons' ? i.buttons.map((b) => ({ id: b.id, title: b.title })) : i.rows.map((r) => ({ id: r.id, title: r.title }))
    if (platform === 'instagram') {
      return [{
        recipient: { id: to },
        message: {
          text: igText(body),
          quick_replies: options.slice(0, 13).map((o) => ({ content_type: 'text', title: clip(o.title, 20), payload: o.id.slice(0, 1000) })),
        },
      }]
    }
    const interactive = i.kind === 'buttons'
      ? {
        type: 'button',
        body: { text: clip(body, WA_INTERACTIVE_BODY) },
        action: { buttons: i.buttons.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id.slice(0, 256), title: clip(b.title, 20) } })) },
      }
      : {
        type: 'list',
        body: { text: clip(body, WA_INTERACTIVE_BODY) },
        action: {
          button: clip(i.button, 20),
          sections: [{
            title: clip(i.section || 'Horarios', 24),
            rows: i.rows.slice(0, 10).map((r) => ({
              id: r.id.slice(0, 200),
              title: clip(r.title, 24),
              ...(r.description ? { description: clip(r.description, 72) } : {}),
            })),
          }],
        },
      }
    return [{ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'interactive', interactive }]
  }
}

export interface TemplateParam {
  /** Para las plantillas con variables con nombre ({{nombre}}); las numeradas van en orden. */
  name?: string | null
  text: string
}

export interface TemplateSpec {
  name: string
  language: string
  body: TemplateParam[]
  /**
   * Lo que devuelve cada botón de respuesta rápida, en el orden de los botones de
   * la plantilla (null en la posición de un botón que no es de respuesta rápida).
   */
  quickReplies?: (string | null)[]
}

/**
 * Una plantilla aprobada (sólo WhatsApp: es lo único que se puede mandar pasadas
 * las 24 h). Meta rechaza variables vacías, con saltos de línea o con más de
 * cuatro espacios seguidos.
 */
export function templatePayloads(t: TemplateSpec): PayloadBuilder {
  const parameters = t.body.map((p) => ({
    type: 'text',
    ...(p.name ? { parameter_name: p.name } : {}),
    text: clip(p.text.replace(/\s+/g, ' ').trim() || '-', 60),
  }))
  const buttons = (t.quickReplies ?? []).flatMap((payload, index) =>
    payload ? [{ type: 'button', sub_type: 'quick_reply', index: String(index), parameters: [{ type: 'payload', payload: payload.slice(0, 128) }] }] : []
  )
  const components = [...(parameters.length ? [{ type: 'body', parameters }] : []), ...buttons]
  return (_platform, to) => [{
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to,
    type: 'template',
    template: { name: t.name.trim(), language: { code: t.language.trim() || 'es_AR' }, ...(components.length ? { components } : {}) },
  }]
}

// ── Lo que vuelve cuando el cliente toca ─────────────────────────────────────

/**
 * El id de lo que tocó: el botón o la fila de la lista (WhatsApp), el botón de
 * una plantilla o una respuesta rápida o un botón de Instagram. Así lo guarda el
 * webhook en messages.media_meta.
 */
export function replyIdOf(meta: unknown): string | null {
  const m = meta && typeof meta === 'object' && !Array.isArray(meta) ? (meta as Record<string, unknown>) : {}
  for (const key of ['reply_id', 'payload', 'quick_reply']) {
    const v = m[key]
    if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 256)
  }
  return null
}

/**
 * Un botón de plantilla mandado sin datos propios devuelve su texto: «Confirmo»,
 * «Cambiar horario». Qué quiso decir, o null si no es ninguno de esos.
 */
export function buttonWord(text: string | null | undefined): 'ok' | 'change' | 'cancel' | null {
  const t = (text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[¡!¿?.,]/g, '').trim()
  if (/^(?:si )?(?:confirmo|confirmar|confirmado|ahi estare|voy)$/.test(t)) return 'ok'
  if (/^(?:cambiar(?: (?:el )?horario)?|elegir otro(?: horario)?|otro horario|reprogramar)$/.test(t)) return 'change'
  if (/^(?:cancelar(?: turno)?|no puedo(?: ir)?)$/.test(t)) return 'cancel'
  return null
}
