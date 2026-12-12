'use client'

// =============================================================================
// La barra inferior de Liquid Glass, con el lente de iOS 26.
//
// Cómo está armada (de abajo hacia arriba):
//   1. La cápsula de vidrio (.tabbar.glass): deja ver el contenido que pasa por
//      debajo, suavizado.
//   2. La fila de base: todas las pestañas en reposo. Se «agujerea» con una
//      máscara justo donde está la pastilla.
//   3. La pastilla: en reposo marca la pestaña elegida. Adentro lleva una COPIA
//      de la fila, pintada como «elegida» (ícono relleno y color de acento) y
//      corrida para calzar exacto sobre la base. Al moverse, cada ícono cambia
//      de estado justo en el borde de la pastilla, sin cruces de color.
//   4. Al apretar, la pastilla se vuelve un lente: crece (y como la copia es su
//      hija, se AGRANDA con ella: es la lupa), se estira con la velocidad del
//      dedo, y un filtro SVG dobla la copia en el borde con un toque de
//      aberración cromática. El filtro va sobre contenido propio (no sobre el
//      fondo), que es lo único que Safari de iOS y Chrome dibujan igual.
// Todo lo que sigue al dedo se mueve con resortes y sin renders de React.
// =============================================================================

import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { motion, useMotionValue, useMotionValueEvent, useSpring, useTransform, useVelocity } from 'motion/react'
import type { Icon } from '@phosphor-icons/react'
import { haptic } from '@/lib/haptics'
import { cn } from '@/lib/utils'

export interface TabDef {
  key: string
  href: string
  label: string
  icon: Icon
  /** Color de acento de esa sección (Chats usa el verde de WhatsApp). */
  tint?: string
  badge?: number
  /** Color del globo (por defecto, rojo). */
  badgeTone?: 'red' | 'green' | 'tint'
}

const LENS_GROW = 0.2 // cuánto crece la pastilla al volverse lente
const BEZEL = 17 // px desde cada punta del lente donde dobla la imagen
const REFRACTION = 20 // «scale» del feDisplacementMap: desplaza hasta la mitad, en px

/**
 * El mapa de desplazamiento del lente. Rojo = corrimiento en X, verde = en Y,
 * 128 = sin mover. La imagen se dobla sólo cerca de las dos puntas de la
 * cápsula (ahí se «aprietan» los íconos vecinos, como en un vidrio convexo); el
 * centro queda limpio: el ícono y su nombre se agrandan sin deformarse.
 */
function buildLensMap(w: number, h: number): string | null {
  const cw = Math.max(2, Math.round(w))
  const ch = Math.max(2, Math.round(h))
  const canvas = document.createElement('canvas')
  canvas.width = cw
  canvas.height = ch
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const img = ctx.createImageData(cw, ch)
  const d = img.data
  const r = ch / 2
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const px = x + 0.5
      const py = y + 0.5
      // Qué tan cerca está de una punta (0 lejos → 1 en el borde), siguiendo su curva.
      const side = px < cw / 2 ? -1 : 1
      const capX = side < 0 ? r : cw - r
      const dx = px - capX
      const dy = py - r
      const beyond = side * dx > 0 ? Math.hypot(dx, dy) : Math.abs(dy) * 0.25
      const inside = r - beyond
      const edge = Math.min(px, cw - px)
      const t = Math.max(Math.min(1, Math.max(0, 1 - inside / BEZEL)) * (side * dx > 0 ? 1 : 0), Math.min(1, Math.max(0, 1 - edge / BEZEL)))
      const k = t * t * (3 - 2 * t) * t
      const ox = -side * k
      const oy = side * dx > 0 ? (-dy / r) * k * 0.3 : 0
      const i = (y * cw + x) * 4
      d[i] = Math.round(128 + ox * 127)
      d[i + 1] = Math.round(128 + oy * 127)
      d[i + 2] = 128
      d[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  return canvas.toDataURL('image/png')
}

function LensFilter({ id, w, h }: { id: string; w: number; h: number }) {
  // Sólo cambia si cambia el tamaño de la pastilla (moverla no lo recalcula).
  const map = useMemo(() => (w < 10 || h < 10 ? null : buildLensMap(w, h)), [w, h])
  if (!map) return null
  const pass = (scale: number, values: string, result: string) => (
    <>
      <feDisplacementMap in="SourceGraphic" in2="map" scale={scale} xChannelSelector="R" yChannelSelector="G" result={`${result}d`} />
      <feColorMatrix in={`${result}d`} type="matrix" values={values} result={result} />
    </>
  )
  return (
    <svg aria-hidden width="0" height="0" style={{ position: 'absolute', pointerEvents: 'none' }}>
      <defs>
        <filter id={id} x="0" y="0" width="100%" height="100%" primitiveUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feImage href={map} x="0" y="0" width={Math.round(w)} height={Math.round(h)} preserveAspectRatio="none" result="map" />
          {/* Un pase por canal con distinta fuerza: el rojo se dobla más que el azul. */}
          {pass(REFRACTION * 1.14, '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', 'r')}
          {pass(REFRACTION, '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0', 'g')}
          {pass(REFRACTION * 0.88, '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0', 'b')}
          <feBlend in="r" in2="g" mode="screen" result="rg" />
          <feBlend in="rg" in2="b" mode="screen" />
        </filter>
      </defs>
    </svg>
  )
}

function Item({ tab, on, clone, tabIndex, onKeyboardSelect }: {
  tab: TabDef
  on: boolean
  clone?: boolean
  tabIndex?: number
  onKeyboardSelect?: () => void
}) {
  const IconCmp = tab.icon
  const badge =
    !!tab.badge && tab.badge > 0 ? (
      <b
        className="tabbar-badge"
        style={
          tab.badgeTone === 'green'
            ? ({ '--badge': 'var(--wa-accent)', '--badge-ink': 'var(--wa-on-accent)' } as React.CSSProperties)
            : tab.badgeTone === 'tint'
              ? ({ '--badge': 'var(--tint)' } as React.CSSProperties)
              : undefined
        }
      >
        {tab.badge > 99 ? '99+' : tab.badge}
      </b>
    ) : null

  if (clone) {
    return (
      <div className="tabbar-item" data-on="" aria-hidden>
        <IconCmp size={25} weight="fill" />
        <span>{tab.label}</span>
        {badge}
      </div>
    )
  }
  return (
    <button
      type="button"
      role="tab"
      aria-selected={on}
      aria-label={tab.label}
      tabIndex={tabIndex}
      data-tab={tab.key}
      // El toque lo maneja el arrastre de la barra; el clic queda para el teclado.
      onClick={(e) => {
        if (e.detail === 0) onKeyboardSelect?.()
      }}
      className="tabbar-item outline-offset-[-3px]"
    >
      <IconCmp size={25} weight="regular" />
      <span>{tab.label}</span>
      {badge}
    </button>
  )
}

export function TabBar({
  tabs, activeKey, onSelect, hidden,
}: {
  tabs: TabDef[]
  activeKey: string | null
  onSelect: (tab: TabDef) => void
  hidden?: boolean
}) {
  const n = tabs.length
  const activeIndex = Math.max(0, tabs.findIndex((t) => t.key === activeKey))
  const barRef = useRef<HTMLDivElement>(null)
  const trackRef = useRef<HTMLDivElement>(null)
  const baseRef = useRef<HTMLDivElement>(null)
  const filterId = `lens-${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const [size, setSize] = useState({ w: 0, h: 0 })
  const tabW = size.w / n

  // Posición de la pastilla (borde izquierdo) y cuánto está «apretada» (0..1).
  const target = useMotionValue(0)
  const x = useSpring(target, { stiffness: 620, damping: 42, mass: 0.85 })
  const press = useMotionValue(0)
  const pressed = useSpring(press, { stiffness: 420, damping: 24, mass: 0.7 })
  const velocity = useVelocity(x)
  const stretch = useTransform(velocity, [-2600, 0, 2600], [0.26, 0, 0.26], { clamp: true })
  const scaleX = useTransform(() => (1 + LENS_GROW * pressed.get()) * (1 + stretch.get() * pressed.get()))
  const scaleY = useTransform(() => (1 + LENS_GROW * pressed.get()) * (1 - stretch.get() * 0.3 * pressed.get()))
  const cloneX = useTransform(x, (v) => -v)

  const drag = useRef<{ id: number; startX: number; moved: boolean; index: number } | null>(null)
  const [lens, setLens] = useState(false)
  // La refracción (el filtro SVG que dobla la imagen en las puntas) se prende
  // sola en Chrome/Edge/Firefox. En Safari y en iOS queda apagada por defecto:
  // WebKit dibuja los filtros SVG sobre HTML a menor resolución y con algunos
  // caprichos; el lente igual agranda, brilla y se estira. Se puede forzar
  // desde Ajustes → Apariencia (localStorage 'fonos-lens-fx': '1' sí, '0' no).
  const lensFx = useMemo(() => {
    if (typeof window === 'undefined') return false
    let pref: string | null = null
    try {
      pref = localStorage.getItem('fonos-lens-fx')
    } catch {
      // modo privado
    }
    if (pref === '1') return true
    if (pref === '0') return false
    const ua = navigator.userAgent
    const webkit = /iP(hone|ad|od)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) || /^((?!chrome|chromium|android|edg|firefox).)*safari/i.test(ua)
    return !webkit
  }, [])

  // Medir la pista (y volver a medir si cambia el ancho).
  useLayoutEffect(() => {
    const el = trackRef.current
    if (!el) return
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // La pastilla va a la pestaña activa (sin animar la primera vez).
  const placed = useRef(false)
  useLayoutEffect(() => {
    if (!tabW || drag.current) return
    const to = activeIndex * tabW
    if (!placed.current) {
      placed.current = true
      target.jump(to)
      x.jump(to)
    } else {
      target.set(to)
    }
  }, [activeIndex, tabW, target, x])

  // El agujero de la fila de base sigue a la pastilla (por estilos, sin renders).
  const syncHole = useCallback(() => {
    const el = baseRef.current
    if (!el || !tabW) return
    el.style.setProperty('--px', `${x.get() + tabW / 2}px`)
    el.style.setProperty('--pw', `${(tabW / 2) * scaleX.get()}px`)
  }, [scaleX, tabW, x])
  useMotionValueEvent(x, 'change', syncHole)
  useMotionValueEvent(scaleX, 'change', syncHole)
  useLayoutEffect(syncHole, [syncHole])

  const indexAt = useCallback(
    (clientX: number) => {
      const el = trackRef.current
      if (!el || !tabW) return activeIndex
      const rel = clientX - el.getBoundingClientRect().left
      return Math.min(n - 1, Math.max(0, Math.floor(rel / tabW)))
    },
    [activeIndex, n, tabW],
  )

  const follow = useCallback(
    (clientX: number) => {
      const el = trackRef.current
      if (!el || !tabW) return
      const rel = clientX - el.getBoundingClientRect().left
      // Pasado el borde, la pastilla sigue con resistencia en vez de frenar en seco.
      const min = 0
      const max = size.w - tabW
      let to = rel - tabW / 2
      if (to < min) to = min - Math.pow(min - to, 0.6)
      if (to > max) to = max + Math.pow(to - max, 0.6)
      target.set(to)
    },
    [size.w, tabW, target],
  )

  const release = useCallback(
    (cancelled: boolean) => {
      const d = drag.current
      drag.current = null
      press.set(0)
      setLens(false)
      if (!d || !tabW) return
      // Vale donde quedó el dedo, no la pastilla: con un gesto rápido el resorte todavía viene atrás.
      const chosen = cancelled ? activeIndex : d.index
      target.set(chosen * tabW)
      if (chosen !== activeIndex) {
        haptic('tick')
        onSelect(tabs[chosen])
      } else if (!cancelled && !d.moved) {
        // Tocar la pestaña en la que ya estás: la pantalla vuelve arriba.
        window.scrollTo({ top: 0, behavior: 'smooth' })
      }
    },
    [activeIndex, onSelect, press, tabW, tabs, target],
  )

  return (
    <nav
      aria-label="Secciones"
      className={cn(
        'pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-[18px] pb-[max(10px,calc(env(safe-area-inset-bottom,0px)-13px))] transition-[transform,opacity] duration-[420ms] ease-[var(--ease-ios)] lg:hidden',
        hidden && 'translate-y-[130%] opacity-0',
      )}
    >
      <div
        ref={barRef}
        role="tablist"
        data-lens={lens ? '' : undefined}
        className="tabbar glass pointer-events-auto w-full max-w-[430px]"
        style={{ '--tab-tint': tabs[activeIndex]?.tint ?? 'var(--tint)' } as React.CSSProperties}
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return
          if (drag.current) return // un segundo dedo no roba el arrastre
          try {
            e.currentTarget.setPointerCapture(e.pointerId)
          } catch {
            // un puntero que ya no existe no frena el gesto
          }
          drag.current = { id: e.pointerId, startX: e.clientX, moved: false, index: indexAt(e.clientX) }
          press.set(1)
          setLens(true)
          follow(e.clientX)
          haptic('soft')
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d || d.id !== e.pointerId) return
          if (!d.moved && Math.abs(e.clientX - d.startX) > 6) d.moved = true
          follow(e.clientX)
          const i = indexAt(e.clientX)
          if (i !== d.index) {
            d.index = i
            haptic('soft')
          }
        }}
        onPointerUp={(e) => {
          if (drag.current?.id !== e.pointerId) return
          drag.current.index = indexAt(e.clientX)
          release(false)
        }}
        onPointerCancel={(e) => {
          if (drag.current?.id === e.pointerId) release(true)
        }}
      >
        <div ref={trackRef} className="tabbar-track">
          <div ref={baseRef} className="tabbar-row" data-layer="base">
            {tabs.map((t, i) => (
              <Item key={t.key} tab={t} on={i === activeIndex} onKeyboardSelect={() => onSelect(t)} />
            ))}
          </div>

          {tabW > 0 && (
            <motion.div className="tabbar-pill" style={{ x, width: tabW, scaleX, scaleY }}>
              <div className="tabbar-pill-glass" />
              <div
                className="tabbar-pill-clip"
                style={lens && lensFx ? { filter: `url(#${filterId})` } : undefined}
              >
                <motion.div className="tabbar-row" style={{ x: cloneX, width: size.w, right: 'auto' }}>
                  {tabs.map((t) => (
                    <Item key={t.key} tab={t} on clone />
                  ))}
                </motion.div>
              </div>
            </motion.div>
          )}
        </div>
        {lensFx && <LensFilter id={filterId} w={tabW} h={size.h} />}
      </div>
    </nav>
  )
}
