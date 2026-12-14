'use client'

// Piezas compartidas de los chats: tildes de estado, la vista previa del último
// mensaje y las etiquetas. Los adjuntos (fotos, audios…) están en media.tsx.

import { memo, type ReactNode } from 'react'
import { ArrowBendUpRight, Camera, Clock, File as FileIcon, MapPin, Microphone, Paperclip, Sparkle, VideoCamera, WarningCircle } from '@phosphor-icons/react'
import { toast } from 'sonner'
import type { Conversation, Tag } from '@/lib/db/types'
import { cn, formatPhone } from '@/lib/utils'

/** Las tildes de WhatsApp: reloj (saliendo), una (enviado), dos (entregado), dos azules (leído). */
export function Ticks({ status, className }: { status: string | null | undefined; className?: string }) {
  if (status === 'pending') return <Clock size={13} weight="bold" className={cn('shrink-0', className)} aria-label="Enviando" />
  if (status === 'failed') return <WarningCircle size={14} weight="fill" className={cn('shrink-0 text-sys-red', className)} aria-label="No enviado" />
  const double = status === 'delivered' || status === 'read'
  return (
    <svg
      viewBox="0 0 18 12"
      width="17"
      height="11"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-label={status === 'read' ? 'Leído' : double ? 'Entregado' : 'Enviado'}
      className={cn('shrink-0', status === 'read' && 'text-wa-tick', className)}
    >
      {double ? (
        <>
          <path d="M1.2 6.6l3.1 3.2L10.9 2" />
          <path d="M7.6 9.2l.6.6L15 2" />
        </>
      ) : (
        <path d="M3 6.6l3.1 3.2L12.7 2" />
      )}
    </svg>
  )
}

// ── El formato de WhatsApp ───────────────────────────────────────────────────
// *negrita*, _cursiva_, ~tachado~, `código` y enlaces. Como en WhatsApp, la marca
// sólo vale pegada a la palabra y en un mismo renglón: «2 * 3 * 4» queda igual.
const FORMATO = /```([\s\S]+?)```|((?:https?:\/\/|www\.)[^\s<>]*[^\s<>.,;:!?)\]}'"»])|(?<![\p{L}\p{N}])([*_~`])(?=\S)([^\n]*?\S)\3(?![\p{L}\p{N}])/gu

function conFormato(text: string, links: boolean, key = ''): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(FORMATO)) {
    const [all, block, url, mark, inner] = m
    if (m.index > last) out.push(text.slice(last, m.index))
    const k = `${key}${m.index}`
    if (block) out.push(<code key={k} className="font-mono text-[0.92em]">{block.trim()}</code>)
    else if (url) {
      out.push(
        links
          ? <a key={k} href={url.startsWith('www.') ? `https://${url}` : url} target="_blank" rel="noopener noreferrer" className="text-wa-tick underline decoration-1 underline-offset-2">{url}</a>
          : url,
      )
    } else if (mark === '`') out.push(<code key={k} className="rounded-[4px] bg-black/10 px-1 font-mono text-[0.92em]">{inner}</code>)
    else {
      const children = conFormato(inner, links, `${k}.`)
      out.push(mark === '*' ? <strong key={k} className="font-semibold">{children}</strong> : mark === '_' ? <em key={k}>{children}</em> : <s key={k}>{children}</s>)
    }
    last = m.index + all.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export const WaText = memo(function WaText({ text, links = true }: { text: string; links?: boolean }) {
  return <>{conFormato(text, links)}</>
})

/** «Reenviado», arriba del mensaje. */
export function Reenviado({ meta }: { meta: unknown }) {
  if (!(meta as { forwarded?: unknown } | null)?.forwarded) return null
  return (
    <span className="mb-0.5 flex items-center gap-1 text-[12.5px] leading-4 italic opacity-60">
      <ArrowBendUpRight size={13} weight="bold" /> Reenviado
    </span>
  )
}

export function duracion(segundos: unknown): string {
  const s = Math.max(0, Math.round(Number(segundos) || 0))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** El último mensaje en una línea, con su ícono (como la lista de WhatsApp). */
export function previewOf(c: Pick<Conversation, 'last_message_type' | 'last_message_preview'>): { icon: React.ReactNode; text: string } {
  // Sin los asteriscos y guiones del formato de WhatsApp.
  const text = (c.last_message_preview ?? '').replace(/[*_~`]/g, '').replace(/\s+/g, ' ').trim()
  const cls = 'inline-block shrink-0 -translate-y-px'
  switch (c.last_message_type) {
    case 'image':
      return { icon: <Camera size={16} weight="fill" className={cls} />, text: text || 'Foto' }
    case 'video':
      return { icon: <VideoCamera size={16} weight="fill" className={cls} />, text: text || 'Video' }
    case 'audio':
      return { icon: <Microphone size={16} weight="fill" className={cls} />, text: text || 'Mensaje de voz' }
    case 'document':
      return { icon: <FileIcon size={16} weight="fill" className={cls} />, text: text || 'Documento' }
    case 'location':
      return { icon: <MapPin size={16} weight="fill" className={cls} />, text: text || 'Ubicación' }
    case 'sticker':
      return { icon: null, text: 'Sticker' }
    case 'media':
      return { icon: <Paperclip size={15} weight="bold" className={cls} />, text: 'Archivo' }
    default:
      return { icon: null, text }
  }
}

export const TagPills = memo(function TagPills({ tags, max = 3, className }: { tags: { tag: Tag; source?: string }[]; max?: number; className?: string }) {
  if (tags.length === 0) return null
  return (
    <span className={cn('flex min-w-0 items-center gap-1 overflow-hidden', className)}>
      {tags.slice(0, max).map(({ tag, source }) => (
        <span
          key={tag.id}
          className="inline-flex h-[18px] shrink-0 items-center gap-1 rounded-[6px] px-1.5 text-[11.5px] leading-none font-medium"
          style={{
            background: `color-mix(in srgb, var(--${tag.color}) 20%, transparent)`,
            color: `color-mix(in srgb, var(--${tag.color}) 76%, var(--wa-text))`,
          }}
        >
          {source === 'ai' && <Sparkle size={9} weight="fill" />}
          {tag.name}
        </span>
      ))}
      {tags.length > max && <span className="text-[11.5px] text-wa-text-3">+{tags.length - max}</span>}
    </span>
  )
})

/** «+54 9 351 …» o «@usuario»: el renglón chico bajo el nombre. */
export function subtitleOf(c: Conversation): string {
  if (c.reads_lists) return 'Listas reenviadas · se leen solas'
  if (c.kind === 'supplier') return 'Proveedor · sus listas se leen solas'
  if (c.platform === 'instagram') return c.contact?.ig_username ? `@${c.contact.ig_username} · Instagram` : 'Instagram'
  if (c.contact?.phone) return `${formatPhone(c.contact.phone)} · WhatsApp`
  return c.contact?.wa_username ? `@${c.contact.wa_username} · WhatsApp` : 'WhatsApp'
}

export function nameOf(c: Conversation): string {
  return c.title || c.contact?.name?.trim() || (c.contact?.ig_username ? `@${c.contact.ig_username}` : c.contact?.phone) || (c.contact?.wa_username ? `@${c.contact.wa_username}` : 'Sin nombre')
}

/** El aviso después de mandar. Sin canal conectado no se dice «enviado»: no le llegó a nadie. */
export function avisarEnvio(texto: string, plataforma: string, sinCanal: boolean) {
  if (!sinCanal) return void toast.success(texto)
  toast.warning('Quedó guardado, pero no le llegó', {
    description: `Falta conectar ${plataforma === 'instagram' ? 'Instagram' : 'WhatsApp'} en Ajustes.`,
    duration: 6000,
  })
}
