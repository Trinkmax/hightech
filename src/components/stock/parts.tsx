'use client'

// Las piezas con las que se arma una fila de stock: la muestra de color, la
// batería, el proveedor con su punto y el final del IMEI.

import { BatteryFull, BatteryLow, BatteryMedium, Clock } from '@phosphor-icons/react'
import type { StockItem, SupplierBalance } from '@/lib/db/types'
import { swatch } from '@/lib/domain/colors'
import { cn, daysAgo, timeAgo } from '@/lib/utils'
import { TONE_TEXT } from './shared'
import { batteryTone, CONDITION_LABEL } from './stock-lib'

/** «5,6 %» (sin signo: el signo lo lleva el monto). */
export function pctPlain(n: number): string {
  return `${Math.abs(n).toLocaleString('es-AR', { maximumFractionDigits: 1 })} %`
}

/**
 * El color del equipo. Un degradé leve le da el brillo del aluminio; el aro
 * interior lo recorta sobre cualquier fondo (un blanco en claro, un negro en oscuro).
 */
export function Swatch({ color, size = 20, className }: { color: string | null | undefined; size?: number; className?: string }) {
  const hex = swatch(color)
  return (
    <span
      aria-hidden
      title={color ?? undefined}
      className={cn('block shrink-0 rounded-full', className)}
      style={{
        width: size,
        height: size,
        background: hex
          ? `linear-gradient(145deg, color-mix(in srgb, ${hex} 84%, white), ${hex} 56%, color-mix(in srgb, ${hex} 88%, black))`
          : 'var(--fill)',
        boxShadow: 'inset 0 0 0 1px color-mix(in srgb, var(--ink) 16%, transparent)',
      }}
    />
  )
}

/** La batería de un usado: verde desde 90, amarilla de 80 a 89, roja por debajo. Siempre con el número. */
export function Battery({ pct, className }: { pct: number; className?: string }) {
  const tone = batteryTone(pct)
  const IconCmp = pct >= 90 ? BatteryFull : pct >= 80 ? BatteryMedium : BatteryLow
  return (
    <span className={cn('nums inline-flex shrink-0 items-center gap-1 font-medium', TONE_TEXT[tone], className)}>
      <IconCmp size={16} weight="fill" style={{ color: `var(--${tone})` }} />
      {pct} %
    </span>
  )
}

/** Estado del equipo cuando no es sellado: la batería si se sabe; si no, la palabra. */
export function ConditionTag({ item }: { item: Pick<StockItem, 'condition' | 'battery_health'> }) {
  if (item.condition === 'new') return null
  return (
    <>
      {(item.condition !== 'used' || !item.battery_health) && <span className="shrink-0">{CONDITION_LABEL[item.condition]}</span>}
      {!!item.battery_health && <Battery pct={item.battery_health} />}
    </>
  )
}

export function SupplierTag({ supplier, className }: { supplier: Pick<SupplierBalance, 'name' | 'color'> | undefined; className?: string }) {
  if (!supplier) return null
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5', className)}>
      <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: `var(--${supplier.color})` }} />
      <span className="truncate">{supplier.name}</span>
    </span>
  )
}

/** «••• 12873». Si se buscó por número, se ven (y se resaltan) los dígitos que coincidieron. */
export function ImeiTail({ imei, hit = 0 }: { imei: string | null; hit?: number }) {
  if (!imei) return <span className="shrink-0 text-ink-3">Sin IMEI</span>
  const shown = Math.max(5, Math.min(hit, 8))
  const tail = imei.slice(-shown)
  const on = hit > 0 ? tail.slice(-Math.min(hit, shown)) : ''
  return (
    <span className="shrink-0 font-mono text-[12px] tracking-[-0.01em] lg:text-[11.5px]">
      <span className="text-ink-3">••• </span>
      {tail.slice(0, tail.length - on.length)}
      {on && <span className="font-semibold text-ink">{on}</span>}
    </span>
  )
}

/**
 * Hace cuánto está en el local. Pasados los 30 días avisa (con reloj, no sólo con color): es plata quieta.
 * `now` viene de useNow(): la hora no se lee en medio del render y el texto se pone al día solo.
 */
export function Age({ since, now, className }: { since: string; now: number; className?: string }) {
  const stale = daysAgo(since, new Date(now)) > 30
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1', stale && TONE_TEXT.orange, stale && 'font-medium', className)}>
      {stale && <Clock size={13} weight="bold" />}
      {timeAgo(since, now)}
    </span>
  )
}
