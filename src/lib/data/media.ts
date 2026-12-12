'use client'

// Los adjuntos de los chats (fotos, audios, videos, documentos) viven en el
// bucket privado `fonos-media`. En la fila del mensaje queda la ruta
// («fonos-media/<organización>/…») y acá se cambia por un link firmado que dura
// una hora: nadie de afuera puede abrir un archivo aunque conozca la ruta.

import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'

export const MEDIA_BUCKET = 'fonos-media'
const SIGNED_SECONDS = 3600

export type MediaKind = 'image' | 'video' | 'audio' | 'document'

/** Lo que subió este dispositivo se muestra desde la memoria, sin volver a bajarlo. */
const localPreviews = new Map<string, string>()

export function rememberLocalPreview(path: string, url: string) {
  localPreviews.set(path, url)
}

/** La ruta dentro del bucket, o null si la referencia ya es un link que se puede abrir tal cual. */
function bucketPath(ref: string | null | undefined): string | null {
  return ref && ref.startsWith(`${MEDIA_BUCKET}/`) ? ref.slice(MEDIA_BUCKET.length + 1) : null
}

/**
 * El link para mostrar un adjunto. `enabled` deja pedirlo recién cuando la
 * burbuja está por verse: abrir un chat con cien fotos no pide cien links.
 */
export function useMediaUrl(ref: string | null | undefined, enabled = true) {
  const direct = ref && /^(https?:|blob:|data:|\/)/.test(ref) ? ref : null
  const path = direct ? null : bucketPath(ref)
  const local = path ? (localPreviews.get(path) ?? null) : null
  const wanted = enabled && !!path && !local

  const q = useQuery({
    queryKey: ['media-url', path],
    enabled: wanted,
    // El link vence a la hora: se renueva antes, y no se guarda en el disco.
    staleTime: (SIGNED_SECONDS - 600) * 1000,
    gcTime: (SIGNED_SECONDS - 300) * 1000,
    retry: 1,
    meta: { persist: false },
    queryFn: async () => {
      const { data, error } = await supabase.storage.from(MEDIA_BUCKET).createSignedUrl(path!, SIGNED_SECONDS)
      if (error || !data?.signedUrl) throw error ?? new Error('No se pudo abrir el archivo')
      return data.signedUrl
    },
  })

  return {
    url: direct ?? local ?? q.data ?? null,
    pending: wanted && q.isPending,
    failed: wanted && q.isError,
    /** Un link vencido (el chat quedó abierto mucho tiempo): se pide otro. */
    refresh: () => void q.refetch(),
  }
}

// ── Lo que se manda ──────────────────────────────────────────────────────────

export interface OutgoingMedia {
  blob: Blob
  kind: MediaKind
  mime: string
  filename: string
  size: number
  /** Para mostrarlo en el momento (fotos y videos). */
  previewUrl: string | null
  width?: number
  height?: number
}

const MB = 1024 * 1024
// Los topes de WhatsApp para fotos, videos y audios; los documentos, el del depósito.
const LIMIT: Record<MediaKind, number> = { image: 5 * MB, video: 16 * MB, audio: 16 * MB, document: 25 * MB }
const LIMIT_TEXT: Record<MediaKind, string> = { image: '5 MB', video: '16 MB', audio: '16 MB', document: '25 MB' }
const WA_VIDEO = ['video/mp4', 'video/3gpp']
const WA_AUDIO = ['audio/aac', 'audio/mp4', 'audio/mpeg', 'audio/amr', 'audio/ogg']

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'video/mp4': 'mp4', 'video/3gpp': '3gp', 'audio/aac': 'aac', 'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3', 'audio/amr': 'amr', 'audio/ogg': 'ogg', 'application/pdf': 'pdf',
}

export function extensionOf(mime: string, filename: string): string {
  const known = EXT[mime]
  if (known) return known
  const m = /\.([a-z0-9]{1,8})$/i.exec(filename)
  return m ? m[1].toLowerCase() : 'bin'
}

/** Abre la imagen con lo que el navegador tenga: primero lo más rápido, al final un <img> común. */
async function decodeImage(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  for (const options of [{ imageOrientation: 'from-image' } as ImageBitmapOptions, undefined]) {
    try {
      const bitmap = options ? await createImageBitmap(file, options) : await createImageBitmap(file)
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() }
    } catch {
      // se prueba la siguiente forma
    }
  }
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    await img.decode()
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) }
  } catch {
    URL.revokeObjectURL(url)
    throw new Error('No pudimos leer esa imagen. Probá con una JPG o PNG.')
  }
}

/** Achica la foto a 1600 px y la pasa a JPG: pesa poco, sube rápido y WhatsApp siempre la acepta. */
async function shrinkImage(file: Blob): Promise<{ blob: Blob; width: number; height: number }> {
  const image = await decodeImage(file)
  const scale = Math.min(1, 1600 / Math.max(image.width, image.height, 1))
  const width = Math.max(1, Math.round(image.width * scale))
  const height = Math.max(1, Math.round(image.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    image.close()
    throw new Error('No pudimos preparar la imagen.')
  }
  // Un PNG con transparencia quedaría con fondo negro al pasarlo a JPG.
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(image.source, 0, 0, width, height)
  image.close()
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86))
  if (!blob) throw new Error('No pudimos preparar la imagen.')
  return { blob, width, height }
}

/** Deja un archivo listo para mandar, o explica por qué no se puede. */
export async function prepareAttachment(file: File): Promise<OutgoingMedia> {
  const mime = (file.type || '').toLowerCase().split(';')[0].trim()
  const name = file.name || 'archivo'

  if (mime.startsWith('image/') && mime !== 'image/svg+xml') {
    const { blob, width, height } = await shrinkImage(file)
    if (blob.size > LIMIT.image) throw new Error('Esa foto pesa demasiado, incluso achicada.')
    return {
      blob, kind: 'image', mime: 'image/jpeg', filename: name.replace(/\.[a-z0-9]+$/i, '') + '.jpg', size: blob.size,
      previewUrl: URL.createObjectURL(blob), width, height,
    }
  }

  // Lo que WhatsApp no reproduce (un .mov, un .wav) igual llega, como archivo.
  const kind: MediaKind = WA_VIDEO.includes(mime) ? 'video' : WA_AUDIO.includes(mime) ? 'audio' : 'document'
  if (file.size > LIMIT[kind]) {
    const what = kind === 'video' ? 'Ese video' : kind === 'audio' ? 'Ese audio' : 'Ese archivo'
    throw new Error(`${what} pesa más de ${LIMIT_TEXT[kind]}: WhatsApp no lo deja pasar.`)
  }
  if (file.size === 0) throw new Error('Ese archivo está vacío.')
  return {
    blob: file, kind, mime: mime || 'application/octet-stream', filename: name, size: file.size,
    previewUrl: kind === 'video' ? URL.createObjectURL(file) : null,
  }
}

/** Sube el adjunto y devuelve su ruta dentro del depósito. */
export async function uploadAttachment(orgId: string, conversationId: string, id: string, media: OutgoingMedia): Promise<string> {
  const path = `${orgId}/out/${conversationId}/${id}.${extensionOf(media.mime, media.filename)}`
  const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, media.blob, { contentType: media.mime })
  // «Ya existe»: un intento anterior llegó a subirlo y se perdió la respuesta. Sirve igual.
  if (error && !/exist|duplicate/i.test(error.message)) throw error
  if (media.previewUrl) rememberLocalPreview(path, media.previewUrl)
  return path
}

export function fileSize(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < MB) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / MB).toLocaleString('es-AR', { maximumFractionDigits: 1 })} MB`
}
