// ⚠️ COPIA GENERADA de src/lib/domain/device-art.ts — no editar acá. Correr: npm run sync:shared
// =============================================================================
// Las siluetas de los equipos, en vector.
//
// PURO: arma un árbol de nodos SVG (sin React ni DOM) para un modelo, un color,
// una vista (frente o dorso) y los daños que tenga. El mismo árbol se dibuja:
//  · en la app, como elementos de React (components/equipos/device-art.tsx),
//    con zonas tocables por parte (pantalla, tapa, cámara, marco, botones);
//  · en las imágenes de presupuesto, serializado a SVG y pintado en un canvas.
// Así el iPhone que ve el vendedor en la tasación es el mismo que le llega al
// cliente en el presupuesto.
//
// No hay logos: la identidad la dan el módulo de cámara, la isla o la muesca y
// el color de cada modelo.
// =============================================================================

import { findModel, guessCategory, type CameraLayout, type DeviceCategory, type DeviceModel, type FrontLayout } from './devices.ts'

export type Part = 'screen' | 'back' | 'camera' | 'frame' | 'buttons'

export interface ArtNode {
  t: string
  /** Atributos en el estilo de React (strokeWidth); al serializar pasan a «stroke-width». */
  a?: Record<string, string | number>
  c?: ArtNode[]
}

export interface Art {
  w: number
  h: number
  defs: ArtNode[]
  body: ArtNode[]
  /** Zonas tocables, en el orden en que se apilan (la última queda arriba). */
  hits: { part: Part; node: ArtNode }[]
}

export interface Damage {
  screen?: 'detalles' | 'marcada' | 'manchas' | 'rota' | null
  back?: 'detalles' | 'rota' | null
  frame?: 'detalles' | 'golpes' | null
  lens?: boolean
}

export interface ArtSpec {
  /** El nombre del modelo («iPhone 15 Pro»). Si no está en el catálogo se dibuja la silueta de su categoría. */
  model?: string | null
  category?: DeviceCategory | null
  /** Un color CSS (#hex). Sin color, el de fábrica del modelo. */
  color?: string | null
  view?: 'back' | 'front'
  damage?: Damage
  /** Prefijo de los ids de los degradados: dos dibujos en la misma página no se pisan. */
  id?: string
}

// ── Colores ──────────────────────────────────────────────────────────────────
function rgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '')
  const full = h.length === 3 ? h.split('').map((x) => x + x).join('') : h.padEnd(6, '0').slice(0, 6)
  const n = Number.parseInt(full, 16)
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [128, 128, 128]
}
const toHex = (r: number, g: number, b: number) =>
  `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`

/** Mezcla dos colores: t = 0 es `a`, t = 1 es `b`. */
export function mix(a: string, b: string, t: number): string {
  const [r1, g1, b1] = rgb(a)
  const [r2, g2, b2] = rgb(b)
  return toHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t)
}
export const lighten = (c: string, t: number) => mix(c, '#ffffff', t)
export const darken = (c: string, t: number) => mix(c, '#000000', t)
/** Luminancia relativa (0 negro, 1 blanco). */
export function luminance(c: string): number {
  const [r, g, b] = rgb(c).map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const isLight = (c: string) => luminance(c) > 0.45

const HEX = /^#[0-9a-f]{3}([0-9a-f]{3})?$/i

// ── Piezas sueltas ───────────────────────────────────────────────────────────
const n = (t: string, a: ArtNode['a'] = {}, c?: ArtNode[]): ArtNode => ({ t, a, ...(c ? { c } : {}) })

function linear(id: string, stops: [number, string, number?][], x1 = 0, y1 = 0, x2 = 1, y2 = 1): ArtNode {
  return n('linearGradient', { id, x1, y1, x2, y2 }, stops.map(([o, c, op]) => n('stop', { offset: o, stopColor: c, ...(op !== undefined ? { stopOpacity: op } : {}) })))
}
function radial(id: string, stops: [number, string, number?][], cx = 0.5, cy = 0.5, r = 0.5): ArtNode {
  return n('radialGradient', { id, cx, cy, r }, stops.map(([o, c, op]) => n('stop', { offset: o, stopColor: c, ...(op !== undefined ? { stopOpacity: op } : {}) })))
}

/** Una lente: aro de metal, cuerpo negro, vidrio azulado y un brillo. */
function lens(cx: number, cy: number, r: number, id: (s: string) => string, broken = false): ArtNode[] {
  const out: ArtNode[] = [
    n('circle', { cx, cy: cy + r * 0.06, r: r * 1.04, fill: '#000', fillOpacity: 0.28 }),
    n('circle', { cx, cy, r, fill: `url(#${id('aro')})`, stroke: '#ffffff', strokeOpacity: 0.16, strokeWidth: 0.8 }),
    n('circle', { cx, cy, r: r * 0.8, fill: '#08090b' }),
    n('circle', { cx, cy, r: r * 0.62, fill: `url(#${id('vidrio')})` }),
    n('circle', { cx: cx + r * 0.06, cy: cy + r * 0.08, r: r * 0.28, fill: '#141a2a' }),
    n('circle', { cx: cx + r * 0.1, cy: cy + r * 0.12, r: r * 0.12, fill: '#6c4cff', fillOpacity: 0.35 }),
    n('ellipse', { cx: cx - r * 0.24, cy: cy - r * 0.28, rx: r * 0.17, ry: r * 0.1, fill: '#fff', fillOpacity: 0.55, transform: `rotate(-35 ${cx - r * 0.24} ${cy - r * 0.28})` }),
  ]
  if (broken) out.push(lensCrack(cx, cy, r, 0.9))
  return out
}

function lensCrack(cx: number, cy: number, r: number, width: number): ArtNode {
  const d = `M${cx - r * 0.7} ${cy - r * 0.2} L${cx - r * 0.1} ${cy + r * 0.05} L${cx + r * 0.35} ${cy - r * 0.55} M${cx - r * 0.1} ${cy + r * 0.05} L${cx + r * 0.15} ${cy + r * 0.7} M${cx - r * 0.1} ${cy + r * 0.05} L${cx + r * 0.72} ${cy + r * 0.15}`
  return n('path', { d, fill: 'none', stroke: '#fff', strokeOpacity: 0.85, strokeWidth: width, strokeLinecap: 'round' })
}

const flash = (cx: number, cy: number, r: number): ArtNode[] => [
  n('circle', { cx, cy, r, fill: '#e9e3d0', stroke: '#000', strokeOpacity: 0.25, strokeWidth: 0.8 }),
  n('circle', { cx, cy, r: r * 0.55, fill: '#f8f3e2' }),
]
const dot = (cx: number, cy: number, r: number, fill = '#0c0c0e'): ArtNode => n('circle', { cx, cy, r, fill })

/**
 * Una telaraña de vidrio roto: rayos quebrados y anillos cortados. Determinística (mismo dibujo siempre).
 * `bold`: más grosor y astillas que brillan, para que se vea encima de una foto.
 */
function crack(cx: number, cy: number, reach: number, opacity = 0.8, bold = false): ArtNode[] {
  const rays: string[] = []
  const angles = [8, 47, 83, 121, 158, 197, 236, 268, 304, 337]
  angles.forEach((deg, i) => {
    const len = reach * (0.75 + ((i * 37) % 30) / 100)
    let x = cx
    let y = cy
    let d = `M${cx} ${cy}`
    for (let s = 1; s <= 4; s++) {
      const a = ((deg + ((i * 13 + s * 29) % 22) - 11) * Math.PI) / 180
      x = cx + Math.cos(a) * (len * s) / 4
      y = cy + Math.sin(a) * (len * s) / 4
      d += ` L${x.toFixed(1)} ${y.toFixed(1)}`
    }
    rays.push(d)
  })
  const rings: string[] = []
  for (const k of [0.22, 0.42]) {
    angles.forEach((deg, i) => {
      if (i % 2 === (k > 0.3 ? 1 : 0)) return
      const a1 = (deg * Math.PI) / 180
      const a2 = ((angles[(i + 1) % angles.length] + (i === angles.length - 1 ? 360 : 0)) * Math.PI) / 180
      const r = reach * k * (1 + (i % 3) * 0.08)
      rings.push(`M${(cx + Math.cos(a1) * r).toFixed(1)} ${(cy + Math.sin(a1) * r).toFixed(1)} L${(cx + Math.cos(a2) * r * 0.96).toFixed(1)} ${(cy + Math.sin(a2) * r * 0.96).toFixed(1)}`)
    })
  }
  const all = [...rays, ...rings].join(' ')
  const chips: ArtNode[] = []
  if (bold) {
    angles.forEach((deg, i) => {
      const a1 = (deg * Math.PI) / 180
      const a2 = ((angles[(i + 1) % angles.length] + (i === angles.length - 1 ? 360 : 0)) * Math.PI) / 180
      const r1 = reach * (0.2 + ((i * 41) % 17) / 100)
      const r2 = reach * (0.18 + ((i * 23) % 19) / 100)
      chips.push(n('path', {
        d: `M${cx} ${cy} L${(cx + Math.cos(a1) * r1).toFixed(1)} ${(cy + Math.sin(a1) * r1).toFixed(1)} L${(cx + Math.cos(a2) * r2).toFixed(1)} ${(cy + Math.sin(a2) * r2).toFixed(1)} Z`,
        fill: i % 3 === 1 ? '#000' : '#fff', fillOpacity: i % 3 === 1 ? 0.28 : 0.1 + ((i * 7) % 5) * 0.05,
      }))
    })
  }
  return [
    ...chips,
    n('path', { d: all, fill: 'none', stroke: '#000', strokeOpacity: opacity * (bold ? 0.55 : 0.35), strokeWidth: bold ? 3 : 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', transform: 'translate(0.7 0.9)' }),
    n('path', { d: all, fill: 'none', stroke: '#fff', strokeOpacity: opacity, strokeWidth: bold ? 1.7 : 0.95, strokeLinecap: 'round', strokeLinejoin: 'round' }),
    n('circle', { cx, cy, r: bold ? 4.4 : 3.2, fill: '#fff', fillOpacity: opacity * 0.9 }),
  ]
}

/** Rayones finos y paralelos, como los que deja un bolsillo con llaves. */
function scratches(x: number, y: number, w: number, h: number, count: number, opacity: number, width = 0.7): ArtNode {
  let d = ''
  for (let i = 0; i < count; i++) {
    const sx = x + ((i * 47) % 100) / 100 * w
    const sy = y + ((i * 71 + 13) % 100) / 100 * h
    const len = 18 + ((i * 29) % 30)
    const a = ((-28 + ((i * 17) % 18)) * Math.PI) / 180
    d += `M${sx.toFixed(1)} ${sy.toFixed(1)} l${(Math.cos(a) * len).toFixed(1)} ${(Math.sin(a) * len).toFixed(1)} `
  }
  return n('path', { d, fill: 'none', stroke: '#fff', strokeOpacity: opacity, strokeWidth: width, strokeLinecap: 'round' })
}

// ── iPhone ───────────────────────────────────────────────────────────────────
const PW = 220
const PH = 452

/** Las zonas que se pueden tocar en un teléfono, en el orden en que se apilan. */
function phoneHits(camera: CameraLayout, view: 'back' | 'front', R: number): Art['hits'] {
  const clear = { fill: 'transparent' }
  const hits: Art['hits'] = [
    { part: 'frame', node: n('rect', { x: 2, y: 2, width: PW - 4, height: PH - 4, rx: R + 8, ...clear, stroke: 'transparent', strokeWidth: 22 }) },
    { part: 'buttons', node: n('g', {}, [n('rect', { x: 0, y: 84, width: 18, height: 150, ...clear }), n('rect', { x: PW - 18, y: 84, width: 18, height: 150, ...clear })]) },
  ]
  if (view === 'front') return [...hits, { part: 'screen', node: n('rect', { x: 20, y: 20, width: PW - 40, height: PH - 40, rx: R - 9, ...clear }) }]
  const cam = camera === 'plateau' || camera === 'bar'
    ? n('rect', { x: 14, y: 14, width: PW - 28, height: camera === 'bar' ? 80 : 126, rx: 30, ...clear })
    : n('rect', { x: 18, y: 18, width: camera === 'pro' ? 112 : camera === 'se' ? 50 : 94, height: camera === 'pill' ? 110 : camera === 'pro' ? 112 : 94, rx: 24, ...clear })
  return [...hits, { part: 'back', node: n('rect', { x: 18, y: 150, width: PW - 36, height: PH - 170, rx: 26, ...clear }) }, { part: 'camera', node: cam }]
}

/** Dónde está la lente principal de cada cámara (para rajarla en la foto). */
const MAIN_LENS: Record<CameraLayout, [cx: number, cy: number, r: number]> = {
  pro: [51, 51, 20], plateau: [50, 51, 21], bar: [53, 52, 21], pill: [48, 48, 19], 'dual-v': [47, 47, 18], 'dual-d': [44, 44, 18], single: [46, 47, 20], se: [40, 40, 13],
}

/** El cuerpo del teléfono dentro del dibujo: con esto la capa de daños calza justo sobre la foto. */
export const PHONE_BODY = { x: 9, y: 9, w: PW - 18, h: PH - 18 }

/**
 * Sólo los daños y las zonas tocables, para ponerlos encima de la foto real
 * (components/equipos/inspector.tsx). Mismas medidas que el dibujo.
 */
export function phoneOverlay(spec: { model?: string | null; view: 'back' | 'front'; damage?: Damage; id?: string }): Art {
  const camera = findModel(spec.model)?.camera ?? 'dual-d'
  const dmg = spec.damage ?? {}
  const prefix = (spec.id ?? 'capa').replace(/[^a-zA-Z0-9_-]/g, '')
  const id = (s: string) => `${prefix}-${s}`
  const R = 36
  const defs: ArtNode[] = [
    radial(id('mancha'), [[0, '#000', 0.95], [0.6, '#000', 0.7], [1, '#000', 0]], 0.5, 0.5, 0.5),
    n('clipPath', { id: id('cuerpo') }, [n('rect', { x: 12, y: 12, width: PW - 24, height: PH - 24, rx: R })]),
    n('clipPath', { id: id('pantalla') }, [n('rect', { x: 18, y: 18, width: PW - 36, height: PH - 36, rx: R - 6 })]),
  ]
  const harm: ArtNode[] = []
  if (spec.view === 'back') {
    if (dmg.back === 'detalles') harm.push(scratches(34, 170, 150, 220, 9, 0.75, 1.5))
    if (dmg.back === 'rota') harm.push(...crack(132, 300, 130, 0.9, true))
    if (dmg.lens) harm.push(lensCrack(...MAIN_LENS[camera], 2))
  } else {
    if (dmg.screen === 'detalles') harm.push(scratches(40, 110, 140, 250, 6, 0.8, 1.5))
    if (dmg.screen === 'marcada') harm.push(scratches(30, 70, 160, 330, 15, 0.85, 1.6))
    if (dmg.screen === 'manchas') {
      harm.push(n('ellipse', { cx: 140, cy: 300, rx: 62, ry: 76, fill: `url(#${id('mancha')})` }))
      harm.push(n('rect', { x: 64, y: 18, width: 3, height: PH - 36, fill: '#39ff88', fillOpacity: 0.95 }))
      harm.push(n('rect', { x: 152, y: 18, width: 2, height: PH - 36, fill: '#ff4fd8', fillOpacity: 0.85 }))
    }
    if (dmg.screen === 'rota') harm.push(...crack(138, 300, 170, 0.95, true))
  }
  const body: ArtNode[] = harm.length ? [n('g', { clipPath: `url(#${id(spec.view === 'back' ? 'cuerpo' : 'pantalla')})` }, harm)] : []
  // El marco: rayitas o golpes, en una esquina de cada lado.
  if (dmg.frame === 'detalles') {
    body.push(n('path', { d: `M12 ${PH - 78} l0 16 M${PW - 12} 120 l0 12 M64 ${PH - 11} l16 0`, stroke: '#fff', strokeOpacity: 0.95, strokeWidth: 3, strokeLinecap: 'round' }))
  }
  if (dmg.frame === 'golpes') {
    const d = `M11 ${PH - 66} q2 14 12 26 M${PW - 36} 12 q13 3 22 17`
    body.push(n('path', { d, fill: 'none', stroke: '#000', strokeOpacity: 0.6, strokeWidth: 8, strokeLinecap: 'round' }))
    body.push(n('path', { d, fill: 'none', stroke: '#d9d4cc', strokeWidth: 3.4, strokeLinecap: 'round', strokeDasharray: '7 3 4 2' }))
  }
  return { w: PW, h: PH, defs, body, hits: phoneHits(camera, spec.view, R) }
}

function defaultColor(model: DeviceModel | null, category: DeviceCategory): string {
  if (model?.camera === 'pro' || model?.camera === 'plateau') return '#bdb6aa'
  if (category === 'airpods' || category === 'console') return '#f4f4f2'
  if (category === 'mac' || category === 'ipad') return '#dfe0e2'
  return '#2b2b2e'
}

function frameColor(body: string, kind: DeviceModel['frame']): string {
  if (kind === 'titanium') return mix(body, '#8d8a84', 0.55)
  if (kind === 'steel') return mix(body, '#ffffff', 0.18)
  return isLight(body) ? darken(body, 0.12) : lighten(body, 0.1)
}

function phone(model: DeviceModel | null, color: string, view: 'back' | 'front', dmg: Damage, id: (s: string) => string): Art {
  const camera: CameraLayout = model?.camera ?? 'dual-d'
  const front: FrontLayout = model?.front ?? 'island'
  const home = front === 'home'
  const R = home ? 30 : 36
  const light = isLight(color)
  const frame = frameColor(color, model?.frame)
  const defs: ArtNode[] = [
    linear(id('cuerpo'), [[0, lighten(color, light ? 0.06 : 0.16)], [0.55, color], [1, darken(color, light ? 0.1 : 0.2)]]),
    linear(id('marco'), [[0, lighten(frame, 0.35)], [0.5, frame], [1, darken(frame, 0.25)]], 0, 0, 1, 0),
    linear(id('modulo'), [[0, lighten(color, light ? 0.1 : 0.2)], [1, darken(color, light ? 0.06 : 0.1)]]),
    linear(id('aro'), [[0, '#5a5a5e'], [0.5, '#232326'], [1, '#0e0e10']]),
    radial(id('vidrio'), [[0, '#2b3b66'], [0.55, '#0d1220'], [1, '#040507']], 0.42, 0.38, 0.6),
    linear(id('brillo'), [[0, '#ffffff', 0.16], [0.45, '#ffffff', 0.02], [1, '#ffffff', 0]], 0, 0, 1, 1),
    radial(id('fondo1'), [[0, '#7b5cff', 0.95], [1, '#7b5cff', 0]], 0.25, 0.2, 0.6),
    radial(id('fondo2'), [[0, '#ff5fa2', 0.85], [1, '#ff5fa2', 0]], 0.85, 0.75, 0.55),
    radial(id('fondo3'), [[0, '#2fd2ff', 0.8], [1, '#2fd2ff', 0]], 0.2, 0.95, 0.5),
    radial(id('mancha'), [[0, '#000', 0.92], [0.6, '#000', 0.55], [1, '#000', 0]], 0.5, 0.5, 0.5),
    // Los daños no se salen del vidrio.
    n('clipPath', { id: id('vidrio-atras') }, [n('rect', { x: 12.5, y: 12.5, width: PW - 25, height: PH - 25, rx: R - 2.5 })]),
    n('clipPath', { id: id('vidrio-frente') }, [n('rect', { x: home ? 20 : 19, y: home ? 66 : 20, width: PW - (home ? 40 : 38), height: home ? PH - 132 : PH - 40, rx: home ? 4 : R - 9 })]),
  ]
  const body: ArtNode[] = []
  const hits: Art['hits'] = []

  // Botones (desde atrás, el de encendido queda a la izquierda).
  const left = view === 'back' ? 'power' : 'volume'
  const side = (x: number, y: number, h: number) => n('rect', { x, y, width: 5, height: h, rx: 2.5, fill: darken(frame, 0.08) })
  const volumeX = left === 'volume' ? 6 : PW - 11
  const powerX = left === 'volume' ? PW - 11 : 6
  const buttons = [
    side(volumeX, 92, home ? 18 : 24),
    side(volumeX, 132, 42),
    side(volumeX, 184, 42),
    side(powerX, 146, 64),
  ]
  if (model && model.year >= 2024 && !home && camera !== 'single') buttons.push(side(powerX, 280, 34))
  body.push(n('g', {}, buttons))

  // Cuerpo con marco.
  body.push(n('rect', { x: 9, y: 9, width: PW - 18, height: PH - 18, rx: R + 1, fill: `url(#${id('marco')})` }))
  body.push(n('rect', { x: 12.5, y: 12.5, width: PW - 25, height: PH - 25, rx: R - 2.5, fill: view === 'back' ? `url(#${id('cuerpo')})` : '#050506' }))
  body.push(n('rect', { x: 12.5, y: 12.5, width: PW - 25, height: PH - 25, rx: R - 2.5, fill: 'none', stroke: '#000', strokeOpacity: 0.22, strokeWidth: 1 }))

  if (view === 'back') {
    // El vidrio de atrás con su reflejo.
    body.push(n('path', { d: `M12.5 ${R + 12.5} Q12.5 12.5 ${R + 12.5} 12.5 L${PW * 0.78} 12.5 L12.5 ${PH * 0.62} Z`, fill: `url(#${id('brillo')})` }))
    const mod: ArtNode[] = []
    const lensBroken = !!dmg.lens
    if (camera === 'pro') {
      const x = 24, y = 24, s = 100
      mod.push(n('rect', { x: x + 1, y: y + 2, width: s, height: s, rx: 30, fill: '#000', fillOpacity: 0.22 }))
      mod.push(n('rect', { x, y, width: s, height: s, rx: 30, fill: `url(#${id('modulo')})`, stroke: '#fff', strokeOpacity: light ? 0.5 : 0.12, strokeWidth: 0.8 }))
      mod.push(...lens(x + 29, y + 29, 20, id, lensBroken), ...lens(x + 29, y + 71, 20, id), ...lens(x + 70, y + 50, 20, id))
      mod.push(...flash(x + 75, y + 20, 7.5), dot(x + 76, y + 80, 7, '#1d1d20'), dot(x + 52, y + 50, 2.2, darken(color, 0.4)))
    } else if (camera === 'plateau') {
      // La meseta de aluminio de lado a lado; abajo, el vidrio para MagSafe.
      body.push(n('rect', { x: 26, y: 158, width: PW - 52, height: PH - 186, rx: 26, fill: lighten(color, light ? 0.04 : 0.07), fillOpacity: 0.9 }))
      mod.push(n('path', { d: `M12.5 ${R + 12.5} Q12.5 12.5 ${R + 12.5} 12.5 L${PW - R - 12.5} 12.5 Q${PW - 12.5} 12.5 ${PW - 12.5} ${R + 12.5} L${PW - 12.5} 112 Q${PW - 12.5} 138 ${PW - 38} 138 L38 138 Q12.5 138 12.5 112 Z`, fill: '#000', fillOpacity: 0.18, transform: 'translate(0 2)' }))
      mod.push(n('path', { d: `M12.5 ${R + 12.5} Q12.5 12.5 ${R + 12.5} 12.5 L${PW - R - 12.5} 12.5 Q${PW - 12.5} 12.5 ${PW - 12.5} ${R + 12.5} L${PW - 12.5} 112 Q${PW - 12.5} 138 ${PW - 38} 138 L38 138 Q12.5 138 12.5 112 Z`, fill: `url(#${id('modulo')})` }))
      mod.push(...lens(54, 52, 22, id, lensBroken), ...lens(54, 102, 22, id), ...lens(98, 77, 22, id))
      mod.push(...flash(172, 52, 8), dot(172, 100, 8, '#1d1d20'), dot(140, 77, 2.4, darken(color, 0.4)))
    } else if (camera === 'bar') {
      mod.push(n('rect', { x: 18, y: 22, width: PW - 36, height: 64, rx: 32, fill: '#000', fillOpacity: 0.18, transform: 'translate(0 2)' }))
      mod.push(n('rect', { x: 18, y: 22, width: PW - 36, height: 64, rx: 32, fill: `url(#${id('modulo')})`, stroke: '#fff', strokeOpacity: light ? 0.5 : 0.14, strokeWidth: 0.8 }))
      mod.push(...lens(52, 54, 21, id, lensBroken), dot(96, 54, 7, '#101012'), ...flash(158, 54, 7), dot(180, 54, 2, darken(color, 0.4)))
    } else if (camera === 'pill') {
      mod.push(n('rect', { x: 27, y: 25, width: 44, height: 94, rx: 22, fill: '#000', fillOpacity: 0.2, transform: 'translate(0 2)' }))
      mod.push(n('rect', { x: 27, y: 25, width: 44, height: 94, rx: 22, fill: `url(#${id('modulo')})`, stroke: '#fff', strokeOpacity: light ? 0.5 : 0.12, strokeWidth: 0.8 }))
      mod.push(...lens(49, 48, 17, id, lensBroken), ...lens(49, 96, 17, id), ...flash(88, 36, 6.5), dot(88, 56, 1.8, darken(color, 0.4)))
    } else if (camera === 'dual-v' || camera === 'dual-d') {
      const x = 24, y = 24, s = 80
      mod.push(n('rect', { x: x + 1, y: y + 2, width: s, height: s, rx: 24, fill: '#000', fillOpacity: 0.2 }))
      mod.push(n('rect', { x, y, width: s, height: s, rx: 24, fill: `url(#${id('modulo')})`, stroke: '#fff', strokeOpacity: light ? 0.5 : 0.12, strokeWidth: 0.8 }))
      if (camera === 'dual-v') mod.push(...lens(x + 25, y + 25, 17, id, lensBroken), ...lens(x + 25, y + 57, 17, id), ...flash(x + 58, y + 24, 6.5), dot(x + 58, y + 57, 1.8, darken(color, 0.4)))
      else mod.push(...lens(x + 25, y + 25, 17, id, lensBroken), ...lens(x + 55, y + 55, 17, id), ...flash(x + 58, y + 22, 6.5), dot(x + 22, y + 58, 1.8, darken(color, 0.4)))
    } else if (camera === 'single') {
      mod.push(n('rect', { x: 25, y: 26, width: 52, height: 52, rx: 18, fill: '#000', fillOpacity: 0.2, transform: 'translate(0 2)' }))
      mod.push(n('rect', { x: 25, y: 26, width: 52, height: 52, rx: 18, fill: `url(#${id('modulo')})`, stroke: '#fff', strokeOpacity: light ? 0.5 : 0.12, strokeWidth: 0.8 }))
      mod.push(...lens(51, 52, 17, id, lensBroken), ...flash(90, 34, 6))
    } else {
      // SE: lente sin módulo y el flash abajo.
      mod.push(...lens(40, 40, 13, id, lensBroken), dot(40, 61, 1.8, darken(color, 0.4)), ...flash(40, 76, 6))
    }
    body.push(n('g', {}, mod))

    if (dmg.back === 'detalles') body.push(n('g', { clipPath: `url(#${id('vidrio-atras')})` }, [scratches(40, 170, 140, 220, 7, 0.35)]))
    if (dmg.back === 'rota') body.push(n('g', { clipPath: `url(#${id('vidrio-atras')})` }, crack(128, 292, 120, 0.75)))
  } else {
    // Frente: la pantalla con un fondo de colores (para que se vean las rayas y las manchas).
    const top = home ? 66 : 20
    const bottom = home ? PH - 66 : PH - 20
    const sx = home ? 20 : 19
    const screen = { x: sx, y: top, width: PW - sx * 2, height: bottom - top, rx: home ? 4 : R - 9 }
    body.push(n('rect', { ...screen, fill: '#0b1026' }))
    body.push(n('rect', { ...screen, fill: `url(#${id('fondo1')})` }))
    body.push(n('rect', { ...screen, fill: `url(#${id('fondo2')})` }))
    body.push(n('rect', { ...screen, fill: `url(#${id('fondo3')})` }))
    // La hora, dibujada (sin letras: el dibujo no depende de una fuente).
    body.push(n('rect', { x: PW / 2 - 34, y: top + (home ? 40 : 74), width: 68, height: 22, rx: 11, fill: '#fff', fillOpacity: 0.85 }))
    body.push(n('rect', { x: PW / 2 - 22, y: top + (home ? 70 : 104), width: 44, height: 6, rx: 3, fill: '#fff', fillOpacity: 0.55 }))
    if (front === 'island') body.push(n('rect', { x: PW / 2 - 26, y: 30, width: 52, height: 15, rx: 7.5, fill: '#000' }))
    if (front === 'notch') body.push(n('path', { d: `M${PW / 2 - 46} 19 L${PW / 2 + 46} 19 L${PW / 2 + 46} 26 Q${PW / 2 + 46} 40 ${PW / 2 + 32} 40 L${PW / 2 - 32} 40 Q${PW / 2 - 46} 40 ${PW / 2 - 46} 26 Z`, fill: '#000' }))
    if (home) {
      body.push(n('rect', { x: PW / 2 - 18, y: 34, width: 36, height: 5, rx: 2.5, fill: '#1b1b1d' }), dot(PW / 2 - 32, 36.5, 3.5, '#151517'))
      body.push(n('circle', { cx: PW / 2, cy: PH - 36, r: 17, fill: '#0a0a0b', stroke: lighten(frame, 0.1), strokeWidth: 1.4 }))
    }
    const harm: ArtNode[] = []
    if (dmg.screen === 'detalles') harm.push(scratches(40, 120, 140, 240, 5, 0.45))
    if (dmg.screen === 'marcada') harm.push(scratches(30, 80, 160, 320, 12, 0.6))
    if (dmg.screen === 'manchas') {
      harm.push(n('ellipse', { cx: 138, cy: 300, rx: 62, ry: 76, fill: `url(#${id('mancha')})` }))
      harm.push(n('rect', { x: 68, y: top, width: 2, height: bottom - top, fill: '#39ff88', fillOpacity: 0.85 }))
      harm.push(n('rect', { x: 152, y: top, width: 1.4, height: bottom - top, fill: '#ff4fd8', fillOpacity: 0.7 }))
    }
    if (dmg.screen === 'rota') harm.push(...crack(140, 300, 150, 0.85))
    if (harm.length) body.push(n('g', { clipPath: `url(#${id('vidrio-frente')})` }, harm))
  }

  // Marcas en el marco: rayitas claras o golpes oscuros en las esquinas.
  if (dmg.frame === 'detalles') {
    body.push(n('path', { d: `M14 ${PH - 70} l0 14 M${PW - 14} 120 l0 10 M60 ${PH - 13} l14 0`, stroke: '#fff', strokeOpacity: 0.8, strokeWidth: 1.6, strokeLinecap: 'round' }))
  }
  if (dmg.frame === 'golpes') {
    body.push(n('path', { d: `M14 ${PH - 52} q4 10 14 16 M${PW - 30} 14 q10 3 16 12`, fill: 'none', stroke: darken(frame, 0.55), strokeWidth: 3.4, strokeLinecap: 'round' }))
    body.push(n('circle', { cx: 18, cy: PH - 40, r: 3, fill: lighten(frame, 0.5) }))
  }

  hits.push(...phoneHits(camera, view, R))
  return { w: PW, h: PH, defs, body, hits }
}

// ── Otros equipos ────────────────────────────────────────────────────────────
function tablet(color: string, view: 'back' | 'front', dmg: Damage, id: (s: string) => string): Art {
  const W = 320
  const H = 430
  const light = isLight(color)
  const defs = [
    linear(id('cuerpo'), [[0, lighten(color, 0.12)], [1, darken(color, light ? 0.12 : 0.2)]]),
    linear(id('aro'), [[0, '#5a5a5e'], [1, '#0e0e10']]),
    radial(id('vidrio'), [[0, '#2b3b66'], [1, '#040507']], 0.42, 0.38, 0.6),
    radial(id('fondo1'), [[0, '#5d7bff', 0.9], [1, '#5d7bff', 0]], 0.2, 0.15, 0.7),
    radial(id('fondo2'), [[0, '#ffb35c', 0.8], [1, '#ffb35c', 0]], 0.9, 0.9, 0.6),
  ]
  const body: ArtNode[] = [
    n('rect', { x: 8, y: 8, width: W - 16, height: H - 16, rx: 30, fill: darken(color, 0.15) }),
    n('rect', { x: 10, y: 10, width: W - 20, height: H - 20, rx: 28, fill: view === 'back' ? `url(#${id('cuerpo')})` : '#050506' }),
  ]
  if (view === 'back') {
    body.push(n('rect', { x: 22, y: 22, width: 46, height: 46, rx: 14, fill: lighten(color, 0.06), stroke: '#000', strokeOpacity: 0.15 }))
    body.push(...lens(45, 45, 14, id, !!dmg.lens))
    if (dmg.back === 'rota') body.push(...crack(170, 250, 120, 0.7))
    if (dmg.back === 'detalles') body.push(scratches(60, 140, 200, 220, 8, 0.4))
  } else {
    body.push(n('rect', { x: 22, y: 22, width: W - 44, height: H - 44, rx: 18, fill: '#0b1026' }))
    body.push(n('rect', { x: 22, y: 22, width: W - 44, height: H - 44, rx: 18, fill: `url(#${id('fondo1')})` }))
    body.push(n('rect', { x: 22, y: 22, width: W - 44, height: H - 44, rx: 18, fill: `url(#${id('fondo2')})` }))
    body.push(dot(W / 2, 15, 2.6, '#1b1b1e'))
    if (dmg.screen === 'rota') body.push(...crack(200, 270, 170, 0.85))
    if (dmg.screen === 'manchas') body.push(n('rect', { x: 120, y: 22, width: 2, height: H - 44, fill: '#39ff88', fillOpacity: 0.8 }))
    if (dmg.screen === 'marcada' || dmg.screen === 'detalles') body.push(scratches(60, 90, 220, 280, dmg.screen === 'marcada' ? 12 : 6, 0.5))
  }
  const hits: Art['hits'] = [
    { part: 'frame', node: n('rect', { x: 2, y: 2, width: W - 4, height: H - 4, rx: 34, fill: 'transparent', stroke: 'transparent', strokeWidth: 20 }) },
    view === 'back'
      ? { part: 'back', node: n('rect', { x: 20, y: 90, width: W - 40, height: H - 110, rx: 24, fill: 'transparent' }) }
      : { part: 'screen', node: n('rect', { x: 22, y: 22, width: W - 44, height: H - 44, rx: 18, fill: 'transparent' }) },
  ]
  if (view === 'back') hits.push({ part: 'camera', node: n('rect', { x: 16, y: 16, width: 60, height: 60, rx: 16, fill: 'transparent' }) })
  return { w: W, h: H, defs, body, hits }
}

function laptop(color: string, dmg: Damage, id: (s: string) => string): Art {
  const W = 460
  const H = 300
  const defs = [
    linear(id('base'), [[0, lighten(color, 0.18)], [1, darken(color, 0.2)]], 0, 0, 0, 1),
    radial(id('fondo1'), [[0, '#ff7a59', 0.9], [1, '#ff7a59', 0]], 0.2, 0.2, 0.7),
    radial(id('fondo2'), [[0, '#6f5cff', 0.95], [1, '#6f5cff', 0]], 0.85, 0.8, 0.7),
  ]
  const body: ArtNode[] = [
    n('rect', { x: 52, y: 8, width: W - 104, height: 240, rx: 16, fill: darken(color, 0.25) }),
    n('rect', { x: 55, y: 11, width: W - 110, height: 234, rx: 14, fill: '#060607' }),
    n('rect', { x: 66, y: 22, width: W - 132, height: 214, rx: 6, fill: '#100c24' }),
    n('rect', { x: 66, y: 22, width: W - 132, height: 214, rx: 6, fill: `url(#${id('fondo1')})` }),
    n('rect', { x: 66, y: 22, width: W - 132, height: 214, rx: 6, fill: `url(#${id('fondo2')})` }),
    n('rect', { x: W / 2 - 28, y: 11, width: 56, height: 11, rx: 5, fill: '#060607' }),
    n('path', { d: `M14 252 L${W - 14} 252 L${W - 4} 268 Q${W - 4} 282 ${W - 22} 282 L22 282 Q4 282 4 268 Z`, fill: `url(#${id('base')})` }),
    n('rect', { x: W / 2 - 40, y: 252, width: 80, height: 7, rx: 3.5, fill: darken(color, 0.25) }),
  ]
  if (dmg.screen === 'rota') body.push(...crack(260, 130, 150, 0.85))
  if (dmg.screen === 'manchas') body.push(n('rect', { x: 180, y: 22, width: 2, height: 214, fill: '#39ff88', fillOpacity: 0.8 }))
  if (dmg.screen === 'marcada' || dmg.screen === 'detalles') body.push(scratches(90, 40, 280, 180, dmg.screen === 'marcada' ? 10 : 5, 0.5))
  if (dmg.frame === 'golpes') body.push(n('path', { d: `M20 280 q8 -6 20 -2`, fill: 'none', stroke: darken(color, 0.6), strokeWidth: 3, strokeLinecap: 'round' }))
  return {
    w: W, h: H, defs, body,
    hits: [
      { part: 'frame', node: n('path', { d: `M4 250 L${W - 4} 250 L${W - 4} 290 L4 290 Z`, fill: 'transparent' }) },
      { part: 'screen', node: n('rect', { x: 52, y: 8, width: W - 104, height: 240, rx: 16, fill: 'transparent' }) },
    ],
  }
}

function watch(color: string, ultra: boolean, dmg: Damage, id: (s: string) => string): Art {
  const W = 220
  const H = 330
  const band = ultra ? '#d26a2c' : mix(color, '#2c2c30', 0.55)
  const defs = [
    linear(id('caja'), [[0, lighten(color, 0.3)], [0.5, color], [1, darken(color, 0.3)]], 0, 0, 1, 1),
  ]
  const rx = ultra ? 34 : 46
  const body: ArtNode[] = [
    n('rect', { x: 62, y: 0, width: 96, height: 92, rx: 14, fill: band }),
    n('rect', { x: 62, y: H - 92, width: 96, height: 92, rx: 14, fill: band }),
    n('rect', { x: 36, y: 62, width: 148, height: 206, rx, fill: `url(#${id('caja')})` }),
    n('rect', { x: 46, y: 72, width: 128, height: 186, rx: rx - 10, fill: '#030304' }),
    // Los anillos de actividad.
    n('circle', { cx: 110, cy: 165, r: 44, fill: 'none', stroke: '#ff2d55', strokeOpacity: 0.25, strokeWidth: 10 }),
    n('path', { d: 'M110 121 A44 44 0 1 1 69 182', fill: 'none', stroke: '#ff2d55', strokeWidth: 10, strokeLinecap: 'round' }),
    n('circle', { cx: 110, cy: 165, r: 31, fill: 'none', stroke: '#a4ff3c', strokeOpacity: 0.25, strokeWidth: 10 }),
    n('path', { d: 'M110 134 A31 31 0 1 1 82 152', fill: 'none', stroke: '#a4ff3c', strokeWidth: 10, strokeLinecap: 'round' }),
    n('circle', { cx: 110, cy: 165, r: 18, fill: 'none', stroke: '#3de0ff', strokeOpacity: 0.25, strokeWidth: 10 }),
    n('path', { d: 'M110 147 A18 18 0 0 1 128 165', fill: 'none', stroke: '#3de0ff', strokeWidth: 10, strokeLinecap: 'round' }),
    n('rect', { x: 182, y: 118, width: 12, height: 34, rx: 5, fill: darken(color, 0.15) }),
    n('rect', { x: 184, y: 172, width: 7, height: 46, rx: 3.5, fill: darken(color, 0.2) }),
  ]
  if (ultra) body.push(n('rect', { x: 28, y: 120, width: 9, height: 40, rx: 4, fill: '#ff6b22' }))
  if (dmg.screen === 'rota') body.push(...crack(124, 150, 90, 0.85))
  if (dmg.screen === 'marcada' || dmg.screen === 'detalles') body.push(scratches(60, 90, 100, 150, dmg.screen === 'marcada' ? 9 : 4, 0.55))
  return {
    w: W, h: H, defs, body,
    hits: [
      { part: 'frame', node: n('rect', { x: 30, y: 56, width: 172, height: 218, rx: rx + 6, fill: 'transparent', stroke: 'transparent', strokeWidth: 16 }) },
      { part: 'screen', node: n('rect', { x: 46, y: 72, width: 128, height: 186, rx: rx - 10, fill: 'transparent' }) },
    ],
  }
}

function buds(color: string, max: boolean, id: (s: string) => string): Art {
  const W = 260
  const H = 220
  if (max) {
    const defs = [linear(id('copa'), [[0, lighten(color, 0.25)], [1, darken(color, 0.2)]])]
    return {
      w: W, h: H, defs,
      body: [
        n('path', { d: 'M52 120 Q52 22 130 22 Q208 22 208 120', fill: 'none', stroke: darken(color, 0.25), strokeWidth: 16, strokeLinecap: 'round' }),
        n('path', { d: 'M60 112 Q60 34 130 34 Q200 34 200 112', fill: 'none', stroke: lighten(color, 0.4), strokeWidth: 5, strokeOpacity: 0.7 }),
        n('rect', { x: 18, y: 104, width: 70, height: 104, rx: 32, fill: `url(#${id('copa')})` }),
        n('rect', { x: 172, y: 104, width: 70, height: 104, rx: 32, fill: `url(#${id('copa')})` }),
        n('rect', { x: 34, y: 118, width: 38, height: 76, rx: 18, fill: darken(color, 0.3), fillOpacity: 0.55 }),
        n('rect', { x: 188, y: 118, width: 38, height: 76, rx: 18, fill: darken(color, 0.3), fillOpacity: 0.55 }),
      ],
      hits: [],
    }
  }
  const defs = [linear(id('estuche'), [[0, '#ffffff'], [1, '#dcdcd8']], 0, 0, 0, 1)]
  return {
    w: W, h: H, defs,
    body: [
      n('rect', { x: 40, y: 36, width: 180, height: 150, rx: 54, fill: '#000', fillOpacity: 0.12, transform: 'translate(0 4)' }),
      n('rect', { x: 40, y: 36, width: 180, height: 150, rx: 54, fill: `url(#${id('estuche')})`, stroke: '#b9b9b4', strokeWidth: 1 }),
      n('path', { d: 'M41 88 L219 88', stroke: '#b9b9b4', strokeWidth: 1.4 }),
      n('circle', { cx: 130, cy: 128, r: 4, fill: '#34c759' }),
      n('rect', { x: 120, y: 182, width: 20, height: 6, rx: 3, fill: '#c9c9c4' }),
    ],
    hits: [],
  }
}

function consoleArt(color: string): Art {
  const W = 200
  const H = 320
  return {
    w: W, h: H, defs: [],
    body: [
      n('path', { d: 'M70 22 Q100 6 130 22 L134 298 Q100 312 66 298 Z', fill: '#121214' }),
      n('path', { d: 'M70 26 Q38 40 30 150 Q26 250 56 300 L68 300 L74 30 Z', fill: color, stroke: '#d4d4d0', strokeWidth: 1 }),
      n('path', { d: 'M130 26 Q162 40 170 150 Q174 250 144 300 L132 300 L126 30 Z', fill: color, stroke: '#d4d4d0', strokeWidth: 1 }),
      n('path', { d: 'M75 32 L72 296', stroke: '#4aa8ff', strokeWidth: 2.4, strokeOpacity: 0.9 }),
      n('path', { d: 'M125 32 L128 296', stroke: '#4aa8ff', strokeWidth: 2.4, strokeOpacity: 0.9 }),
    ],
    hits: [],
  }
}

function genericPhone(color: string, view: 'back' | 'front', dmg: Damage, id: (s: string) => string): Art {
  const art = phone(null, color, view, dmg, id)
  if (view === 'back') {
    // Las lentes sueltas, una abajo de otra, como en la mayoría de los Android.
    art.body = art.body.filter((node) => !(node.t === 'g' && node.c?.some((x) => x.t === 'rect' && x.a?.rx === 24)))
    art.body.push(n('g', {}, [...lens(48, 46, 15, id, !!dmg.lens), ...lens(48, 86, 15, id), ...lens(48, 126, 15, id), ...flash(84, 46, 6)]))
  } else {
    art.body = art.body.filter((node) => !(node.t === 'rect' && node.a?.rx === 7.5))
    art.body.push(dot(PW / 2, 34, 6, '#000'))
  }
  return art
}

function box(color: string): Art {
  const W = 240
  const H = 240
  return {
    w: W, h: H, defs: [],
    body: [
      n('rect', { x: 34, y: 52, width: 172, height: 160, rx: 22, fill: '#000', fillOpacity: 0.1, transform: 'translate(0 4)' }),
      n('rect', { x: 34, y: 52, width: 172, height: 160, rx: 22, fill: lighten(color, 0.85), stroke: darken(color, 0.1), strokeOpacity: 0.35 }),
      n('rect', { x: 28, y: 36, width: 184, height: 44, rx: 18, fill: lighten(color, 0.7), stroke: darken(color, 0.1), strokeOpacity: 0.35 }),
      n('rect', { x: 104, y: 36, width: 32, height: 176, fill: color, fillOpacity: 0.55 }),
    ],
    hits: [],
  }
}

// ── Entrada ──────────────────────────────────────────────────────────────────
/** El dibujo de un equipo. Nunca falla: lo que no se conoce sale con la silueta de su categoría. */
export function deviceArt(spec: ArtSpec): Art {
  const model = findModel(spec.model)
  const category = model?.category ?? spec.category ?? (spec.model ? guessCategory(spec.model) : 'other')
  const color = spec.color && HEX.test(spec.color) ? spec.color : defaultColor(model, category)
  const view = spec.view ?? 'back'
  const dmg = spec.damage ?? {}
  const prefix = (spec.id ?? 'eq').replace(/[^a-zA-Z0-9_-]/g, '')
  const id = (s: string) => `${prefix}-${s}`
  if (category === 'iphone') return phone(model, color, view, dmg, id)
  if (category === 'ipad') return tablet(color, view, dmg, id)
  if (category === 'mac') return laptop(color, dmg, id)
  if (category === 'watch') return watch(color, /ultra/i.test(spec.model ?? ''), dmg, id)
  if (category === 'airpods') return buds(color, /max/i.test(spec.model ?? ''), id)
  if (category === 'console') return consoleArt(color)
  if (category === 'android') return genericPhone(color, view, dmg, id)
  return box(color)
}

// ── A texto (para el canvas) ─────────────────────────────────────────────────
const KEEP_CAMEL = new Set(['viewBox', 'gradientUnits', 'gradientTransform', 'spreadMethod'])
const attr = (k: string) => (KEEP_CAMEL.has(k) ? k : k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`))
const esc = (v: string | number) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

function nodeToSvg(node: ArtNode): string {
  const attrs = Object.entries(node.a ?? {}).map(([k, v]) => ` ${attr(k)}="${esc(v)}"`).join('')
  if (!node.c?.length) return `<${node.t}${attrs}/>`
  return `<${node.t}${attrs}>${node.c.map(nodeToSvg).join('')}</${node.t}>`
}

/** El dibujo como un SVG completo. */
export function artToSvg(art: Art, size?: { width: number; height: number }): string {
  const w = size?.width ?? art.w
  const h = size?.height ?? art.h
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${art.w} ${art.h}" width="${w}" height="${h}"><defs>${art.defs.map(nodeToSvg).join('')}</defs>${art.body.map(nodeToSvg).join('')}</svg>`
}

export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
