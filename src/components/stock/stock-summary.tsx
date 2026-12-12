'use client'

// La tira de arriba de Stock: cuánto hay para vender, cuánto vale y de quién es
// (del proveedor o propio). Las tarjetas que son un recorte de la lista también
// la filtran al tocarlas.

import type { ReactNode } from 'react'
import { BookmarkSimple, DeviceMobile, Handshake, Tag, Vault } from '@phosphor-icons/react'
import { AnimatedNumber } from '@/components/ui/bits'
import { haptic } from '@/lib/haptics'
import { cn, num, plural, usd } from '@/lib/utils'
import type { StockFilter, StockSummary } from './stock-lib'

const whole = (v: number) => num(Math.round(v))

const TILE = 'card block w-[158px] shrink-0 snap-start px-4 py-3 text-left lg:w-auto lg:min-w-0'

function Tile({
  icon, label, value, unit, prefix, sub, active, onSelect,
}: {
  icon: ReactNode
  label: string
  value: number
  /** Después del número, chico («equipos»). */
  unit?: string
  /** Antes del número, chico («USD»). */
  prefix?: string
  sub: ReactNode
  active?: boolean
  onSelect?: () => void
}) {
  const body = (
    <>
      <span className="flex items-center gap-1.5 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
        <span className="shrink-0 text-ink-3">{icon}</span>
        <span className="truncate">{label}</span>
      </span>
      <span className="mt-1 flex items-baseline gap-1 truncate font-rounded text-[24px] leading-7 font-semibold tracking-[-0.02em] lg:text-[22px]">
        {prefix && <span className="text-[13px] font-medium tracking-normal text-ink-2">{prefix}</span>}
        <AnimatedNumber value={value} format={whole} />
        {unit && <span className="truncate text-[13px] font-medium tracking-normal text-ink-2">{unit}</span>}
      </span>
      <span className="nums mt-0.5 block truncate text-[12px] leading-4 text-ink-2">{sub}</span>
    </>
  )
  if (!onSelect) return <div className={TILE}>{body}</div>
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={() => {
        haptic('soft')
        onSelect()
      }}
      className={cn(TILE, 'pressable', active && 'shadow-[inset_0_0_0_1.5px_var(--tint)]')}
    >
      {body}
    </button>
  )
}

export function StockSummaryStrip({
  summary, filter, onFilter,
}: {
  /** null mientras carga. */
  summary: StockSummary | null
  filter: StockFilter
  onFilter: (f: StockFilter) => void
}) {
  // Tocar la tarjeta del filtro que ya está puesto lo saca.
  const toggle = (f: StockFilter) => () => onFilter(filter === f ? 'all' : f)
  return (
    <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-2.5 overflow-x-auto px-4 [mask-image:linear-gradient(90deg,transparent,#000_16px,#000_calc(100%-16px),transparent)] lg:mx-0 lg:grid lg:grid-cols-5 lg:gap-3 lg:overflow-visible lg:px-0 lg:[mask-image:none]">
      {!summary ? (
        Array.from({ length: 5 }, (_, i) => (
          <div key={i} aria-hidden className={TILE}>
            <span className="skeleton block h-3.5 w-20" />
            <span className="skeleton mt-2.5 block h-6 w-16" />
            <span className="skeleton mt-2 block h-3 w-24" />
          </div>
        ))
      ) : (
        <>
          <Tile
            icon={<DeviceMobile size={15} weight="bold" />}
            label="Disponibles"
            value={summary.available}
            unit={summary.available === 1 ? 'equipo' : 'equipos'}
            sub={summary.accessoryUnits > 0 ? `+ ${plural(summary.accessoryUnits, 'accesorio', 'accesorios')}` : 'Listos para vender'}
            onSelect={() => onFilter('all')}
          />
          <Tile
            icon={<Tag size={15} weight="bold" />}
            label="Valor de venta"
            prefix="USD"
            value={summary.valueUsd}
            sub={`Margen ${usd(Math.round(summary.marginUsd))}`}
          />
          <Tile
            icon={<Handshake size={15} weight="bold" />}
            label="En consignación"
            value={summary.consignedUnits}
            unit={summary.consignedUnits === 1 ? 'equipo' : 'equipos'}
            sub={`${usd(Math.round(summary.consignedCostUsd))} de costo`}
            active={filter === 'consignment'}
            onSelect={toggle('consignment')}
          />
          <Tile
            icon={<Vault size={15} weight="bold" />}
            label="Propio"
            value={summary.ownUnits}
            unit={summary.ownUnits === 1 ? 'equipo' : 'equipos'}
            sub={`${usd(Math.round(summary.ownCostUsd))} invertidos`}
            active={filter === 'own'}
            onSelect={toggle('own')}
          />
          <Tile
            icon={<BookmarkSimple size={15} weight="bold" />}
            label="Reservados"
            value={summary.reserved}
            sub={summary.reserved > 0 ? `${usd(Math.round(summary.reservedValueUsd))} en precio` : 'Nada reservado'}
            active={filter === 'reserved'}
            onSelect={toggle('reserved')}
          />
        </>
      )}
    </div>
  )
}
