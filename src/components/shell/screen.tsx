'use client'

// El andamiaje de una pantalla, como en iOS:
// - Celular: título grande que, al scrollear, se achica y pasa al centro de la
//   barra de arriba; el contenido se desvanece bajo la barra (borde difuso, sin
//   una raya dura) y los botones flotan en vidrio.
// - Compu: el título queda fijo arriba a la izquierda con las acciones al lado.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function Screen({
  title, subtitle, leading, trailing, toolbar, children, className, tone, narrow, flush, bare,
}: {
  title: string
  /** Una línea chica arriba del título grande (la fecha, la organización). */
  subtitle?: ReactNode
  leading?: ReactNode
  trailing?: ReactNode
  /** Debajo del título: buscador, chips. Scrollea con el contenido. */
  toolbar?: ReactNode
  children: ReactNode
  className?: string
  /** 'wa' usa el fondo de WhatsApp. */
  tone?: 'wa'
  /** Contenido angosto y centrado (formularios, ajustes). */
  narrow?: boolean
  /** Sin relleno lateral: listas a sangre. */
  flush?: boolean
  /** Sin espacio para la barra inferior (pantallas con su propia barra). */
  bare?: boolean
}) {
  const sentinel = useRef<HTMLDivElement>(null)
  const [collapsed, setCollapsed] = useState(false)

  useEffect(() => {
    const el = sentinel.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => setCollapsed(!e.isIntersecting), { rootMargin: '-56px 0px 0px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  return (
    <div
      className={cn('relative min-h-dvh', tone === 'wa' ? 'bg-wa-bg' : 'bg-canvas')}
      style={tone === 'wa' ? ({ '--edge-color': 'var(--wa-bg)', '--avatar-ring': 'var(--wa-bg)' } as React.CSSProperties) : undefined}
    >
      {/* Barra de arriba */}
      <header className="pointer-events-none fixed inset-x-0 top-0 z-30 lg:left-[var(--sidebar-w)]">
        <div
          aria-hidden
          className={cn(
            'scroll-edge-top absolute inset-x-0 top-0 h-[calc(env(safe-area-inset-top,0px)+84px)] transition-opacity duration-300 lg:h-[92px]',
            collapsed ? 'opacity-100' : 'opacity-0',
          )}
        />
        <div
          aria-hidden
          className={cn(
            'scroll-edge-blur absolute inset-x-0 top-0 h-[calc(env(safe-area-inset-top,0px)+72px)] transition-opacity duration-300 lg:h-[80px]',
            collapsed ? 'opacity-100' : 'opacity-0',
          )}
        />
        <div
          className={cn(
            'relative flex h-[52px] items-center gap-2 px-4 pt-0 lg:h-[64px] lg:px-8',
            'mt-[env(safe-area-inset-top,0px)]',
            narrow && 'lg:mx-auto lg:max-w-[780px]',
          )}
        >
          <div className="pointer-events-auto flex shrink-0 items-center gap-2">{leading}</div>
          {/* Compu: el título vive en la barra. */}
          <h1 className="t-title2 pointer-events-auto hidden min-w-0 flex-1 truncate lg:block">{title}</h1>
          {/* Celular: el título chico aparece cuando el grande se fue. */}
          <p
            aria-hidden
            className={cn(
              't-headline absolute inset-x-24 truncate text-center transition-[opacity,transform] duration-300 ease-[var(--ease-out)] lg:hidden',
              collapsed ? 'translate-y-0 opacity-100' : 'translate-y-1.5 opacity-0',
            )}
          >
            {title}
          </p>
          <span className="flex-1 lg:hidden" />
          <div className="pointer-events-auto flex shrink-0 items-center gap-2">{trailing}</div>
        </div>
      </header>

      <div
        className={cn(
          'pt-[calc(env(safe-area-inset-top,0px)+52px)] lg:pt-[64px]',
          !bare && 'pb-[var(--tabbar-space)] lg:pb-10',
          narrow && 'lg:mx-auto lg:max-w-[780px]',
        )}
      >
        <div className="px-4 pt-1 pb-2 lg:hidden">
          {subtitle && <p className="text-[13px] leading-[18px] font-medium text-ink-2">{subtitle}</p>}
          <h1 className="t-large">{title}</h1>
        </div>
        <div ref={sentinel} aria-hidden className="h-px" />
        {subtitle && <p className="hidden px-8 pb-2 text-[13px] leading-[18px] text-ink-2 lg:-mt-3 lg:block">{subtitle}</p>}
        {toolbar && <div className={cn('pb-3', !flush && 'px-4 lg:px-8', flush && 'px-4 lg:px-8')}>{toolbar}</div>}
        <div className={cn(!flush && 'px-4 lg:px-8', className)}>{children}</div>
      </div>
    </div>
  )
}
