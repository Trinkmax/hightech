'use client'

// Piezas chicas que comparten Stock y Finanzas. Son genéricas: si otra sección
// las necesita, conviene subirlas al kit (components/ui) o a lib/utils.

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Check } from '@phosphor-icons/react'
import { cn } from '@/lib/utils'

// ── Portapapeles ─────────────────────────────────────────────────────────────
/** Copia un texto. Con plan B para cuando no hay API (http en la red local, navegadores viejos). */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // sigue con el plan B
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none'
    // Dentro de una hoja el foco está atrapado: el campo auxiliar tiene que vivir ahí adentro.
    const host = document.activeElement?.closest('[role="dialog"]') ?? document.body
    host.appendChild(ta)
    ta.focus()
    ta.setSelectionRange(0, text.length)
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch {
    return false
  }
}

// ── Estado de hojas ──────────────────────────────────────────────────────────
/**
 * El estado de una hoja. Cada apertura estrena `key` (un formulario con esa key
 * arranca limpio) y `data` se queda al cerrar: el contenido no desaparece
 * mientras la hoja se va.
 */
export function useSheet<T = true>() {
  const [state, setState] = useState<{ open: boolean; key: number; data: T | null }>({ open: false, key: 0, data: null })
  const show = useCallback((data?: T) => setState((s) => ({ open: true, key: s.key + 1, data: data ?? null })), [])
  const close = useCallback(() => setState((s) => (s.open ? { ...s, open: false } : s)), [])
  const onOpenChange = useCallback((open: boolean) => {
    if (!open) close()
  }, [close])
  return { ...state, show, close, onOpenChange }
}

/** El último valor que no fue nulo: la hoja sigue mostrando la fila aunque ya no esté en la lista. */
export function useLatest<T>(value: T | null | undefined): T | null {
  const [last, setLast] = useState<T | null>(value ?? null)
  if (value != null && value !== last) setLast(value)
  return value ?? last
}

/** Un «Guardado» que se muestra un momento al lado del campo que se guardó solo. */
export function useFlash(ms = 1800): [boolean, () => void] {
  const [on, setOn] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const fire = useCallback(() => {
    setOn(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setOn(false), ms)
  }, [ms])
  return [on, fire]
}

export function Saved({ show }: { show: boolean }) {
  if (!show) return null
  return (
    <span role="status" className="inline-flex animate-fade items-center gap-1 text-[12px] leading-4 font-normal text-ink-2">
      <Check size={12} weight="bold" className="text-sys-green" />
      Guardado
    </span>
  )
}

// ── Listas largas ────────────────────────────────────────────────────────────
/**
 * Dibuja una lista larga de a tandas: cuando el final se acerca a la pantalla,
 * suma más filas. Cambiar de pestaña no espera a montar cientos de filas.
 */
export function useReveal(total: number, step = 60) {
  const [count, setCount] = useState(step)
  const ref = useRef<HTMLDivElement>(null)
  const more = count < total
  useEffect(() => {
    const el = ref.current
    if (!el || !more) return
    // `count` en las dependencias: tras sumar una tanda se vuelve a mirar (el final puede seguir a la vista).
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) setCount((c) => c + step)
      },
      { rootMargin: '600px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [more, step, count])
  return { count: Math.min(count, total), sentinel: more ? <div ref={ref} aria-hidden className="h-px" /> : null }
}

// ── Piezas de formulario y de hoja ───────────────────────────────────────────
/**
 * Como `Field`, pero para un grupo de controles (chips, segmentado, contador).
 * No es un <label>: un label le pasaría cada toque en el borde al primer botón.
 */
export function Labeled({
  label, right, hint, error, children, className,
}: {
  label: ReactNode
  /** A la derecha del título (un contador, un «Guardado»). */
  right?: ReactNode
  hint?: ReactNode
  error?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <div role="group" aria-label={typeof label === 'string' ? label : undefined} className={cn('min-w-0', className)}>
      <div className="mb-1.5 flex items-baseline gap-1.5 px-1 text-[13px] leading-[18px] font-medium text-ink-2 lg:text-[12px]">
        <span>{label}</span>
        {right && <span className="ml-auto">{right}</span>}
      </div>
      {children}
      {error ? (
        <p className="mt-1.5 px-1 text-[13px] leading-[18px] text-sys-red lg:text-[12px]">{error}</p>
      ) : (
        hint && <p className="mt-1.5 px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">{hint}</p>
      )}
    </div>
  )
}

/** Filas agrupadas dentro de una hoja (la hoja ya es una superficie: el grupo va con relleno). */
export function Group({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('rows overflow-hidden rounded-[18px] bg-fill-4 lg:rounded-[14px]', className)}>{children}</div>
}

/** Colores del sistema para texto: mezclados con la tinta para que se lean sobre claro y sobre oscuro (como `Pill`). */
export const TONE_TEXT = {
  green: 'text-[color-mix(in_srgb,var(--green)_82%,var(--ink))]',
  red: 'text-[color-mix(in_srgb,var(--red)_86%,var(--ink))]',
  orange: 'text-[color-mix(in_srgb,var(--orange)_82%,var(--ink))]',
  yellow: 'text-[color-mix(in_srgb,var(--yellow)_72%,var(--ink))]',
} as const

const LINK_SIZES = {
  md: 'h-11 gap-2 px-5 text-[16px] leading-none lg:h-9 lg:px-4 lg:text-[14px]',
  lg: 'h-[52px] gap-2 px-6 text-[17px] leading-none lg:h-11 lg:px-5 lg:text-[15px]',
}
const LINK_VARIANTS = {
  filled: 'bg-tint text-on-tint hoverable:hover:brightness-110',
  gray: 'bg-fill-3 text-ink hoverable:hover:bg-fill-2',
  wa: 'bg-wa-accent text-wa-on-accent hoverable:hover:brightness-110',
}

/**
 * Un link con la cara del `Button` del kit (que siempre es un <button>).
 * Mismas medidas y variantes, para navegar o abrir WhatsApp con un <a> de verdad.
 */
export function ButtonLink({
  href, external, variant = 'filled', size = 'md', block, icon, children, onClick, className,
}: {
  href: string
  /** Abre en otra pestaña (wa.me): un <a> común en vez del Link de Next. */
  external?: boolean
  variant?: keyof typeof LINK_VARIANTS
  size?: keyof typeof LINK_SIZES
  block?: boolean
  icon?: ReactNode
  children: ReactNode
  onClick?: () => void
  className?: string
}) {
  const cls = cn(
    'pressable relative inline-flex shrink-0 items-center justify-center rounded-full font-semibold whitespace-nowrap select-none',
    LINK_SIZES[size],
    LINK_VARIANTS[variant],
    block && 'w-full',
    className,
  )
  if (external) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" onClick={onClick} className={cls}>
        {icon}
        {children}
      </a>
    )
  }
  return (
    <Link href={href} onClick={onClick} className={cls}>
      {icon}
      {children}
    </Link>
  )
}
