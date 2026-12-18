'use client'

// Armar un presupuesto y mandarlo como imagen. A la izquierda (abajo en el
// celular) lo que lleva: productos del catálogo de hoy, el equipo que entrega
// (de la tasación) y un descuento. Puede ser «todo junto» (una compra) u
// «opciones para elegir» (nuevo, usado, otra capacidad: cada una con su
// precio). Si se abre desde un chat, ya viene armado con lo que pidió el
// cliente. A la derecha, la imagen tal cual la va a ver el cliente, que se
// redibuja a medida que se cambia algo. Sale por el chat (con un texto corto
// abajo), se comparte desde el celular o se descarga.

import { useEffect, useMemo, useState } from 'react'
import { DownloadSimple, Palette, PaperPlaneRight, Plus, ShareNetwork, Star, Trash, X } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useNow } from '@/lib/app/now'
import { useOrg } from '@/lib/app/providers'
import { openTool, type Tool } from '@/lib/app/tools'
import { useCatalog } from '@/lib/data/business'
import { useChatActions } from '@/lib/data/chats'
import { useFxRate, usePlans } from '@/lib/data/core'
import { useOrgLogo, useQuoteActions, useQuoteLook } from '@/lib/data/presupuestos'
import { useAgendaConfig } from '@/lib/data/agenda'
import { dayKey, dayPhrase, hhmm, nextClose } from '@/lib/domain/agenda'
import { findInCatalog, type CatalogEntry } from '@/lib/domain/catalog'
import type { DeviceCategory } from '@/lib/domain/devices'
import {
  ACCENT_DEVICE, conditionLine, FORMATS, isOptions, MAX_OPTIONS, optionTotals, pickPlans, quoteCaption, quoteTotals, TEMPLATES, type QuoteDraft, type QuoteFormat,
  type QuoteItem, type QuoteMode, type QuoteTemplate,
} from '@/lib/domain/presupuesto'
import { modelColors, photoOf, toneOf } from '@/lib/domain/photos'
import { alternativesFor, autoQuote, quoteDetail, quoteItemFrom } from '@/lib/domain/quote-auto'
import { haptic } from '@/lib/haptics'
import { fontsReady, loadImage, quoteBlob, renderQuote, TEMPLATE_ACCENT, type QuoteOrg, type QuoteRenderInput } from '@/lib/presupuestos/render'
import { errorMessage } from '@/lib/supabase/client'
import { cn, firstName, matches, num, usd } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Pill, Segmented, Stepper, Switch } from '@/components/ui/controls'
import { Field, Input, MoneyInput, SearchField, Select } from '@/components/ui/field'
import { Sheet, useIsDesktop } from '@/components/ui/sheet'
import { ColorPhones, DeviceTile } from '@/components/equipos/device-photo'
import { TexFace } from '@/components/tex/tex'

type PresupuestoTool = Extract<Tool, { kind: 'presupuesto' }>

/** Colores para elegir rápido (además del de la plantilla). */
export const ACCENTS = ['#0071e3', '#1d1d1f', '#30b0c7', '#34c759', '#ff9f0a', '#ff375f', '#af52de', '#a2845e']

/**
 * De dónde sale el color de la imagen: del equipo (un 17 Pro naranja sale sobre
 * naranja), de la plantilla, o uno fijo del local.
 */
export function AccentPicker({ value, onChange, tone, children }: { value: string | null; onChange: (v: string | null) => void; /** El del equipo que se está viendo. */ tone?: string | null; children?: React.ReactNode }) {
  const pill = (on: boolean) => cn('pressable flex h-10 flex-1 items-center justify-center gap-2 rounded-full px-3 text-[14px] font-semibold lg:h-8 lg:flex-none lg:text-[13px]', on ? 'bg-ink text-canvas' : 'bg-fill-3 text-ink-2')
  return (
    // En el celular, los dos automáticos en un renglón y los colores parejos abajo; en la compu, todo seguido.
    <div className="space-y-3 lg:flex lg:flex-wrap lg:items-center lg:gap-2 lg:space-y-0">
      <div className="flex gap-2">
        <button type="button" aria-pressed={value === ACCENT_DEVICE} onClick={() => { haptic('soft'); onChange(ACCENT_DEVICE) }} className={cn(pill(value === ACCENT_DEVICE), 'lg:pl-1.5')}>
          <span aria-hidden className="size-6 rounded-full shadow-[inset_0_0_0_1px_rgba(127,127,127,0.35)]" style={{ background: tone ?? 'conic-gradient(#e87c3c, #c9a886, #b4c4a8, #a9b9d2, #2f3e5c, #5f3138, #e87c3c)' }} />
          Del equipo
        </button>
        <button type="button" aria-pressed={value === null} onClick={() => { haptic('soft'); onChange(null) }} className={pill(value === null)}>De la plantilla</button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-1 gap-y-2 px-0.5 lg:justify-start lg:gap-2 lg:px-0">
        {ACCENTS.map((c) => (
          <button key={c} type="button" aria-label={`Color ${c}`} aria-pressed={value === c} onClick={() => { haptic('soft'); onChange(c) }} className={cn('pressable size-9 rounded-full ring-offset-2 ring-offset-surface lg:size-8', value === c ? 'ring-2 ring-tint' : 'ring-1 ring-line')} style={{ background: c }} />
        ))}
        {children}
      </div>
    </div>
  )
}

const conditionText = (c: string | null | undefined) => (c === 'used' ? 'Usado' : c === 'cpo' ? 'Reacondicionado' : c === 'openbox' ? 'Caja abierta' : 'Sellado')

export const itemFromCatalog = (e: CatalogEntry): QuoteItem => quoteItemFrom(e, crypto.randomUUID())

/** Lo que trae al abrirse: lo que mandó quien la abrió o, si no, lo que pidió el cliente. */
function seed(tool: PresupuestoTool, catalog: CatalogEntry[]): { items: QuoteItem[]; mode: QuoteMode } | null {
  if (tool.draft?.items?.length) return { items: tool.draft.items, mode: tool.draft.mode ?? 'total' }
  const texts = tool.texts?.length ? tool.texts : tool.wants ? [tool.wants] : []
  if (!texts.length || !catalog.length) return null
  const auto = autoQuote(catalog, texts, { keyOf: () => crypto.randomUUID() })
  return auto ? { items: auto.items, mode: auto.mode } : null
}

/** El logo como imagen local (bajada una vez): así el canvas no queda «contaminado» y se puede exportar. */
export function useLogoImage(url: string | null): { img: HTMLImageElement | null; ratio: number } {
  const [state, setState] = useState<{ url: string | null; img: HTMLImageElement | null; ratio: number }>({ url: null, img: null, ratio: 1 })
  useEffect(() => {
    if (!url) return
    let alive = true
    let local: string | null = null
    void (async () => {
      try {
        const res = await fetch(url)
        local = URL.createObjectURL(await res.blob())
        const img = await loadImage(local)
        if (alive) setState({ url, img, ratio: img.naturalWidth / Math.max(1, img.naturalHeight) })
      } catch {
        if (alive) setState({ url, img: null, ratio: 1 })
      }
    })()
    return () => {
      alive = false
      if (local) URL.revokeObjectURL(local)
    }
  }, [url])
  return url && state.url === url ? { img: state.img, ratio: state.ratio } : { img: null, ratio: 1 }
}

function CatalogPicker({ onPick, onClose }: { onPick: (e: CatalogEntry) => void; onClose: () => void }) {
  const { catalog } = useCatalog()
  const fx = useFxRate()
  const [q, setQ] = useState('')
  const list = useMemo(() => (q.trim() ? findInCatalog(catalog, q).concat(catalog.filter((e) => matches(e.label, q))) : catalog), [catalog, q])
  const unique = [...new Map(list.map((e) => [e.key, e])).values()].slice(0, 30)
  return (
    <div className="rounded-[20px] bg-fill-4 p-2 animate-pop">
      <div className="flex items-center gap-2">
        <SearchField value={q} onChange={setQ} placeholder="16 pro 256, airpods, funda…" autoFocus className="flex-1" />
        <button type="button" onClick={onClose} aria-label="Cerrar" className="pressable grid size-9 shrink-0 place-items-center rounded-full bg-fill-3 text-ink-2"><X size={15} weight="bold" /></button>
      </div>
      <div className="mt-1 max-h-[300px] overflow-y-auto overscroll-contain">
        {unique.map((e) => (
          <button key={e.key} type="button" onClick={() => onPick(e)} className="flex w-full items-center gap-3 rounded-[14px] px-2 py-2 text-left hoverable:hover:bg-fill-3 active:bg-fill-3">
            <DeviceTile model={e.model ?? e.label} color={e.stockColors[0] ?? e.offerColors[0]} colors={e.stockColors.length ? e.stockColors : e.offerColors} category={e.category as DeviceCategory} size={40} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium lg:text-[13.5px]">{e.label}</span>
              <span className="mt-0.5 flex gap-1.5">{e.condition !== 'new' && <Pill color="orange">{conditionText(e.condition)}</Pill>}</span>
            </span>
            <span className="nums shrink-0 text-right">
              <span className="block text-[15px] font-semibold lg:text-[13.5px]">{usd(e.priceUsd)}</span>
              {fx > 0 && <span className="block text-[12px] text-ink-2">$ {num(e.priceUsd * fx)}</span>}
            </span>
          </button>
        ))}
        {unique.length === 0 && <p className="px-3 py-6 text-center text-[14px] text-ink-2">No hay nada así en el catálogo de hoy.</p>}
      </div>
    </div>
  )
}

export function PresupuestoSheet({ tool, open, onOpenChange }: { tool: PresupuestoTool; open: boolean; onOpenChange: (o: boolean) => void }) {
  const desktop = useIsDesktop()
  const { org } = useOrg()
  const baseLook = useQuoteLook()
  const fx = useFxRate()
  const { data: plans = [] } = usePlans()
  const { catalog } = useCatalog()
  const { send } = useChatActions()
  const { create } = useQuoteActions()
  const { url: logoUrl } = useOrgLogo()
  const logoImg = useLogoImage(logoUrl)
  const now = useNow(60_000)
  const tz = org.timezone || 'America/Argentina/Cordoba'

  const [first] = useState(() => seed(tool, catalog))
  const [items, setItems] = useState<QuoteItem[]>(first?.items ?? [])
  const [mode, setMode] = useState<QuoteMode>(first?.mode ?? 'total')
  // Si el catálogo todavía no había llegado, se arma apenas llega (una sola vez y si no se tocó nada).
  const [seeded, setSeeded] = useState(!!first || !!tool.draft?.items?.length)
  if (!seeded && catalog.length) {
    setSeeded(true)
    const late = seed(tool, catalog)
    if (late && items.length === 0) {
      setItems(late.items)
      setMode(late.mode)
    }
  }
  const [tradeIn, setTradeIn] = useState(tool.draft?.tradeIn ?? null)
  const [discount, setDiscount] = useState(tool.draft?.discountUsd ?? 0)
  const [customer, setCustomer] = useState(tool.name ?? '')
  const [template, setTemplate] = useState<QuoteTemplate>(baseLook.template)
  const [format, setFormat] = useState<QuoteFormat>(baseLook.format)
  const [accent, setAccent] = useState<string | null>(baseLook.accent)
  const [showArs, setShowArs] = useState(baseLook.showArs)
  const [showCuotas, setShowCuotas] = useState(baseLook.showCuotas)
  /** El renglón al que se le está eligiendo el color. */
  const [coloring, setColoring] = useState<string | null>(null)
  const [picking, setPicking] = useState(!first && !(tool.texts?.length || tool.wants))
  const [busy, setBusy] = useState<null | 'send' | 'share'>(null)
  // La hoja monta su contenido un momento después de abrirse: el canvas se guarda cuando aparece.
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)

  const active = plans.filter((p) => p.is_active)
  const chosenPlans = pickPlans(active, baseLook.planIds)
  const draft: QuoteDraft = { items, tradeIn, discountUsd: discount, customerName: customer, note: '', mode }
  const totals = quoteTotals(draft, fx, chosenPlans)
  const asOptions = isOptions(draft)
  const options = asOptions ? optionTotals(draft, fx, chosenPlans) : null
  /** En opciones: la recomendada o, si no hay, la más barata (es lo que se guarda como total). */
  const headline = options ? (options.find((o) => o.item.pick) ?? options.reduce((a, b) => (b.total < a.total ? b : a))) : null
  // El precio depende del dólar del día: vale hasta que cierra el local (y nunca más de lo que se eligió en Ajustes).
  const agenda = useAgendaConfig()
  const cap = baseLook.validHours > 0 ? now + baseLook.validHours * 3_600_000 : null
  const close = cap ? nextClose(agenda, tz, now) : null
  // «Hasta mañana al cierre»: el cierre siguiente al de hoy.
  const later = close && baseLook.validHours >= 48 ? nextClose(agenda, tz, close + 60_000) : null
  const validUntil = cap ? (later ?? (close && close < cap ? close : cap)) : null
  const valid = validUntil ? `Precio válido hasta ${dayPhrase(validUntil, tz, now)} a las ${hhmm(validUntil, tz)}` : null
  // Para el pie de la hoja, que en el celular es angosto: «hasta las 20:00» (hoy) o «hasta mañana 20:00».
  const validShort = validUntil
    ? dayKey(validUntil, tz) === dayKey(now, tz) ? `hasta las ${hhmm(validUntil, tz)}` : `hasta ${dayPhrase(validUntil, tz, now).split(' ')[0]} ${hhmm(validUntil, tz)}`
    : null
  const look = { ...baseLook, template, format, accent, showArs, showCuotas }
  const b = org.settings.business ?? {}
  const orgInfo: QuoteOrg = { name: org.name, logo: logoImg.img, logoRatio: logoImg.ratio, address: b.address, hours: b.hours, instagram: b.instagram, phone: b.phone }
  const date = new Intl.DateTimeFormat('es-AR', { timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric' }).format(now)
  const input = (number: number | null): QuoteRenderInput => ({ draft, totals, options, look, org: orgInfo, number, date, validText: valid, firstName: firstName(customer) })

  // La vista previa se redibuja un ratito después del último cambio.
  const sig = JSON.stringify([items, mode, tradeIn, discount, customer, template, format, accent, showArs, showCuotas, fx, logoImg.ratio, !!logoImg.img, valid, chosenPlans.map((p) => p.id)])
  useEffect(() => {
    if (!open) return
    const el = canvas
    if (!el) return
    let alive = true
    const t = setTimeout(() => {
      void fontsReady().then(() => {
        if (alive) void renderQuote(el, input(null), 1).catch((err) => console.warn('[presupuesto]', err))
      })
    }, 90)
    return () => {
      alive = false
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, open, canvas])

  const setItem = (key: string, patch: Partial<QuoteItem>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...patch } : x)))
  /** Una sola recomendada: marcar otra desmarca la anterior. */
  const togglePick = (key: string) => setItems((xs) => xs.map((x) => ({ ...x, pick: x.key === key ? !x.pick : false })))
  const ready = items.length > 0 && totals.subtotal > 0
  const alternatives = asOptions || mode === 'options' ? alternativesFor(catalog, items) : []
  const full = asOptions && items.length >= MAX_OPTIONS
  /** El tono del equipo que manda (el recomendado, si hay opciones). */
  const star = (asOptions ? items.find((i) => i.pick) : null) ?? items[0]
  const deviceTone = star ? toneOf(star.model ?? star.title, star.color) : null

  /** Guarda el presupuesto (le da el número) y arma la imagen final. */
  const finalize = async () => {
    const row = await create({
      contact_id: tool.contactId ?? null, conversation_id: tool.conversationId ?? null, message_id: null, customer_name: customer.trim() || null,
      items: asOptions ? items.slice(0, MAX_OPTIONS) : items, trade_in: tradeIn, discount_usd: headline?.discount ?? totals.discount,
      total_usd: headline?.total ?? totals.total, fx_rate: fx || null, total_ars: (headline?.totalArs ?? totals.totalArs) || null,
      template, options: { format, accent, showArs, showCuotas, mode: asOptions ? 'options' : 'total' },
      valid_until: validUntil ? new Date(validUntil).toISOString() : null, status: 'sent',
    })
    const out = await quoteBlob(input(row.number))
    return { row, ...out }
  }

  const sendToChat = async () => {
    if (!tool.conversationId || busy) return
    setBusy('send')
    try {
      const { row, blob, width, height } = await finalize()
      const caption = quoteCaption(draft, totals, { firstName: firstName(customer), validText: valid, number: row.number, options })
      const ok = await send(tool.conversationId, caption, 'user', {
        blob, kind: 'image', mime: 'image/png', filename: `presupuesto-${row.number}.png`, size: blob.size, previewUrl: URL.createObjectURL(blob), width, height,
      })
      if (ok) {
        haptic('success')
        toast.success(`Presupuesto #${row.number} enviado`)
        onOpenChange(false)
      }
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const share = async (mode: 'share' | 'download') => {
    if (busy) return
    setBusy('share')
    try {
      const { row, blob } = await finalize()
      const name = `presupuesto-${row.number}.png`
      const file = new File([blob], name, { type: 'image/png' })
      const caption = quoteCaption(draft, totals, { firstName: firstName(customer), validText: valid, number: row.number, options })
      if (mode === 'share' && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text: caption }).catch(() => {})
      } else {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(blob)
        a.download = name
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 4000)
        toast.success(`Presupuesto #${row.number} descargado`)
      }
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const fmt = FORMATS.find((f) => f.key === format) ?? FORMATS[0]
  const preview = (
    <div className="relative mx-auto w-full max-w-[420px]">
      <div className="overflow-hidden rounded-[22px] bg-fill-3 shadow-[0_24px_60px_-28px_rgba(0,0,0,0.55),0_0_0_0.5px_var(--line)]" style={{ aspectRatio: `${fmt.w} / ${fmt.h}` }}>
        <canvas ref={setCanvas} className="block size-full" aria-label="Vista previa del presupuesto" />
      </div>
      {!ready && (
        <div className="absolute inset-0 grid place-items-center rounded-[22px] bg-[color-mix(in_srgb,var(--surface)_70%,transparent)] backdrop-blur-sm">
          <p className="flex items-center gap-2 text-[14px] font-medium text-ink-2"><TexFace size={16} /> Sumá un producto para ver la imagen</p>
        </div>
      )}
    </div>
  )

  const templatePicker = (
    <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 lg:-mx-0 lg:flex-wrap lg:px-0">
      {TEMPLATES.map((t) => {
        const on = t.key === template
        const color = (accent === ACCENT_DEVICE ? deviceTone : accent) ?? TEMPLATE_ACCENT[t.key]
        return (
          <button
            key={t.key}
            type="button"
            aria-pressed={on}
            title={t.hint}
            onClick={() => { haptic('soft'); setTemplate(t.key) }}
            className={cn('pressable flex h-11 shrink-0 items-center gap-2 rounded-full pr-4 pl-1.5 text-[14.5px] font-semibold transition-[background-color,box-shadow] duration-200 lg:h-9 lg:text-[13px]', on ? 'bg-ink text-canvas' : 'bg-fill-3 text-ink-2 hoverable:hover:text-ink')}
          >
            <span aria-hidden className="grid size-8 place-items-center rounded-full lg:size-6" style={{ background: t.key === 'keynote' ? '#000' : t.key === 'caja' || t.key === 'wallet' ? '#fff' : color, boxShadow: 'inset 0 0 0 1px rgba(127,127,127,0.25)' }}>
              <span className="size-3 rounded-full lg:size-2.5" style={{ background: t.key === 'caja' || t.key === 'keynote' || t.key === 'wallet' ? color : '#fff' }} />
            </span>
            {t.name}
          </button>
        )
      })}
    </div>
  )

  const editor = (
    <div className="space-y-5">
      <section>
        <div className="mb-2 flex items-center justify-between px-1">
          <h3 className="text-[15px] leading-5 font-semibold lg:text-[13.5px]">Qué lleva</h3>
          {!picking && !full && (
            <button type="button" onClick={() => setPicking(true)} className="pressable flex items-center gap-1 text-[14px] font-semibold text-tint lg:text-[13px]">
              <Plus size={14} weight="bold" /> {mode === 'options' ? 'Opción' : 'Producto'}
            </button>
          )}
        </div>
        <Segmented<QuoteMode>
          value={mode}
          onChange={(m) => { haptic('soft'); setMode(m) }}
          options={[{ value: 'options', label: 'Opciones para elegir' }, { value: 'total', label: 'Todo junto' }]}
        />
        <p className="mt-1.5 mb-3 px-1 text-[12.5px] leading-[17px] text-ink-2">
          {mode === 'options' ? 'Cada una con su precio: el cliente elige. Tocá la estrella para recomendar una.' : 'Se suman: es una sola compra.'}
        </p>
        <div className="space-y-2">
          {items.map((it, i) => (
            <div key={it.key} className={cn('rounded-[18px] bg-fill-4 p-2.5 animate-pop', mode === 'options' && it.pick && 'shadow-[inset_0_0_0_2px_var(--tint)]')}>
              <div className="flex items-center gap-3">
                {/* La foto es la que sale en la imagen: se toca para cambiarle el color. */}
                {modelColors(it.model).length > 1 && photoOf(it.model, it.color) ? (
                  <button
                    type="button"
                    aria-expanded={coloring === it.key}
                    aria-label={`Cambiar el color${it.color ? ` (${it.color})` : ''}`}
                    title="Cambiar el color"
                    onClick={() => { haptic('soft'); setColoring((k) => (k === it.key ? null : it.key)) }}
                    className={cn('pressable relative rounded-[14px]', coloring === it.key && 'ring-2 ring-tint')}
                  >
                    <DeviceTile model={it.model} color={it.color} category={it.category as DeviceCategory} cover size={52} />
                    <span className="absolute -right-1 -bottom-1 grid size-[20px] place-items-center rounded-full bg-surface text-ink-2 shadow-[0_1px_4px_rgba(0,0,0,0.25)]"><Palette size={12} weight="fill" /></span>
                  </button>
                ) : (
                  <DeviceTile model={it.model ?? it.title} color={it.color} category={it.category as DeviceCategory} cover size={52} />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] leading-5 font-medium lg:text-[13.5px]">
                    {mode === 'options' && items.length > 1 && <span className="nums mr-1 text-ink-3">{i + 1}.</span>}
                    {it.title}
                  </p>
                  <p className="truncate text-[12.5px] leading-4 text-ink-2">
                    {mode === 'options' ? [conditionLine(it), it.color].filter(Boolean).join(' · ') : it.detail}
                  </p>
                </div>
                <div className="-mr-1 flex shrink-0 items-center">
                  {mode === 'options' && items.length > 1 && (
                    <button
                      type="button"
                      aria-pressed={!!it.pick}
                      aria-label={it.pick ? 'Dejar de recomendar' : 'Recomendar esta opción'}
                      title={it.pick ? 'Dejar de recomendar' : 'Recomendar'}
                      onClick={() => { haptic('soft'); togglePick(it.key) }}
                      className={cn('pressable grid size-9 place-items-center rounded-full hoverable:hover:bg-fill-3', it.pick ? 'text-sys-yellow' : 'text-ink-3')}
                    >
                      <Star size={18} weight={it.pick ? 'fill' : 'regular'} />
                    </button>
                  )}
                  <button type="button" aria-label="Quitar" onClick={() => setItems((xs) => xs.filter((x) => x.key !== it.key))} className="pressable grid size-9 place-items-center rounded-full text-ink-3 hoverable:hover:bg-fill-3"><Trash size={16} /></button>
                </div>
              </div>

              {coloring === it.key && (
                <ColorPhones
                  model={it.model}
                  category={it.category as DeviceCategory}
                  value={it.color ?? null}
                  onChange={(color) => setItem(it.key, { color, detail: quoteDetail({ ...it, color }) })}
                  className="!mx-0 mt-2.5 animate-fade !px-0"
                />
              )}

              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <MoneyInput value={it.unitUsd} onChange={(v) => setItem(it.key, { unitUsd: v })} className="!h-8 w-[112px] !gap-1.5 !px-3 [&_input]:!text-[15px]" />
                {mode === 'total' && <Stepper value={it.qty} onChange={(q) => setItem(it.key, { qty: q })} min={1} max={20} className="!h-8" />}
                {mode === 'options' && (
                  <Select
                    aria-label="Estado"
                    value={it.condition ?? 'new'}
                    onChange={(e) => setItem(it.key, { condition: e.target.value, detail: quoteDetail({ ...it, condition: e.target.value }) })}
                    className="!h-8 w-auto field-sizing-content !rounded-full !pr-8 !pl-3 !text-[14px] lg:!text-[13px]"
                  >
                    <option value="new">Nuevo</option>
                    <option value="used">Usado</option>
                    <option value="cpo">Reacondicionado</option>
                    <option value="openbox">Caja abierta</option>
                  </Select>
                )}
                {mode === 'options' && it.condition === 'used' && (
                  <label className="flex h-8 items-center gap-1 rounded-full bg-fill-3 px-3 text-[14px] text-ink-2 lg:text-[13px]">
                    Batería
                    <input
                      inputMode="numeric"
                      value={it.battery ?? ''}
                      onChange={(e) => {
                        const v = Number(e.target.value.replace(/\D/g, '').slice(0, 3))
                        const battery = v ? Math.min(100, v) : null
                        setItem(it.key, { battery, detail: quoteDetail({ ...it, battery }) })
                      }}
                      placeholder="—"
                      className="nums w-7 bg-transparent text-right font-semibold text-ink outline-none"
                      aria-label="Batería en porcentaje"
                    />
                    %
                  </label>
                )}
              </div>
            </div>
          ))}
          {mode === 'options' && !full && alternatives.length > 0 && !picking && (
            <div className="flex flex-wrap items-center gap-1.5 px-1 pt-1">
              <span className="mr-0.5 text-[12.5px] text-ink-2">Sumar</span>
              {alternatives.map((a) => (
                <button
                  key={a.entry.key}
                  type="button"
                  onClick={() => { haptic('tick'); setItems((xs) => [...xs, itemFromCatalog(a.entry)]) }}
                  className="pressable flex h-8 items-center gap-1 rounded-full bg-fill-3 px-3 text-[13.5px] font-semibold text-ink hoverable:hover:bg-fill-2 lg:h-7 lg:text-[12.5px]"
                >
                  <Plus size={12} weight="bold" className="text-tint" />
                  {a.label}
                  <span className="nums font-medium text-ink-2">{usd(a.entry.priceUsd)}</span>
                </button>
              ))}
            </div>
          )}
          {picking && (
            <CatalogPicker
              onPick={(e) => { haptic('tick'); setItems((xs) => [...xs, itemFromCatalog(e)]); setPicking(false) }}
              onClose={() => setPicking(false)}
            />
          )}
        </div>
      </section>

      <section>
        <h3 className="mb-2 px-1 text-[15px] leading-5 font-semibold lg:text-[13.5px]">Entrega un equipo</h3>
        {tradeIn ? (
          <div className="flex items-center gap-3 rounded-[18px] bg-[color-mix(in_srgb,var(--green)_10%,transparent)] p-2.5 pr-3">
            <DeviceTile model={tradeIn.model ?? tradeIn.title} color={tradeIn.color} category={(tradeIn.category ?? 'iphone') as DeviceCategory} cover size={58} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] leading-5 font-medium lg:text-[13.5px]">{tradeIn.title}</p>
              {tradeIn.detail && <p className="truncate text-[12.5px] leading-4 text-ink-2">{tradeIn.detail}</p>}
              <MoneyInput value={tradeIn.valueUsd} onChange={(v) => setTradeIn({ ...tradeIn, valueUsd: v })} className="mt-1.5 !h-8 w-[136px] !px-3 [&_input]:!text-[15px]" />
            </div>
            <button type="button" aria-label="Quitar el canje" onClick={() => setTradeIn(null)} className="pressable grid size-9 shrink-0 place-items-center rounded-full text-ink-3 hoverable:hover:bg-fill-3"><Trash size={16} /></button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => openTool({ kind: 'tasar', conversationId: tool.conversationId, contactId: tool.contactId, name: tool.name })}
            className="pressable flex w-full items-center gap-3 rounded-[18px] border border-dashed border-line-strong px-3.5 py-3 text-left text-[15px] font-medium text-ink-2 lg:text-[13.5px]"
          >
            <TexFace size={16} /> Tasar su usado y sumarlo
          </button>
        )}
      </section>

      <section className="grid grid-cols-2 gap-3">
        <Field label="Descuento"><MoneyInput value={discount} onChange={setDiscount} /></Field>
        <Field label="Para"><Input value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Nombre" autoComplete="off" /></Field>
      </section>

      <section className="space-y-3">
        <h3 className="px-1 text-[15px] leading-5 font-semibold lg:text-[13.5px]">Cómo se ve</h3>
        {templatePicker}
        <Segmented value={format} onChange={setFormat} options={FORMATS.map((f) => ({ value: f.key, label: f.name }))} />
        <AccentPicker value={accent} onChange={setAccent} tone={deviceTone} />
        <div className="card rows overflow-hidden !bg-fill-4">
          <label className="flex min-h-12 items-center justify-between gap-3 px-4 lg:min-h-10">
            <span className="text-[15px] lg:text-[13.5px]">Precio en pesos{fx > 0 ? ` (dólar $ ${num(fx)})` : ''}</span>
            <Switch checked={showArs} onChange={setShowArs} label="Precio en pesos" />
          </label>
          <label className="flex min-h-12 items-center justify-between gap-3 px-4 lg:min-h-10">
            <span className="text-[15px] lg:text-[13.5px]">Cuotas{chosenPlans.length ? ` (${chosenPlans.map((p) => p.installments).join(' y ')})` : ''}</span>
            <Switch checked={showCuotas} onChange={setShowCuotas} label="Cuotas" disabled={!chosenPlans.length} />
          </label>
        </div>
      </section>
    </div>
  )

  const footer = (
    <div className="flex items-center gap-2">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[12px] leading-4 text-ink-2">
          {options ? `${options.length} opciones` : totals.tradeIn > 0 ? 'Le queda' : 'Total'}{validShort ? ` · ${validShort}` : ''}
        </p>
        <p className="nums font-rounded text-[22px] leading-7 font-semibold tracking-[-0.02em]">
          {options ? <>desde {usd(Math.min(...options.map((o) => o.total)))}</> : usd(totals.total)}
        </p>
      </div>
      <Button variant="gray" size="lg" aria-label="Descargar" className="!px-4" disabled={!ready || !!busy} onClick={() => void share('download')}>
        <DownloadSimple size={19} weight="bold" />
      </Button>
      {tool.conversationId ? (
        <Button variant="wa" size="lg" icon={<PaperPlaneRight size={19} weight="fill" />} loading={busy === 'send'} disabled={!ready || !!busy} onClick={() => void sendToChat()}>
          Mandar
        </Button>
      ) : (
        <Button size="lg" icon={<ShareNetwork size={19} weight="bold" />} loading={busy === 'share'} disabled={!ready || !!busy} onClick={() => void share('share')}>
          Compartir
        </Button>
      )}
    </div>
  )

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Presupuesto" description={customer ? `Para ${customer}` : 'Una imagen lista para mandar'} size="xl" tall footer={footer}>
      {desktop ? (
        <div className="grid grid-cols-[minmax(0,1fr)_380px] gap-6 pb-2">
          <div className="min-w-0">{editor}</div>
          <div className="sticky top-0 self-start">{preview}</div>
        </div>
      ) : (
        <div className="space-y-5 pb-4">
          <div className="px-6">{preview}</div>
          {editor}
        </div>
      )}
    </Sheet>
  )
}
