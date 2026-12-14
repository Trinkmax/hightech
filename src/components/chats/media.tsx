'use client'

// Lo que no es texto dentro de una burbuja: fotos (con visor a pantalla
// completa), notas de voz que se escuchan ahí mismo, videos, documentos y
// ubicaciones. Los archivos están en un depósito privado: el link se pide
// recién cuando la burbuja está por verse (ver useMediaUrl).

import { memo, useEffect, useRef, useState } from 'react'
import { Dialog } from 'radix-ui'
import {
  ArrowSquareOut, Camera, DeviceMobile, DownloadSimple, File as FileIcon, MapPin, Microphone, Paperclip, Pause, Play, Sticker, VideoCamera, WarningCircle, X,
} from '@phosphor-icons/react'
import type { Message } from '@/lib/db/types'
import { fileSize, useMediaUrl } from '@/lib/data/media'
import { cn } from '@/lib/utils'
import { Spinner } from '@/components/ui/button'
import { duracion } from './piezas'

type Part = Pick<Message, 'id' | 'type' | 'media_url' | 'media_meta' | 'body'>

/** true cuando el elemento está cerca de la pantalla (y queda así). */
function useNear<T extends Element>(): [React.RefObject<T | null>, boolean] {
  const ref = useRef<T>(null)
  const [near, setNear] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || near) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true)
          io.disconnect()
        }
      },
      { rootMargin: '700px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [near])
  return [ref, near]
}

const BOX = '-mx-1.5 -mt-1 mb-1 block w-[250px] max-w-[calc(100%+0.75rem)] overflow-hidden rounded-[12px]'

/** El recuadro de un adjunto que todavía no se puede mostrar (bajando, sin archivo, con error). */
function Placeholder({ icon, label, busy, className }: { icon: React.ReactNode; label: string; busy?: boolean; className?: string }) {
  return (
    <span className={cn('grid place-items-center bg-black/10 dark:bg-white/[0.07]', className)}>
      <span className="flex flex-col items-center gap-1.5 opacity-60">
        {busy ? <Spinner size={22} /> : icon}
        <span className="text-[12.5px]">{label}</span>
      </span>
    </span>
  )
}

// ── Fotos ────────────────────────────────────────────────────────────────────

/** Proporción de cada foto ya vista: al volver al chat la burbuja no cambia de tamaño. */
const ratios = new Map<string, number>()
const clampRatio = (r: number) => Math.min(1.78, Math.max(0.72, r))

function Lightbox({ url, open, onOpenChange }: { url: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[94] bg-black/95 backdrop-blur-md data-[state=open]:animate-[fade_0.2s_ease_both]" />
        <Dialog.Content
          aria-describedby={undefined}
          onClick={() => onOpenChange(false)}
          className="fixed inset-0 z-[95] flex flex-col outline-none"
        >
          <Dialog.Title className="sr-only">Foto</Dialog.Title>
          <div className="flex items-center justify-between px-3 pt-[max(12px,env(safe-area-inset-top))]">
            <Dialog.Close aria-label="Cerrar" className="pressable grid size-11 place-items-center rounded-full bg-white/12 text-white">
              <X size={20} weight="bold" />
            </Dialog.Close>
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Abrir en otra pestaña"
              onClick={(e) => e.stopPropagation()}
              className="pressable grid size-11 place-items-center rounded-full bg-white/12 text-white"
            >
              <ArrowSquareOut size={20} weight="bold" />
            </a>
          </div>
          <div className="min-h-0 flex-1 p-3 pb-[max(12px,env(safe-area-inset-bottom))]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt="" draggable={false} className="size-full animate-pop object-contain" />
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function Photo({ m, interactive }: { m: Part; interactive: boolean }) {
  const [ref, near] = useNear<HTMLSpanElement>()
  const { url, pending, refresh } = useMediaUrl(m.media_url, near)
  const meta = m.media_meta as { width?: number; height?: number; media_error?: string } | null
  const sticker = m.type === 'sticker'
  const [ratio, setRatio] = useState<number | undefined>(
    () => (meta?.width && meta?.height ? meta.width / meta.height : ratios.get(m.id)) ?? (sticker ? 1 : undefined),
  )
  const [loaded, setLoaded] = useState(false)
  const [broken, setBroken] = useState(false)
  const [open, setOpen] = useState(false)
  const retried = useRef(false)

  const waiting = !m.media_url && !meta?.media_error
  return (
    <span
      ref={ref}
      className={cn(BOX, 'relative', sticker ? '!w-[132px]' : 'bg-black/10 dark:bg-white/[0.07]')}
      style={{ aspectRatio: clampRatio(ratio ?? 1.25) }}
    >
      {url && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={url}
          alt={m.body || 'Foto'}
          draggable={false}
          onLoad={(e) => {
            const img = e.currentTarget
            if (img.naturalWidth && img.naturalHeight) {
              const r = img.naturalWidth / img.naturalHeight
              ratios.set(m.id, r)
              setRatio(r)
            }
            setLoaded(true)
          }}
          onError={() => {
            // Puede ser un link vencido: se pide otro una vez antes de darla por rota.
            if (!retried.current) {
              retried.current = true
              refresh()
            } else setBroken(true)
          }}
          className={cn(
            'absolute inset-0 size-full transition-opacity duration-200',
            sticker ? 'object-contain' : 'object-cover',
            loaded ? 'opacity-100' : 'opacity-0',
          )}
        />
      ) : null}
      {(!url || !loaded) && !sticker && (
        <Placeholder
          className="absolute inset-0"
          busy={(pending || waiting || (!!url && !broken)) && !meta?.media_error}
          icon={broken || meta?.media_error ? <WarningCircle size={26} weight="fill" /> : <Camera size={30} weight="fill" />}
          label={broken || meta?.media_error ? 'No se pudo bajar la foto' : waiting ? 'Bajando…' : 'Foto'}
        />
      )}
      {interactive && url && loaded && !sticker && (
        <>
          <button type="button" aria-label="Ver la foto" onClick={() => setOpen(true)} className="absolute inset-0 cursor-zoom-in" />
          <Lightbox url={url} open={open} onOpenChange={setOpen} />
        </>
      )}
    </span>
  )
}

// ── Notas de voz ─────────────────────────────────────────────────────────────

/** Suena una sola a la vez, como en WhatsApp. */
let sounding: HTMLAudioElement | null = null
const RATES = [1, 1.5, 2] as const

/** Las barritas (fijas por mensaje: salen de su id), pintadas hasta donde va la reproducción. */
function Wave({ seed, progress, onSeek }: { seed: string; progress: number; onSeek?: (ratio: number) => void }) {
  const bars = Array.from({ length: 28 }, (_, i) => {
    const c = seed.charCodeAt(i % seed.length) + i * 7
    return 5 + ((c * 13) % 17)
  })
  const upTo = Math.round(progress * bars.length)
  return (
    <span
      aria-hidden
      onClick={
        onSeek &&
        ((e) => {
          const r = e.currentTarget.getBoundingClientRect()
          onSeek(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)))
        })
      }
      className={cn('flex h-7 flex-1 items-center gap-[2px]', onSeek && 'cursor-pointer')}
    >
      {bars.map((h, i) => (
        <span key={i} className={cn('w-[2.5px] rounded-full', i < upTo ? 'bg-wa-tick' : 'bg-current opacity-45')} style={{ height: h }} />
      ))}
    </span>
  )
}

function VoiceNote({ m, interactive }: { m: Part; interactive: boolean }) {
  const [ref, near] = useNear<HTMLSpanElement>()
  const { url, pending, refresh } = useMediaUrl(m.media_url, near && interactive)
  const meta = m.media_meta as { duration?: number; media_error?: string } | null
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [time, setTime] = useState(0)
  const [total, setTotal] = useState(Number(meta?.duration) || 0)
  const [rate, setRate] = useState<(typeof RATES)[number]>(1)
  const retried = useRef(false)

  useEffect(() => {
    const el = audio.current
    return () => {
      if (el && sounding === el) sounding = null
    }
  }, [])

  const toggle = () => {
    const el = audio.current
    if (!el) return
    if (!el.paused) {
      el.pause()
      return
    }
    if (sounding && sounding !== el) sounding.pause()
    sounding = el
    el.playbackRate = rate
    setBusy(true)
    el.play().catch(() => setBusy(false))
  }

  const seek = (ratio: number) => {
    const el = audio.current
    if (el && Number.isFinite(el.duration) && el.duration > 0) {
      el.currentTime = ratio * el.duration
      setTime(el.currentTime)
    }
  }

  const waiting = !m.media_url && !meta?.media_error
  const dead = failed || !!meta?.media_error
  const started = time > 0 || playing
  return (
    <span ref={ref} className="flex min-w-[218px] items-center gap-2.5 py-0.5">
      {url && interactive && (
        <audio
          ref={audio}
          src={url}
          preload="metadata"
          onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setTotal(e.currentTarget.duration)}
          onDurationChange={(e) => Number.isFinite(e.currentTarget.duration) && setTotal(e.currentTarget.duration)}
          onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
          onPlaying={() => {
            setBusy(false)
            setPlaying(true)
          }}
          onPause={() => setPlaying(false)}
          onEnded={(e) => {
            setPlaying(false)
            setTime(0)
            e.currentTarget.currentTime = 0
          }}
          onError={() => {
            setBusy(false)
            setPlaying(false)
            if (!retried.current) {
              retried.current = true
              refresh()
            } else setFailed(true)
          }}
        />
      )}
      {dead && url ? (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Abrir el audio"
          title="Este navegador no puede reproducirlo. Abrilo aparte."
          className="pressable grid size-9 shrink-0 place-items-center rounded-full bg-black/10 dark:bg-white/10"
        >
          <DownloadSimple size={17} weight="bold" />
        </a>
      ) : (
        <button
          type="button"
          onClick={toggle}
          disabled={!url || !interactive}
          aria-label={playing ? 'Pausar' : 'Escuchar'}
          className="pressable grid size-9 shrink-0 place-items-center rounded-full bg-black/10 disabled:opacity-70 dark:bg-white/10"
        >
          {busy || ((pending || waiting) && interactive) ? <Spinner size={15} /> : playing ? <Pause size={16} weight="fill" /> : <Play size={16} weight="fill" />}
        </button>
      )}
      <Wave seed={m.id} progress={total > 0 ? time / total : 0} onSeek={url && interactive && !dead ? seek : undefined} />
      {started && !dead ? (
        <button
          type="button"
          onClick={() => {
            const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length]
            setRate(next)
            if (audio.current) audio.current.playbackRate = next
          }}
          aria-label={`Velocidad ${rate}×. Cambiar`}
          className="nums pressable h-6 min-w-[34px] shrink-0 rounded-full bg-black/10 px-1.5 text-[12px] font-semibold dark:bg-white/12"
        >
          {String(rate).replace('.', ',')}×
        </button>
      ) : null}
      <span className="nums w-[30px] shrink-0 text-right text-[12px] opacity-70">
        {dead ? '—' : duracion(started ? time : total)}
      </span>
    </span>
  )
}

// ── Videos, documentos, ubicaciones ──────────────────────────────────────────

function VideoClip({ m, interactive }: { m: Part; interactive: boolean }) {
  const [ref, near] = useNear<HTMLSpanElement>()
  const { url, pending } = useMediaUrl(m.media_url, near && interactive)
  const meta = m.media_meta as { media_error?: string } | null
  const waiting = !m.media_url && !meta?.media_error
  return (
    <span ref={ref} className={cn(BOX, 'bg-black')}>
      {url && interactive ? (
        <video src={url} controls playsInline preload="metadata" className="block max-h-[340px] w-full" />
      ) : (
        <Placeholder
          className="aspect-[4/3] w-full !bg-black/20 dark:!bg-white/[0.07]"
          busy={(pending || waiting) && interactive}
          icon={meta?.media_error ? <WarningCircle size={26} weight="fill" /> : <VideoCamera size={30} weight="fill" />}
          label={meta?.media_error ? 'No se pudo bajar el video' : waiting ? 'Bajando…' : 'Video'}
        />
      )}
    </span>
  )
}

function DocumentChip({ m, interactive }: { m: Part; interactive: boolean }) {
  const [ref, near] = useNear<HTMLSpanElement>()
  const { url, pending } = useMediaUrl(m.media_url, near && interactive)
  const meta = m.media_meta as { filename?: string; size?: number; media_error?: string } | null
  const name = meta?.filename ?? 'Documento'
  const ext = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toUpperCase()
  const detail = meta?.media_error ? 'No se pudo bajar' : [ext, fileSize(meta?.size)].filter(Boolean).join(' · ')
  const inner = (
    <>
      <span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-black/10 dark:bg-white/10">
        {pending ? <Spinner size={16} /> : <FileIcon size={22} weight="fill" className="opacity-80" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14.5px] leading-5 font-medium">{name}</span>
        {detail && <span className="block text-[12px] leading-4 opacity-65">{detail}</span>}
      </span>
      {url && interactive && <DownloadSimple size={18} weight="bold" className="shrink-0 opacity-60" />}
    </>
  )
  const cls = 'mb-1 flex min-w-[220px] items-center gap-2.5 rounded-[10px] bg-black/[0.06] px-2.5 py-2 dark:bg-white/[0.06]'
  return (
    <span ref={ref} className="block">
      {url && interactive ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className={cn(cls, 'pressable')}>{inner}</a>
      ) : (
        <span className={cls}>{inner}</span>
      )}
    </span>
  )
}

function LocationChip({ m, interactive }: { m: Part; interactive: boolean }) {
  const meta = m.media_meta as { latitude?: number; longitude?: number; name?: string; address?: string } | null
  const has = typeof meta?.latitude === 'number' && typeof meta?.longitude === 'number'
  const inner = (
    <>
      <span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-sys-red/15 text-sys-red">
        <MapPin size={22} weight="fill" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14.5px] leading-5 font-medium">{meta?.name || 'Ubicación'}</span>
        <span className="block truncate text-[12px] leading-4 opacity-65">{meta?.address || (has ? 'Abrir en el mapa' : 'Sin coordenadas')}</span>
      </span>
    </>
  )
  const cls = 'mb-1 flex min-w-[220px] items-center gap-2.5 rounded-[10px] bg-black/[0.06] px-2.5 py-2 dark:bg-white/[0.06]'
  if (!has || !interactive) return <span className={cls}>{inner}</span>
  return (
    <a
      href={`https://www.google.com/maps/search/?api=1&query=${meta!.latitude},${meta!.longitude}`}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(cls, 'pressable')}
    >
      {inner}
    </a>
  )
}

// ── Lo que quedó en el celular ───────────────────────────────────────────────
// De los chats que ya estaban cuando se conectó el número, Meta manda el texto
// pero no los archivos: se dice qué era y dónde está, en vez de un hueco.
const ON_PHONE: Record<string, [typeof Camera, string]> = {
  image: [Camera, 'Foto'],
  video: [VideoCamera, 'Video'],
  audio: [Microphone, 'Audio'],
  document: [FileIcon, 'Documento'],
  sticker: [Sticker, 'Sticker'],
  media: [Paperclip, 'Archivo'],
}

function OnPhone({ type, filename }: { type: string; filename?: string }) {
  const [Icon, label] = ON_PHONE[type] ?? ON_PHONE.media
  return (
    <span className="-mx-1 mt-0.5 mb-1 flex min-w-[196px] items-center gap-2.5 rounded-[12px] bg-black/10 px-2.5 py-2 dark:bg-white/[0.07]">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-black/10 dark:bg-white/10"><Icon size={17} weight="fill" className="opacity-70" /></span>
      <span className="min-w-0">
        <span className="block truncate text-[14.5px] leading-[19px] font-medium lg:text-[13.5px]">{filename || label}</span>
        <span className="flex items-center gap-1 text-[12px] leading-4 opacity-60"><DeviceMobile size={12} weight="bold" /> Está en el celular del local</span>
      </span>
    </span>
  )
}

/**
 * El cuerpo de un mensaje que no es sólo texto. Devuelve null si es texto común.
 * `interactive={false}` lo deja como una vista quieta (las cartas de Por responder,
 * donde tocar es arrastrar).
 */
export const Attachment = memo(function Attachment({ m, interactive = true }: { m: Part; interactive?: boolean }) {
  const meta = m.media_meta as { on_phone?: boolean; filename?: string } | null
  if (m.type === 'media' || (meta?.on_phone && !m.media_url)) return <OnPhone type={m.type} filename={meta?.filename} />
  switch (m.type) {
    case 'audio':
      return <VoiceNote m={m} interactive={interactive} />
    case 'image':
    case 'sticker':
      return <Photo m={m} interactive={interactive} />
    case 'video':
      return <VideoClip m={m} interactive={interactive} />
    case 'document':
      return <DocumentChip m={m} interactive={interactive} />
    case 'location':
      return <LocationChip m={m} interactive={interactive} />
    default:
      return null
  }
})

/** ¿El texto del mensaje es sólo la etiqueta que se guarda para la vista previa (y no hay que repetirla)? */
export function isPlaceholderBody(m: Pick<Message, 'type' | 'body'>): boolean {
  const body = (m.body ?? '').trim()
  if (!body) return true
  if (m.type === 'location') return body.startsWith('📍')
  return false
}
