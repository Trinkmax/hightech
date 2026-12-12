// =============================================================================
// fonos-send — la app manda un mensaje (verify_jwt: false; la sesión se valida acá)
//
// POST { conversation_id, body?, media?: { path, mime, filename?, size?, width?, height? }, reply_to_id?, client_id? }
//   → 200 { ok: true, row }                      enviado por Meta
//   → 200 { ok: true, simulated: true, row }     el local todavía no configuró ese canal en Meta
//   → 200 { ok: false, message, row }            no salió (row.status = failed): Meta lo rechazó, o el canal
//                                                está configurado pero desconectado, sin token o sin destinatario
//   → 4xx/5xx { code, message }                  no se llegó a intentar
//
// Hace falta `body` o `media` (con los dos, `body` es el epígrafe). `media.path`
// es un archivo que la app ya subió al bucket privado fonos-media, dentro de la
// carpeta de su organización.
//
// `row` es la fila de fonos.messages. Si viene client_id (el uuid del mensaje
// optimista que la app ya muestra) se usa como id de la fila, para que el
// tiempo real la reconcilie sola. Llamar de nuevo con el MISMO client_id es un
// reintento: reenvía esa fila si había fallado y, si ya salió, no manda nada.
// =============================================================================
import { requireUser, serviceClient } from '../_shared/clients.ts'
import { preflight } from '../_shared/cors.ts'
import { errText, fail, HttpError, installRejectionGuard, isUuid, json, readJson, text } from '../_shared/http.ts'
import { baseMime, mediaKind, type MediaKind, mediaPathProblem, messagePayloads, type Platform } from '../_shared/meta-payload.ts'
import { type ConversationRef, deliver, MAX_TEXT, type OutgoingMedia, signMedia } from '../_shared/meta.ts'

installRejectionGuard()

function optionalUuid(value: unknown, what: string): string | null {
  if (value === undefined || value === null || value === '') return null
  if (!isUuid(value)) throw new HttpError('invalido', `El dato «${what}» no es válido.`)
  return value.toLowerCase()
}

const MB = 1024 * 1024
// Lo que acepta cada plataforma por tipo de archivo. Avisar acá es mejor que
// un rechazo de Meta que llega más tarde y sin explicación.
const MAX_BYTES: Record<Platform, Record<MediaKind, number>> = {
  whatsapp: { image: 5 * MB, video: 16 * MB, audio: 16 * MB, document: 100 * MB },
  instagram: { image: 8 * MB, video: 25 * MB, audio: 25 * MB, document: 25 * MB },
}

interface MediaInput {
  path: unknown
  mime: string
  kind: MediaKind
  meta: Record<string, unknown>
}

/** Lo que la app dice del adjunto, ya revisado (la ruta se valida después, cuando se sabe la organización). */
function readMedia(value: unknown): MediaInput | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) throw new HttpError('invalido', 'El adjunto no es válido.')
  const m = value as Record<string, unknown>
  const mime = baseMime(typeof m.mime === 'string' ? m.mime : '') || 'application/octet-stream'
  if (mime.length > 100 || !/^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/.test(mime)) {
    throw new HttpError('invalido', 'El tipo del archivo no es válido.')
  }
  const meta: Record<string, unknown> = {}
  // El nombre lo ve el cliente (en documentos): sin barras ni caracteres de control.
  // deno-lint-ignore no-control-regex
  const filename = (text(m.filename) ?? '').replace(/[\x00-\x1f\x7f/\\]/g, '_').slice(0, 200)
  if (filename) meta.filename = filename
  for (const key of ['size', 'width', 'height'] as const) {
    const n = m[key]
    if (typeof n === 'number' && Number.isFinite(n) && n > 0) meta[key] = Math.round(n)
  }
  return { path: m.path, mime, kind: mediaKind(mime), meta }
}

Deno.serve(async (req: Request) => {
  const pre = preflight(req)
  if (pre) return pre
  try {
    if (req.method !== 'POST') throw new HttpError('invalido', 'Método no permitido.', 405)
    // Antes que nada, la sesión: sin un usuario válido no se lee ni el cuerpo.
    const caller = await requireUser(req)
    const input = await readJson(req, 64 * 1024)

    if (!isUuid(input.conversation_id)) throw new HttpError('invalido', 'Falta indicar la conversación.')
    const body = text(input.body)
    const attached = readMedia(input.media)
    if (!body && !attached) throw new HttpError('invalido', 'Escribí un mensaje o adjuntá un archivo antes de enviar.')
    if (body && body.length > MAX_TEXT.whatsapp) throw new HttpError('invalido', 'El mensaje es demasiado largo (máximo 4.096 caracteres).')
    const clientId = optionalUuid(input.client_id, 'client_id')
    let replyToId = optionalUuid(input.reply_to_id, 'reply_to_id')

    // La pregunta se hace con el cliente del usuario: RLS sólo devuelve la
    // conversación si quien llama es miembro de su organización.
    const found = await caller.db
      .from('conversations')
      .select('id, org_id, channel_id, contact_id, platform')
      .eq('id', input.conversation_id)
      .maybeSingle()
    if (found.error) throw new Error(`conversations: ${errText(found.error)}`)
    const conv = found.data as ConversationRef | null
    if (!conv) throw new HttpError('no_encontrada', 'No encontramos esa conversación.')

    // Instagram mide en bytes (los acentos y emojis pesan más de uno).
    if (body && conv.platform === 'instagram' && new TextEncoder().encode(body).length > MAX_TEXT.instagram) {
      throw new HttpError('invalido', 'Instagram acepta mensajes de hasta 1.000 caracteres. Mandalo en dos partes.')
    }

    if (replyToId) {
      // Sólo se puede citar un mensaje de esta misma conversación.
      const quoted = await caller.db.from('messages').select('id').eq('id', replyToId).eq('conversation_id', conv.id).maybeSingle()
      if (!quoted.data) replyToId = null
    }

    const db = serviceClient()
    let media: OutgoingMedia | null = null
    if (attached) {
      // La ruta la manda el navegador: tiene que estar dentro de la carpeta de
      // ESTA organización y existir. Firmarla con la clave de servicio prueba
      // que existe y es, además, el link que va a bajar Meta.
      const problem = mediaPathProblem(attached.path, conv.org_id)
      if (problem) throw new HttpError('invalido', problem)
      const path = attached.path as string
      const size = attached.meta.size
      if (typeof size === 'number' && size > MAX_BYTES[conv.platform][attached.kind]) {
        const app = conv.platform === 'instagram' ? 'Instagram' : 'WhatsApp'
        throw new HttpError('invalido', `El archivo es demasiado pesado para ${app} (máximo ${MAX_BYTES[conv.platform][attached.kind] / MB} MB).`)
      }
      const link = await signMedia(db, path)
      if (!link) throw new HttpError('invalido', 'No encontramos ese archivo. Adjuntalo de nuevo.')
      media = { path, mime: attached.mime, kind: attached.kind, meta: Object.keys(attached.meta).length ? attached.meta : null, link }
    }

    const result = await deliver(db, conv, {
      body,
      media,
      build: messagePayloads,
      sender: 'user',
      sentBy: caller.userId,
      replyToId,
      clientId,
      allowSimulated: true,
    })
    return json({
      ok: result.ok,
      ...(result.simulated ? { simulated: true } : {}),
      ...(result.message ? { message: result.message } : {}),
      row: result.row,
    })
  } catch (err) {
    return fail(err)
  }
})
