// ⚠️ COPIA GENERADA de src/lib/domain/art-paint.ts — no editar acá. Correr: npm run sync:shared
// =============================================================================
// Pinta el dibujo de un equipo (device-art) sobre un contexto 2D de canvas.
//
// PURO. En el navegador los equipos se pasan a SVG y se dibujan como imagen;
// en el servidor (Tex armando un presupuesto solo) no hay quien lea SVG, así
// que este intérprete recorre el mismo árbol y lo pinta con trazos de canvas.
// Entiende sólo lo que device-art usa: rect, circle, ellipse, path y g, con
// relleno, borde, opacidad, transform (translate, rotate, scale), recortes
// (clipPath con rect) y degradados lineales y radiales en unidades de la
// figura. Todo se dibuja como Path2D: así el transform se aplica igual en
// cualquier canvas.
// =============================================================================

import type { Art, ArtNode } from './device-art.ts'

/** Lo mínimo de un CanvasRenderingContext2D que hace falta acá. */
export interface PaintCtx {
  fillStyle: unknown
  strokeStyle: unknown
  lineWidth: number
  lineCap: string
  lineJoin: string
  globalAlpha: number
  save(): void
  restore(): void
  translate(x: number, y: number): void
  rotate(a: number): void
  scale(x: number, y: number): void
  fill(path?: unknown): void
  stroke(path?: unknown): void
  clip(path?: unknown): void
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): { addColorStop(o: number, c: string): void }
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): { addColorStop(o: number, c: string): void }
}

type Box = { x: number; y: number; w: number; h: number }

const num = (v: unknown, d = 0) => {
  const n = typeof v === 'number' ? v : Number.parseFloat(String(v ?? ''))
  return Number.isFinite(n) ? n : d
}

/** #rgb / #rrggbb + opacidad → rgba(). Lo que no es hex pasa tal cual. */
export function withAlpha(color: string, alpha: number): string {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim())
  if (!m) return color
  const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1]
  const n = Number.parseInt(h, 16)
  const a = Math.max(0, Math.min(1, alpha))
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.round(a * 1000) / 1000})`
}

function rectPath(x: number, y: number, w: number, h: number, rx: number, ry: number): string {
  const a = Math.min(rx, w / 2)
  const b = Math.min(ry, h / 2)
  if (a <= 0 || b <= 0) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`
  return `M${x + a} ${y}H${x + w - a}A${a} ${b} 0 0 1 ${x + w} ${y + b}V${y + h - b}A${a} ${b} 0 0 1 ${x + w - a} ${y + h}H${x + a}A${a} ${b} 0 0 1 ${x} ${y + h - b}V${y + b}A${a} ${b} 0 0 1 ${x + a} ${y}Z`
}
const ellipsePath = (cx: number, cy: number, rx: number, ry: number) =>
  `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`

/** La figura como texto de path y su caja (para los degradados). */
function shapeOf(node: ArtNode): { d: string; box: Box } | null {
  const a = node.a ?? {}
  if (node.t === 'rect') {
    const x = num(a.x), y = num(a.y), w = num(a.width), h = num(a.height)
    const rx = a.rx !== undefined ? num(a.rx) : num(a.ry)
    const ry = a.ry !== undefined ? num(a.ry) : rx
    return { d: rectPath(x, y, w, h, rx, ry), box: { x, y, w, h } }
  }
  if (node.t === 'circle') {
    const cx = num(a.cx), cy = num(a.cy), r = num(a.r)
    return { d: ellipsePath(cx, cy, r, r), box: { x: cx - r, y: cy - r, w: r * 2, h: r * 2 } }
  }
  if (node.t === 'ellipse') {
    const cx = num(a.cx), cy = num(a.cy), rx = num(a.rx), ry = num(a.ry)
    return { d: ellipsePath(cx, cy, rx, ry), box: { x: cx - rx, y: cy - ry, w: rx * 2, h: ry * 2 } }
  }
  if (node.t === 'path') {
    const d = String(a.d ?? '')
    // La caja de los puntos (los de control incluidos) alcanza para ubicar un degradado.
    const ns = (d.match(/-?\d*\.?\d+(?:e-?\d+)?/gi) ?? []).map(Number)
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (let i = 0; i + 1 < ns.length; i += 2) {
      x0 = Math.min(x0, ns[i]); x1 = Math.max(x1, ns[i])
      y0 = Math.min(y0, ns[i + 1]); y1 = Math.max(y1, ns[i + 1])
    }
    return { d, box: Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : { x: 0, y: 0, w: 1, h: 1 } }
  }
  return null
}

/** transform="translate(1 2) rotate(-35 10 20) scale(2)" sobre el contexto. */
function applyTransform(ctx: PaintCtx, t: string) {
  for (const m of t.matchAll(/(translate|rotate|scale)\(([^)]*)\)/g)) {
    const v = m[2].split(/[\s,]+/).filter(Boolean).map(Number)
    if (m[1] === 'translate') ctx.translate(v[0] ?? 0, v[1] ?? 0)
    else if (m[1] === 'scale') ctx.scale(v[0] ?? 1, v[1] ?? v[0] ?? 1)
    else {
      const rad = ((v[0] ?? 0) * Math.PI) / 180
      if (v.length >= 3) {
        ctx.translate(v[1], v[2])
        ctx.rotate(rad)
        ctx.translate(-v[1], -v[2])
      } else ctx.rotate(rad)
    }
  }
}

export function paintArt(ctx: PaintCtx, art: Art, makePath: (d: string) => unknown): void {
  const defs = new Map<string, ArtNode>()
  for (const d of art.defs) if (d.a?.id) defs.set(String(d.a.id), d)
  const ref = (v: unknown) => /^url\(#(.+)\)$/.exec(String(v ?? ''))?.[1] ?? null

  const paintFor = (value: unknown, opacity: number, box: Box): unknown | null => {
    if (value === undefined || value === null || value === 'none') return null
    const id = ref(value)
    if (!id) return withAlpha(String(value), opacity)
    const g = defs.get(id)
    if (!g) return null
    const a = g.a ?? {}
    // Unidades de la figura (lo que usa device-art): 0–1 sobre su caja.
    const grad = g.t === 'radialGradient'
      ? ctx.createRadialGradient(
        box.x + num(a.cx, 0.5) * box.w, box.y + num(a.cy, 0.5) * box.h, 0,
        box.x + num(a.cx, 0.5) * box.w, box.y + num(a.cy, 0.5) * box.h, num(a.r, 0.5) * ((box.w + box.h) / 2),
      )
      : ctx.createLinearGradient(
        box.x + num(a.x1, 0) * box.w, box.y + num(a.y1, 0) * box.h, box.x + num(a.x2, 1) * box.w, box.y + num(a.y2, 0) * box.h,
      )
    for (const s of g.c ?? []) {
      const sa = s.a ?? {}
      const off = String(sa.offset ?? 0).endsWith('%') ? num(sa.offset) / 100 : num(sa.offset)
      grad.addColorStop(Math.max(0, Math.min(1, off)), withAlpha(String(sa.stopColor ?? '#000'), num(sa.stopOpacity, 1) * opacity))
    }
    return grad
  }

  const draw = (node: ArtNode) => {
    const a = node.a ?? {}
    if (['linearGradient', 'radialGradient', 'clipPath', 'stop', 'defs'].includes(node.t)) return
    ctx.save()
    if (a.transform) applyTransform(ctx, String(a.transform))
    if (a.opacity !== undefined) ctx.globalAlpha *= num(a.opacity, 1)
    const clipId = ref(a.clipPath)
    if (clipId) {
      for (const c of defs.get(clipId)?.c ?? []) {
        const s = shapeOf(c)
        if (s) ctx.clip(makePath(s.d))
      }
    }
    if (node.t === 'g') {
      for (const c of node.c ?? []) draw(c)
    } else {
      const s = shapeOf(node)
      if (s) {
        const path = makePath(s.d)
        // Sin «fill», SVG pinta de negro.
        const fill = paintFor(a.fill ?? '#000', num(a.fillOpacity, 1), s.box)
        if (fill) {
          ctx.fillStyle = fill
          ctx.fill(path)
        }
        const stroke = paintFor(a.stroke, num(a.strokeOpacity, 1), s.box)
        if (stroke) {
          ctx.strokeStyle = stroke
          ctx.lineWidth = num(a.strokeWidth, 1)
          ctx.lineCap = String(a.strokeLinecap ?? 'butt')
          ctx.lineJoin = String(a.strokeLinejoin ?? 'miter')
          ctx.stroke(path)
        }
      }
    }
    ctx.restore()
  }

  for (const node of art.body) draw(node)
}
