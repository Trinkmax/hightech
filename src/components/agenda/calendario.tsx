'use client'

// El calendario de turnos. En el celular, un día a la vez con la semana arriba;
// en la compu, la semana entera. Cada turno es una tarjeta del color de su
// servicio, alta según lo que dura, con sus tildes de confirmación.
//
// Arrastrar y soltar: en la compu se arrastra directo; en el celular, se
// mantiene apretado un momento (para no confundirlo con el scroll) y se
// arrastra; soltarlo sobre otro día de la tira de arriba lo pasa a ese día.
// Siempre pide confirmación antes de moverlo (ver confirmar.tsx).

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react'
import { motion } from 'motion/react'
import { useNow } from '@/lib/app/now'
import { useAgendaConfig, useOrgTz } from '@/lib/data/agenda'
import { DIAS_CORTOS, dayKey, fromMin, hhmm, serviceOf, toMin, wall, weekday, zoned, type AgendaConfig } from '@/lib/domain/agenda'
import type { Appointment } from '@/lib/db/types'
import { haptic } from '@/lib/haptics'
import { cn } from '@/lib/utils'
import { DeviceTile } from '@/components/equipos/device-photo'
import { devicesInText } from '@/lib/domain/photos'
import { personOf, ServiceIcon, TurnoTicks } from './piezas'

/**
 * Las horas que se ven: de la primera apertura al último cierre de la semana,
 * sin margen de más (una hora cerrada arriba es espacio perdido). Si hay un
 * turno fuera de horario, se estira hasta mostrarlo.
 */
export function visibleHours(cfg: AgendaConfig, extra: { starts_at: string; ends_at: string }[] = [], tz?: string): { from: number; to: number } {
  let from = 24 * 60
  let to = 0
  for (const d of Object.values(cfg.hours)) {
    for (const r of d.ranges) {
      from = Math.min(from, toMin(r.from))
      to = Math.max(to, toMin(r.to))
    }
  }
  if (tz) {
    for (const a of extra) {
      const s = wall(Date.parse(a.starts_at), tz)
      const e = wall(Date.parse(a.ends_at), tz)
      from = Math.min(from, s.hh * 60 + s.mm)
      to = Math.max(to, e.hh * 60 + e.mm || 24 * 60)
    }
  }
  if (from >= to) return { from: 9 * 60, to: 20 * 60 }
  return { from: Math.max(0, Math.floor(from / 60) * 60), to: Math.min(24 * 60, Math.ceil(to / 60) * 60) }
}

/** Las columnas de la semana: un día cerrado va angosto, así los abiertos tienen lugar. */
export function columnTemplate(cfg: AgendaConfig, days: string[]): string {
  if (days.length === 1) return 'minmax(0, 1fr)'
  return days.map((d) => (cfg.hours[String(weekday(d))]?.open ? 'minmax(0, 1fr)' : 'minmax(0, 0.4fr)')).join(' ')
}

interface Laid {
  a: Appointment
  col: number
  cols: number
}

/** Lo mínimo que ocupa un turno en pantalla: uno de 20 minutos se dibuja como de 30, así se lee entero. */
const MIN_VISUAL = 30 * 60_000
const visualEnd = (a: Appointment) => Math.max(Date.parse(a.ends_at), Date.parse(a.starts_at) + MIN_VISUAL)

/** Los turnos que se pisan (en pantalla) se reparten en columnas, como en el Calendario de iOS. */
function layout(list: Appointment[]): Laid[] {
  const sorted = list.slice().sort((x, y) => Date.parse(x.starts_at) - Date.parse(y.starts_at) || visualEnd(y) - visualEnd(x))
  const out: Laid[] = []
  let group: Laid[] = []
  let groupEnd = 0
  const flush = () => {
    const cols = Math.max(1, ...group.map((g) => g.col + 1))
    for (const g of group) g.cols = cols
    out.push(...group)
    group = []
  }
  for (const a of sorted) {
    const s = Date.parse(a.starts_at)
    if (group.length && s >= groupEnd) flush()
    const used = new Set(group.filter((g) => visualEnd(g.a) > s).map((g) => g.col))
    let col = 0
    while (used.has(col)) col++
    group.push({ a, col, cols: 1 })
    groupEnd = Math.max(groupEnd, visualEnd(a))
  }
  if (group.length) flush()
  return out
}

/** «Sofía Bustos» → «Sofía B.»: cuando el lugar es poco, se abrevia a propósito (no se corta). */
function shortName(name: string): string {
  const parts = name.trim().split(/\s+/)
  return parts.length > 1 && !name.startsWith('@') ? `${parts[0]} ${parts[parts.length - 1].charAt(0)}.` : name
}

interface Drag {
  a: Appointment
  /** Dónde se agarró (px desde el borde de arriba de la tarjeta). */
  grabY: number
  x: number
  y: number
  /** El horario sobre el que está (instante). */
  at: number | null
  /** El día de la tira sobre el que está (celular). */
  day: string | null
  started: boolean
}

export interface CalendarProps {
  /** Los días que se ven (uno en el celular, siete en la compu). */
  days: string[]
  appointments: Appointment[]
  onOpen: (a: Appointment) => void
  /** Soltó un turno en otro horario: hay que confirmar. */
  onDrop: (a: Appointment, at: number) => void
  /** Tocó un lugar libre. */
  onEmpty?: (at: number) => void
  /** La tira de días (celular): dónde soltar para pasarlo a otro día. */
  dayTargets?: () => { day: string; rect: DOMRect }[]
  onDayHover?: (day: string | null) => void
  pxPerHour?: number
  showCancelled?: boolean
}

export function Calendar({ days, appointments, onOpen, onDrop, onEmpty, dayTargets, onDayHover, pxPerHour = 92, showCancelled }: CalendarProps) {
  const cfg = useAgendaConfig()
  const tz = useOrgTz()
  const now = useNow(30_000)
  const shownList = useMemo(() => appointments.filter((a) => showCancelled || a.status !== 'cancelled'), [appointments, showCancelled])
  const { from, to } = visibleHours(cfg, shownList, tz)
  const ppm = pxPerHour / 60
  const height = (to - from) * ppm
  const grid = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLElement | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const pressTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const step = Math.min(cfg.slot, 15)

  const cols = useRef<(HTMLDivElement | null)[]>([])
  const byDay = useMemo(() => {
    const map = new Map<string, Appointment[]>()
    for (const a of shownList) {
      const d = dayKey(Date.parse(a.starts_at), tz)
      map.set(d, [...(map.get(d) ?? []), a])
    }
    return map
  }, [shownList, tz])

  // Al abrir, el scroll arranca una hora antes de ahora (o en la apertura).
  useLayoutEffect(() => {
    const el = grid.current
    if (!el) return
    let p: HTMLElement | null = el.parentElement
    while (p && p !== document.body && !(getComputedStyle(p).overflowY === 'auto' || getComputedStyle(p).overflowY === 'scroll')) p = p.parentElement
    // Sin un contenedor propio, scrollea la página entera.
    const sc = p && p !== document.body ? p : (document.scrollingElement as HTMLElement | null)
    scroller.current = sc
    if (!sc) return
    const w = wall(Date.now(), tz)
    const minutes = days.includes(dayKey(Date.now(), tz)) ? w.hh * 60 + w.mm - 90 : toMin(cfg.hours[String(weekday(days[0]))]?.ranges[0]?.from ?? '10:00') - 30
    const isDoc = sc === document.scrollingElement
    const gridTop = el.getBoundingClientRect().top - (isDoc ? 0 : sc.getBoundingClientRect().top) + sc.scrollTop
    sc.scrollTop = Math.max(0, gridTop + Math.max(0, (minutes - from) * ppm) - 180)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days.join()])

  /** El horario que corresponde a un punto de la pantalla. */
  const pointToSlot = useCallback(
    (clientX: number, clientY: number, grabY = 0): { at: number; day: string } | null => {
      const el = grid.current
      if (!el) return null
      const r = el.getBoundingClientRect()
      // Las columnas no son todas iguales (los días cerrados van angostos): se mide cada una.
      let col = days.length - 1
      for (let i = 0; i < days.length; i++) {
        const c = cols.current[i]?.getBoundingClientRect()
        if (c && clientX < c.right) {
          col = i
          break
        }
      }
      const minutes = from + (clientY - grabY - r.top) / ppm
      const snapped = Math.min(to - step, Math.max(from, Math.round(minutes / step) * step))
      return { at: zoned(days[col], fromMin(snapped), tz), day: days[col] }
    },
    [days, from, to, ppm, step, tz],
  )

  // Lo último de cada prop, para los oyentes del arrastre (se enganchan una vez por arrastre).
  const latest = useRef({ dayTargets, days, onDayHover, onDrop, pointToSlot, tz })
  useLayoutEffect(() => {
    latest.current = { dayTargets, days, onDayHover, onDrop, pointToSlot, tz }
  })
  const dragRef = useRef<Drag | null>(null)
  const justDragged = useRef(false)
  const update = (d: Drag | null) => {
    dragRef.current = d
    setDrag(d)
  }
  useEffect(() => () => clearTimeout(pressTimer.current), [])

  /**
   * Arrastrar. Los oyentes se enganchan en el momento en que empieza (no en un
   * efecto que llega un render después): así no se pierde un soltar rápido.
   */
  const startDrag = (a: Appointment, start: { x: number; y: number; grabY: number }) => {
    haptic('soft')
    update({ a, grabY: start.grabY, x: start.x, y: start.y, at: Date.parse(a.starts_at), day: null, started: true })
    const move = (e: PointerEvent) => {
      const d = dragRef.current
      if (!d) return
      e.preventDefault()
      const L = latest.current
      const hit = L.dayTargets?.().find((t) => e.clientX >= t.rect.left && e.clientX <= t.rect.right && e.clientY >= t.rect.top && e.clientY <= t.rect.bottom)
      if (hit && hit.day !== L.days[0]) {
        L.onDayHover?.(hit.day)
        const keep = wall(Date.parse(d.a.starts_at), L.tz)
        update({ ...d, x: e.clientX, y: e.clientY, day: hit.day, at: zoned(hit.day, fromMin(keep.hh * 60 + keep.mm), L.tz) })
        return
      }
      L.onDayHover?.(null)
      const slot = L.pointToSlot(e.clientX, e.clientY, d.grabY)
      update({ ...d, x: e.clientX, y: e.clientY, at: slot?.at ?? d.at, day: null })
      // Cerca del borde, el calendario scrollea solo.
      const sc = scroller.current
      if (sc) {
        const isDoc = sc === document.scrollingElement
        const top = isDoc ? 0 : sc.getBoundingClientRect().top
        const bottom = isDoc ? window.innerHeight : sc.getBoundingClientRect().bottom
        if (e.clientY < top + 60) sc.scrollTop -= 14
        else if (e.clientY > bottom - 60) sc.scrollTop += 14
      }
    }
    // En el celular, mientras se arrastra no scrollea la página.
    const touch = (e: TouchEvent) => e.preventDefault()
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      window.removeEventListener('touchmove', touch)
      const d = dragRef.current
      update(null)
      latest.current.onDayHover?.(null)
      justDragged.current = true
      setTimeout(() => {
        justDragged.current = false
      }, 80)
      if (d && d.at !== null && d.at !== Date.parse(d.a.starts_at)) {
        haptic('tick')
        latest.current.onDrop(d.a, d.at)
      }
    }
    window.addEventListener('pointermove', move, { passive: false })
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    window.addEventListener('touchmove', touch, { passive: false })
  }

  const begin = (e: RPointerEvent<HTMLElement>, a: Appointment) => {
    if (e.button !== 0 || a.status === 'done' || a.status === 'no_show' || a.status === 'cancelled') return
    const card = e.currentTarget.getBoundingClientRect()
    const start = { x: e.clientX, y: e.clientY, grabY: e.clientY - card.top }
    if (e.pointerType === 'mouse') {
      // En la compu arranca al moverse un poco: un clic sigue abriendo la ficha.
      const mv = (ev: PointerEvent) => {
        if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 5) {
          cleanup()
          startDrag(a, start)
          mvLater(ev)
        }
      }
      // El movimiento que destrabó el arrastre ya cuenta como el primero.
      const mvLater = (ev: PointerEvent) => window.dispatchEvent(new PointerEvent('pointermove', { clientX: ev.clientX, clientY: ev.clientY, bubbles: true, cancelable: true }))
      const cleanup = () => {
        window.removeEventListener('pointermove', mv)
        window.removeEventListener('pointerup', cleanup)
      }
      window.addEventListener('pointermove', mv)
      window.addEventListener('pointerup', cleanup)
      return
    }
    // En el celular: mantener apretado. Si se mueve antes, es un scroll.
    clearTimeout(pressTimer.current)
    const stop = () => {
      clearTimeout(pressTimer.current)
      window.removeEventListener('pointermove', cancel)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
    const cancel = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 8) stop()
    }
    pressTimer.current = setTimeout(() => {
      stop()
      startDrag(a, start)
    }, 320)
    window.addEventListener('pointermove', cancel)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  }

  const today = dayKey(now, tz)
  const nowW = wall(now, tz)
  const nowMin = nowW.hh * 60 + nowW.mm
  const hours = Array.from({ length: Math.round((to - from) / 60) + 1 }, (_, i) => from + i * 60)

  return (
    <div className="relative flex select-none" style={{ touchAction: drag ? 'none' : undefined }}>
      {/* Las horas. */}
      <div className="relative w-12 shrink-0 lg:w-14" style={{ height }}>
        {hours.map((m) => {
          // La hora de ahora tapa a la que le queda cerca (como en el Calendario de iOS).
          const hidden = days.includes(today) && Math.abs(m - nowMin) < 14
          return (
            <span key={m} className={cn('nums absolute right-2 text-[11.5px] leading-none font-medium text-ink-3', m === from ? 'translate-y-0.5' : '-translate-y-1/2', hidden && 'opacity-0')} style={{ top: (m - from) * ppm }}>
              {m < to ? fromMin(m) : ''}
            </span>
          )
        })}
        {days.includes(today) && nowMin >= from && nowMin <= to && (
          <span className="nums absolute right-1 z-20 -translate-y-1/2 rounded-full bg-sys-red px-1.5 py-0.5 text-[11px] leading-none font-semibold text-white" style={{ top: (nowMin - from) * ppm }}>
            {fromMin(nowMin)}
          </span>
        )}
      </div>
      <div ref={grid} className="relative grid min-w-0 flex-1" style={{ height, gridTemplateColumns: columnTemplate(cfg, days) }}>
        {/* Las rayas de cada hora y lo cerrado sombreado. */}
        {hours.map((m) => <span key={m} aria-hidden className="pointer-events-none absolute inset-x-0 h-px bg-line" style={{ top: (m - from) * ppm }} />)}
        {days.map((d, i) => {
          const open = cfg.hours[String(weekday(d))]
          const isToday = d === today
          return (
            <div
              key={d}
              ref={(el) => {
                cols.current[i] = el
              }}
              className={cn('relative h-full', i > 0 && 'border-l border-line')}
              onClick={(e) => {
                if (!onEmpty || (e.target as HTMLElement).closest('[data-turno]')) return
                const slot = pointToSlot(e.clientX, e.clientY)
                if (slot && slot.at > now - 30 * 60_000) onEmpty(slot.at)
              }}
            >
              {/* Fuera de horario. */}
              {(open?.open ? closedRanges(open.ranges, from, to) : [[from, to] as [number, number]]).map(([a, b]) => (
                <span key={a} aria-hidden className="pointer-events-none absolute inset-x-0 bg-[repeating-linear-gradient(135deg,var(--fill-4)_0_6px,transparent_6px_12px)]" style={{ top: (a - from) * ppm, height: (b - a) * ppm }} />
              ))}
              {isToday && nowMin >= from && nowMin <= to && (
                <span aria-hidden className="pointer-events-none absolute inset-x-0 z-20 flex items-center" style={{ top: (nowMin - from) * ppm }}>
                  <span className="-ml-1 size-2.5 rounded-full bg-sys-red" />
                  <span className="h-[2px] flex-1 bg-sys-red" />
                </span>
              )}
              {layout(byDay.get(d) ?? []).map(({ a, col, cols }) => {
                const s = Date.parse(a.starts_at)
                const e = Date.parse(a.ends_at)
                const w = wall(s, tz)
                const top = (w.hh * 60 + w.mm - from) * ppm
                const h = Math.max(MIN_VISUAL / 60_000, (e - s) / 60_000) * ppm - 3
                const svc = serviceOf(cfg, a.service)
                const dragging = drag?.a.id === a.id
                const quiet = a.status === 'done' || a.status === 'no_show' || a.status === 'cancelled'
                const { takes } = devicesInText(a.product)
                const photo = !!takes && cols === 1
                // Lo que entra según el alto: una línea, dos, o tres con el producto. Nada queda cortado a la mitad.
                const size = h < 38 ? 'una' : h < 62 ? 'dos' : 'tres'
                const name = personOf(a)
                return (
                  <button
                    key={a.id}
                    type="button"
                    data-turno=""
                    onPointerDown={(ev) => begin(ev, a)}
                    onClick={() => !justDragged.current && !dragRef.current && onOpen(a)}
                    onContextMenu={(ev) => ev.preventDefault()}
                    title={`${hhmm(s, tz)} · ${name}${a.product ? ` · ${a.product}` : ''}`}
                    className={cn(
                      'group absolute flex flex-col overflow-hidden rounded-[10px] px-2 text-left transition-[opacity,box-shadow] duration-200 [-webkit-touch-callout:none]',
                      size === 'una' ? 'justify-center' : 'justify-start pt-1.5',
                      dragging ? 'opacity-30' : 'hoverable:hover:shadow-[0_6px_18px_-8px_rgba(0,0,0,0.35)]',
                      a.status === 'pending' && 'outline-dashed outline-[1.5px] -outline-offset-[1.5px]',
                    )}
                    style={{
                      top: top + 1.5,
                      height: h,
                      left: `calc(${(col / cols) * 100}% + 3px)`,
                      width: `calc(${100 / cols}% - 6px)`,
                      background: quiet ? 'var(--fill-4)' : `color-mix(in srgb, var(--${svc.color}) ${a.status === 'pending' ? 10 : 18}%, var(--surface))`,
                      outlineColor: `var(--${svc.color})`,
                      color: quiet ? 'var(--ink-2)' : `color-mix(in srgb, var(--${svc.color}) 30%, var(--ink))`,
                    }}
                  >
                    {size === 'una' ? (
                      <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] leading-4">
                        <ServiceIcon service={svc} size={12} className="shrink-0" />
                        <span className="nums shrink-0 font-semibold">{hhmm(s, tz)}</span>
                        <span className={cn('min-w-0 flex-1 truncate font-semibold text-ink', quiet && 'text-ink-2', a.status === 'no_show' && 'line-through decoration-1')}>{shortName(name)}</span>
                        {!quiet && <TurnoTicks a={a} className="text-ink-3" />}
                      </span>
                    ) : (
                      <>
                        <span className="flex items-center gap-1 text-[12px] leading-[15px] font-semibold">
                          <ServiceIcon service={svc} size={12} />
                          <span className="nums">{hhmm(s, tz)}</span>
                          {/* Con foto, las tildes van al lado de la hora: la esquina es del equipo. */}
                          {!photo && <span className="flex-1" />}
                          {!quiet && <TurnoTicks a={a} className="text-ink-3" />}
                        </span>
                        <span className={cn('mt-0.5 block truncate text-[13.5px] leading-[17px] font-semibold text-ink lg:text-[13px]', photo && 'pr-8', a.status === 'no_show' && 'line-through decoration-1', quiet && 'text-ink-2')}>{name}</span>
                        {size === 'tres' && a.product && <span className={cn('mt-0.5 block truncate text-[12px] leading-[15px] text-ink-2', photo && 'pr-8')}>{a.product}</span>}
                        {/* El equipo por el que viene, en la esquina: se ve sin abrir el turno. */}
                        {photo && takes && <DeviceTile model={takes.model} color={takes.color} cover size={30} className={cn('!absolute top-1/2 right-1.5 -translate-y-1/2', quiet && 'opacity-50 grayscale')} />}
                      </>
                    )}
                  </button>
                )
              })}
              {/* Dónde va a quedar el turno que se arrastra. */}
              {drag?.started && drag.at !== null && !drag.day && dayKey(drag.at, tz) === d && (() => {
                const w = wall(drag.at, tz)
                const minutes = (Date.parse(drag.a.ends_at) - Date.parse(drag.a.starts_at)) / 60_000
                const svc = serviceOf(cfg, drag.a.service)
                return (
                  <motion.span
                    aria-hidden
                    className="pointer-events-none absolute inset-x-[3px] z-30 rounded-[10px] border-2 border-dashed"
                    initial={false}
                    animate={{ top: (w.hh * 60 + w.mm - from) * ppm + 1.5 }}
                    transition={{ type: 'spring', stiffness: 700, damping: 40 }}
                    style={{ height: Math.max(28, minutes * ppm - 3), borderColor: `var(--${svc.color})`, background: `color-mix(in srgb, var(--${svc.color}) 12%, transparent)` }}
                  >
                    <span className="nums absolute -top-6 left-1 rounded-full bg-ink px-2 py-0.5 text-[12px] font-semibold text-canvas shadow">{hhmm(drag.at, tz)}</span>
                  </motion.span>
                )
              })()}
            </div>
          )
        })}

      </div>

      {drag?.started && (
        <div
          aria-hidden
          className="pointer-events-none fixed z-[70] w-[180px] -translate-x-1/2 rotate-[-2deg] rounded-[14px] bg-surface px-3 py-2 shadow-[0_22px_50px_-12px_rgba(0,0,0,0.5),0_0_0_0.5px_var(--line)]"
          style={{ left: drag.x, top: drag.y - drag.grabY }}
        >
          <p className="nums text-[12px] font-semibold text-ink-2">{drag.at ? `${drag.day ? `${DIAS_CORTOS[weekday(drag.day)]} ${wall(drag.at, tz).d} · ` : ''}${hhmm(drag.at, tz)}` : ''}</p>
          <p className="truncate text-[14px] font-semibold">{personOf(drag.a)}</p>
        </div>
      )}
    </div>
  )
}

/** Lo que queda fuera del horario de atención entre `from` y `to` (para sombrearlo). */
function closedRanges(ranges: { from: string; to: string }[], from: number, to: number): [number, number][] {
  const out: [number, number][] = []
  let cur = from
  for (const r of ranges) {
    if (toMin(r.from) > cur) out.push([cur, toMin(r.from)])
    cur = Math.max(cur, toMin(r.to))
  }
  if (cur < to) out.push([cur, to])
  return out
}

/** La tira de la semana (celular): cada día con un punto por turno; también es donde se suelta para cambiar de día. */
export function WeekStrip({
  days, selected, onSelect, counts, hover, refs, today,
}: {
  days: string[]
  selected: string
  onSelect: (d: string) => void
  counts: Map<string, number>
  hover: string | null
  refs: React.MutableRefObject<Map<string, HTMLButtonElement>>
  today: string
}) {
  const tz = useOrgTz()
  return (
    <div className="grid grid-cols-7 gap-1">
      {days.map((d) => {
        const on = d === selected
        const n = counts.get(d) ?? 0
        return (
          <button
            key={d}
            ref={(el) => {
              if (el) refs.current.set(d, el)
              else refs.current.delete(d)
            }}
            type="button"
            onClick={() => { haptic('soft'); onSelect(d) }}
            aria-pressed={on}
            className={cn(
              'pressable flex flex-col items-center rounded-[16px] py-1.5 transition-[background-color,color,transform] duration-200',
              on ? 'bg-ink text-canvas' : 'text-ink hoverable:hover:bg-fill-4',
              hover === d && 'scale-110 bg-tint text-on-tint',
            )}
          >
            <span className={cn('text-[11.5px] leading-4 font-medium capitalize', on ? 'opacity-75' : d === today ? 'text-sys-red' : 'text-ink-2')}>{DIAS_CORTOS[weekday(d)]}</span>
            <span className={cn('nums font-rounded text-[19px] leading-6 font-semibold', !on && d === today && 'text-sys-red')}>{wall(zoned(d, '12:00', tz), tz).d}</span>
            <span className="mt-0.5 flex h-1.5 gap-[3px]" aria-label={n ? `${n} turnos` : undefined}>
              {Array.from({ length: Math.min(n, 4) }, (_, i) => <span key={i} className={cn('size-1.5 rounded-full', on ? 'bg-canvas' : 'bg-tint')} />)}
            </span>
          </button>
        )
      })}
    </div>
  )
}

