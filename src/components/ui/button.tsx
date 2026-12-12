'use client'

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** El indicador de actividad de iOS: ocho rayitas que giran de a saltos. */
export function Spinner({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden
      className={cn('animate-[spin_0.8s_steps(8)_infinite]', className)}
    >
      {Array.from({ length: 8 }, (_, i) => (
        <rect
          key={i}
          x="11"
          y="2.5"
          width="2"
          height="6"
          rx="1"
          fill="currentColor"
          opacity={0.18 + (i / 7) * 0.82}
          transform={`rotate(${i * 45} 12 12)`}
        />
      ))}
    </svg>
  )
}

type Variant = 'filled' | 'tinted' | 'gray' | 'plain' | 'glass' | 'danger' | 'wa' | 'ink'
type Size = 'sm' | 'md' | 'lg'

const SIZES: Record<Size, string> = {
  sm: 'h-8 gap-1.5 px-3.5 text-[14px] leading-none lg:h-7 lg:px-3 lg:text-[13px]',
  md: 'h-11 gap-2 px-5 text-[16px] leading-none lg:h-9 lg:px-4 lg:text-[14px]',
  lg: 'h-[52px] gap-2 px-6 text-[17px] leading-none lg:h-11 lg:px-5 lg:text-[15px]',
}

const VARIANTS: Record<Variant, string> = {
  filled: 'bg-tint text-on-tint hoverable:hover:brightness-110',
  tinted: 'bg-[color-mix(in_srgb,var(--tint)_15%,transparent)] text-tint hoverable:hover:bg-[color-mix(in_srgb,var(--tint)_22%,transparent)]',
  gray: 'bg-fill-3 text-ink hoverable:hover:bg-fill-2',
  plain: 'text-tint hoverable:hover:bg-fill-4',
  glass: 'glass text-ink',
  danger: 'bg-[color-mix(in_srgb,var(--red)_14%,transparent)] text-sys-red hoverable:hover:bg-[color-mix(in_srgb,var(--red)_20%,transparent)]',
  wa: 'bg-wa-accent text-wa-on-accent hoverable:hover:brightness-110',
  ink: 'bg-ink text-canvas hoverable:hover:opacity-90',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  loading?: boolean
  icon?: ReactNode
  iconRight?: ReactNode
  block?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'filled', size = 'md', loading, icon, iconRight, block, className, children, disabled, type, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'pressable relative inline-flex shrink-0 items-center justify-center rounded-full font-semibold whitespace-nowrap select-none',
        'disabled:pointer-events-none disabled:opacity-40',
        SIZES[size],
        VARIANTS[variant],
        block && 'w-full',
        className,
      )}
      {...rest}
    >
      {/* El texto se queda (invisible) mientras carga: el botón no cambia de ancho. */}
      <span className={cn('inline-flex items-center justify-center gap-[inherit]', loading && 'opacity-0')}>
        {icon}
        {children}
        {iconRight}
      </span>
      {loading && (
        <span className="absolute inset-0 grid place-items-center">
          <Spinner size={size === 'sm' ? 15 : 19} />
        </span>
      )}
    </button>
  )
})

/** Botón redondo de vidrio: los de la barra de arriba. */
export const GlassButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { tinted?: boolean; label: string }
>(function GlassButton({ className, tinted, label, children, type, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      aria-label={label}
      title={label}
      className={cn('glass-btn glass shrink-0', tinted && 'glass-tinted', className)}
      {...rest}
    >
      {children}
    </button>
  )
})

/** Botón de ícono sin fondo (dentro de filas y barras). */
export const IconButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & { label: string; tone?: 'tint' | 'ink' | 'muted' | 'red' }
>(function IconButton({ className, label, tone = 'tint', children, type, ...rest }, ref) {
  return (
    <button
      ref={ref}
      type={type ?? 'button'}
      aria-label={label}
      title={label}
      className={cn(
        'pressable inline-grid size-9 shrink-0 place-items-center rounded-full outline-offset-0 hoverable:hover:bg-fill-4 disabled:opacity-35',
        tone === 'tint' && 'text-tint',
        tone === 'ink' && 'text-ink',
        tone === 'muted' && 'text-ink-2',
        tone === 'red' && 'text-sys-red',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  )
})
