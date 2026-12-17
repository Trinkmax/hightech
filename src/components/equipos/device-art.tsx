'use client'

// El dibujo de un equipo como elementos de React (el árbol lo arma
// lib/domain/device-art.ts, el mismo que va en las imágenes de presupuesto).
// Con `onPart`, cada zona (pantalla, tapa, cámara, marco, botones) se puede
// tocar; `highlight` marca la que se está mirando.

import { createElement, memo, useId, useMemo, type CSSProperties, type ReactNode } from 'react'
import { deviceArt, type ArtNode, type ArtSpec, type Part } from '@/lib/domain/device-art'
import { swatch } from '@/lib/domain/colors'
import { cn } from '@/lib/utils'

function render(node: ArtNode, key: string | number): ReactNode {
  return createElement(node.t, { key, ...node.a }, node.c?.map((c, i) => render(c, i)))
}

const MARK: Record<string, string | number> = { fill: 'var(--tint)', fillOpacity: 0.14, stroke: 'var(--tint)', strokeWidth: 3, strokeOpacity: 0.9 }

export const DeviceArt = memo(function DeviceArt({
  spec, className, style, onPart, highlight, label,
}: {
  spec: Omit<ArtSpec, 'id'>
  className?: string
  style?: CSSProperties
  onPart?: (part: Part) => void
  highlight?: Part | null
  label?: string
}) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const key = JSON.stringify(spec)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const art = useMemo(() => deviceArt({ ...spec, id: `eq${uid}` }), [key, uid])
  return (
    <svg viewBox={`0 0 ${art.w} ${art.h}`} className={cn('block', className)} style={style} role="img" aria-label={label ?? spec.model ?? 'Equipo'}>
      <defs>{art.defs.map(render)}</defs>
      {art.body.map(render)}
      {highlight && art.hits.filter((h) => h.part === highlight).map(({ node }, i) => (
        <g key={`mark-${i}`} className="pointer-events-none animate-fade">
          {createElement(node.t, highlight === 'frame' ? { ...node.a, ...MARK, fill: 'none', strokeWidth: 5 } : { ...node.a, ...MARK }, node.c?.map((c, j) => createElement(c.t, { key: j, ...c.a, ...MARK })))}
        </g>
      ))}
      {onPart && art.hits.map(({ part, node }, i) => (
        <g key={`hit-${i}`} className="device-hit" data-part={part} onClick={() => onPart(part)} style={{ pointerEvents: 'all' }}>
          {render(node, 0)}
        </g>
      ))}
    </svg>
  )
})

/** Un equipo chiquito (listas, tarjetas, presupuestos): de atrás y en su color. */
export function DeviceThumb({ model, color, category, className, view = 'back' }: { model?: string | null; color?: string | null; category?: ArtSpec['category']; className?: string; view?: 'back' | 'front' }) {
  return <DeviceArt spec={{ model, category, color: swatch(color), view }} className={cn('h-10 w-auto', className)} label={model ?? undefined} />
}
