'use client'

// La vitrina: una tarjeta por modelo con sus colores en abanico, como la foto
// de familia de Apple pero sólo con lo que hay. Al abrir un modelo se elige el
// color (tocando el equipo) y la capacidad, y quedan las unidades que hay y las
// que se pueden pedir hoy. La usan Stock (para mirar) y Vender (para cobrar).

import { memo, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { BookmarkSimple, CheckCircle, ListBullets, Plus, ShareNetwork, SquaresFour } from '@phosphor-icons/react'
import { openTool } from '@/lib/app/tools'
import type { ShowColor, ShowModel, ShowUnit, View } from '@/lib/app/vitrina'
import type { DeviceCategory } from '@/lib/domain/devices'
import { photoOf } from '@/lib/domain/photos'
import { usdToArs } from '@/lib/domain/pricing'
import { haptic } from '@/lib/haptics'
import { cn, num, plural, usd } from '@/lib/utils'
import { Battery } from '@/components/stock/parts'
import { CONDITION_LABEL, STATUS_META, storageGb } from '@/components/stock/stock-lib'
import { Pill, Segmented } from '@/components/ui/controls'
import { Sheet } from '@/components/ui/sheet'
import { DevicePhoto, PhoneFan, stageBackground, stageTone } from './device-photo'

/** Vitrina o lista: dos íconos, al lado del buscador. */
export function ViewToggle({ value, onChange, className }: { value: View; onChange: (v: View) => void; className?: string }) {
  return (
    <Segmented<View>
      value={value}
      onChange={onChange}
      className={cn('w-[92px] shrink-0 lg:w-[80px]', className)}
      options={[
        { value: 'vitrina', title: 'Vitrina', label: <SquaresFour size={18} weight={value === 'vitrina' ? 'fill' : 'regular'} /> },
        { value: 'lista', title: 'Lista', label: <ListBullets size={18} weight={value === 'lista' ? 'bold' : 'regular'} /> },
      ]}
    />
  )
}

const gb = (s: string | null) => (s ? s.replace(/(\d)\s*(GB|TB)/gi, '$1 $2') : '')

function Dots({ colors }: { colors: ShowColor[] }) {
  return (
    <span className="flex h-4 items-center gap-1.5" aria-hidden>
      {colors.slice(0, 6).map((c) => (
        <span key={c.key} className="flex items-center gap-1">
          <span className="size-[11px] rounded-full shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--ink)_18%,transparent)]" style={{ background: c.tone }} />
          {c.local > 1 && <span className="nums text-[11.5px] leading-none font-medium text-ink-2">{c.local}</span>}
        </span>
      ))}
      {colors.length > 6 && <span className="text-[11.5px] leading-none text-ink-2">+{colors.length - 6}</span>}
    </span>
  )
}

const Card = memo(function Card({ m, onOpen }: { m: ShowModel; onOpen: (m: ShowModel) => void }) {
  const here = m.local > 0 ? m.colors.filter((c) => c.local > 0) : m.colors
  const tone = stageTone(m.title, here[0]?.color)
  const category = m.category as DeviceCategory
  return (
    <button
      type="button"
      onClick={() => { haptic('soft'); onOpen(m) }}
      className="pressable group card block min-w-0 overflow-hidden text-left"
      aria-label={`${m.title}: ${m.local > 0 ? plural(m.local, 'equipo', 'equipos') : 'a pedido'}, ${here.map((c) => c.name).join(', ')}, desde ${usd(m.fromUsd)}`}
    >
      <span className="relative block h-[138px] overflow-hidden lg:h-[156px]" style={{ background: stageBackground(tone) }}>
        {/* Los equipos se paran detrás del borde: se ve la mitad que los distingue. */}
        <span className="absolute inset-x-3 top-5 block transition-transform duration-300 ease-[var(--ease-out)] hoverable:group-hover:-translate-y-1.5">
          {here.length > 1 ? (
            <PhoneFan h={168} items={here.slice(0, 6).map((c) => ({ key: c.key, model: m.title, color: c.color, category, label: c.name }))} active={here[0].key} />
          ) : category === 'iphone' || category === 'android' ? (
            <DevicePhoto model={m.title} color={here[0]?.color} category={category} view="duo" h={172} className="mx-auto h-[172px] w-auto" />
          ) : (
            <DevicePhoto model={m.title} color={here[0]?.color} category={category} view="duo" h={112} className="mx-auto h-[104px] w-auto max-w-full lg:h-[118px]" />
          )}
        </span>
        <span className="absolute top-2.5 right-2.5">
          {m.local > 0
            ? <span className="nums grid h-6 min-w-6 place-items-center rounded-full bg-surface px-2 text-[12.5px] leading-none font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.16)]">{m.local}</span>
            : <span className="flex h-6 items-center gap-1.5 rounded-full bg-surface px-2 text-[12px] leading-none font-semibold shadow-[0_1px_4px_rgba(0,0,0,0.16)]"><span className="size-1.5 rounded-full bg-sys-orange" /> A pedido</span>}
        </span>
        {m.used && m.local > 0 && <span className="absolute top-2.5 left-2.5 flex h-6 items-center rounded-full bg-surface px-2 text-[12px] leading-none font-semibold text-ink-2 shadow-[0_1px_4px_rgba(0,0,0,0.16)]">Usado</span>}
      </span>
      <span className="block px-3.5 pt-2.5 pb-3">
        <span className="block truncate text-[15.5px] leading-5 font-semibold tracking-[-0.01em] lg:text-[14px]">{m.title}</span>
        <span className="mt-0.5 flex items-center justify-between gap-2">
          <span className="nums truncate text-[13px] leading-[18px] text-ink-2 lg:text-[12.5px]">desde {usd(m.fromUsd)}</span>
          <Dots colors={here} />
        </span>
      </span>
    </button>
  )
})

export function VitrinaGrid({ models, onOpen, className }: { models: ShowModel[]; onOpen: (m: ShowModel) => void; className?: string }) {
  return (
    <div className={cn('stagger grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fill,minmax(212px,1fr))] lg:gap-4', className)}>
      {models.map((m) => <Card key={m.key} m={m} onOpen={onOpen} />)}
    </div>
  )
}

export function VitrinaSkeleton({ n = 8 }: { n?: number }) {
  return (
    <div aria-hidden className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fill,minmax(212px,1fr))] lg:gap-4">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="card overflow-hidden">
          <div className="skeleton h-[138px] rounded-none lg:h-[156px]" />
          <div className="space-y-2 px-3.5 py-3"><span className="skeleton block h-4 w-3/4" /><span className="skeleton block h-3 w-1/2" /></div>
        </div>
      ))}
    </div>
  )
}

// ── Un modelo, abierto ───────────────────────────────────────────────────────
function UnitRow({ u, fx, meta, picked, adds, onClick }: { u: ShowUnit; fx: number; meta: ReactNode; picked: boolean; adds: boolean; onClick: (e: MouseEvent<HTMLButtonElement>) => void }) {
  const status = u.stock ? STATUS_META[u.stock.status] : undefined
  return (
    <button
      type="button"
      aria-pressed={adds ? picked : undefined}
      onClick={onClick}
      className={cn(
        'flex min-h-[58px] w-full items-center gap-3 px-4 py-2 text-left outline-offset-[-2px] transition-colors duration-150 active:bg-fill-3 hoverable:hover:bg-fill-3 lg:min-h-[52px]',
        picked && 'bg-[color-mix(in_srgb,var(--tint)_10%,transparent)]',
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-[16px] leading-[21px] font-semibold lg:text-[14px] lg:leading-5">{gb(u.storage) || CONDITION_LABEL[u.condition]}</span>
          {u.condition !== 'new' && <Pill color="yellow">{CONDITION_LABEL[u.condition]}</Pill>}
          {u.condition !== 'new' && !!u.battery && <Battery pct={u.battery} className="text-[13px] lg:text-[12px]" />}
          {status && <Pill color={status.color}>{status.label}</Pill>}
        </span>
        <span className="mt-0.5 flex min-w-0 items-center gap-x-2 truncate text-[13px] leading-[17px] text-ink-2 lg:text-[12px]">{meta}</span>
      </span>
      <span className="nums shrink-0 text-right">
        <span className="block text-[16px] leading-[21px] font-semibold lg:text-[14px]">{usd(u.priceUsd)}</span>
        {fx > 0 && <span className="block text-[12.5px] leading-4 text-ink-2 lg:text-[11.5px]">$ {num(usdToArs(u.priceUsd, fx))}</span>}
      </span>
      {adds && (
        <span className={cn('grid size-7 shrink-0 place-items-center rounded-full transition-colors duration-150', picked ? 'bg-tint text-on-tint' : 'bg-fill-3 text-ink-2')}>
          {picked ? <CheckCircle size={18} weight="fill" /> : <Plus size={14} weight="bold" />}
        </span>
      )}
    </button>
  )
}

/** «2 en el local», y si alguno no se puede vender ya, por qué. */
function hereText(c: ShowColor, units: ShowUnit[]): string {
  if (!c.local) return 'No hay en el local: se pide'
  const base = `${num(c.local)} en el local`
  if (c.free === c.local) return base
  if (c.free > 0) return `${base} · ${plural(c.free, 'libre', 'libres')}`
  const why = new Set(units.map((u) => (u.stock ? STATUS_META[u.stock.status]?.label : null)).filter(Boolean))
  return why.size === 1 ? `${base} · ${[...why][0]!.toLowerCase()}` : `${base} · ninguno libre`
}

/** Hay al menos dos colores nuevos (libres o a pedido) y su foto: se pueden mandar en una imagen. */
const canShowColors = (m: ShowModel) =>
  !!photoOf(m.title, null)
  && new Set(m.units.filter((u) => u.color && u.condition === 'new' && (!u.stock || u.stock.status === 'available')).map((u) => u.colorKey)).size > 1

/**
 * Un modelo abierto: el abanico en grande (se toca un equipo y pasa adelante),
 * las capacidades de ese color y las unidades. Primero lo del local; abajo, lo
 * que se puede pedir hoy a un proveedor.
 */
export function ModelSheet({
  model, open, onOpenChange, fx, meta, onUnit, isPicked, adds, pedidoNote,
}: {
  model: ShowModel | null
  open: boolean
  onOpenChange: (o: boolean) => void
  fx: number
  /** El renglón chico de cada unidad (IMEI, proveedor, hace cuánto). */
  meta: (u: ShowUnit) => ReactNode
  /** `from`: el equipo del abanico, por si hay que animarlo. */
  onUnit: (u: ShowUnit, from: Element | null) => void
  isPicked?: (u: ShowUnit) => boolean
  /** Tocar una unidad del local la suma (Vender) en vez de abrirla (Stock). */
  adds?: boolean
  /** Qué pasa al tocar algo a pedido. */
  pedidoNote: string
}) {
  const stage = useRef<HTMLDivElement>(null)
  const [color, setColor] = useState<string | null>(null)
  const [size, setSize] = useState<string | null>(null)
  const colors = useMemo(() => model?.colors ?? [], [model])
  const now = colors.find((c) => c.key === color) ?? colors[0]
  const units = useMemo(() => (model && now ? model.units.filter((u) => u.colorKey === now.key) : []), [model, now])
  const sizes = useMemo(() => [...new Set(units.map((u) => u.storage ?? ''))].filter(Boolean).sort((a, b) => storageGb(a) - storageGb(b)), [units])
  const picked = size && sizes.includes(size) ? size : null
  const shown = picked ? units.filter((u) => u.storage === picked) : units
  const here = shown.filter((u) => u.stock)
  const order = shown.filter((u) => u.offer)

  if (!model || !now) return <Sheet open={open} onOpenChange={onOpenChange} title="Modelo"><span /></Sheet>
  const category = model.category as DeviceCategory
  const tone = stageTone(model.title, now.color)
  const list = (xs: ShowUnit[], plus: boolean) => (
    <div className="rows overflow-hidden rounded-[18px] bg-fill-4 lg:rounded-[14px]">
      {xs.map((u) => <UnitRow key={u.key} u={u} fx={fx} meta={meta(u)} picked={!!isPicked?.(u)} adds={plus} onClick={() => onUnit(u, stage.current?.querySelector('[aria-pressed="true"] > *') ?? stage.current?.querySelector('img') ?? null)} />)}
    </div>
  )

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={model.title}
      description={model.local > 0 ? `${plural(model.local, 'equipo', 'equipos')} en el local · desde ${usd(model.fromUsd)}` : `A pedido · desde ${usd(model.fromUsd)}`}
      size="lg"
      tall
      // Alto fijo en la compu: cambiar de color no puede mover el abanico debajo del mouse.
      className="lg:h-[min(86dvh,700px)]"
    >
      <div className="space-y-4 pt-1 pb-2">
        <div ref={stage} className="relative overflow-hidden rounded-[26px] px-4 pt-6 pb-3.5 lg:rounded-[22px]" style={{ background: stageBackground(tone) }}>
          {colors.length > 1 ? (
            <PhoneFan
              h={216}
              eager
              active={now.key}
              onPick={setColor}
              items={colors.map((c) => ({ key: c.key, model: model.title, color: c.color, category, label: c.local > 0 ? c.name : `${c.name}, a pedido`, dim: c.local === 0 }))}
            />
          ) : (
            <DevicePhoto model={model.title} color={now.color} category={category} view="duo" h={216} eager className="mx-auto h-[216px] w-auto max-w-full object-contain" />
          )}
          <div className="mt-4 text-center">
            <p key={now.key} className="animate-fade text-[18px] leading-6 font-semibold tracking-[-0.01em] lg:text-[16px]">{now.name}</p>
            <p className="text-[13px] leading-[18px] text-ink-2">{hereText(now, units)}</p>
          </div>
        </div>

        {sizes.length > 1 && (
          <div className="flex flex-wrap justify-center gap-2">
            {sizes.map((s) => {
              const on = picked === s
              const from = Math.min(...units.filter((u) => u.storage === s).map((u) => u.priceUsd))
              return (
                <button
                  key={s}
                  type="button"
                  aria-pressed={on}
                  onClick={() => { haptic('soft'); setSize(on ? null : s) }}
                  className={cn('pressable rounded-[16px] px-4 py-2 text-center transition-[background-color,box-shadow] duration-200', on ? 'bg-surface shadow-[0_0_0_2px_var(--tint)]' : 'bg-fill-4 hoverable:hover:bg-fill-3')}
                >
                  <span className="block text-[15px] leading-5 font-semibold lg:text-[13.5px]">{gb(s)}</span>
                  <span className="nums block text-[12.5px] leading-4 text-ink-2 lg:text-[12px]">{usd(from)}</span>
                </button>
              )
            })}
          </div>
        )}

        {canShowColors(model) && (
          <button
            type="button"
            onClick={() => { onOpenChange(false); setTimeout(() => openTool({ kind: 'colores', model: model.title }), 160) }}
            className="pressable mx-auto -mt-3 mb-1 flex min-h-11 items-center gap-1.5 px-3 text-[14px] font-semibold text-tint lg:-mt-2 lg:mb-2 lg:min-h-9 lg:text-[13px]"
          >
            <ShareNetwork size={15} weight="bold" /> Mandar los colores en una imagen
          </button>
        )}

        {here.length > 0 && (
          <section>
            <h3 className="mb-2 px-1 text-[13px] leading-[18px] font-medium text-ink-2 lg:text-[12px]">En el local</h3>
            {list(here, !!adds)}
          </section>
        )}
        {order.length > 0 && (
          <section>
            <h3 className="mb-2 flex items-center gap-1.5 px-1 text-[13px] leading-[18px] font-medium text-ink-2 lg:text-[12px]">
              <BookmarkSimple size={14} weight="fill" className="text-sys-orange" /> A pedido · {pedidoNote}
            </h3>
            {list(order, true)}
          </section>
        )}
      </div>
    </Sheet>
  )
}
