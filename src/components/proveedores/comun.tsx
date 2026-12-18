'use client'

// Piezas chicas que comparten las vistas de Proveedores.

import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { CaretDown, CaretUp } from '@phosphor-icons/react'
import type { Condition, PurchaseOrder } from '@/lib/db/types'
import type { ModelGroup } from '@/lib/data/suppliers'
import { cn, num } from '@/lib/utils'

/** El punto de color que identifica a un proveedor en toda la sección. */
export function Punto({ color, className }: { color: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('inline-block size-2 shrink-0 rounded-full', className)}
      style={{ background: `var(--${color})` }}
    />
  )
}

export const CONDICION: Record<Condition, { label: string; color: string }> = {
  new: { label: 'Sellado', color: 'gray' },
  used: { label: 'Usado', color: 'orange' },
  cpo: { label: 'CPO', color: 'purple' },
  openbox: { label: 'Caja abierta', color: 'teal' },
}

export const ESTADO_PEDIDO: Record<PurchaseOrder['status'], { label: string; color: string }> = {
  draft: { label: 'Borrador', color: 'gray' },
  sent: { label: 'Enviado', color: 'blue' },
  confirmed: { label: 'Confirmado', color: 'orange' },
  received: { label: 'Recibido', color: 'green' },
  cancelled: { label: 'Cancelado', color: 'red' },
}

export function capitalizar(text: string): string {
  return text ? text.charAt(0).toLocaleUpperCase('es-AR') + text.slice(1) : text
}

/** En qué colores viene hoy un modelo, juntando lo que ofrecen todos los proveedores. */
export function coloresDe(g: ModelGroup): string[] {
  const out = new Set<string>()
  for (const r of g.rows) for (const c of r.cells) for (const color of c.offer.colors ?? []) out.add(color)
  return [...out]
}

/** Un color del sistema que se lee bien como texto sobre claro y sobre oscuro. */
export function tinta(color: string): CSSProperties {
  return { color: `color-mix(in srgb, var(--${color}) 82%, var(--ink))` }
}

/** ▲ +10 en rojo si el proveedor lo subió contra su lista anterior; ▼ −10 en verde si lo bajó. */
export function Movimiento({ value, className }: { value: number | null; className?: string }) {
  if (!value) return null
  const up = value > 0
  const amount = num(Math.abs(value))
  const text = `${up ? 'Subió' : 'Bajó'} USD ${amount} contra su lista anterior`
  return (
    <span
      title={text}
      aria-label={text}
      className={cn('nums inline-flex shrink-0 items-center gap-px text-[11px] leading-none font-semibold', className)}
      // El color del sistema mezclado con la tinta: se lee en claro, en oscuro y sobre la celda verde.
      style={tinta(up ? 'red' : 'green')}
    >
      {up ? <CaretUp size={9} weight="fill" /> : <CaretDown size={9} weight="fill" />}
      {up ? '+' : '−'}
      {amount}
    </span>
  )
}

/** Filas agrupadas dentro de una hoja (la hoja ya es una superficie: acá va un relleno). */
export function Grupo({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('rows overflow-hidden rounded-[18px] bg-fill-4 lg:rounded-[14px]', className)}>{children}</div>
}

/** Un bloque con título dentro de una hoja. */
export function Bloque({
  title, action, children, className,
}: {
  title: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cn('mt-6', className)}>
      <div className="mb-2 flex min-h-8 items-center justify-between gap-3 px-1">
        <h3 className="min-w-0 truncate text-[15px] leading-5 font-semibold lg:text-[13.5px]">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  )
}

/**
 * El título de un grupo de controles que no es un campo de texto (colores, un
 * segmentado). Se ve igual que la etiqueta de `Field`, pero sin envolver los
 * botones en un <label>: tocar el título no aprieta nada.
 */
export function Etiqueta({ children, optional }: { children: ReactNode; optional?: boolean }) {
  return (
    <span className="mb-1.5 flex items-baseline gap-1.5 px-1 text-[13px] leading-[18px] font-medium text-ink-2 lg:text-[12px]">
      {children}
      {optional && <span className="font-normal text-ink-3">opcional</span>}
    </span>
  )
}

/** Una nota destacada: aviso (naranja), error (rojo) o dato (azul, verde). */
export function Aviso({
  tone = 'orange', children, className,
}: {
  tone?: 'orange' | 'red' | 'blue' | 'green'
  children: ReactNode
  className?: string
}) {
  return (
    <div
      role={tone === 'red' ? 'alert' : undefined}
      className={cn('rounded-[14px] px-3.5 py-2.5 text-[14px] leading-[19px] lg:rounded-[10px] lg:text-[13px] lg:leading-[18px]', className)}
      style={{ background: `color-mix(in srgb, var(--${tone}) 13%, transparent)`, ...tinta(tone) }}
    >
      {children}
    </div>
  )
}

/**
 * El estado de una hoja que muestra «algo» (un proveedor, un pedido). Lo que se
 * muestra queda guardado al cerrar: así el contenido no desaparece mientras la
 * hoja todavía se está yendo.
 */
export function useHoja<T>() {
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState<T | null>(null)
  const show = useCallback((next: T) => {
    setTarget(next)
    setOpen(true)
  }, [])
  const close = useCallback(() => setOpen(false), [])
  return { open, target, show, close, onOpenChange: setOpen }
}

/** Lo que se tipea, pero recién cuando el usuario frena un instante. */
export function useDemorado<T>(value: T, ms = 250): T {
  const [late, setLate] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setLate(value), ms)
    return () => clearTimeout(timer)
  }, [value, ms])
  return late
}

/** Copia al portapapeles (con el camino viejo de respaldo). */
export async function copiar(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Sin permiso o fuera de un contexto seguro: se prueba con una selección.
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.cssText = 'position:fixed;left:-100px;top:0;opacity:0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    area.remove()
    return ok
  } catch {
    return false
  }
}

/** Abre un link afuera de la app (WhatsApp, una planilla). */
export function abrirAfuera(url: string) {
  window.open(url, '_blank', 'noopener,noreferrer')
}
