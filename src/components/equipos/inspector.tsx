'use client'

// La revisión de un usado sobre sus fotos: el dorso y el frente, uno al lado
// del otro, como la planilla de un auto de alquiler. Se toca una parte para
// marcarla y el daño aparece encima (se raja el vidrio, se golpea el marco). La
// batería se lee en la pantalla del propio equipo.

import { createElement, useId, useMemo, type ReactNode } from 'react'
import { BatteryFull } from '@phosphor-icons/react'
import { PHONE_BODY, phoneOverlay, type ArtNode, type Damage, type Part } from '@/lib/domain/device-art'
import { photoOf } from '@/lib/domain/photos'
import { cn } from '@/lib/utils'
import { DevicePhoto } from './device-photo'

type Side = 'back' | 'front'
const SIDE_OF: Record<Part, Side | null> = { back: 'back', camera: 'back', screen: 'front', frame: null, buttons: null }

const draw = (node: ArtNode, key: string | number): ReactNode => createElement(node.t, { key, ...node.a }, node.c?.map((c, i) => draw(c, i)))
const MARK: Record<string, string | number> = { fill: 'var(--tint)', fillOpacity: 0.18, stroke: 'var(--tint)', strokeWidth: 4 }

/** ¿Se puede revisar sobre la foto? (si no, se dibuja) */
export const hasInspector = (model: string | null | undefined) => !!photoOf(model, null)?.ratio.back

function Phone({
  side, model, color, damage, highlight, onPart, h, uid, battery, onBattery, batteryColor,
}: {
  side: Side
  model: string
  color: string | null
  damage: Damage
  highlight: Part | null
  onPart: (p: Part) => void
  h: number
  uid: string
  battery?: number | null
  onBattery?: () => void
  batteryColor?: string
}) {
  const key = JSON.stringify(damage)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const art = useMemo(() => phoneOverlay({ model, view: side, damage, id: `${uid}${side}` }), [model, side, key, uid])
  const lit = highlight ? SIDE_OF[highlight] : null
  const off = lit !== null && lit !== side
  return (
    <div
      className={cn('relative origin-bottom transition-[transform,filter] duration-300 ease-[var(--ease-out)]', off && 'brightness-[0.72]')}
      style={{ height: h, transform: off ? 'scale(0.93)' : lit === side ? 'scale(1.05)' : undefined, zIndex: off ? 1 : 2 }}
    >
      <DevicePhoto model={model} color={color} cover view={side} h={h} eager className="h-full w-auto rounded-[16%/8%] shadow-[0_18px_34px_-14px_rgba(0,0,0,0.6)]" label={side === 'back' ? `${model}, atrás` : `${model}, frente`} />
      <svg viewBox={`${PHONE_BODY.x} ${PHONE_BODY.y} ${PHONE_BODY.w} ${PHONE_BODY.h}`} preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
        <defs>{art.defs.map(draw)}</defs>
        <g key={key} className="pointer-events-none animate-fade">{art.body.map(draw)}</g>
        {highlight && art.hits.filter((x) => x.part === highlight).map(({ node }, i) => (
          <g key={`m${i}`} className="pointer-events-none animate-fade">
            {createElement(
              node.t,
              highlight === 'frame'
                ? { ...node.a, x: PHONE_BODY.x - 2, y: PHONE_BODY.y - 2, width: PHONE_BODY.w + 4, height: PHONE_BODY.h + 4, rx: 38, ...MARK, fill: 'none', strokeWidth: 5 }
                : { ...node.a, ...MARK },
              node.c?.map((c, j) => createElement(c.t, { key: j, ...c.a, ...MARK })),
            )}
          </g>
        ))}
        {art.hits.map(({ part, node }, i) => (
          <g key={`h${i}`} className="device-hit" data-part={part} onClick={() => onPart(part)} style={{ pointerEvents: 'all' }}>{draw(node, 0)}</g>
        ))}
      </svg>
      {side === 'front' && battery != null && (
        <button
          type="button"
          onClick={onBattery}
          aria-label={`Batería ${battery} %`}
          className="pressable nums absolute bottom-[11%] left-1/2 flex h-6 -translate-x-1/2 items-center gap-1 rounded-full bg-black/60 pr-2 pl-1.5 text-[12px] leading-none font-semibold whitespace-nowrap text-white backdrop-blur-sm"
        >
          <BatteryFull size={15} weight="fill" style={{ color: batteryColor }} /> {battery} %
        </button>
      )}
    </div>
  )
}

export function Inspector({
  model, color, damage, highlight, onPart, battery, onBattery, batteryColor, h = 206, className,
}: {
  model: string
  color: string | null
  damage: Damage
  highlight: Part | null
  onPart: (p: Part) => void
  battery?: number | null
  onBattery?: () => void
  batteryColor?: string
  h?: number
  className?: string
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const shared = { model, color, damage, highlight, onPart, h, uid }
  return (
    <div className={cn('flex items-center justify-center gap-5', className)}>
      <Phone side="back" {...shared} />
      <Phone side="front" {...shared} battery={battery} onBattery={onBattery} batteryColor={batteryColor} />
    </div>
  )
}
