'use client'

// La lista agrupada de iOS (Ajustes): secciones con título, filas con ícono de
// color, valor a la derecha y flechita. Los separadores arrancan desde el texto.

import Link from 'next/link'
import type { CSSProperties, ReactNode } from 'react'
import { CaretRight } from '@phosphor-icons/react'
import { cn } from '@/lib/utils'

export function Section({
  title, footer, action, children, className, plain,
}: {
  title?: ReactNode
  footer?: ReactNode
  /** Un botón chico a la derecha del título («Ver todo»). */
  action?: ReactNode
  children: ReactNode
  className?: string
  /** Sin la tarjeta: sólo el título y el contenido. */
  plain?: boolean
}) {
  return (
    <section className={cn('min-w-0', className)}>
      {(title || action) && (
        <div className="mb-2 flex items-end justify-between gap-3 px-4 lg:px-1">
          {title ? <h2 className="t-title3 lg:text-[15px] lg:leading-5">{title}</h2> : <span />}
          {action}
        </div>
      )}
      {plain ? children : <div className="card rows overflow-hidden">{children}</div>}
      {footer && <p className="mt-2 px-4 text-[13px] leading-[18px] text-ink-2 lg:px-1 lg:text-[12px]">{footer}</p>}
    </section>
  )
}

/** El cuadradito de color con un ícono blanco (los de Ajustes de iOS). */
export function IconTile({
  color = 'blue', children, size = 30, className,
}: {
  color?: string
  children: ReactNode
  size?: number
  className?: string
}) {
  return (
    <span
      className={cn('grid shrink-0 place-items-center text-white', className)}
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.27,
        background: `linear-gradient(180deg, color-mix(in srgb, var(--${color}) 82%, white), var(--${color}))`,
      }}
    >
      {children}
    </span>
  )
}

export interface RowProps {
  icon?: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  /** Texto gris a la derecha. */
  value?: ReactNode
  /** Cualquier cosa a la derecha (un interruptor, un botón). */
  right?: ReactNode
  chevron?: boolean
  onClick?: () => void
  href?: string
  destructive?: boolean
  disabled?: boolean
  className?: string
  /** Desde dónde arranca el separador (px). */
  inset?: number
}

export function Row({
  icon, title, subtitle, value, right, chevron, onClick, href, destructive, disabled, className, inset,
}: RowProps) {
  const interactive = !!(onClick || href) && !disabled
  const body = (
    <>
      {icon && <span className="flex shrink-0 items-center">{icon}</span>}
      <span className="min-w-0 flex-1 py-[11px] lg:py-2">
        <span className={cn('block truncate text-[17px] leading-[22px] lg:text-[14px] lg:leading-5', destructive && 'text-sys-red')}>
          {title}
        </span>
        {subtitle && (
          <span className="mt-px block truncate text-[14px] leading-[19px] text-ink-2 lg:text-[12.5px] lg:leading-[17px]">
            {subtitle}
          </span>
        )}
      </span>
      {value !== undefined && (
        <span className="nums max-w-[55%] shrink-0 truncate text-[17px] leading-[22px] text-ink-2 lg:text-[14px] lg:leading-5">
          {value}
        </span>
      )}
      {right}
      {(chevron ?? (interactive && !right)) && <CaretRight size={14} weight="bold" className="shrink-0 text-ink-3" />}
    </>
  )
  const cls = cn(
    'flex min-h-[48px] w-full items-center gap-3 px-4 text-left outline-offset-[-2px] lg:min-h-[40px]',
    interactive && 'transition-colors duration-150 active:bg-fill-4 hoverable:hover:bg-fill-4',
    disabled && 'opacity-45',
    className,
  )
  const style = { '--row-inset': `${inset ?? (icon ? 58 : 16)}px` } as CSSProperties
  if (href && !disabled) {
    return (
      <Link href={href} className={cls} style={style}>
        {body}
      </Link>
    )
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} disabled={disabled} className={cls} style={style}>
        {body}
      </button>
    )
  }
  return (
    <div className={cls} style={style}>
      {body}
    </div>
  )
}

/** Dato en dos líneas: etiqueta chica arriba, valor abajo. */
export function Stat({
  label, value, sub, className, tone,
}: {
  label: ReactNode
  value: ReactNode
  sub?: ReactNode
  className?: string
  tone?: 'green' | 'red' | 'orange'
}) {
  return (
    <div className={cn('min-w-0', className)}>
      <p className="truncate text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">{label}</p>
      <p
        className={cn(
          'nums mt-0.5 truncate font-rounded text-[22px] leading-7 font-semibold tracking-[-0.02em] lg:text-[20px]',
          tone === 'green' && 'text-sys-green',
          tone === 'red' && 'text-sys-red',
          tone === 'orange' && 'text-sys-orange',
        )}
      >
        {value}
      </p>
      {sub && <p className="mt-0.5 truncate text-[12px] leading-4 text-ink-2">{sub}</p>}
    </div>
  )
}

export function Empty({
  icon, title, text, action, className,
}: {
  icon?: ReactNode
  title: string
  text?: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center px-8 py-14 text-center animate-rise', className)}>
      {icon && <div className="mb-4 grid size-16 place-items-center rounded-[20px] bg-fill-4 text-ink-2">{icon}</div>}
      <p className="t-title3">{title}</p>
      {text && <p className="mt-1.5 max-w-[34ch] text-[15px] leading-5 text-ink-2 lg:text-[13.5px]">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function SkeletonRows({ rows = 6, avatar = true }: { rows?: number; avatar?: boolean }) {
  return (
    <div aria-hidden className="space-y-0">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 px-4 py-3">
          {avatar && <span className="skeleton size-12 shrink-0 !rounded-full" />}
          <div className="min-w-0 flex-1 space-y-2">
            <span className="skeleton block h-3.5" style={{ width: `${46 + ((i * 17) % 30)}%` }} />
            <span className="skeleton block h-3" style={{ width: `${62 + ((i * 11) % 25)}%` }} />
          </div>
          <span className="skeleton h-3 w-10 shrink-0" />
        </div>
      ))}
    </div>
  )
}
