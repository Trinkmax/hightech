'use client'

// Piezas compartidas de los chats: tildes de estado, la vista previa del último
// mensaje y las etiquetas. Los adjuntos (fotos, audios…) están en media.tsx.

import { memo } from 'react'
import { Camera, Clock, File as FileIcon, MapPin, Microphone, Sparkle, VideoCamera, WarningCircle } from '@phosphor-icons/react'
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
  if (c.kind === 'supplier') return 'Proveedor · sus listas se leen solas'
  if (c.platform === 'instagram') return c.contact?.ig_username ? `@${c.contact.ig_username} · Instagram` : 'Instagram'
  return c.contact?.phone ? `${formatPhone(c.contact.phone)} · WhatsApp` : 'WhatsApp'
}

export function nameOf(c: Conversation): string {
  return c.title || c.contact?.name?.trim() || (c.contact?.ig_username ? `@${c.contact.ig_username}` : c.contact?.phone) || 'Sin nombre'
}

/** El aviso después de mandar. Sin canal conectado no se dice «enviado»: no le llegó a nadie. */
export function avisarEnvio(texto: string, plataforma: string, sinCanal: boolean) {
  if (!sinCanal) return void toast.success(texto)
  toast.warning('Quedó guardado, pero no le llegó', {
    description: `Falta conectar ${plataforma === 'instagram' ? 'Instagram' : 'WhatsApp'} en Ajustes.`,
    duration: 6000,
  })
}
