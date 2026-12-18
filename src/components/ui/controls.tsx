'use client'

// Controles chicos de iOS: segmentado, chips de filtro, interruptor, contador.

import { useId, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { Minus, Plus } from '@phosphor-icons/react'
import { haptic } from '@/lib/haptics'
import { cn } from '@/lib/utils'

// ── Segmentado ───────────────────────────────────────────────────────────────
export function Segmented<T extends string>({
  value, onChange, options, className, size = 'md',
}: {
  value: T
  onChange: (v: T) => void
  /** `title`: el nombre de la opción cuando la etiqueta es sólo un ícono. */
  options: { value: T; label: ReactNode; badge?: number; title?: string }[]
  className?: string
  size?: 'sm' | 'md'
}) {
  const id = useId()
  return (
    <div
      role="tablist"
      className={cn(
        'relative grid auto-cols-fr grid-flow-col rounded-full bg-fill-3 p-[3px] select-none',
        size === 'md' ? 'h-10 lg:h-8' : 'h-8 lg:h-7',
        className,
      )}
    >
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            aria-label={o.title}
            title={o.title}
            onClick={() => {
              if (!on) {
                haptic('soft')
                onChange(o.value)
              }
            }}
            className={cn(
              'relative z-0 flex min-w-0 items-center justify-center gap-1.5 rounded-full px-3 text-[14px] leading-none transition-colors duration-200 lg:text-[13px]',
              on ? 'font-semibold text-ink' : 'font-medium text-ink-2 hoverable:hover:text-ink',
            )}
          >
            {on && (
              <motion.span
                layoutId={`seg-${id}`}
                transition={{ type: 'spring', duration: 0.38, bounce: 0.18 }}
                className="absolute inset-0 -z-10 rounded-full bg-surface shadow-[0_2px_8px_-2px_rgba(0,0,0,0.18),0_0_0_0.5px_rgba(0,0,0,0.04)] dark:bg-[#636366]"
              />
            )}
            {/* Con renglón propio: cortar con «…» no puede comerse la cola de la «g» ni de la «p». */}
            <span className="truncate leading-[1.45]">{o.label}</span>
            {!!o.badge && (
              <span className="nums rounded-full bg-tint px-1.5 py-px text-[11px] leading-[14px] font-semibold text-on-tint">
                {o.badge > 99 ? '99+' : o.badge}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

// ── Chips de filtro (los de WhatsApp: Todos · No leídos · …) ─────────────────
export function Chips<T extends string>({
  value, onChange, options, tone = 'tint', className,
}: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string; count?: number | string; icon?: ReactNode }[]
  tone?: 'tint' | 'wa'
  className?: string
}) {
  return (
    <div
      className={cn(
        'no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 [mask-image:linear-gradient(90deg,transparent,#000_16px,#000_calc(100%-16px),transparent)]',
        className,
      )}
    >
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => {
              if (!on) haptic('soft')
              onChange(o.value)
            }}
            className={cn(
              'pressable flex h-[34px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[15px] leading-none font-medium whitespace-nowrap lg:h-8 lg:px-3 lg:text-[13px]',
              'transition-[background-color,color,box-shadow] duration-200',
              tone === 'wa'
                ? on
                  ? 'bg-[var(--wa-chip-on-bg)] text-[var(--wa-chip-on-text)]'
                  : 'text-wa-text-2 shadow-[inset_0_0_0_1px_var(--wa-chip-border)]'
                : on
                  ? 'bg-ink text-canvas'
                  : 'bg-fill-3 text-ink-2 hoverable:hover:text-ink',
            )}
          >
            {o.icon}
            {o.label}
            {o.count !== undefined && o.count !== 0 && o.count !== '' && (
              <span className={cn('nums', on ? 'opacity-80' : 'opacity-70')}>{o.count}</span>
            )}
          </button>
        )
      })}
    </div>
  )
}

// ── Interruptor ──────────────────────────────────────────────────────────────
export function Switch({
  checked, onChange, disabled, label,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  disabled?: boolean
  label?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => {
        haptic('soft')
        onChange(!checked)
      }}
      className={cn(
        'relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors duration-300 ease-[var(--ease-out)] disabled:opacity-40 lg:h-[24px] lg:w-[40px]',
        checked ? 'bg-sys-green' : 'bg-fill',
      )}
    >
      <span
        className={cn(
          'absolute top-[2px] left-[2px] size-[27px] rounded-full bg-white shadow-[0_3px_8px_rgba(0,0,0,0.15),0_1px_1px_rgba(0,0,0,0.16)] transition-transform duration-300 ease-[var(--ease-ios)] lg:size-[20px]',
          checked && 'translate-x-[20px] lg:translate-x-[16px]',
        )}
      />
    </button>
  )
}

// ── Contador − n + ───────────────────────────────────────────────────────────
export function Stepper({
  value, onChange, min = 1, max = 99, className,
}: {
  value: number
  onChange: (v: number) => void
  min?: number
  max?: number
  className?: string
}) {
  const btn =
    'pressable grid h-full w-9 place-items-center text-ink disabled:opacity-30 hoverable:hover:bg-fill-4 lg:w-8'
  return (
    <div className={cn('flex h-9 items-center overflow-hidden rounded-full bg-fill-3 lg:h-8', className)}>
      <button type="button" aria-label="Menos" className={btn} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}>
        <Minus size={14} weight="bold" />
      </button>
      <span className="nums min-w-6 text-center text-[15px] font-semibold lg:text-[13px]">{value}</span>
      <button type="button" aria-label="Más" className={btn} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}>
        <Plus size={14} weight="bold" />
      </button>
    </div>
  )
}

// ── Etiqueta de color ────────────────────────────────────────────────────────
export function Pill({
  color = 'gray', children, className, solid, dot,
}: {
  color?: string
  children: ReactNode
  className?: string
  solid?: boolean
  dot?: boolean
}) {
  const c = `var(--${color})`
  return (
    <span
      className={cn(
        'inline-flex h-[22px] shrink-0 items-center gap-1 rounded-full px-2 text-[12px] leading-none font-semibold whitespace-nowrap lg:h-5 lg:text-[11px]',
        className,
      )}
      style={
        solid
          ? { background: c, color: '#fff' }
          : { background: `color-mix(in srgb, ${c} 16%, transparent)`, color: `color-mix(in srgb, ${c} 82%, var(--ink))` }
      }
    >
      {dot && <span className="size-1.5 rounded-full" style={{ background: c }} />}
      {children}
    </span>
  )
}
