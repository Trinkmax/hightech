'use client'

// El chat abierto: igual al de WhatsApp. Encabezado flotante de vidrio, el
// fondo con su patrón, burbujas con colita, hora y tildes; abajo, el compositor
// con respuestas rápidas («/»), «pasar un precio» y la sugerencia de respuesta.

import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowBendUpRight, ArrowDown, CalendarPlus, CaretLeft, Check, CurrencyDollar, DotsThree, File as FileIcon, Image as ImageIcon, Lightning, Microphone,
  Palette, Paperclip, PaperPlaneRight, Plus, Receipt, Scales, SidebarSimple, Sparkle, Tag as TagIcon, Truck, VideoCamera, X,
} from '@phosphor-icons/react'
import Link from 'next/link'
import { toast } from 'sonner'
import { useChatActions, useDraftContext, useDrafts, useMessages } from '@/lib/data/chats'
import { useQuickReplies, useTags } from '@/lib/data/core'
import { fileSize, prepareAttachment, type OutgoingMedia } from '@/lib/data/media'
import { useOffline } from '@/lib/data/settings'
import type { Conversation, Message } from '@/lib/db/types'
import { findInCatalog, type CatalogEntry } from '@/lib/domain/catalog'
import type { DeviceCategory } from '@/lib/domain/devices'
import { installmentQuote, usdToArs } from '@/lib/domain/pricing'
import { suggestReply } from '@/lib/domain/quick-draft'
import { useNow } from '@/lib/app/now'
import { openTool } from '@/lib/app/tools'
import { detectTradeIn } from '@/lib/domain/tasacion'
import { haptic } from '@/lib/haptics'
import { cn, dayKey, dayLabel, firstName, hora, matches, num } from '@/lib/utils'
import { Avatar, Menu, MenuItem, MenuLabel, MenuSeparator } from '@/components/ui/bits'
import { GlassButton, Spinner } from '@/components/ui/button'
import { Pill } from '@/components/ui/controls'
import { SearchField } from '@/components/ui/field'
import { Sheet } from '@/components/ui/sheet'
import { DeviceTile } from '@/components/equipos/device-photo'
import { TexFace } from '@/components/tex/tex'
import { InteractiveButtons, ToolChips, TurnoBanner } from './herramientas'
import { Attachment, isPlaceholderBody } from './media'
import { nameOf, Reenviado, subtitleOf, Ticks, WaText } from './piezas'
import { SeguimientoChip } from './seguimiento'

const VENTANA_MS = 24 * 3_600_000

/** «iPhone 16 Pro 256GB / USD 1.160 · $ 1.968.500 / cuotas»: listo para pegar en el chat. */
export function priceMessage(e: CatalogEntry, fx: number, plans: { name: string; installments: number; surcharge_pct: number }[]): string {
  const lines = [`${e.label}${e.condition === 'used' ? ` (usado${e.battery ? `, batería ${e.battery}%` : ''})` : ''}`]
  lines.push(`USD ${num(e.priceUsd)}${fx > 0 ? ` · $ ${num(usdToArs(e.priceUsd, fx))} al cambio de hoy` : ''}`)
  const cuotas = plans.filter((p) => p.installments > 1).slice(0, 2)
  if (fx > 0 && cuotas.length > 0) {
    lines.push(`Con tarjeta: ${cuotas.map((p) => { const q = installmentQuote(e.priceUsd, fx, p); return `${q.installments} cuotas de $ ${num(q.perInstallmentArs)}` }).join(' o ')}`)
  }
  return lines.join('\n')
}

// ── Una burbuja ──────────────────────────────────────────────────────────────
const Bubble = memo(function Bubble({ m, tail, stuck, onRetry }: { m: Message; tail: boolean; stuck: boolean; onRetry: (m: Message) => void }) {
  const out = m.direction === 'outbound'
  const h = hora(m.created_at)
  const [open, setOpen] = useState(false)
  // Una ubicación guarda «📍 lat,lng» para la vista previa: en la burbuja ya está la tarjeta.
  const body = m.type !== 'text' && isPlaceholderBody(m) ? '' : (m.body ?? '')
  const long = body.length > 700
  const shown = long && !open ? `${body.slice(0, 560).trimEnd()}…` : body

  // Un envío que quedó «saliendo» hace rato no salió: se ofrece reintentar.
  const failed = m.status === 'failed' || stuck

  if (m.type === 'system' || m.sender === 'system') {
    return <span className="wa-date-chip mx-auto max-w-[85%] text-center">{body.replace(/^\[|\]$/g, '')}</span>
  }
  return (
    <div className={cn('flex w-full min-w-0 flex-col', out ? 'items-end' : 'items-start')}>
      <div className={cn('wa-bubble', tail ? (out ? 'wa-bubble-out' : 'wa-bubble-in') : out ? 'wa-fill-out' : 'wa-fill-in', m.status === 'pending' && 'opacity-80')}>
        <Reenviado meta={m.media_meta} />
        <Attachment m={m} />
        {/* Con una foto, el texto se acomoda a su ancho (como en WhatsApp): no la ensancha. */}
        <div className={cn('relative', m.media_url && (m.type === 'image' || m.type === 'video') && 'w-0 min-w-full')}>
          <p className="whitespace-pre-wrap">
            <WaText text={shown} />
            <span className={cn('wa-spacer', out && 'wa-spacer-out', (m.sender === 'ai' || m.sender === 'automation') && 'pr-[34px]')} data-hora={h} aria-hidden />
          </p>
          {long && (
            <button type="button" onClick={() => setOpen((v) => !v)} className="mt-0.5 block text-[14px] font-medium text-wa-tick">
              {open ? 'Ver menos' : 'Leer más'}
            </button>
          )}
          <span className={cn('wa-meta', out ? 'wa-meta-out' : 'wa-meta-in')}>
            {m.sender === 'ai' && <TexFace size={10} label="Respondió Tex" />}
            {m.sender === 'automation' && <Lightning size={11} weight="fill" aria-label="Respuesta automática" />}
            {h}
            {out && <Ticks status={failed ? 'failed' : m.status} />}
          </span>
        </div>
        <InteractiveButtons meta={m.media_meta} />
      </div>
      {failed && (
        <button type="button" onClick={() => onRetry(m)} className="mt-1 mr-1 text-right text-[12.5px] leading-4 text-sys-red">
          {m.error || 'No se envió'} · <span className="font-semibold underline">Reintentar</span>
        </button>
      )}
    </div>
  )
})

// ── El compositor ────────────────────────────────────────────────────────────
/** A quién apuntan las herramientas abiertas desde este chat. */
const target = (c: Conversation) => ({ conversationId: c.id, contactId: c.contact_id, name: c.contact?.name ?? nameOf(c), phone: c.contact?.phone ?? null })

function Composer({
  conversation, now, onSend, dropTarget, top, suggestion, onAskAi, aiBusy, onDismissSuggestion, onResize, recentTexts,
}: {
  conversation: Conversation
  now: number
  /** Lo último que escribió el cliente (para que la tasación arranque con lo que dijo). */
  recentTexts: string[]
  /** Avisa su alto: la lista de mensajes deja ese lugar libre abajo. */
  onResize: (height: number) => void
  onSend: (text: string, media?: OutgoingMedia) => void
  /** Lo que va arriba de todo mientras no haya otra cosa (el seguimiento). */
  top?: React.ReactNode
  /** Donde se pueden soltar archivos (todo el chat). */
  dropTarget: React.RefObject<HTMLElement | null>
  suggestion: { text: string; origin: 'ia' | 'reglas' } | null
  onAskAi: () => void
  aiBusy: boolean
  onDismissSuggestion: () => void
}) {
  // Lo que quedó a medio escribir en este chat (el compositor se remonta por conversación).
  const [text, setText] = useState(() => {
    try {
      return sessionStorage.getItem(`fonos-draft-${conversation.id}`) ?? ''
    } catch {
      return ''
    }
  })
  const [sheet, setSheet] = useState<null | 'rapidas' | 'precio'>(null)
  const [attachment, setAttachment] = useState<OutgoingMedia | null>(null)
  const [preparing, setPreparing] = useState(false)
  const [dropping, setDropping] = useState(false)
  const photoInput = useRef<HTMLInputElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const ref = useRef<HTMLTextAreaElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const { data: quick = [] } = useQuickReplies()
  const offline = useOffline()(conversation.platform)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => onResize(el.offsetHeight))
    ro.observe(el)
    onResize(el.offsetHeight)
    return () => ro.disconnect()
  }, [onResize])
  const ctx = useDraftContext()
  const [priceQuery, setPriceQuery] = useState('')

  useEffect(() => {
    try {
      if (text) sessionStorage.setItem(`fonos-draft-${conversation.id}`, text)
      else sessionStorage.removeItem(`fonos-draft-${conversation.id}`)
    } catch {
      // modo privado
    }
  }, [conversation.id, text])

  // La caja crece con el texto, hasta seis renglones.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`
  }, [text])

  /** Deja un archivo listo en la bandeja (achica las fotos, revisa el peso). */
  const attach = useCallback(async (file: File | null | undefined) => {
    if (!file) return
    setPreparing(true)
    try {
      setAttachment(await prepareAttachment(file))
      requestAnimationFrame(() => ref.current?.focus())
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No pudimos adjuntar ese archivo.')
    } finally {
      setPreparing(false)
    }
  }, [])

  // En la compu: arrastrar un archivo a cualquier parte del chat lo adjunta.
  useEffect(() => {
    const el = dropTarget.current
    if (!el) return
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')
    let depth = 0
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth += 1
      setDropping(true)
    }
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault()
    }
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDropping(false)
    }
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setDropping(false)
      void attach(e.dataTransfer?.files[0])
    }
    el.addEventListener('dragenter', enter)
    el.addEventListener('dragover', over)
    el.addEventListener('dragleave', leave)
    el.addEventListener('drop', drop)
    return () => {
      el.removeEventListener('dragenter', enter)
      el.removeEventListener('dragover', over)
      el.removeEventListener('dragleave', leave)
      el.removeEventListener('drop', drop)
    }
  }, [attach, dropTarget])

  const submit = () => {
    const t = text.trim()
    if (!t && !attachment) return
    haptic('tick')
    onSend(t, attachment ?? undefined)
    setText('')
    setAttachment(null)
    ref.current?.focus()
  }

  const use = (t: string) => {
    setText((old) => (old.trim() ? `${old.trimEnd()}\n${t}` : t))
    setSheet(null)
    requestAnimationFrame(() => ref.current?.focus())
  }

  const slash = text.startsWith('/') ? text.slice(1).toLowerCase() : null
  const slashMatches = slash !== null ? quick.filter((q) => matches(`${q.shortcut ?? ''} ${q.title}`, slash)).slice(0, 5) : []
  const prices = useMemo(
    () => (priceQuery.trim() ? findInCatalog(ctx.catalog, priceQuery) : ctx.catalog).slice(0, 40),
    [ctx.catalog, priceQuery],
  )
  const closed = conversation.last_inbound_at ? now - Date.parse(conversation.last_inbound_at) > VENTANA_MS : false

  return (
    <div ref={box} className="pointer-events-none absolute inset-x-0 bottom-0 z-20 px-2.5 pb-[max(8px,env(safe-area-inset-bottom))] lg:px-4 lg:pb-3">
      <div className="pointer-events-auto mx-auto max-w-[860px] space-y-2">
        {offline ? (
          <p className="wa-date-chip mx-auto w-fit max-w-full !rounded-2xl text-center !text-[12.5px] !leading-[17px]">
            Falta conectar {conversation.platform === 'instagram' ? 'Instagram' : 'WhatsApp'}: lo que escribas acá queda guardado, pero no le llega.{' '}
            <Link href="/ajustes?s=canales" className="font-semibold text-wa-accent">Conectar</Link>
          </p>
        ) : closed && conversation.kind === 'customer' && (
          <p className="wa-date-chip mx-auto w-fit max-w-full text-center !text-[12px] !leading-4">
            Pasaron más de 24 h desde su último mensaje: {conversation.platform === 'instagram' ? 'Instagram ya no deja responder desde acá.' : 'WhatsApp sólo deja mandar una plantilla.'}
          </p>
        )}

        {!text && !attachment && !preparing && top}

        {slashMatches.length > 0 && (
          <div className="glass glass-thick overflow-hidden rounded-[20px] p-1.5 animate-pop">
            {slashMatches.map((q) => (
              <button key={q.id} type="button" onClick={() => { setText(q.body); ref.current?.focus() }} className="flex w-full items-baseline gap-2 rounded-[14px] px-3 py-2 text-left hoverable:hover:bg-fill-3 active:bg-fill-3">
                <span className="shrink-0 text-[13px] font-semibold text-wa-accent">/{q.shortcut ?? q.title}</span>
                <span className="min-w-0 truncate text-[14px] text-ink-2">{q.body}</span>
              </button>
            ))}
          </div>
        )}

        {suggestion && !text && !attachment && slash === null && (
          <div className="glass glass-thick flex items-start gap-2.5 rounded-[22px] py-2.5 pr-2 pl-3.5 animate-rise">
            <button type="button" onClick={() => use(suggestion.text)} className="min-w-0 flex-1 text-left">
              <span className="flex items-center gap-1.5 text-[12px] leading-4 font-semibold text-wa-accent">
                <TexFace size={13} talking={aiBusy} /> {aiBusy ? 'Tex está escribiendo…' : suggestion.origin === 'ia' ? 'Tex sugiere' : 'Respuesta sugerida'}
              </span>
              <span className="mt-0.5 line-clamp-3 block text-[14.5px] leading-[19px] text-ink">{suggestion.text}</span>
            </button>
            <div className="flex shrink-0 flex-col items-center gap-1">
              <button type="button" onClick={() => { haptic('tick'); onSend(suggestion.text) }} aria-label="Enviar la sugerencia" className="pressable grid size-9 place-items-center rounded-full bg-wa-accent text-wa-on-accent">
                <PaperPlaneRight size={17} weight="fill" />
              </button>
              <div className="flex">
                <button type="button" onClick={onAskAi} disabled={aiBusy} aria-label="Pedir otra a la IA" className="pressable grid size-7 place-items-center rounded-full text-ink-2 disabled:opacity-50">
                  {aiBusy ? <Spinner size={14} /> : <Sparkle size={15} />}
                </button>
                <button type="button" onClick={onDismissSuggestion} aria-label="Descartar" className="pressable grid size-7 place-items-center rounded-full text-ink-3">
                  <X size={14} weight="bold" />
                </button>
              </div>
            </div>
          </div>
        )}

        {(attachment || preparing) && (
          <div className="glass glass-thick flex items-center gap-3 rounded-[22px] p-2 pr-2.5 animate-rise">
            {attachment?.kind === 'image' && attachment.previewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={attachment.previewUrl} alt="" className="size-14 shrink-0 rounded-[14px] object-cover" />
            ) : (
              <span className="grid size-14 shrink-0 place-items-center rounded-[14px] bg-fill-3 text-ink-2">
                {preparing ? <Spinner size={20} /> : attachment?.kind === 'video' ? <VideoCamera size={24} weight="fill" /> : attachment?.kind === 'audio' ? <Microphone size={24} weight="fill" /> : <FileIcon size={24} weight="fill" />}
              </span>
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] leading-5 font-medium">
                {preparing ? 'Preparando…' : attachment?.kind === 'image' ? 'Foto' : attachment?.filename}
              </span>
              <span className="block text-[12.5px] leading-4 text-ink-2">
                {preparing ? 'Un segundo' : `${fileSize(attachment?.size)} · escribí un comentario o mandala así`}
              </span>
            </span>
            {attachment && (
              <button
                type="button"
                onClick={() => {
                  if (attachment.previewUrl) URL.revokeObjectURL(attachment.previewUrl)
                  setAttachment(null)
                }}
                aria-label="Quitar el adjunto"
                className="pressable grid size-9 shrink-0 place-items-center rounded-full bg-fill-3 text-ink-2"
              >
                <X size={15} weight="bold" />
              </button>
            )}
          </div>
        )}

        <input
          ref={photoInput}
          type="file"
          accept="image/*,video/mp4,video/3gpp,video/quicktime"
          hidden
          onChange={(e) => {
            void attach(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        <input
          ref={fileInput}
          type="file"
          hidden
          onChange={(e) => {
            void attach(e.target.files?.[0])
            e.target.value = ''
          }}
        />

        <div className="flex items-end gap-2">
          <Menu
            side="top"
            align="start"
            trigger={
              <GlassButton label="Más" className="!size-11 lg:!size-10">
                <Plus size={22} weight="bold" />
              </GlassButton>
            }
          >
            <MenuItem icon={<ImageIcon size={17} />} onSelect={() => photoInput.current?.click()}>Foto o video</MenuItem>
            <MenuItem icon={<Paperclip size={17} />} onSelect={() => fileInput.current?.click()}>Documento</MenuItem>
            <MenuSeparator />
            <MenuItem icon={<Lightning size={17} />} onSelect={() => setSheet('rapidas')}>Respuestas rápidas</MenuItem>
            <MenuItem icon={<CurrencyDollar size={17} />} onSelect={() => setSheet('precio')}>Pasar un precio</MenuItem>
            {conversation.kind === 'customer' && (
              <>
                <MenuSeparator />
                <MenuItem icon={<Receipt size={17} />} onSelect={() => openTool({ kind: 'presupuesto', ...target(conversation), texts: recentTexts })}>Armar presupuesto</MenuItem>
                <MenuItem icon={<Palette size={17} />} onSelect={() => openTool({ kind: 'colores', ...target(conversation), model: findInCatalog(ctx.catalog, recentTexts.join(' '))[0]?.model ?? null })}>Mostrar los colores</MenuItem>
                <MenuItem icon={<Scales size={17} />} onSelect={() => openTool({ kind: 'tasar', ...target(conversation), detected: detectTradeIn(recentTexts) })}>Tasar un usado</MenuItem>
                <MenuItem icon={<CalendarPlus size={17} />} onSelect={() => openTool({ kind: 'turno', ...target(conversation) })}>Agendar turno</MenuItem>
              </>
            )}
            <MenuSeparator />
            <MenuItem icon={<Sparkle size={17} />} onSelect={onAskAi}>Que Tex sugiera</MenuItem>
          </Menu>
          <div className="glass flex min-h-11 min-w-0 flex-1 items-end rounded-[22px] py-[9px] pr-1.5 pl-4 lg:min-h-10 lg:py-2">
            <textarea
              ref={ref}
              rows={1}
              value={text}
              placeholder={attachment ? 'Agregá un comentario' : 'Mensaje'}
              enterKeyHint="send"
              onChange={(e) => setText(e.target.value)}
              onPaste={(e) => {
                // Pegar una captura o una foto copiada la adjunta.
                const file = Array.from(e.clipboardData.files)[0]
                if (file) {
                  e.preventDefault()
                  void attach(file)
                }
              }}
              onKeyDown={(e) => {
                // En la compu, Enter manda y Mayús+Enter baja de renglón. En el celular, Enter baja.
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
                  e.preventDefault()
                  submit()
                }
              }}
              className="no-scrollbar max-h-[140px] min-w-0 flex-1 resize-none bg-transparent text-[17px] leading-[22px] text-ink outline-none placeholder:text-ink-3 lg:text-[15px] lg:leading-5"
            />
          </div>
          <button
            type="button"
            onClick={submit}
            disabled={!text.trim() && !attachment}
            aria-label="Enviar"
            className="pressable grid size-11 shrink-0 place-items-center rounded-full bg-wa-accent text-wa-on-accent shadow-[0_8px_22px_-8px_color-mix(in_srgb,var(--wa-accent)_80%,transparent)] transition-[transform,opacity,filter] duration-200 disabled:opacity-40 disabled:saturate-50 lg:size-10"
          >
            <PaperPlaneRight size={20} weight="fill" />
          </button>
        </div>
      </div>

      {dropping && (
        <div aria-hidden className="pointer-events-none fixed inset-0 z-30 grid place-items-center bg-[color-mix(in_srgb,var(--wa-wallpaper-base)_70%,transparent)] backdrop-blur-sm lg:absolute lg:inset-auto lg:bottom-0 lg:left-0 lg:h-dvh lg:w-full">
          <span className="glass glass-thick flex items-center gap-2 rounded-full px-5 py-3 text-[16px] font-semibold">
            <Paperclip size={18} weight="bold" /> Soltá para adjuntar
          </span>
        </div>
      )}

      <Sheet open={sheet === 'rapidas'} onOpenChange={(o) => !o && setSheet(null)} title="Respuestas rápidas" description="También podés escribir «/» en el chat." flush>
        <div className="rows pb-4">
          {quick.map((q) => (
            <button key={q.id} type="button" onClick={() => use(q.body)} className="block w-full px-5 py-3 text-left active:bg-fill-4 hoverable:hover:bg-fill-4">
              <span className="flex items-baseline gap-2">
                <span className="text-[16px] font-semibold lg:text-[14px]">{q.title}</span>
                {q.shortcut && <span className="text-[13px] text-wa-accent">/{q.shortcut}</span>}
              </span>
              <span className="mt-0.5 line-clamp-2 block text-[14.5px] leading-[19px] text-ink-2 lg:text-[13px]">{q.body}</span>
            </button>
          ))}
        </div>
      </Sheet>

      <Sheet open={sheet === 'precio'} onOpenChange={(o) => !o && setSheet(null)} title="Pasar un precio" description="Con el dólar y las cuotas de hoy." tall flush>
        <div className="px-4 pb-2 lg:px-6"><SearchField value={priceQuery} onChange={setPriceQuery} placeholder="16 pro 256, airpods…" autoFocus /></div>
        <div className="rows pb-4">
          {prices.map((e) => (
            <button key={e.key} type="button" onClick={() => use(priceMessage(e, ctx.fxRate, ctx.plans))} className="flex w-full items-center gap-3 px-5 py-2.5 text-left active:bg-fill-4 hoverable:hover:bg-fill-4" style={{ '--row-inset': '78px' } as React.CSSProperties}>
              <DeviceTile model={e.model ?? e.label} color={e.stockColors[0] ?? e.offerColors[0]} colors={e.stockColors.length ? e.stockColors : e.offerColors} category={e.category as DeviceCategory} size={46} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[16px] font-medium lg:text-[14px]">{e.label}</span>
                <span className="mt-0.5 flex items-center gap-1.5 text-[13px] text-ink-2 lg:text-[12px]">
                  {e.condition !== 'new' && <Pill color="orange">Usado{e.battery ? ` ${e.battery}%` : ''}</Pill>}
                  {e.inStock > 0 ? <Pill color="green" dot>En el local</Pill> : <Pill color="gray">A pedido</Pill>}
                </span>
              </span>
              <span className="nums shrink-0 text-right">
                <span className="block text-[16px] font-semibold lg:text-[14px]">USD {num(e.priceUsd)}</span>
                {ctx.fxRate > 0 && <span className="block text-[12.5px] text-ink-2">$ {num(usdToArs(e.priceUsd, ctx.fxRate))}</span>}
              </span>
            </button>
          ))}
        </div>
      </Sheet>
    </div>
  )
}

// ── El hilo ──────────────────────────────────────────────────────────────────
export function Thread({
  conversation, onBack, onToggleInfo, infoOpen, onSell,
}: {
  conversation: Conversation
  onBack: () => void
  onToggleInfo: () => void
  infoOpen: boolean
  onSell: () => void
}) {
  const { data: messages, isPending } = useMessages(conversation.id)
  const now = useNow()
  const { send, resend, markRead, toggleTag, patch } = useChatActions()
  const { data: tags = [] } = useTags()
  const ctx = useDraftContext()
  const { drafts, request, clear } = useDrafts()
  const scroller = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  // El compositor crece (sugerencia, varias líneas): la lista le deja lugar y sigue abajo.
  const onComposerResize = useCallback((h: number) => {
    root.current?.style.setProperty('--composer-h', `${h}px`)
    const el = scroller.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [])
  const [away, setAway] = useState(false)
  const [dismissed, setDismissed] = useState<string | null>(null)
  const name = nameOf(conversation)

  useEffect(() => {
    markRead(conversation)
  }, [conversation, markRead])

  // Abajo de todo al abrir y cuando llega algo (salvo que estés leyendo más arriba).
  useLayoutEffect(() => {
    pinned.current = true
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
  }, [conversation.id, isPending])
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && pinned.current) el.scrollTop = el.scrollHeight
  }, [messages?.length, drafts])

  // La fecha que flota arriba mientras scrolleás, como en WhatsApp: es la del
  // primer mensaje que se ve, y se va sola cuando soltás. Se escribe directo en
  // el elemento: scrollear no vuelve a dibujar el hilo.
  const dayChip = useRef<HTMLSpanElement>(null)
  const touched = useRef(0)
  const hideChip = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const markTouched = useCallback(() => {
    touched.current = performance.now()
  }, [])
  useEffect(() => () => clearTimeout(hideChip.current), [])

  const onScroll = useCallback(() => {
    const el = scroller.current
    if (!el) return
    const far = el.scrollHeight - el.scrollTop - el.clientHeight
    pinned.current = far < 60
    setAway(far > 320)

    const chip = dayChip.current
    // Sólo cuando scrollea la persona (no cuando el hilo baja solo al llegar algo).
    if (!chip || performance.now() - touched.current > 3000) return
    const line = el.getBoundingClientRect().top + 74
    let label = ''
    for (const sep of el.querySelectorAll<HTMLElement>('[data-day]')) {
      if (sep.getBoundingClientRect().top > line) break
      label = sep.dataset.day ?? ''
    }
    clearTimeout(hideChip.current)
    if (!label) {
      chip.style.opacity = '0'
      return
    }
    chip.textContent = label
    chip.style.opacity = '1'
    hideChip.current = setTimeout(() => {
      chip.style.opacity = '0'
    }, 1100)
  }, [])

  // La sugerencia: al instante por reglas; la de la IA, si se pide.
  const waitingTexts = useMemo(() => {
    if (!messages || !conversation.waiting_since) return []
    const since = Date.parse(conversation.waiting_since) - 1000
    return messages.filter((m) => m.direction === 'inbound' && m.body && Date.parse(m.created_at) >= since).map((m) => m.body as string)
  }, [messages, conversation.waiting_since])
  const alreadyTalking = useMemo(
    () => !!messages?.some((m) => m.direction === 'outbound' && now - Date.parse(m.created_at) < 12 * 3_600_000),
    [messages, now],
  )
  const recentTexts = useMemo(
    () => (messages ?? []).filter((m) => m.direction === 'inbound' && m.body).slice(-6).map((m) => m.body as string),
    [messages],
  )
  const ai = drafts[conversation.id]
  const suggestion = useMemo(() => {
    if (conversation.kind !== 'customer' || waitingTexts.length === 0) return null
    if (dismissed === conversation.waiting_since) return null
    if (ai?.texto && ai.estado !== 'error') return { text: ai.texto, origin: ai.origen }
    return {
      text: suggestReply({ ...ctx, firstName: firstName(conversation.contact?.name), waiting: waitingTexts, alreadyTalking }),
      origin: 'reglas' as const,
    }
  }, [ai, alreadyTalking, conversation, ctx, dismissed, waitingTexts])

  const askAi = () =>
    void request(
      { id: conversation.id, nombrePila: firstName(conversation.contact?.name), waiting: waitingTexts, alreadyTalking },
      { force: true, adjust: ai ? 'otra' : undefined, previous: ai?.texto },
    )

  const doSend = (text: string, media?: OutgoingMedia) => {
    pinned.current = true
    clear(conversation.id)
    void send(conversation.id, text, 'user', media)
  }

  const retry = useCallback((m: Message) => void resend(m), [resend])
  const own = conversation.tags ?? []

  return (
    <div ref={root} className="relative flex h-full flex-col overflow-hidden bg-[var(--wa-wallpaper-base)]">
      <div aria-hidden className="wa-wallpaper absolute inset-0" />

      {/* Encabezado flotante */}
      <header className="pointer-events-none absolute inset-x-0 top-0 z-20">
        <div aria-hidden className="absolute inset-x-0 top-0 h-[calc(env(safe-area-inset-top,0px)+92px)] bg-[linear-gradient(to_bottom,color-mix(in_srgb,var(--wa-wallpaper-base)_92%,transparent),transparent)]" />
        <div className="relative mt-[env(safe-area-inset-top,0px)] flex h-[56px] items-center gap-2 px-2.5 lg:h-[60px] lg:px-4">
          <GlassButton label="Volver a los chats" onClick={onBack} className="pointer-events-auto lg:hidden">
            <CaretLeft size={22} weight="bold" />
          </GlassButton>
          <button type="button" onClick={onToggleInfo} className="glass pressable pointer-events-auto flex h-11 min-w-0 items-center gap-2.5 rounded-full py-1 pr-4 pl-1 text-left lg:h-10">
            <Avatar name={name} src={conversation.contact?.avatar_url} size={36} platform={conversation.platform} group={conversation.kind === 'supplier'} className="lg:!size-8" />
            <span className="min-w-0">
              <span className="block truncate text-[15.5px] leading-[19px] font-semibold text-ink lg:text-[14px]">{name}</span>
              <span className="block truncate text-[12px] leading-[15px] text-ink-2">{subtitleOf(conversation)}</span>
            </span>
          </button>
          <span className="flex-1" />
          <Menu
            trigger={
              <GlassButton label="Etiquetas" className="pointer-events-auto relative">
                <TagIcon size={20} weight={own.length ? 'fill' : 'regular'} />
                {own.length > 0 && <span className="absolute top-1.5 right-1.5 size-2 rounded-full bg-wa-accent" />}
              </GlassButton>
            }
          >
            <MenuLabel>Etiquetas de la conversación</MenuLabel>
            {tags.map((t) => {
              const on = own.some((x) => x.tag.id === t.id)
              return (
                <MenuItem key={t.id} checked={on} icon={on ? <Check size={16} weight="bold" className="text-tint" /> : <span className="block size-2.5 rounded-full" style={{ background: `var(--${t.color})` }} />} onSelect={() => void toggleTag(conversation, t)}>
                  {t.name}
                </MenuItem>
              )
            })}
          </Menu>
          <Menu
            trigger={
              <GlassButton label="Más" className="pointer-events-auto">
                <DotsThree size={24} weight="bold" />
              </GlassButton>
            }
          >
            {conversation.kind === 'customer' && <MenuItem icon={<CurrencyDollar size={17} />} onSelect={onSell}>Venderle</MenuItem>}
            <MenuItem icon={<SidebarSimple size={17} />} onSelect={onToggleInfo}>{infoOpen ? 'Ocultar la ficha' : 'Ver la ficha'}</MenuItem>
            <MenuSeparator />
            {!conversation.reads_lists && (
              <MenuItem
                icon={<Truck size={17} />}
                onSelect={() => {
                  void patch(conversation.id, { kind: conversation.kind === 'supplier' ? 'customer' : 'supplier' })
                  toast(conversation.kind === 'supplier' ? 'Ya no es un chat de proveedor' : 'Marcado como proveedor', {
                    description: conversation.kind === 'supplier' ? undefined : 'Vinculalo a un proveedor en Proveedores para leer sus listas.',
                  })
                }}
              >
                {conversation.kind === 'supplier' ? 'Quitar de proveedores' : 'Es un proveedor'}
              </MenuItem>
            )}
            {conversation.platform === 'whatsapp' && (conversation.reads_lists || !conversation.supplier_id) && (
              <MenuItem
                icon={<ArrowBendUpRight size={17} />}
                checked={conversation.reads_lists}
                onSelect={() => {
                  const on = !conversation.reads_lists
                  void patch(conversation.id, { reads_lists: on, kind: on ? 'supplier' : 'customer', ...(on ? { waiting_since: null } : {}) })
                  toast(on ? 'Las listas que reenvíes acá se leen solas' : 'Ya no se leen listas en este chat', {
                    description: on ? 'Reconocemos de qué proveedor es cada una.' : undefined,
                  })
                }}
              >
                {conversation.reads_lists ? 'No leer más listas acá' : 'Acá reenvío listas'}
              </MenuItem>
            )}
            <MenuItem onSelect={() => { void patch(conversation.id, { archived: !conversation.archived }); onBack() }}>
              {conversation.archived ? 'Desarchivar' : 'Archivar'}
            </MenuItem>
          </Menu>
        </div>
        {conversation.kind === 'customer' && (
          <div className="relative flex justify-center px-2.5 pt-1.5 lg:px-4">
            <TurnoBanner conversation={conversation} />
          </div>
        )}
      </header>

      {/* Mensajes */}
      <span
        ref={dayChip}
        aria-hidden
        className="wa-date-chip pointer-events-none absolute top-[calc(env(safe-area-inset-top,0px)+66px)] left-1/2 z-[15] -translate-x-1/2 opacity-0 transition-opacity duration-200"
      />
      <div
        ref={scroller}
        onScroll={onScroll}
        onWheel={markTouched}
        onTouchMove={markTouched}
        onKeyDown={markTouched}
        className="relative z-10 min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        <ol className="mx-auto flex min-h-full max-w-[860px] flex-col justify-end px-3 pt-[calc(env(safe-area-inset-top,0px)+72px)] pb-[calc(var(--composer-h,96px)+14px)] lg:px-6">
          {isPending ? (
            <li className="flex justify-center py-10 text-wa-text-2"><Spinner size={22} /></li>
          ) : (
            (messages ?? []).map((m, i, all) => {
              const prev = all[i - 1]
              const next = all[i + 1]
              const newDay = !prev || dayKey(prev.created_at) !== dayKey(m.created_at)
              const firstOfRun = newDay || !prev || prev.direction !== m.direction || prev.sender === 'system'
              const lastOfRun = !next || next.direction !== m.direction || dayKey(next.created_at) !== dayKey(m.created_at)
              return (
                <Fragment key={m.id}>
                  {newDay && (
                    <li data-day={dayLabel(m.created_at)} className="flex justify-center py-2">
                      <span className="wa-date-chip">{dayLabel(m.created_at)}</span>
                    </li>
                  )}
                  <li className={cn('flex', m.direction === 'inbound' ? 'justify-start' : 'justify-end', firstOfRun ? 'mt-2' : 'mt-[3px]')}>
                    <Bubble m={m} tail={lastOfRun} stuck={m.status === 'pending' && now - Date.parse(m.created_at) > 120_000} onRetry={retry} />
                  </li>
                </Fragment>
              )
            })
          )}
        </ol>
      </div>

      <button
        type="button"
        onClick={() => { const el = scroller.current; if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }) }}
        aria-label="Ir al final"
        className={cn(
          'glass pressable absolute right-3 bottom-[calc(var(--composer-h,96px)+10px)] z-20 grid size-10 place-items-center rounded-full text-ink transition-[opacity,transform] duration-200 lg:right-6',
          away ? 'opacity-100' : 'pointer-events-none translate-y-2 opacity-0',
        )}
      >
        <ArrowDown size={18} weight="bold" />
      </button>

      <Composer
        conversation={conversation}
        now={now}
        onResize={onComposerResize}
        onSend={doSend}
        dropTarget={root}
        recentTexts={recentTexts}
        top={conversation.kind === 'customer' && (
          <div className="space-y-2">
            <ToolChips conversation={conversation} messages={messages} />
            <SeguimientoChip conversation={conversation} />
          </div>
        )}
        suggestion={suggestion}
        onAskAi={askAi}
        aiBusy={ai?.estado === 'escribiendo'}
        onDismissSuggestion={() => setDismissed(conversation.waiting_since)}
      />
    </div>
  )
}
