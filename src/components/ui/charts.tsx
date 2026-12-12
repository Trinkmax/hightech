'use client'

// Gráficos chicos, de una sola serie (no hay leyenda: el título dice qué es).
// Reglas: marcas finas, extremos redondeados de 4 px apoyados en la base, 2 px
// de aire entre barras, línea de 2 px, el último punto marcado con un aro del
// color de la superficie, ejes casi invisibles y siempre una capa de hover con
// el valor exacto. Los textos van con los colores de texto, nunca con el de la
// serie.

import { useId, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

export interface ChartPoint {
  label: string
  value: number
  /** Segunda línea del globito (por ejemplo, «3 ventas»). */
  note?: string
}

function Tip({ x, label, value, note, align }: { x: number; label: string; value: string; note?: string; align: 'left' | 'center' | 'right' }) {
  return (
    <div
      role="status"
      className={cn(
        'pointer-events-none absolute -top-1 z-10 -translate-y-full rounded-[12px] bg-ink px-2.5 py-1.5 whitespace-nowrap text-canvas shadow-[0_8px_24px_-8px_rgba(0,0,0,0.5)]',
        align === 'center' && '-translate-x-1/2',
        align === 'right' && '-translate-x-full',
      )}
      style={{ left: `${x}%` }}
    >
      <p className="nums text-[13px] leading-4 font-semibold">{value}</p>
      <p className="text-[11px] leading-[14px] opacity-70">{label}{note ? ` · ${note}` : ''}</p>
    </div>
  )
}

/** Barras verticales: una magnitud por día. La última (hoy) va llena; las demás, más suaves. */
export function Bars({
  data, format, className, height = 132,
}: {
  data: ChartPoint[]
  format: (n: number) => string
  className?: string
  height?: number
}) {
  const [active, setActive] = useState<number | null>(null)
  const max = Math.max(1, ...data.map((d) => d.value))
  const n = data.length
  return (
    <div className={cn('relative select-none', className)} onPointerLeave={() => setActive(null)}>
      {active !== null && data[active] && (
        <Tip
          x={((active + 0.5) / n) * 100}
          label={data[active].label}
          value={format(data[active].value)}
          note={data[active].note}
          align={active < 2 ? 'left' : active > n - 3 ? 'right' : 'center'}
        />
      )}
      <div className="flex items-end gap-[3px]" style={{ height }} role="img" aria-label={`Gráfico de barras de ${n} valores`}>
        {data.map((d, i) => {
          const h = d.value > 0 ? Math.max(4, (d.value / max) * 100) : 0
          const last = i === n - 1
          return (
            <button
              key={i}
              type="button"
              aria-label={`${d.label}: ${format(d.value)}`}
              onPointerEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              onClick={() => setActive(i)}
              className="group relative flex h-full min-w-0 flex-1 items-end outline-none"
            >
              <span
                className={cn(
                  'w-full rounded-t-[4px] transition-[height,opacity,background-color] duration-500 ease-[var(--ease-out)]',
                  d.value === 0 ? 'bg-fill-3' : last || active === i ? 'bg-tint' : 'bg-[color-mix(in_srgb,var(--tint)_42%,transparent)]',
                  active !== null && active !== i && 'opacity-60',
                )}
                style={{ height: d.value === 0 ? 3 : `${h}%` }}
              />
            </button>
          )
        })}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] leading-[14px] text-ink-3">
        <span>{data[0]?.label}</span>
        {n > 4 && <span>{data[Math.floor(n / 2)]?.label}</span>}
        <span className="font-medium text-ink-2">{data[n - 1]?.label}</span>
      </div>
    </div>
  )
}

/** Línea de tendencia: cómo cambió un valor en el tiempo. */
export function Sparkline({
  data, format, className, height = 64,
}: {
  data: ChartPoint[]
  format: (n: number) => string
  className?: string
  height?: number
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '')
  const ref = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState<number | null>(null)
  const n = data.length
  if (n < 2) {
    return (
      <div className={cn('flex items-center text-[12px] leading-4 text-ink-3', className)} style={{ height }}>
        El historial se arma solo, día a día.
      </div>
    )
  }
  const values = data.map((d) => d.value)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const W = 300
  const H = 100
  const pad = 10
  const xy = (i: number) => [(i / (n - 1)) * W, pad + (1 - (values[i] - min) / span) * (H - pad * 2)] as const
  const line = values.map((_, i) => `${i === 0 ? 'M' : 'L'}${xy(i)[0].toFixed(1)} ${xy(i)[1].toFixed(1)}`).join(' ')
  const i = active ?? n - 1
  const [px, py] = xy(i)

  const pick = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    setActive(Math.min(n - 1, Math.max(0, Math.round(((clientX - r.left) / r.width) * (n - 1)))))
  }

  return (
    <div
      ref={ref}
      className={cn('relative touch-pan-y select-none', className)}
      style={{ height }}
      onPointerMove={(e) => pick(e.clientX)}
      onPointerDown={(e) => pick(e.clientX)}
      onPointerLeave={() => setActive(null)}
    >
      {active !== null && (
        <Tip x={(px / W) * 100} label={data[i].label} value={format(data[i].value)} note={data[i].note} align={i < 2 ? 'left' : i > n - 3 ? 'right' : 'center'} />
      )}
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="size-full overflow-visible" role="img" aria-label={`Evolución: de ${format(values[0])} a ${format(values[n - 1])}`}>
        <defs>
          <linearGradient id={`g${id}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--tint)" stopOpacity="0.22" />
            <stop offset="1" stopColor="var(--tint)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={`${line} L${W} ${H} L0 ${H} Z`} fill={`url(#g${id})`} />
        <path d={line} fill="none" stroke="var(--tint)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        {active !== null && <line x1={px} x2={px} y1="0" y2={H} stroke="var(--ink-3)" strokeWidth="1" vectorEffect="non-scaling-stroke" />}
      </svg>
      {/* El punto va en HTML: en el SVG estirado saldría ovalado. */}
      <span
        aria-hidden
        className="absolute size-[10px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-tint ring-2 ring-[var(--chart-surface,var(--surface))]"
        style={{ left: `${(px / W) * 100}%`, top: `${(py / H) * 100}%` }}
      />
    </div>
  )
}

/** Una barra partida en dos o tres partes (qué parte del total es cada cosa). Con su leyenda al lado. */
export function SplitBar({ parts, className }: { parts: { label: string; value: number; color: string }[]; className?: string }) {
  const total = parts.reduce((a, p) => a + p.value, 0)
  return (
    <div className={className}>
      <div className="flex h-2.5 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={parts.map((p) => `${p.label}: ${p.value}`).join(', ')}>
        {total === 0 ? (
          <span className="h-full flex-1 rounded-full bg-fill-3" />
        ) : (
          parts.filter((p) => p.value > 0).map((p) => (
            <span key={p.label} className="h-full rounded-[3px] transition-[flex-grow] duration-500 ease-[var(--ease-out)]" style={{ flexGrow: p.value, background: `var(--${p.color})` }} />
          ))
        )}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] leading-4 text-ink-2">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center gap-1.5">
            <span className="size-2 rounded-full" style={{ background: `var(--${p.color})` }} />
            {p.label} <span className="nums font-medium text-ink">{p.value}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
