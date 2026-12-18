// ⚠️ COPIA GENERADA de src/lib/domain/quote-draw.ts — no editar acá. Correr: npm run sync:shared
// =============================================================================
// Las imágenes de presupuesto: las plantillas, dibujadas a mano en un canvas.
//
// PURO: no sabe si corre en el navegador o en el servidor. Recibe un contexto
// 2D y un «entorno» (DrawEnv) que pone las letras y las fotos de los equipos (o
// su dibujo, si de ese modelo no hay foto). En la app lo arma src/lib/presupuestos/render.ts; cuando Tex responde solo,
// supabase/functions/_shared/quote-render.ts (con Skia). Las plantillas son las
// mismas: Tex sólo completa los campos.
//
// Cada plantilla toma un objeto que el cliente ya conoce:
//  · caja      — la caja blanca de un iPhone: el equipo en su bandeja, nada más;
//  · keynote   — una presentación de Apple: fondo negro, el equipo con su brillo;
//  · vidriera  — una historia de Instagram de local: el color de la marca de punta a punta;
//  · ticket    — el comprobante de papel, con el total bien grande;
//  · wallet    — una tarjeta de la billetera del iPhone, para mostrar en el local.
// Y cada una tiene su versión «opciones» (nuevo, usado, otra capacidad…): en
// columnas si son dos o tres, en renglones si son más; el ticket las lista y la
// wallet las apila como pases.
// =============================================================================

import { swatch } from './colors.ts'
import { darken, isLight, lighten, luminance, mix } from './device-art.ts'
import { toneOf } from './photos.ts'
import {
  ACCENT_DEVICE, conditionLine, FORMATS, isOptions, MAX_OPTIONS, type OptionTotals, type QuoteDraft, type QuoteItem, type QuoteLook, type QuoteTemplate,
  type QuoteTotals,
} from './presupuesto.ts'

// ── Lo que hace falta de un canvas ───────────────────────────────────────────
export interface Grad {
  addColorStop(offset: number, color: string): void
}
/** Un CanvasRenderingContext2D (el del navegador o el de Skia), con lo que se usa acá. */
export interface Ctx {
  fillStyle: unknown
  strokeStyle: unknown
  lineWidth: number
  lineCap: string
  lineJoin: string
  globalAlpha: number
  shadowColor: string
  shadowBlur: number
  shadowOffsetX: number
  shadowOffsetY: number
  font: string
  textAlign: string
  textBaseline: string
  save(): void
  restore(): void
  translate(x: number, y: number): void
  rotate(a: number): void
  scale(x: number, y: number): void
  beginPath(): void
  closePath(): void
  moveTo(x: number, y: number): void
  lineTo(x: number, y: number): void
  arc(x: number, y: number, r: number, a0: number, a1: number): void
  arcTo(x1: number, y1: number, x2: number, y2: number, r: number): void
  fill(): void
  stroke(): void
  clip(): void
  fillRect(x: number, y: number, w: number, h: number): void
  fillText(s: string, x: number, y: number): void
  measureText(s: string): { width: number }
  drawImage(img: unknown, x: number, y: number, w: number, h: number): void
  setLineDash(segments: number[]): void
  createLinearGradient(x0: number, y0: number, x1: number, y1: number): Grad
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): Grad
}

/** Un equipo listo para drawImage: su foto sin fondo o su dibujo. */
export interface ArtImage {
  img: unknown
  /** ancho / alto */
  ratio: number
}

export interface ArtRequest {
  model: string | null
  category: string | null
  /** El color como lo escribió el proveedor («Azul»): elige la foto. */
  name: string | null
  /** Y como #hex, para el dibujo. */
  color: string | null
  /** duo: dorso y frente · back: sólo el dorso (para lugares angostos). */
  view: 'duo' | 'back'
  /** El tamaño justo para donde va: una foto grande achicada de golpe sale con los bordes dentados (en Skia). */
  size: 's' | 'm' | 'l'
}

export interface DrawEnv {
  /** Familias de letra (como en CSS). */
  fonts: { sans: string; mono: string }
  /** Si el canvas sabe espaciar letras (letterSpacing); si no, se hace a mano. */
  tracking: boolean
  art(spec: ArtRequest): Promise<ArtImage | null>
}

export interface QuoteOrg {
  name: string
  logo: unknown | null
  /** Ancho / alto del logo (para encajarlo). */
  logoRatio?: number
  address?: string | null
  hours?: string | null
  instagram?: string | null
  phone?: string | null
}

export interface QuoteRenderInput {
  draft: QuoteDraft
  totals: QuoteTotals
  /** Las opciones con sus totales (sólo en modo opciones; ver optionTotals). */
  options?: OptionTotals[] | null
  look: QuoteLook
  org: QuoteOrg
  number: number | null
  /** «17/12/2026» */
  date: string
  validText: string | null
  firstName?: string | null
}

type C = Ctx

// ── Letras ───────────────────────────────────────────────────────────────────
// El dibujo es sincrónico: el entorno se fija al empezar y vale hasta terminar.
let ENV: DrawEnv = { fonts: { sans: 'sans-serif', mono: 'monospace' }, tracking: false, art: async () => null }

type Family = 'sans' | 'rounded' | 'mono'
interface TextOpts {
  size: number
  weight?: number
  color: string
  align?: 'left' | 'right' | 'center'
  family?: Family
  /** Si no entra, achica la letra hasta este tamaño y después corta con «…». */
  maxWidth?: number
  minSize?: number
  tracking?: number
  baseline?: string
}

function setFont(ctx: C, size: number, weight = 400, family: Family = 'sans') {
  ctx.font = `${weight} ${Math.round(size * 10) / 10}px ${family === 'mono' ? ENV.fonts.mono : ENV.fonts.sans}`
}

/** Ancho de un texto con su espaciado (en px por letra). */
function widthOf(ctx: C, s: string, track: number): number {
  if (ENV.tracking || !track) return ctx.measureText(s).width
  return ctx.measureText(s).width + track * Math.max(0, [...s].length - 1)
}

function setTracking(ctx: C, px: number) {
  if (ENV.tracking) (ctx as C & { letterSpacing: string }).letterSpacing = `${px}px`
}

/** Escribe un renglón. Devuelve el ancho final. */
function text(ctx: C, str: string, x: number, y: number, o: TextOpts): number {
  let size = o.size
  const em = o.tracking ?? (size >= 48 ? -0.02 : size >= 28 ? -0.01 : 0)
  setFont(ctx, size, o.weight, o.family)
  setTracking(ctx, em * size)
  let s = str
  if (o.maxWidth) {
    while (widthOf(ctx, s, em * size) > o.maxWidth && size > (o.minSize ?? o.size)) {
      size -= 2
      setFont(ctx, size, o.weight, o.family)
      setTracking(ctx, em * size)
    }
    while (widthOf(ctx, s, em * size) > o.maxWidth && s.length > 1) s = `${s.slice(0, -2).trimEnd()}…`
  }
  const track = em * size
  const w = widthOf(ctx, s, track)
  ctx.fillStyle = o.color
  ctx.textBaseline = o.baseline ?? 'alphabetic'
  if (ENV.tracking) {
    ctx.textAlign = o.align ?? 'left'
    ctx.fillText(s, x, y)
  } else {
    // Fuera del navegador (Skia) la alineación y el espaciado se hacen a mano:
    // se mide y se escribe desde la izquierda.
    const start = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x
    ctx.textAlign = 'left'
    if (!track) ctx.fillText(s, start, y)
    else {
      // Letra por letra, midiendo lo anterior (respeta el kerning).
      const chars = [...s]
      let prefix = ''
      chars.forEach((ch, i) => {
        ctx.fillText(ch, start + ctx.measureText(prefix).width + track * i, y)
        prefix += ch
      })
    }
  }
  setTracking(ctx, 0)
  return w
}

function measure(ctx: C, str: string, size: number, weight = 400, family: Family = 'sans'): number {
  setFont(ctx, size, weight, family)
  return ctx.measureText(str).width
}

/** Parte un texto en renglones que entren en `width` (como mucho `max`). */
function wrap(ctx: C, str: string, width: number, size: number, weight = 400, max = 3): string[] {
  setFont(ctx, size, weight)
  // Sólo en los espacios comunes: «256 GB» lleva uno duro y no se parte.
  const words = str.split(/ +/).filter(Boolean)
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w
    if (ctx.measureText(next).width <= width || !cur) cur = next
    else {
      lines.push(cur)
      cur = w
    }
  }
  if (cur) lines.push(cur)
  if (lines.length > max) {
    const kept = lines.slice(0, max)
    kept[max - 1] = `${kept[max - 1].replace(/\s+\S*$/, '')}…`
    return kept
  }
  return lines
}

/** El título en un renglón, achicándolo apenas si hace falta; si ni así entra, en dos. */
function fitTitle(ctx: C, str: string, width: number, size: number, weight: number, min: number): { lines: string[]; size: number; lead: number } {
  for (let k = size; k >= min; k -= 2) if (measure(ctx, str, k, weight) <= width) return { lines: [str], size: k, lead: k * 1.1 }
  const two = Math.round((size + min) / 2)
  return { lines: wrap(ctx, str, width, two, weight, 2), size: two, lead: two * 1.1 }
}

// ── Formas ───────────────────────────────────────────────────────────────────
function rrect(ctx: C, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rr, y)
  ctx.arcTo(x + w, y, x + w, y + h, rr)
  ctx.arcTo(x + w, y + h, x, y + h, rr)
  ctx.arcTo(x, y + h, x, y, rr)
  ctx.arcTo(x, y, x + w, y, rr)
  ctx.closePath()
}

function fillR(ctx: C, x: number, y: number, w: number, h: number, r: number, fill: string | Grad) {
  rrect(ctx, x, y, w, h, r)
  ctx.fillStyle = fill
  ctx.fill()
}

function strokeR(ctx: C, x: number, y: number, w: number, h: number, r: number, color: string, width: number) {
  rrect(ctx, x, y, w, h, r)
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.setLineDash([])
  ctx.stroke()
}

function shadow(ctx: C, color: string, blur: number, y: number) {
  ctx.shadowColor = color
  ctx.shadowBlur = blur
  ctx.shadowOffsetX = 0
  ctx.shadowOffsetY = y
}
const noShadow = (ctx: C) => shadow(ctx, 'transparent', 0, 0)

function line(ctx: C, x1: number, y1: number, x2: number, y2: number, color: string, width = 2, dash?: number[]) {
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.setLineDash(dash ?? [])
  ctx.stroke()
  ctx.setLineDash([])
}

/** Un reloj chiquito (para «vale hasta»), dibujado. */
function clock(ctx: C, cx: number, cy: number, r: number, color: string) {
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.strokeStyle = color
  ctx.lineWidth = Math.max(2, r * 0.18)
  ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(cx, cy - r * 0.55)
  ctx.lineTo(cx, cy)
  ctx.lineTo(cx + r * 0.45, cy + r * 0.2)
  ctx.lineCap = 'round'
  ctx.stroke()
  ctx.lineCap = 'butt'
}

/** Una flecha de canje: lo viejo entra, lo nuevo sale. */
function arrow(ctx: C, x: number, y: number, w: number, color: string) {
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x + w, y)
  ctx.moveTo(x + w - 16, y - 14)
  ctx.lineTo(x + w, y)
  ctx.lineTo(x + w - 16, y + 14)
  ctx.strokeStyle = color
  ctx.lineWidth = 5
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.stroke()
  ctx.lineCap = 'butt'
}

/** Una estrella de cinco puntas (la letra de máquina no la trae). */
function star(ctx: C, cx: number, cy: number, r: number, color: string) {
  ctx.beginPath()
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5
    const rr = i % 2 ? r * 0.45 : r
    if (i === 0) ctx.moveTo(cx + rr * Math.cos(a), cy + rr * Math.sin(a))
    else ctx.lineTo(cx + rr * Math.cos(a), cy + rr * Math.sin(a))
  }
  ctx.closePath()
  ctx.fillStyle = color
  ctx.fill()
}

/** Luz suave detrás de un equipo: los oscuros no se pierden sobre fondos oscuros. */
function backlight(ctx: C, x: number, y: number, w: number, h: number, strength: number) {
  const g = ctx.createRadialGradient(x + w / 2, y + h * 0.55, 8, x + w / 2, y + h * 0.55, Math.max(w, h) * 0.55)
  g.addColorStop(0, `rgba(255,255,255,${strength})`)
  g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g
  ctx.fillRect(x, y, w, h)
}

const pillWidth = (ctx: C, label: string, size: number): number => measure(ctx, label, size, 600) + size * 1.3

/** Una pastilla con texto. `x` es el centro (align center) o el borde izquierdo. Devuelve su ancho. */
function pill(ctx: C, label: string, x: number, top: number, size: number, colors: [bg: string, fg: string], align: 'left' | 'center' = 'center'): number {
  const w = pillWidth(ctx, label, size)
  const h = Math.round(size * 1.85)
  const left = align === 'center' ? x - w / 2 : x
  fillR(ctx, left, top, w, h, h / 2, colors[0])
  text(ctx, label, left + w / 2, top + h * 0.67, { size, weight: 600, color: colors[1], align: 'center', tracking: 0 })
  return w
}

/** Una imagen, siempre opaca: el canvas de Skia le aplica la transparencia del último relleno. */
function image(ctx: C, img: unknown, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = '#000000'
  ctx.drawImage(img, x, y, w, h)
}

function drawContain(ctx: C, img: unknown, ratio: number, x: number, y: number, w: number, h: number, align: 'center' | 'left' = 'center') {
  let dw = w
  let dh = w / ratio
  if (dh > h) {
    dh = h
    dw = h * ratio
  }
  const dx = align === 'center' ? x + (w - dw) / 2 : x
  image(ctx, img, dx, y + (h - dh) / 2, dw, dh)
  return { x: dx, y: y + (h - dh) / 2, w: dw, h: dh }
}

/** De las dos fotos de un equipo, la que llena mejor ese lugar: en uno angosto el par queda chiquito. */
function bestArt(q: { art: ArtImage | null; back: ArtImage | null }, w: number, h: number): ArtImage | null {
  if (!q.art || !q.back) return q.art ?? q.back
  return Math.min(h, w / q.art.ratio) >= Math.min(h, w / q.back.ratio) * 0.72 ? q.art : q.back
}

/** El equipo en su lugar; si hay canje, el que entrega (más chico, apagado) y una flecha. Los dos apoyados en el mismo piso. */
function heroAt(ctx: C, p: Prepared, x: number, y: number, w: number, h: number, o: { arrow: string; shadow: string; blur: number; drop: number }) {
  if (!p.hero) return
  if (!p.old) {
    shadow(ctx, o.shadow, o.blur, o.drop)
    drawContain(ctx, p.hero.img, p.hero.ratio, x, y, w, h)
    noShadow(ctx)
    return
  }
  const gap = Math.min(150, Math.max(76, h * 0.56))
  const small = 0.74
  const hh = Math.min(h, (w - gap) / (p.hero.ratio + small * p.old.ratio))
  const oh = hh * small
  const total = hh * p.hero.ratio + oh * p.old.ratio + gap
  const left = x + (w - total) / 2
  const floor = y + (h + hh) / 2
  ctx.globalAlpha = 0.72
  image(ctx, p.old.img, left, floor - oh, oh * p.old.ratio, oh)
  ctx.globalAlpha = 1
  arrow(ctx, left + oh * p.old.ratio + gap * 0.3, floor - oh / 2, gap * 0.4, o.arrow)
  shadow(ctx, o.shadow, o.blur, o.drop)
  image(ctx, p.hero.img, left + oh * p.old.ratio + gap, floor - hh, hh * p.hero.ratio, hh)
  noShadow(ctx)
}

// ── Plata ────────────────────────────────────────────────────────────────────
const n0 = (v: number) => Math.round(v).toLocaleString('es-AR')
const usd = (v: number) => `USD ${n0(v)}`
const ars = (v: number) => `$ ${n0(v)}`

// ── Lo que tiene cada presupuesto ────────────────────────────────────────────
interface PreparedOption {
  o: OptionTotals
  /** El par (dorso y frente) y sólo el dorso: cada lugar usa el que lo llena mejor. */
  art: ArtImage | null
  back: ArtImage | null
  /** Corto si todas son del mismo modelo («128 GB»); si no, el nombre entero. */
  name: string
  cond: string
  color: string | null
  isNew: boolean
}

export interface Prepared {
  input: QuoteRenderInput
  env: DrawEnv
  template: QuoteTemplate
  W: number
  H: number
  accent: string
  /** El equipo principal (el primero que es un equipo). */
  hero: ArtImage | null
  /** El equipo que entrega (canje). */
  old: ArtImage | null
  /** Modo opciones: cada una con su dibujo. */
  options: PreparedOption[] | null
  /** El modelo que comparten todas las opciones (para el título). */
  common: string | null
}

const DEVICE_CATEGORIES = ['iphone', 'ipad', 'mac', 'watch', 'airpods', 'console', 'android']
const TEMPLATE_KEYS: QuoteTemplate[] = ['caja', 'keynote', 'vidriera', 'ticket', 'wallet']

/** El color de cada plantilla cuando el local no eligió uno. */
export const TEMPLATE_ACCENT: Record<QuoteTemplate, string> = {
  caja: '#0071e3', keynote: '#2f6bff', vidriera: '#ff375f', ticket: '#ff9f0a', wallet: '#1c1c1e',
}

/** «256GB» → «256 GB», con un espacio que no se corta al cambiar de renglón. */
const pretty = (s: string) => s.replace(/(\d)\s*(GB|TB)\b/gi, '$1\u00a0$2')

function commonModel(items: QuoteItem[]): string | null {
  const m = items[0]?.model?.trim()
  return m && items.every((i) => i.model?.trim().toLowerCase() === m.toLowerCase()) ? m : null
}

function optionName(i: QuoteItem, common: string | null): string {
  if (common && i.title.toLowerCase().startsWith(common.toLowerCase())) {
    const rest = i.title.slice(common.length).trim()
    if (rest) return pretty(rest)
  }
  return pretty(i.title)
}

function hsl(hex: string): [h: number, s: number, l: number, chroma: number] {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const d = max - min
  const l = (max + min) / 2
  const h = d === 0 ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [h * 60, d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1)), l, d]
}
function fromHsl(h: number, s: number, l: number): string {
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0')
  }
  return `#${f(0)}${f(8)}${f(4)}`
}

/**
 * El color del equipo, llevado a lo que cada plantilla puede usar: de fondo va
 * tal cual (un blanco, apenas plateado); como letra sobre papel blanco, más
 * oscuro pero igual de vivo; y como brillo sobre negro, más claro. Un blanco, un
 * plata o un negro no dan un color: donde hace falta uno, queda el de la plantilla.
 */
function deviceAccent(tone: string, template: QuoteTemplate): string {
  const L = luminance(tone)
  const [h, s, , chroma] = hsl(tone)
  if (template === 'vidriera' || template === 'wallet') return L > 0.78 ? mix(tone, '#aeb6c4', 0.45) : L < 0.012 ? '#1c1c1e' : tone
  if (chroma < 0.054) return TEMPLATE_ACCENT[template]
  if (template === 'keynote') return L < 0.06 ? lighten(tone, 0.32) : tone
  // Los colores claros de Apple son casi grises: oscurecidos sin más quedan barro.
  const sat = Math.max(Math.min(s, 0.8), Math.min(0.6, 0.28 + chroma * 1.5))
  let l = 0.46
  while (l > 0.16 && luminance(fromHsl(h, sat, l)) > 0.17) l -= 0.02
  return fromHsl(h, sat, l)
}

/** El acento como letra sobre blanco: si es claro (un beige, un celeste), se oscurece hasta que se lea. */
function onWhite(c: string): string {
  if (luminance(c) <= 0.2) return c
  const [h, s, , chroma] = hsl(c)
  const sat = chroma < 0.054 ? s * 0.3 : Math.max(Math.min(s, 0.8), Math.min(0.6, 0.28 + chroma * 1.5))
  let l = 0.5
  while (l > 0.16 && luminance(fromHsl(h, sat, l)) > 0.2) l -= 0.02
  return fromHsl(h, sat, l)
}

/** Junta lo que hace falta para dibujar (las fotos tardan: se piden juntas). */
export async function prepareQuote(input: QuoteRenderInput, env: DrawEnv): Promise<Prepared> {
  const f = FORMATS.find((x) => x.key === input.look.format) ?? FORMATS[0]
  const template = TEMPLATE_KEYS.includes(input.look.template) ? input.look.template : 'caja'
  const items = input.draft.items
  const art = (view: ArtRequest['view'], size: ArtRequest['size'], i: { model?: string | null; title: string; category?: string | null; color?: string | null }) =>
    env.art({ model: i.model ?? i.title, category: i.category ?? null, name: i.color ?? null, color: swatch(i.color), view, size }).catch(() => null)
  const optionMode = isOptions(input.draft) && !!input.options?.length
  const list = optionMode ? input.options!.slice(0, MAX_OPTIONS) : []
  const main = items.find((i) => DEVICE_CATEGORIES.includes(i.category)) ?? items[0]
  // Qué tan grande va cada una: en renglones son chicas; en columnas, en el ticket o adelante en la wallet, grandes.
  const front = Math.max(0, list.findIndex((o) => o.item.pick))
  const rowsMode = list.length > 3 && template !== 'ticket'
  const nothing = Promise.resolve(null)
  const [hero, old, duos, backs] = await Promise.all([
    !optionMode && main ? art('duo', 'l', main) : nothing,
    input.draft.tradeIn ? art('back', optionMode ? 's' : 'l', input.draft.tradeIn) : nothing,
    Promise.all(list.map((o, i) => (template === 'ticket' ? nothing : template === 'wallet' ? (i === front ? art('duo', 'l', o.item) : nothing) : art('duo', rowsMode ? 'm' : 'l', o.item)))),
    Promise.all(list.map((o) => art('back', rowsMode || template === 'wallet' ? 'm' : 'l', o.item))),
  ])
  const common = optionMode ? commonModel(list.map((o) => o.item)) : null
  // El color: el que eligió el local, el de la plantilla o el del equipo (la opción recomendada, si hay).
  const shown = optionMode ? (list.find((o) => o.item.pick) ?? list[0]).item : main
  const tone = input.look.accent === ACCENT_DEVICE && shown ? toneOf(shown.model ?? shown.title, shown.color) : null
  const accent = tone ? deviceAccent(tone, template) : input.look.accent && input.look.accent !== ACCENT_DEVICE ? input.look.accent : TEMPLATE_ACCENT[template]
  return {
    input, env, template, W: f.w, H: f.h, accent, hero, old,
    options: optionMode
      ? list.map((o, i) => ({
        o, art: duos[i] ?? null, back: backs[i] ?? null, name: optionName(o.item, common), cond: conditionLine(o.item), color: o.item.color ?? null,
        isNew: (o.item.condition ?? 'new') === 'new',
      }))
      : null,
    common,
  }
}

/** El logo encajado en una caja; sin logo, el nombre del local. Devuelve el ancho usado. */
function logo(ctx: C, p: Prepared, x: number, y: number, maxW: number, h: number, color: string, align: 'left' | 'center' = 'left'): number {
  const { org } = p.input
  if (org.logo) {
    const ratio = org.logoRatio && org.logoRatio > 0 ? org.logoRatio : 1
    const w = Math.min(maxW, h * ratio)
    const dh = w / ratio
    const dx = align === 'center' ? x - w / 2 : x
    image(ctx, org.logo, dx, y + (h - dh) / 2, w, dh)
    return w
  }
  return text(ctx, org.name, x, y + h * 0.74, { size: h * 0.62, weight: 700, color, align, maxWidth: maxW, minSize: 24 })
}

function businessLine(p: Prepared): string {
  const o = p.input.org
  if (!p.input.look.showBusiness) return ''
  return [o.address, o.instagram ? `@${o.instagram.replace(/^@/, '')}` : null, o.phone].filter(Boolean).join('   ·   ')
}

interface Row {
  title: string
  detail: string | null
  amount: string
  value: number
  kind: 'item' | 'canje' | 'descuento'
}

function rows(p: Prepared): Row[] {
  const { draft, totals } = p.input
  const out: Row[] = draft.items.map((i) => {
    const value = i.unitUsd * Math.max(1, i.qty)
    const about = i.detail || [i.color, i.condition === 'used' ? 'Usado' : i.condition === 'cpo' ? 'Reacondicionado' : null].filter(Boolean).join(' · ')
    return {
      title: pretty(i.qty > 1 ? `${i.qty} × ${i.title}` : i.title),
      // Lo que el nombre ya dice («… 256GB Plata») no se repite.
      detail: about.split(' · ').filter((t) => t && !i.title.toLowerCase().includes(t.toLowerCase())).join(' · ') || null,
      amount: usd(value),
      value,
      kind: 'item',
    }
  })
  if (draft.tradeIn && totals.tradeIn > 0) {
    out.push({ title: `Tu ${pretty(draft.tradeIn.title)}`, detail: draft.tradeIn.detail || 'En parte de pago', amount: `− ${usd(totals.tradeIn)}`, value: -totals.tradeIn, kind: 'canje' })
  }
  if (totals.discount > 0) out.push({ title: 'Descuento', detail: null, amount: `− ${usd(totals.discount)}`, value: -totals.discount, kind: 'descuento' })
  return out
}

/**
 * Los renglones que entran en `n`. El canje y el descuento van siempre, y los productos
 * que no entran se juntan en uno («3 productos más»): la cuenta tiene que cerrar a la vista.
 */
function fitRows(list: Row[], n: number): Row[] {
  const items = list.filter((r) => r.kind === 'item')
  const fixed = list.filter((r) => r.kind !== 'item')
  const keep = Math.max(1, n - fixed.length - 1)
  if (list.length <= n || items.length - keep < 2) return list
  const more = items.slice(keep)
  const value = more.reduce((a, r) => a + r.value, 0)
  return [...items.slice(0, keep), { title: `${more.length} productos más`, detail: null, amount: usd(value), value, kind: 'item' }, ...fixed]
}

/** Los renglones debajo del título. Con un solo equipo su nombre ya es el título: el primero dice el color y el estado. */
function bodyRows(p: Prepared, n: number): Row[] {
  const list = fitRows(rows(p), n)
  const { items } = p.input.draft
  if (items.length !== 1 || items[0].qty > 1 || list.length < 2) return list
  return [{ ...list[0], title: list[0].detail || 'Precio', detail: null }, ...list.slice(1)]
}

/** Un renglón en una línea: el producto, su detalle en gris si entra, y el precio a la derecha. */
function rowLine(ctx: C, r: Row, x: number, y: number, w: number, st: { size: number; ink: string; soft: string; minus: string; weight?: number }) {
  const aw = measure(ctx, r.amount, st.size, 600)
  text(ctx, r.amount, x + w, y, { size: st.size, weight: 600, color: r.kind === 'item' ? st.ink : st.minus, align: 'right' })
  const room = w - aw - 28
  const tw = text(ctx, r.title, x, y, { size: st.size, weight: st.weight ?? 500, color: st.ink, maxWidth: room, minSize: Math.round(st.size * 0.8) })
  const small = Math.round(st.size * 0.86)
  if (r.detail && tw + 14 + measure(ctx, r.detail, small) <= room) text(ctx, r.detail, x + tw + 14, y, { size: small, color: st.soft })
}

function cuotasText(p: Prepared): string[] {
  if (!p.input.look.showCuotas) return []
  return p.input.totals.cuotas.map((c) => `${c.installments} cuotas de ${ars(c.per)}`)
}

const titleOf = (p: Prepared) => p.input.draft.items.length === 1 ? pretty(p.input.draft.items[0].title) : p.input.look.title

/**
 * El pie: hasta cuándo vale (con un relojito, en el color de acento) y, abajo,
 * los datos del local. Arranca en `top` (la raya) y ocupa unos 120 px.
 */
function footer(ctx: C, p: Prepared, M: number, top: number, gray: string, accent: string, rule: string, align: 'left' | 'center' = 'left', skipName = true) {
  const { W } = p
  line(ctx, M, top, W - M, top, rule, 2)
  const valid = p.input.validText
  const who = !skipName && p.input.firstName ? `Para ${p.input.firstName}` : null
  const first = [valid, who].filter(Boolean).join('   ·   ')
  if (first) {
    const tw = measure(ctx, first, 28, 600)
    const vx = align === 'center' ? W / 2 - tw / 2 - 20 : M + 14
    if (valid) clock(ctx, vx, top + 52, 13, accent)
    text(ctx, first, valid ? vx + 26 : vx, top + 62, { size: 28, weight: 600, color: accent, maxWidth: W - M * 2 - 30 })
  }
  const rest = [businessLine(p), p.input.look.footer].filter(Boolean).join('   ·   ')
  if (rest) {
    text(ctx, rest, align === 'center' ? W / 2 : M, top + (first ? 106 : 66), { size: 26, color: gray, align, maxWidth: W - M * 2 })
  }
}

// ── Caja: blanco, el equipo en su bandeja ────────────────────────────────────
function cajaHeader(ctx: C, p: Prepared, M: number, ink: string, gray: string) {
  const { W } = p
  // El logo a la izquierda; a la derecha, qué es, de cuándo y para quién.
  logo(ctx, p, M, 60, 380, 76, ink)
  text(ctx, `${p.input.look.title}${p.input.number ? ` #${p.input.number}` : ''}`, W - M, 90, { size: 32, weight: 600, color: ink, align: 'right' })
  text(ctx, [p.input.firstName ? `Para ${p.input.firstName}` : null, p.input.date].filter(Boolean).join(' · '), W - M, 130, { size: 28, color: gray, align: 'right', maxWidth: W - M * 2 - 400 })
}

function caja(ctx: C, p: Prepared) {
  const { W, H, accent } = p
  const ink = '#1d1d1f'
  const gray = '#6e6e73'
  const M = 72
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, W, H)
  cajaHeader(ctx, p, M, ink, gray)

  // De abajo hacia arriba: el pie y el total tienen su lugar, los renglones van
  // todos (la cuenta cierra a la vista) y la bandeja del equipo usa lo que queda.
  const footTop = H - 158
  const cuotas = cuotasText(p).slice(-2)
  const ars0 = p.input.look.showArs && p.input.totals.totalArs > 0
  const blockH = ars0 ? (cuotas.length ? 236 : 160) : cuotas.length ? 184 : 110
  const T = footTop - 26 - blockH
  const list = bodyRows(p, H > 1500 ? 9 : 6)
  const showList = list.length > 1
  const soloDetail = showList ? null : list[0]?.detail ?? null
  const title = fitTitle(ctx, titleOf(p), W - M * 2, 64, 700, 52)
  const trayY = 172
  // De lo más cómodo a lo más justo: cada detalle abajo de su producto, todo en una línea y, si no,
  // sin el título genérico («Presupuesto» ya está en el encabezado). `row` 0: alto según el detalle.
  // `up` y `down`: el aire de arriba y de abajo del título.
  const plans = [
    { row: 0, title: true, min: 0.22, up: 86, down: title.lead },
    { row: 58, title: true, min: 0.2, up: 86, down: title.lead },
    { row: 50, title: p.input.draft.items.length === 1, min: 0, up: 78, down: 36 },
  ].map((l) => {
    const rowsH = showList ? list.reduce((a, r) => a + (l.row || 52 + (r.detail ? 62 : 32)), 4) : soloDetail ? 26 : 0
    const titleH = l.title ? l.up + (title.lines.length - 1) * title.lead + l.down + 16 : 30
    return { ...l, tray: T - 14 - rowsH - titleH - trayY }
  })
  const fit = plans.find((l) => l.tray >= H * l.min) ?? plans[2]
  const trayH = Math.min(Math.round(H * (H > 1500 ? 0.46 : 0.36)), fit.tray)

  // La bandeja con el equipo (y el que entrega, si hay canje).
  const tray = ctx.createLinearGradient(0, trayY, 0, trayY + trayH)
  tray.addColorStop(0, '#f5f5f7')
  tray.addColorStop(1, '#ebebef')
  fillR(ctx, M - 24, trayY, W - (M - 24) * 2, trayH, 48, tray)
  ctx.save()
  rrect(ctx, M - 24, trayY, W - (M - 24) * 2, trayH, 48)
  ctx.clip()
  const glow = ctx.createRadialGradient(W / 2, trayY + trayH * 0.58, 10, W / 2, trayY + trayH * 0.58, trayH * 0.9)
  glow.addColorStop(0, mix(accent, '#ffffff', 0.5) + '70')
  glow.addColorStop(1, '#ffffff00')
  ctx.fillStyle = glow
  ctx.fillRect(0, trayY, W, trayH)
  ctx.restore()
  heroAt(ctx, p, M, trayY + 22, W - M * 2, trayH - 44, { arrow: mix(gray, '#ffffff', 0.25), shadow: 'rgba(0,0,0,0.26)', blur: 44, drop: 24 })

  // El nombre del producto (o el título, si son varios).
  let y = trayY + trayH
  if (fit.title) {
    y += fit.up
    title.lines.forEach((l, i) => text(ctx, l, M, y + i * title.lead, { size: title.size, weight: 700, color: ink }))
    y += (title.lines.length - 1) * title.lead + (showList ? fit.down : title.lead)
  } else y += 14

  // Los renglones.
  if (showList) {
    y += 4
    list.forEach((r, i) => {
      if (i > 0 || fit.title) line(ctx, M, y, W - M, y, '#e5e5ea', 2)
      if (fit.row) {
        rowLine(ctx, r, M, y + fit.row / 2 + 11, W - M * 2, { size: fit.row > 50 ? 31 : 29, ink, soft: gray, minus: '#248a3d' })
        y += fit.row
        return
      }
      y += 52
      text(ctx, r.title, M, y, { size: 32, weight: 500, color: ink, maxWidth: W - M * 2 - 270, minSize: 27 })
      text(ctx, r.amount, W - M, y, { size: 32, weight: 600, color: r.kind === 'item' ? ink : '#248a3d', align: 'right' })
      if (r.detail) text(ctx, r.detail, M, y + 38, { size: 27, color: gray, maxWidth: W - M * 2 - 270 })
      y += r.detail ? 62 : 32
    })
  } else if (soloDetail) {
    text(ctx, soloDetail, M, y - 8, { size: 32, color: gray, maxWidth: W - M * 2 })
  }

  // El total, en su lugar fijo arriba del pie.
  line(ctx, M, T, W - M, T, '#e5e5ea', 2)
  text(ctx, p.input.totals.tradeIn > 0 ? 'Te queda' : 'Total', M, T + 76, { size: 32, weight: 500, color: gray })
  text(ctx, usd(p.input.totals.total), W - M, T + 100, { size: 104, weight: 700, color: ink, align: 'right', tracking: -0.03, maxWidth: W - M * 2 - 220, minSize: 64 })
  if (ars0) text(ctx, `o ${ars(p.input.totals.totalArs)} al cambio de hoy`, W - M, T + 152, { size: 30, color: gray, align: 'right' })
  if (cuotas.length) {
    let cx = W - M
    const cy = T + (ars0 ? 176 : 124)
    for (const c of cuotas.slice().reverse()) {
      const w = measure(ctx, c, 28, 600) + 44
      fillR(ctx, cx - w, cy, w, 58, 29, mix(accent, '#ffffff', 0.86))
      text(ctx, c, cx - w / 2, cy + 39, { size: 28, weight: 600, color: darken(accent, 0.28), align: 'center' })
      cx -= w + 12
    }
  }

  footer(ctx, p, M, footTop, gray, accent, '#e5e5ea')
}

// ── Keynote: negro, el equipo con su reflejo ─────────────────────────────────
function keynoteBackground(ctx: C, p: Prepared) {
  const { W, H, accent } = p
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, W, H)
  const glow = ctx.createRadialGradient(W / 2, H * 0.3, 20, W / 2, H * 0.3, W * 0.85)
  const pale = luminance(accent) > 0.42
  glow.addColorStop(0, `${accent}${pale ? '58' : 'aa'}`)
  glow.addColorStop(0.45, `${accent}${pale ? '1f' : '33'}`)
  glow.addColorStop(1, '#00000000')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)
  const low = ctx.createRadialGradient(W * 0.85, H, 10, W * 0.85, H, W * 0.7)
  low.addColorStop(0, `${mix(accent, '#ff2d55', 0.5)}55`)
  low.addColorStop(1, '#00000000')
  ctx.fillStyle = low
  ctx.fillRect(0, 0, W, H)
  // Logo en una pastilla clara (los logos suelen ser oscuros).
  const pillW = p.input.org.logo ? Math.min(360, 64 * (p.input.org.logoRatio || 1)) + 56 : measure(ctx, p.input.org.name, 34, 700) + 64
  fillR(ctx, W / 2 - pillW / 2, 56, pillW, 88, 44, 'rgba(255,255,255,0.94)')
  logo(ctx, p, W / 2, 68, pillW - 56, 64, '#1d1d1f', 'center')
}

function keynote(ctx: C, p: Prepared) {
  const { W, H, accent } = p
  keynoteBackground(ctx, p)

  // De abajo hacia arriba: cuotas, pesos, precio, canje, detalle (o la lista, si son
  // varios productos) y título; el equipo, con su reflejo, usa lo que queda arriba.
  const footTop = H - 150
  const square = H < 1200
  const multi = p.input.draft.items.length > 1
  // Varios productos en un cuadrado: pesos y cuotas van juntos, y el título genérico deja su lugar.
  const tight = multi && square
  const list = rows(p)
  const table = multi ? fitRows(list, H > 1500 ? 8 : square ? 5 : 6) : []
  const cuotas = cuotasText(p).slice(-2)
  const pesos = p.input.look.showArs && p.input.totals.totalArs > 0 ? ars(p.input.totals.totalArs) : null
  const under: { s: string; size: number; weight: number; color: string }[] = tight
    ? [{ s: [pesos, cuotas.at(-1)].filter(Boolean).join('   ·   '), size: 31, weight: 600, color: '#d2d2d7' }]
    : [{ s: pesos ? `${pesos} al cambio de hoy` : '', size: 32, weight: 400, color: '#a1a1a6' }, { s: cuotas.join('  ·  '), size: 30, weight: 600, color: '#d2d2d7' }]
  const extras = p.input.totals.tradeIn > 0 || p.input.totals.discount > 0
  // Con canje o descuento, el precio de lista va en el renglón del detalle («Naranja cósmico · USD 1.310»).
  const detail = multi ? null : extras ? [list[0]?.detail, usd(p.input.totals.subtotal)].filter(Boolean).join('  ·  ') : list[0]?.detail
  const title = tight ? null : fitTitle(ctx, titleOf(p), W - 140, 76, 700, 58)
  let by = footTop - 46
  const lines = under.filter((u) => u.s).reverse().map((u) => {
    const at = { ...u, y: by }
    by -= 54
    return at
  })
  if (lines.length) by -= 6
  const priceY = by
  by -= tight ? 112 : 128
  const extrasY = extras && !multi ? by : null
  if (extrasY !== null) by -= 54
  const detailY = detail ? by : null
  if (detail) by -= 54
  const rowH = square ? 48 : 56
  const boxH = table.length * rowH + 26
  const boxY = by + 8 - boxH
  if (multi) by = boxY - 42
  const titleY = by - ((title?.lines.length ?? 1) - 1) * (title?.lead ?? 0)
  const top = tight ? 172 : 190
  // El reflejo ocupa un cuarto del equipo, debajo: se le deja ese lugar antes del título.
  const mirror = tight ? 1 : 1.26
  const room = (title ? titleY - title.size - 4 : boxY - 26) - top
  const stageH = Math.max(120, Math.min(room / mirror, Math.round(H * 0.42)))
  const stageTop = top + Math.max(0, (room - stageH * mirror) / 2)

  if (p.hero) {
    shadow(ctx, `${accent}88`, 80, 0)
    const r = drawContain(ctx, p.hero.img, p.hero.ratio, 0, stageTop, W, stageH)
    noShadow(ctx)
    // El reflejo se desvanece en franjas (sin tapar el brillo del fondo con negro).
    const reflH = r.h * 0.26
    const steps = tight ? 0 : 10
    for (let k = 0; k < steps; k++) {
      ctx.save()
      rrect(ctx, r.x - 20, r.y + r.h + 4 + (reflH / steps) * k, r.w + 40, reflH / steps + 0.5, 0)
      ctx.clip()
      ctx.globalAlpha = 0.2 * (1 - k / steps) ** 1.6
      ctx.translate(0, (r.y + r.h) * 2 + 8)
      ctx.scale(1, -1)
      image(ctx, p.hero.img, r.x, r.y, r.w, r.h)
      ctx.restore()
    }
  }

  let y = titleY
  for (const l of title?.lines ?? []) {
    text(ctx, l, W / 2, y, { size: title!.size, weight: 700, color: '#f5f5f7', align: 'center' })
    y += title!.lead
  }
  if (detailY !== null && detail) text(ctx, detail, W / 2, detailY, { size: 32, color: '#a1a1a6', align: 'center', maxWidth: W - 160 })
  if (extrasY !== null) {
    const parts = list.filter((r) => r.kind !== 'item').map((r) => `${r.title} ${r.amount}`).join('   ·   ')
    text(ctx, parts, W / 2, extrasY, { size: 32, weight: 600, color: lighten(accent, 0.35), align: 'center', maxWidth: W - 140, minSize: 26 })
  }
  if (multi) {
    fillR(ctx, 100, boxY, W - 200, boxH, 30, 'rgba(255,255,255,0.1)')
    table.forEach((r, i) => rowLine(ctx, r, 132, boxY + 13 + rowH * (i + 0.5) + 10, W - 264, { size: square ? 28 : 30, ink: '#f5f5f7', soft: '#a1a1a6', minus: lighten(accent, 0.35) }))
  }
  text(ctx, usd(p.input.totals.total), W / 2, priceY, { size: tight ? 112 : 128, weight: 700, color: '#ffffff', align: 'center', tracking: -0.035, maxWidth: W - 120, minSize: 72 })
  for (const l of lines) text(ctx, l.s, W / 2, l.y, { size: l.size, weight: l.weight, color: l.color, align: 'center', maxWidth: W - 120 })

  footer(ctx, p, 80, footTop, '#98989d', lighten(accent, 0.3), 'rgba(255,255,255,0.16)', 'center', false)
}

// ── Vidriera: el color de la marca de punta a punta ──────────────────────────
function vidrieraBackground(ctx: C, p: Prepared, M: number): { ink: string; soft: string; light: boolean } {
  const { W, H, accent } = p
  const light = isLight(accent)
  const ink = light ? '#141414' : '#ffffff'
  const soft = light ? 'rgba(20,20,20,0.66)' : 'rgba(255,255,255,0.8)'
  const bg = ctx.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, lighten(accent, 0.1))
  bg.addColorStop(1, darken(accent, 0.22))
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)
  // Una franja de luz en diagonal y un círculo grande, como una vidriera.
  ctx.save()
  ctx.globalAlpha = light ? 0.22 : 0.14
  ctx.fillStyle = '#ffffff'
  ctx.beginPath()
  ctx.moveTo(W * 0.48, 0)
  ctx.lineTo(W * 0.78, 0)
  ctx.lineTo(W * 0.34, H)
  ctx.lineTo(W * 0.04, H)
  ctx.closePath()
  ctx.fill()
  ctx.globalAlpha = light ? 0.16 : 0.1
  ctx.beginPath()
  ctx.arc(W * 0.86, H * 0.3, W * 0.42, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()

  const pillW = p.input.org.logo ? Math.min(320, 56 * (p.input.org.logoRatio || 1)) + 48 : measure(ctx, p.input.org.name, 30, 700) + 56
  fillR(ctx, M, 60, pillW, 80, 40, '#ffffff')
  logo(ctx, p, M + 24, 72, pillW - 48, 56, '#141414')
  if (p.input.number) text(ctx, `#${p.input.number}`, W - M, 114, { size: 30, weight: 700, color: soft, align: 'right' })
  return { ink, soft, light }
}

/** El sticker redondo de «Hasta 12 cuotas». */
function cuotasSticker(ctx: C, p: Prepared, x: number, y: number, r: number) {
  const best = p.input.look.showCuotas ? (p.options?.[0]?.o.cuotas ?? p.input.totals.cuotas).at(-1) : null
  if (!best) return
  const { accent } = p
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate((-12 * Math.PI) / 180)
  shadow(ctx, 'rgba(0,0,0,0.25)', 30, 12)
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  noShadow(ctx)
  const k = r / 138
  const tone = onWhite(accent)
  text(ctx, 'Hasta', 0, -50 * k, { size: 28 * k, weight: 600, color: darken(tone, 0.12), align: 'center' })
  text(ctx, `${best.installments}`, 0, 34 * k, { size: 112 * k, weight: 800, color: tone, align: 'center', family: 'rounded' })
  text(ctx, 'cuotas', 0, 76 * k, { size: 30 * k, weight: 700, color: darken(tone, 0.12), align: 'center' })
  ctx.restore()
}

function vidriera(ctx: C, p: Prepared) {
  const { W, H } = p
  const M = 72
  const { ink, soft, light } = vidrieraBackground(ctx, p, M)

  // Se arma de abajo hacia arriba: el pie, el precio, los renglones y el título
  // tienen su lugar fijo, y el equipo usa lo que queda. Así nada se pisa.
  const square = H < 1200
  const list = bodyRows(p, H > 1500 ? 8 : square ? 5 : 6)
  const showList = list.length > 1
  const soloDetail = showList ? null : list[0]?.detail ?? null
  const ars0 = p.input.look.showArs && p.input.totals.totalArs > 0
  const footTop = H - 150
  const priceY = footTop - 40 - (ars0 ? 56 : 0)
  const rowH = square ? 50 : 60
  const boxH = showList ? list.length * rowH + 26 : 0
  const boxY = priceY - 152 - boxH
  // Varios productos en un cuadrado: el título genérico deja su lugar al equipo.
  const title = square && p.input.draft.items.length > 1 ? null : fitTitle(ctx, titleOf(p), W - M * 2, 72, 800, 56)
  const titleY = (showList ? boxY - 36 : priceY - (soloDetail ? 212 : 168)) - ((title?.lines.length ?? 1) - 1) * (title?.lead ?? 0)
  const stageTop = 160
  const stageH = Math.max(150, (title ? titleY - title.size - 8 : boxY - 24) - stageTop)
  // Con poco lugar arriba, el sticker de las cuotas va al lado del precio.
  const low = stageH < 250

  // El equipo, inclinado.
  if (p.hero) {
    ctx.save()
    // Inclinado ocupa más que parado: se calcula para que no pise el título ni se salga por la derecha.
    const cos = Math.cos(0.157)
    const sin = Math.sin(0.157)
    const at = H > 1500 ? 0.56 : 0.62
    const r = p.hero.ratio
    const hh = Math.min(stageH / (cos + sin * r), (2 * (W * (1 - at) - 40)) / (cos * r + sin))
    ctx.translate(W * at, stageTop + stageH / 2)
    ctx.rotate(-0.157)
    shadow(ctx, 'rgba(0,0,0,0.35)', 60, 34)
    image(ctx, p.hero.img, (-hh * r) / 2, -hh / 2, hh * r, hh)
    ctx.restore()
    noShadow(ctx)
  }
  if (low) cuotasSticker(ctx, p, W - M - 86, priceY - 40, 86)
  else cuotasSticker(ctx, p, M + Math.min(138, stageH * 0.3) + 6, stageTop + stageH * 0.6, Math.min(138, stageH * 0.3))

  let y = titleY
  for (const l of title?.lines ?? []) {
    text(ctx, l, M, y, { size: title!.size, weight: 800, color: ink, tracking: -0.03 })
    y += title!.lead
  }
  if (!title) {
    // El lugar que el equipo deja a la izquierda.
    const ty = stageTop + stageH / 2 + 12
    text(ctx, titleOf(p), M, ty, { size: 64, weight: 800, color: ink, tracking: -0.03, maxWidth: W * 0.42, minSize: 40 })
    text(ctx, `${p.input.totals.units} productos`, M, ty + 46, { size: 30, weight: 600, color: soft })
  }
  if (showList) {
    fillR(ctx, M, boxY, W - M * 2, boxH, 32, light ? 'rgba(255,255,255,0.55)' : 'rgba(0,0,0,0.2)')
    list.forEach((r, i) => rowLine(ctx, r, M + 32, boxY + 13 + rowH * (i + 0.5) + 10, W - M * 2 - 64, { size: square ? 28 : 30, weight: 600, ink, soft, minus: ink }))
  } else if (soloDetail) {
    text(ctx, soloDetail, M, y - 24, { size: 32, weight: 600, color: soft, maxWidth: W - M * 2 })
  }

  text(ctx, usd(p.input.totals.total), M, priceY, { size: 150, weight: 800, color: ink, family: 'rounded', tracking: -0.04, maxWidth: W - M * 2 - (low ? 200 : 0), minSize: 80 })
  if (ars0) text(ctx, `${ars(p.input.totals.totalArs)} al cambio de hoy`, M, priceY + 58, { size: 32, weight: 600, color: soft })

  vidrieraFooter(ctx, p, M, footTop, ink, soft)
}

function vidrieraFooter(ctx: C, p: Prepared, M: number, footTop: number, ink: string, soft: string) {
  const { W } = p
  const top = [p.input.firstName ? `Para ${p.input.firstName}` : null, p.input.validText].filter(Boolean).join('   ·   ')
  if (top) text(ctx, top, M, footTop + 52, { size: 28, weight: 700, color: ink, maxWidth: W - M * 2 })
  const biz = [businessLine(p), p.input.look.footer].filter(Boolean).join('   ·   ')
  if (biz) text(ctx, biz, M, footTop + 96, { size: 26, weight: 500, color: soft, maxWidth: W - M * 2 })
}

// ── Ticket: el comprobante de papel ──────────────────────────────────────────
/** Los equipos asoman detrás del papel, como abrochados al ticket. `front`: cuál va adelante. */
function ticketPeek(ctx: C, p: Prepared, arts: ArtImage[], front: number, py: number) {
  // Tan grandes como entren a lo ancho, pero siempre con la parte de abajo tapada por el papel.
  const n = arts.length
  const ratio = Math.max(...arts.map((a) => a.ratio))
  const h = Math.min((py - 46) / (n > 1 ? 0.5 : 0.46), (p.W - 190) / (ratio * (1 + 0.84 * (n - 1))))
  const top = Math.max(46, py - h * 0.74)
  const widths = arts.map((a) => h * a.ratio)
  const step = widths[0] * 0.84
  const left = (p.W - (step * (n - 1) + widths[n - 1])) / 2
  const order = arts.map((_, i) => i).sort((a, b) => Math.abs(b - front) - Math.abs(a - front))
  for (const i of order) {
    shadow(ctx, 'rgba(0,0,0,0.3)', 40, 14)
    image(ctx, arts[i].img, left + step * i, top + (i === front ? 0 : 22), widths[i], h)
  }
  noShadow(ctx)
}

function ticketPaper(ctx: C, p: Prepared, ph: number, arts: (ArtImage | null)[] = [], front = 0): { py: number; pw: number; px: number } {
  const { W, H, accent } = p
  const bg = ctx.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, mix(accent, '#f2f2f7', 0.72))
  bg.addColorStop(1, mix(accent, '#e5e5ea', 0.58))
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)
  const pw = W - 180
  const px = 90
  // Si sobra lugar, el papel baja y arriba asoman los equipos; si no, queda centrado.
  const seen = arts.filter((a): a is ArtImage => !!a)
  const peek = seen.length > 0 && H - ph >= 230
  const py = peek ? H - ph - 62 : Math.max(60, (H - ph) / 2)
  if (peek) ticketPeek(ctx, p, seen, Math.min(front, seen.length - 1), py)
  const tooth = 18
  ctx.save()
  shadow(ctx, 'rgba(0,0,0,0.22)', 50, 24)
  ctx.beginPath()
  ctx.moveTo(px, py + tooth)
  for (let x = px; x < px + pw; x += tooth * 2) {
    ctx.lineTo(x + tooth, py)
    ctx.lineTo(Math.min(x + tooth * 2, px + pw), py + tooth)
  }
  ctx.lineTo(px + pw, py + ph - tooth)
  for (let x = px + pw; x > px; x -= tooth * 2) {
    ctx.lineTo(x - tooth, py + ph)
    ctx.lineTo(Math.max(x - tooth * 2, px), py + ph - tooth)
  }
  ctx.closePath()
  ctx.fillStyle = '#fffffe'
  ctx.fill()
  ctx.restore()
  noShadow(ctx)
  return { py, pw, px }
}

const TICKET_INK = '#1c1c1e'
const TICKET_GRAY = '#76767a'

/** `compact`: 1 sin el renglón del cliente, 2 además sin la dirección (para que entre en un cuadrado). */
function ticketHeadH(p: Prepared, compact = 0): number {
  const o = p.input.org
  return 90 + 82 + (o.address && p.input.look.showBusiness && compact < 2 ? 34 : 0) + 18 + 54 + (p.input.firstName && compact < 1 ? 40 : 0) + 34 + 30
}

/** El encabezado del ticket. Devuelve dónde sigue. */
function ticketHead(ctx: C, p: Prepared, py: number, pw: number, L: number, R: number, compact = 0): number {
  const { W } = p
  const o = p.input.org
  let y = py + 90
  logo(ctx, p, W / 2, y - 40, 340, 76, TICKET_INK, 'center')
  y += 82
  if (o.address && p.input.look.showBusiness && compact < 2) {
    text(ctx, o.address, W / 2, y, { size: 27, color: TICKET_GRAY, align: 'center', maxWidth: pw - 120 })
    y += 34
  }
  y += 18
  line(ctx, L, y, R, y, '#c7c7cc', 3, [10, 10])
  y += 54
  text(ctx, `${p.input.look.title.toUpperCase()}${p.input.number ? ` N.º ${String(p.input.number).padStart(4, '0')}` : ''}`, L, y, { size: 26, weight: 600, color: TICKET_INK, family: 'mono', tracking: 0.02, maxWidth: R - L - 210 })
  text(ctx, p.input.date, R, y, { size: 26, color: TICKET_GRAY, align: 'right', family: 'mono' })
  if (p.input.firstName && compact < 1) {
    y += 40
    text(ctx, `CLIENTE: ${p.input.firstName.toUpperCase()}`, L, y, { size: 24, color: TICKET_GRAY, family: 'mono' })
  }
  y += 34
  line(ctx, L, y, R, y, '#c7c7cc', 3, [10, 10])
  return y + 30
}

/** Un renglón con puntitos hasta el precio, como en un ticket. */
function ticketLine(ctx: C, L: number, R: number, y: number, title: string, amount: string, color: string, size = 32) {
  const aw = measure(ctx, amount, size, 600)
  const used = text(ctx, title, L, y, { size, weight: 600, color: TICKET_INK, maxWidth: R - L - aw - 40, minSize: Math.round(size * 0.8) }) + 16
  if (R - aw - 16 - (L + used) > 24) line(ctx, L + used, y - 8, R - aw - 16, y - 8, '#d1d1d6', 3, [3, 9])
  text(ctx, amount, R, y, { size, weight: 600, color, align: 'right' })
}

function ticketFoot(ctx: C, p: Prepared, py: number, ph: number, pw: number, L: number, R: number) {
  const { W, accent } = p
  const o = p.input.org
  const by = py + ph - 116
  line(ctx, L, by - 58, R, by - 58, '#c7c7cc', 3, [10, 10])
  if (p.input.validText) {
    clock(ctx, L + 13, by - 9, 13, darken(accent, 0.2))
    text(ctx, p.input.validText, L + 38, by, { size: 28, weight: 600, color: darken(accent, 0.2), maxWidth: R - L - 40 })
  }
  const foot = [p.input.look.footer || '¡Gracias por elegirnos!', [o.instagram ? `@${o.instagram.replace(/^@/, '')}` : null, o.phone].filter(Boolean).join(' · ')].filter(Boolean)
  text(ctx, foot.join('   ·   '), W / 2, by + 54, { size: 26, color: TICKET_GRAY, align: 'center', maxWidth: pw - 120 })
}

function ticket(ctx: C, full: Prepared) {
  const shown = fitRows(rows(full), full.H > 1500 ? 11 : full.H < 1200 ? 5 : 7)
  const ars0 = full.input.look.showArs && full.input.totals.totalArs > 0
  const cuotas = cuotasText(full).slice(-2)

  // El papel mide lo que lleva (un ticket no viene con medio metro en blanco) y queda centrado. Si no entra
  // (un cuadrado con canje y cuotas), las cuotas van en un renglón, se va el del cliente y, si hace falta,
  // se achica todo parejo: nunca un renglón arriba de otro.
  const rowsH = shown.reduce((a, r) => a + 46 + (r.detail ? 38 : 0) + 10, 0)
  const need = (lvl: number) => ticketHeadH(full, lvl) + rowsH + 44 + 96 + 50 + (ars0 ? 42 : 0) + (lvl > 0 ? Math.min(1, cuotas.length) : cuotas.length) * 40 + 210
  const room = full.H - 120
  const lvl = need(0) > room ? 1 : 0
  const k = Math.min(1, room / need(lvl))
  const p: Prepared = k < 1 ? { ...full, W: full.W / k, H: full.H / k } : full
  const { W, accent } = p
  const pw = W - 180
  const L = 90 + 64
  const R = 90 + pw - 64
  const ph = need(lvl)
  ctx.save()
  ctx.scale(k, k)
  const { py } = ticketPaper(ctx, p, ph, [p.hero])
  let y = ticketHead(ctx, p, py, pw, L, R, lvl)

  for (const r of shown) {
    y += 46
    ticketLine(ctx, L, R, y, r.title, r.amount, r.kind === 'item' ? TICKET_INK : '#248a3d')
    if (r.detail) {
      text(ctx, r.detail, L, y + 38, { size: 27, color: TICKET_GRAY, maxWidth: R - L - 250 })
      y += 38
    }
    y += 10
  }

  y += 44
  line(ctx, L, y, R, y, TICKET_INK, 4)
  y += 96
  text(ctx, p.input.totals.tradeIn > 0 ? 'TE QUEDA' : 'TOTAL', L, y - 10, { size: 32, weight: 700, color: TICKET_INK, family: 'mono', tracking: 0.04 })
  text(ctx, usd(p.input.totals.total), R, y, { size: 92, weight: 800, color: TICKET_INK, align: 'right', family: 'rounded', tracking: -0.03, maxWidth: R - L - 230, minSize: 56 })
  y += 50
  if (ars0) {
    text(ctx, `${ars(p.input.totals.totalArs)} al cambio de hoy`, R, y, { size: 29, color: TICKET_GRAY, align: 'right' })
    y += 42
  }
  const plans = lvl > 0 && cuotas.length > 1 ? [p.input.totals.cuotas.slice(-2).map((c) => `${c.installments} × ${ars(c.per)}`).join('   ·   ')] : cuotas
  for (const c of plans) {
    text(ctx, c, R, y, { size: 29, weight: 600, color: darken(accent, 0.25), align: 'right', maxWidth: R - L })
    y += 40
  }
  ticketFoot(ctx, p, py, ph, pw, L, R)
  ctx.restore()
}

// ── Wallet: una tarjeta como las de la billetera ─────────────────────────────
function walletBackground(ctx: C, p: Prepared) {
  const { W, H, accent } = p
  ctx.fillStyle = '#e9e9ee'
  ctx.fillRect(0, 0, W, H)
  const halo = ctx.createRadialGradient(W / 2, H * 0.2, 10, W / 2, H * 0.2, W)
  halo.addColorStop(0, `${accent}40`)
  halo.addColorStop(1, '#e9e9ee00')
  ctx.fillStyle = halo
  ctx.fillRect(0, 0, W, H)
}

function wallet(ctx: C, p: Prepared) {
  const { W, H, accent } = p
  walletBackground(ctx, p)

  const cx = 84
  const cy = 90
  const cw = W - cx * 2
  const ch = H - cy * 2
  const light = isLight(accent)
  const ink = light ? '#111111' : '#ffffff'
  const soft = light ? 'rgba(17,17,17,0.62)' : 'rgba(255,255,255,0.74)'
  shadow(ctx, 'rgba(0,0,0,0.25)', 60, 28)
  const card = ctx.createLinearGradient(cx, cy, cx + cw, cy + ch)
  card.addColorStop(0, lighten(accent, 0.12))
  card.addColorStop(1, darken(accent, 0.18))
  fillR(ctx, cx, cy, cw, ch, 48, card)
  noShadow(ctx)
  ctx.save()
  rrect(ctx, cx, cy, cw, ch, 48)
  ctx.clip()

  // Arriba: logo y número, como el encabezado de un pase.
  const L = cx + 56
  const R = cx + cw - 56
  walletLogo(ctx, p, L, cy + 44, ink)
  text(ctx, p.input.look.title.toUpperCase(), R, cy + 74, { size: 24, weight: 600, color: soft, align: 'right', tracking: 0.06 })
  text(ctx, p.input.number ? `#${p.input.number}` : p.input.date, R, cy + 118, { size: 40, weight: 600, color: ink, align: 'right' })

  // La franja con el equipo y, abajo, los renglones. En un cuadrado no entran los dos: con tres
  // renglones o más, la cuenta va al lado del equipo, adentro de la franja.
  const story = H > 1500
  const square = H < 1200
  const list = bodyRows(p, story ? 8 : 6)
  const multi = p.input.draft.items.length > 1
  const side = square && list.length > 2
  const below = !square && list.length > 1
  const step = story ? 54 : 44
  const stripY = cy + 170
  // Lo que queda después del encabezado, los campos, los renglones y el pie.
  const rest = ch - 170 - (below ? 356 + list.length * step + 24 : 300) - 130
  // En una historia sobra alto: lo usa el equipo (con canje son dos y los limita el ancho).
  const stripH = Math.min(rest, story ? Math.min(Math.round(ch * 0.46), p.old ? 690 : 9999) : Math.round(ch * 0.33))
  ctx.fillStyle = light ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.06)'
  ctx.fillRect(cx, stripY, cw, stripH)
  backlight(ctx, cx, stripY, cw, stripH, light ? 0.5 : 0.2)
  const rowInk = { ink, soft, minus: ink, weight: 500 }
  if (side) {
    const h = stripH - 48
    const w = p.hero ? Math.min(250, h * p.hero.ratio) : 0
    if (p.hero) {
      shadow(ctx, 'rgba(0,0,0,0.3)', 40, 20)
      drawContain(ctx, p.hero.img, p.hero.ratio, L, stripY + 24, w, h)
      noShadow(ctx)
    }
    const x = L + (w ? w + 40 : 0)
    const rh = Math.min(54, (stripH - 32) / list.length)
    const y0 = stripY + (stripH - rh * list.length) / 2
    list.forEach((r, i) => rowLine(ctx, r, x, y0 + rh * (i + 0.5) + 9, R - x, { ...rowInk, size: 27 }))
  } else heroAt(ctx, p, cx + 30, stripY + 24, cw - 60, stripH - 48, { arrow: ink, shadow: 'rgba(0,0,0,0.3)', blur: 40, drop: 20 })

  // Los campos.
  let y = stripY + stripH + 74
  const extras = p.input.totals.tradeIn > 0 || p.input.totals.discount > 0
  const what = multi ? `${p.input.totals.units} productos` : extras && !side && !below ? `${titleOf(p)}  ·  ${usd(p.input.totals.subtotal)}` : titleOf(p)
  text(ctx, (p.input.totals.tradeIn > 0 ? 'Te queda' : 'Total').toUpperCase(), L, y, { size: 22, weight: 600, color: soft, tracking: 0.06 })
  text(ctx, what, R, y, { size: 26, weight: 600, color: soft, align: 'right', maxWidth: cw * 0.64, minSize: 22 })
  y += 108
  text(ctx, usd(p.input.totals.total), L, y, { size: 112, weight: 700, color: ink, family: 'rounded', tracking: -0.035, maxWidth: cw - 112, minSize: 64 })
  y += 64
  const fields: [string, string][] = []
  if (p.input.look.showArs && p.input.totals.totalArs) fields.push(['En pesos', ars(p.input.totals.totalArs)])
  const best = p.input.look.showCuotas ? p.input.totals.cuotas.at(-1) : null
  if (best) fields.push([`${best.installments} cuotas`, ars(best.per)])
  if (p.input.totals.tradeIn > 0 && p.input.draft.tradeIn) fields.push(['Tu equipo', `− ${usd(p.input.totals.tradeIn)}`])
  walletFields(ctx, L, R, y, fields, ink, soft)
  y += 110
  if (below) {
    line(ctx, L, y - 30, R, y - 30, light ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.22)', 2)
    list.forEach((r, i) => rowLine(ctx, r, L, y - 18 + step * (i + 0.5) + 9, R - L, { ...rowInk, size: story ? 31 : 28 }))
  }

  walletFoot(ctx, p, L, R, cy + ch - 56, ink, soft, light)
  ctx.restore()
}

function walletLogo(ctx: C, p: Prepared, L: number, top: number, ink: string) {
  const lw = p.input.org.logo ? Math.min(300, 64 * (p.input.org.logoRatio || 1)) + 40 : 0
  if (p.input.org.logo) fillR(ctx, L - 8, top, lw, 84, 22, 'rgba(255,255,255,0.95)')
  logo(ctx, p, L + (p.input.org.logo ? 12 : 0), top + 10, 280, 64, p.input.org.logo ? '#111' : ink)
}

function walletFields(ctx: C, L: number, R: number, y: number, fields: [string, string][], ink: string, soft: string) {
  const colW = (R - L) / Math.max(1, Math.min(3, fields.length))
  fields.slice(0, 3).forEach(([k, v], i) => {
    const fx = L + colW * i
    text(ctx, k.toUpperCase(), fx, y, { size: 22, weight: 600, color: soft, tracking: 0.06, maxWidth: colW - 20 })
    text(ctx, v, fx, y + 46, { size: 34, weight: 600, color: ink, maxWidth: colW - 20, minSize: 24 })
  })
}

function walletFoot(ctx: C, p: Prepared, L: number, R: number, fy: number, ink: string, soft: string, light: boolean) {
  line(ctx, L, fy - 58, R, fy - 58, light ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.22)', 2)
  const tail = [p.input.validText, p.input.firstName ? `Para ${p.input.firstName}` : null].filter(Boolean).join('   ·   ')
  if (tail) text(ctx, tail, L, fy - 16, { size: 27, weight: 600, color: ink, maxWidth: R - L })
  const biz = businessLine(p)
  if (biz) text(ctx, biz, L, fy + 22, { size: 24, color: soft, maxWidth: R - L })
}

// =============================================================================
// Opciones para elegir
// =============================================================================
interface OptStyle {
  /** El fondo de cada opción (null: sin tarjeta, separadas por una raya). */
  card: ((x: number, y: number, w: number, h: number) => string | Grad) | null
  cardShadow?: string | null
  divider?: string | null
  ink: string
  soft: string
  /** Cuotas y detalles en color. */
  accent: string
  newPill: [string, string]
  otherPill: [string, string]
  pick: [string, string]
  /** El borde de la recomendada. */
  ring: string
  artShadow: string
  /** Lo que va detrás del equipo (una bandeja, un brillo). */
  stage?: (x: number, y: number, w: number, h: number) => void
  /** El texto que va afuera de las tarjetas (sobre el fondo de la imagen). */
  outside?: string
}

const optCuotas = (p: Prepared, q: PreparedOption) => (p.input.look.showCuotas ? q.o.cuotas.at(-1) ?? null : null)
const anyPick = (p: Prepared) => !!p.options?.some((q) => q.o.item.pick)

/** El título de las opciones: el modelo si es uno solo; si no, el título del presupuesto. */
function optionsTitle(p: Prepared): string {
  return p.common ?? p.input.look.title
}
function optionsSubtitle(p: Prepared): string {
  const n = p.options?.length ?? 0
  return n === 2 ? 'Dos opciones para elegir' : `${n} opciones para elegir`
}

/** La franja del canje (y el descuento), si hay. Devuelve el alto que ocupa (0 si no hay). */
function tradeStripH(p: Prepared): number {
  const first = p.options?.[0]?.o
  return first && (first.tradeIn > 0 || first.discount > 0) ? 100 : 0
}
function tradeStrip(ctx: C, p: Prepared, x: number, y: number, w: number, st: { bg: string; ink: string; soft: string }) {
  const first = p.options?.[0]?.o
  if (!first || !tradeStripH(p)) return
  const h = 100
  fillR(ctx, x, y, w, h, 30, st.bg)
  let tx = x + 30
  if (first.tradeIn > 0 && p.old) {
    fillR(ctx, x + 14, y + 12, 68, h - 24, 18, isLight(st.ink) ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.06)')
    drawContain(ctx, p.old.img, p.old.ratio, x + 20, y + 18, 56, h - 36)
    tx = x + 100
  }
  const t = p.input.draft.tradeIn
  const main = first.tradeIn > 0 && t ? `Tomamos tu ${pretty(t.title)} en ${usd(first.tradeIn)}` : `${usd(first.discount)} de descuento`
  const sub = first.tradeIn > 0
    ? `Ya está descontado de cada opción${first.discount > 0 ? `, igual que ${usd(first.discount)} de descuento` : ''}`
    : 'Ya está descontado de cada opción'
  text(ctx, main, tx, y + 44, { size: 29, weight: 600, color: st.ink, maxWidth: x + w - tx - 26, minSize: 22 })
  text(ctx, sub, tx, y + 78, { size: 24, color: st.soft, maxWidth: x + w - tx - 26 })
}

/** Columnas (2 o 3) o renglones (4 a 6), según lo que entra. */
function optionsGrid(ctx: C, p: Prepared, x: number, y: number, w: number, h: number, st: OptStyle) {
  const opts = p.options!
  const n = opts.length
  if (n <= 3) {
    const L = columnsLayout(ctx, p, w, h)
    if (L.artH >= 150) return optionColumns(ctx, p, x, y, w, h, st, L)
  }
  optionRows(ctx, p, x, y, w, h, st)
}

interface ColLayout {
  n: number
  gap: number
  cw: number
  pad: number
  nameSize: number
  nameLines: number
  priceSize: number
  small: number
  badge: number
  artH: number
}

function columnsLayout(ctx: C, p: Prepared, w: number, h: number): ColLayout {
  const opts = p.options!
  const n = opts.length
  const gap = n === 2 ? 24 : 16
  const cw = (w - gap * (n - 1)) / n
  const pad = n === 2 ? 30 : 22
  // En una historia hay alto de sobra: crece la letra (el ancho no da para más foto).
  const big = h > 1000 ? 1.16 : 1
  const nameSize = Math.round((n === 2 ? 40 : 32) * big)
  const priceSize = Math.round((n === 2 ? 70 : 54) * (n === 2 ? big : 1.08))
  const small = Math.round((n === 2 ? 26 : 23) * big)
  const nameLines = Math.max(...opts.map((q) => wrap(ctx, q.name, cw - pad * 2, nameSize, 700, 2).length))
  const anyColor = opts.some((q) => q.color)
  const anyTrade = opts[0].o.tradeIn > 0
  const showArs = p.input.look.showArs && opts.some((q) => q.o.totalArs > 0)
  const showCuotas = opts.some((q) => optCuotas(p, q))
  const badge = anyPick(p) ? Math.round(52 * big) : 0
  const textH = nameLines * nameSize * 1.12 + 20 + small * 1.85 + (anyColor ? small + 14 : 0) + 34
    + (anyTrade ? small + 12 : 0) + priceSize + (showArs ? small + 14 : 0) + (showCuotas ? small + 14 : 0)
  const artH = Math.min(h * 0.6, h - textH - pad * 2 - badge - 16)
  return { n, gap, cw, pad, nameSize, nameLines, priceSize, small, badge, artH }
}

function optionColumns(ctx: C, p: Prepared, x0: number, y0: number, w: number, h: number, st: OptStyle, L: ColLayout) {
  const opts = p.options!
  const { cw, pad, nameSize, priceSize, small, badge, artH, gap } = L
  const anyTrade = opts[0].o.tradeIn > 0
  opts.forEach((q, i) => {
    const x = x0 + i * (cw + gap)
    const cx = x + cw / 2
    if (st.card) {
      if (st.cardShadow) shadow(ctx, st.cardShadow, 40, 16)
      fillR(ctx, x, y0, cw, h, 36, st.card(x, y0, cw, h))
      noShadow(ctx)
    } else if (st.divider && i > 0) {
      line(ctx, x - gap / 2, y0 + 30, x - gap / 2, y0 + h - 30, st.divider, 2)
    }
    if (q.o.item.pick) {
      strokeR(ctx, x + 2, y0 + 2, cw - 4, h - 4, 34, st.ring, 4)
      pill(ctx, 'Recomendada', cx, y0 + 18, small - 2, st.pick)
    }
    st.stage?.(x, y0 + badge, cw, artH + pad * 2)
    const art = bestArt(q, cw - pad, artH)
    if (art) {
      shadow(ctx, st.artShadow, 36, 18)
      drawContain(ctx, art.img, art.ratio, x + pad / 2, y0 + pad + badge, cw - pad, artH)
      noShadow(ctx)
    }

    // Arriba: el nombre, el estado y el color.
    let ty = y0 + pad + badge + artH + pad * 0.7 + nameSize
    for (const l of wrap(ctx, q.name, cw - pad * 2, nameSize, 700, 2)) {
      text(ctx, l, cx, ty, { size: nameSize, weight: 700, color: st.ink, align: 'center', maxWidth: cw - pad * 2 })
      ty += nameSize * 1.12
    }
    ty += 20 - nameSize * 0.85
    pill(ctx, q.cond, cx, ty, small - 2, q.isNew ? st.newPill : st.otherPill)
    ty += small * 1.85 + small + 8
    if (q.color) text(ctx, q.color, cx, ty, { size: small, color: st.soft, align: 'center', maxWidth: cw - pad * 2 })

    // Abajo, alineado entre columnas: cuotas, pesos y el precio.
    let by = y0 + h - pad
    const best = optCuotas(p, q)
    if (best) {
      const label = L.n === 2 ? `${best.installments} cuotas de ${ars(best.per)}` : `${best.installments} × ${ars(best.per)}`
      text(ctx, label, cx, by, { size: small, weight: 600, color: st.accent, align: 'center', maxWidth: cw - pad * 2 + 10, minSize: small - 4 })
      by -= small + 14
    }
    if (p.input.look.showArs && q.o.totalArs > 0) {
      text(ctx, `o ${ars(q.o.totalArs)}`, cx, by, { size: small, color: st.soft, align: 'center', maxWidth: cw - pad * 2 + 10 })
      by -= small + 14
    }
    text(ctx, usd(q.o.total), cx, by - 4, { size: priceSize, weight: 800, color: st.ink, align: 'center', tracking: -0.03, maxWidth: cw - pad * 2 + 12, minSize: 30 })
    by -= priceSize + 4
    if (anyTrade) text(ctx, 'Te queda', cx, by, { size: small - 1, weight: 500, color: st.soft, align: 'center' })
  })
}

function optionRows(ctx: C, p: Prepared, x0: number, y0: number, w: number, h: number, st: OptStyle) {
  const all = p.options!
  const MIN = 92
  // Las que entran (la recomendada siempre); las demás quedan en el texto del mensaje.
  let fit = all.length
  while (fit > 1 && (h - 40 + 12) / fit - 12 < MIN) fit--
  const picked = all.findIndex((q) => q.o.item.pick)
  const opts = fit === all.length ? all : picked >= fit ? [...all.slice(0, fit - 1), all[picked]] : all.slice(0, fit)
  const more = all.length - opts.length
  const room = more ? h - 40 : h
  const n = opts.length
  const gap = n > 4 ? 10 : 14
  const rh = Math.min(300, (room - gap * (n - 1)) / n)
  const tier = rh >= 150 ? 'full' : rh >= 112 ? 'mid' : 'tight'
  const nameSize = tier === 'full' ? Math.max(30, Math.min(40, rh * 0.19)) : tier === 'mid' ? 28 : 26
  const priceSize = tier === 'full' ? Math.max(46, Math.min(64, rh * 0.29)) : tier === 'mid' ? 44 : 38
  const small = tier === 'full' ? Math.max(21, Math.min(26, rh * 0.135)) : tier === 'mid' ? 20 : 18
  const aw = rh * 0.72
  const tx = x0 + 20 + aw + 20
  const R = x0 + w - 28
  // El color va al lado del estado si entra entero («Titanio desierto» o «Desierto»). Si a alguna no le
  // entra y hay alto, en todas va en su propio renglón: las opciones se comparan mejor si son iguales.
  const colorBeside = (q: PreparedOption, width: number): string | undefined => {
    if (!q.color) return undefined
    const used = [q.cond, q.o.item.pick ? 'Recomendada' : ''].reduce((a, l) => a + (l ? pillWidth(ctx, l, small - 1) + 10 : 0), 0)
    return [q.color, q.color.replace(/^Titanio (color )?/, '').replace(/^./, (c) => c.toUpperCase())].find((c) => used + measure(ctx, c, small) <= width)
  }
  const priceW = (q: PreparedOption) => Math.min(w * 0.42, measure(ctx, usd(q.o.total), priceSize, 800))
  const stacked = tier === 'full' && opts.some((q) => q.color && !colorBeside(q, R - tx - priceW(q) - 28))
  // Si sobra lugar (historias), el bloque queda centrado.
  let y = y0 + Math.max(0, (room - (rh * n + gap * (n - 1))) / 2)
  for (const q of opts) {
    if (st.card) {
      if (st.cardShadow) shadow(ctx, st.cardShadow, 30, 12)
      fillR(ctx, x0, y, w, rh, tier === 'tight' ? 24 : 30, st.card(x0, y, w, rh))
      noShadow(ctx)
    }
    if (q.o.item.pick) strokeR(ctx, x0 + 2, y + 2, w - 4, rh - 4, tier === 'tight' ? 22 : 28, st.ring, 4)
    st.stage?.(x0 + 6, y + 4, aw + 28, rh - 8)
    const art = bestArt(q, aw, rh - 24)
    if (art) {
      shadow(ctx, st.artShadow, 20, 10)
      drawContain(ctx, art.img, art.ratio, x0 + 20, y + 12, aw, rh - 24)
      noShadow(ctx)
    }

    // La plata a la derecha; el nombre usa lo que queda.
    const best = optCuotas(p, q)
    const priceY = y + rh / 2 + priceSize * 0.36 - (best ? small * 0.62 : 0)
    const pw = text(ctx, usd(q.o.total), R, priceY, { size: priceSize, weight: 800, color: st.ink, align: 'right', tracking: -0.03, maxWidth: w * 0.42, minSize: 30 })
    if (best) {
      const label = tier === 'tight' ? `${best.installments} × ${ars(best.per)}` : `${best.installments} cuotas de ${ars(best.per)}`
      text(ctx, label, R, priceY + small + 8, { size: small, weight: 600, color: st.accent, align: 'right', maxWidth: w * 0.42 })
    }

    const nameW = R - tx - pw - 28
    const beside = stacked ? undefined : colorBeside(q, nameW)
    const under = stacked ? q.color : null
    const nameY = y + rh / 2 - (tier === 'tight' ? 8 : 6) - (under ? small * 0.8 : 0)
    text(ctx, q.name, tx, nameY, { size: nameSize, weight: 700, color: st.ink, maxWidth: nameW, minSize: 22 })
    const pillTop = nameY + (tier === 'tight' ? 10 : 14)
    let after = tx + pill(ctx, q.cond, tx, pillTop, small - 1, q.isNew ? st.newPill : st.otherPill, 'left') + 10
    if (q.o.item.pick) after += pill(ctx, 'Recomendada', after, pillTop, small - 1, st.pick, 'left') + 10
    if (beside) text(ctx, beside, after, pillTop + (small - 1) * 1.85 * 0.67, { size: small, color: st.soft })
    if (under) text(ctx, under, tx, pillTop + (small - 1) * 1.85 + small * 1.25, { size: small, color: st.soft, maxWidth: nameW })
    y += rh + gap
  }
  if (more) {
    text(ctx, `y ${more === 1 ? 'una opción más' : `${more} opciones más`}, en el mensaje`, x0 + 8, y0 + h - 8, { size: 24, weight: 600, color: st.outside ?? st.soft })
  }
}

function cajaOptions(ctx: C, p: Prepared) {
  const { W, H, accent } = p
  const ink = '#1d1d1f'
  const gray = '#6e6e73'
  const M = 72
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, W, H)
  cajaHeader(ctx, p, M, ink, gray)

  const y = 246
  text(ctx, optionsTitle(p), M, y, { size: 64, weight: 700, color: ink, maxWidth: W - M * 2, minSize: 44 })
  text(ctx, optionsSubtitle(p), M, y + 50, { size: 30, color: gray })

  const footTop = H - 158
  const strip = tradeStripH(p)
  const top = y + 96
  const bottom = footTop - 30 - (strip ? strip + 20 : 0)
  const X = M - 20
  const glowAt = (x: number, yy: number, w: number, h: number) => {
    const g = ctx.createRadialGradient(x + w / 2, yy + h * 0.6, 4, x + w / 2, yy + h * 0.6, Math.max(w, h) * 0.6)
    g.addColorStop(0, `${mix(accent, '#ffffff', 0.55)}66`)
    g.addColorStop(1, '#ffffff00')
    ctx.fillStyle = g
    ctx.fillRect(x, yy, w, h)
  }
  optionsGrid(ctx, p, X, top, W - X * 2, bottom - top, {
    card: (x, yy, w, h) => {
      const g = ctx.createLinearGradient(0, yy, 0, yy + h)
      g.addColorStop(0, '#f5f5f7')
      g.addColorStop(1, '#eeeef1')
      return g
    },
    ink, soft: gray, accent: darken(accent, 0.12),
    newPill: [mix(accent, '#ffffff', 0.86), darken(accent, 0.3)], otherPill: ['#e3e3e8', '#3a3a3c'],
    pick: [accent, '#ffffff'], ring: accent, artShadow: 'rgba(0,0,0,0.24)', stage: glowAt,
  })
  if (strip) tradeStrip(ctx, p, X, bottom + 20, W - X * 2, { bg: '#eaf7ee', ink: '#1d1d1f', soft: '#2f7a46' })
  footer(ctx, p, M, footTop, gray, accent, '#e5e5ea')
}

function keynoteOptions(ctx: C, p: Prepared) {
  const { W, H, accent } = p
  keynoteBackground(ctx, p)
  const y = 262
  text(ctx, optionsTitle(p), W / 2, y, { size: 68, weight: 700, color: '#f5f5f7', align: 'center', maxWidth: W - 140, minSize: 44 })
  text(ctx, optionsSubtitle(p), W / 2, y + 50, { size: 30, color: '#a1a1a6', align: 'center' })

  const footTop = H - 150
  const strip = tradeStripH(p)
  const top = y + 100
  const bottom = footTop - 30 - (strip ? strip + 20 : 0)
  const X = 52
  const rowsMode = p.options!.length > 3
  optionsGrid(ctx, p, X, top, W - X * 2, bottom - top, {
    card: rowsMode ? () => 'rgba(255,255,255,0.07)' : null,
    divider: 'rgba(255,255,255,0.14)',
    ink: '#f5f5f7', soft: '#a1a1a6', accent: lighten(accent, 0.4),
    newPill: [`${accent}55`, lighten(accent, 0.7)], otherPill: ['rgba(255,255,255,0.14)', '#e5e5ea'],
    pick: [accent, '#ffffff'], ring: `${lighten(accent, 0.2)}cc`, artShadow: `${accent}77`,
    stage: (x, yy, w, h) => backlight(ctx, x, yy, w, h, 0.12),
  })
  if (strip) tradeStrip(ctx, p, X, bottom + 20, W - X * 2, { bg: 'rgba(255,255,255,0.09)', ink: '#f5f5f7', soft: '#a1a1a6' })
  footer(ctx, p, 80, footTop, '#98989d', lighten(accent, 0.3), 'rgba(255,255,255,0.16)', 'center', false)
}

function vidrieraOptions(ctx: C, p: Prepared) {
  const { W, H, accent } = p
  const M = 72
  const { ink, soft } = vidrieraBackground(ctx, p, M)
  const sticker = p.input.look.showCuotas && !!p.options?.[0]?.o.cuotas.length
  const y = 262
  text(ctx, optionsTitle(p), M, y, { size: 72, weight: 800, color: ink, tracking: -0.03, maxWidth: W - M * 2 - (sticker ? 190 : 0), minSize: 44 })
  text(ctx, optionsSubtitle(p), M, y + 50, { size: 30, weight: 600, color: soft })
  if (sticker) cuotasSticker(ctx, p, W - M - 82, y - 26, 84)

  const footTop = H - 150
  const strip = tradeStripH(p)
  const top = y + 100
  const bottom = footTop - 26 - (strip ? strip + 18 : 0)
  optionsGrid(ctx, p, M - 20, top, W - (M - 20) * 2, bottom - top, {
    card: () => '#ffffff', cardShadow: 'rgba(0,0,0,0.18)',
    ink: '#141414', soft: '#6e6e73', accent: onWhite(darken(accent, 0.1)),
    newPill: [mix(onWhite(accent), '#ffffff', 0.86), onWhite(darken(accent, 0.3))], otherPill: ['#efeff3', '#3a3a3c'],
    pick: [accent, isLight(accent) ? '#141414' : '#ffffff'], ring: darken(accent, 0.1), artShadow: 'rgba(0,0,0,0.22)',
    outside: ink,
  })
  if (strip) tradeStrip(ctx, p, M - 20, bottom + 18, W - (M - 20) * 2, { bg: 'rgba(255,255,255,0.92)', ink: '#141414', soft: '#3a3a3c' })
  vidrieraFooter(ctx, p, M, footTop, ink, soft)
}

function ticketOptions(ctx: C, p: Prepared) {
  const { W, H, accent } = p
  const opts = p.options!
  const pw = W - 180
  const L = 90 + 64
  const R = 90 + pw - 64
  const first = opts[0].o
  const trade = first.tradeIn > 0 ? p.input.draft.tradeIn : null
  // Si no entra, se compacta: 0 completo · 1 sin «OPCIÓN n» ni el cliente (las cuotas pasan al renglón del estado) · 2 además sin cuotas ni dirección.
  const tradeH = (lvl: number) => (trade ? 46 + (lvl < 2 ? 36 : 0) : 0) + (first.discount > 0 ? 46 : 0) + (trade || first.discount > 0 ? 28 : 0)
  const optH = (q: PreparedOption, lvl: number) => (lvl === 0 ? 36 : 14) + 48 + 38 + (lvl === 0 && optCuotas(p, q) ? 38 : 0) + 34
  const total = (lvl: number, n: number) => ticketHeadH(p, lvl) + tradeH(lvl) + opts.slice(0, n).reduce((a, q) => a + optH(q, lvl), 0) + (n < opts.length ? 44 : 0) + (lvl === 2 ? 196 : 210)
  const room = H - 100
  let lvl = 0
  while (lvl < 2 && total(lvl, opts.length) > room) lvl++
  let n = opts.length
  while (n > 1 && total(lvl, n) > room) n--
  const ph = Math.min(room, total(lvl, n))
  const best = opts.findIndex((q) => q.o.item.pick)
  // Si no entran todas, la recomendada va igual (en lugar de la última que entraba).
  const list = opts.map((q, i) => ({ q, i })).filter(({ i }) => (best >= n ? i < n - 1 || i === best : i < n))
  const peek = opts.slice(0, 4)
  const { py } = ticketPaper(ctx, p, ph, peek.map((q) => q.back), Math.max(0, peek.findIndex((q) => q.o.item.pick)))
  let y = ticketHead(ctx, p, py, pw, L, R, lvl)

  if (trade) {
    y += 46
    ticketLine(ctx, L, R, y, `Tu ${pretty(trade.title)}`, `− ${usd(first.tradeIn)}`, '#248a3d', 30)
    if (lvl < 2) {
      y += 36
      text(ctx, 'Ya descontado de cada opción', L, y, { size: 25, color: TICKET_GRAY })
    }
  }
  if (first.discount > 0) {
    y += 46
    ticketLine(ctx, L, R, y, 'Descuento', `− ${usd(first.discount)}`, '#248a3d', 30)
  }
  if (trade || first.discount > 0) {
    y += 28
    line(ctx, L, y, R, y, '#c7c7cc', 3, [10, 10])
  }

  list.forEach(({ q, i }, k) => {
    const best = optCuotas(p, q)
    if (lvl === 0) {
      y += 36
      text(ctx, `OPCIÓN ${i + 1}`, L, y, { size: 22, weight: 700, color: TICKET_GRAY, family: 'mono', tracking: 0.06 })
    } else y += 14
    if (q.o.item.pick) {
      const w = text(ctx, 'RECOMENDADA', R, lvl === 0 ? y : y + 6, { size: 22, weight: 700, color: darken(accent, 0.2), family: 'mono', align: 'right', tracking: 0.04 })
      star(ctx, R - w - 16, (lvl === 0 ? y : y + 6) - 8, 10, darken(accent, 0.2))
    }
    y += 48
    ticketLine(ctx, L, R, y, `${lvl > 0 ? `${i + 1}. ` : ''}${pretty(q.o.item.title)}`, usd(q.o.total), TICKET_INK, 33)
    y += 38
    const left = [q.cond, q.color].filter(Boolean).join(' · ')
    const right = lvl === 1 && best
      ? `${best.installments} × ${ars(best.per)}`
      : p.input.look.showArs && q.o.totalArs > 0 ? ars(q.o.totalArs) : ''
    const rw = right ? measure(ctx, right, 26, lvl === 1 && best ? 600 : 400) : 0
    text(ctx, left, L, y, { size: 26, color: TICKET_GRAY, maxWidth: R - L - (right ? rw + 30 : 0) })
    if (right) text(ctx, right, R, y, { size: 26, weight: lvl === 1 && best ? 600 : 400, color: lvl === 1 && best ? darken(accent, 0.25) : TICKET_GRAY, align: 'right' })
    if (lvl === 0 && best) {
      y += 38
      text(ctx, `${best.installments} cuotas de ${ars(best.per)}`, R, y, { size: 27, weight: 600, color: darken(accent, 0.25), align: 'right' })
    }
    y += 34
    if (k < n - 1) line(ctx, L, y - 8, R, y - 8, '#e5e5ea', 2)
  })
  if (n < opts.length) {
    y += 30
    text(ctx, `y ${opts.length - n === 1 ? 'una opción más' : `${opts.length - n} opciones más`}, en el mensaje`, L, y, { size: 25, color: TICKET_GRAY })
  }
  ticketFoot(ctx, p, py, ph, pw, L, R)
}

function walletOptions(ctx: C, p: Prepared) {
  const { W, H, accent } = p
  walletBackground(ctx, p)
  const opts = p.options!
  const frontIndex = Math.max(0, opts.findIndex((q) => q.o.item.pick))
  const front = opts[frontIndex]
  const back = opts.filter((_, i) => i !== frontIndex)
  const cx = 84
  const cw = W - cx * 2
  const top = H > 1500 ? 110 : 76
  const strip = H > 1500 ? 132 : H < 1200 ? 92 : 112
  const R = cx + cw - 52
  const L0 = cx + 52

  // Atrás, apiladas como pases: cada una muestra su franja de arriba.
  back.forEach((q, k) => {
    const y = top + k * strip
    const color = mix(accent, '#ffffff', 0.62 - 0.5 * ((k + 1) / (back.length + 1)))
    const light = isLight(color)
    const ink = light ? '#111111' : '#ffffff'
    const soft = light ? 'rgba(17,17,17,0.6)' : 'rgba(255,255,255,0.72)'
    shadow(ctx, 'rgba(0,0,0,0.14)', 26, -4)
    fillR(ctx, cx, y, cw, strip + 80, 40, color)
    noShadow(ctx)
    const mid = y + strip * 0.56
    let lx = L0
    const art = q.back ?? q.art
    if (art) {
      // Asoma desde la tarjeta de adelante: se ve la mitad de arriba, donde está la cámara.
      const aw = strip * 0.62
      ctx.save()
      rrect(ctx, L0 - 10, y + 16, aw + 8, strip + 60, 0)
      ctx.clip()
      shadow(ctx, 'rgba(0,0,0,0.25)', 14, 4)
      image(ctx, art.img, L0 - 6, y + 20, aw, aw / art.ratio)
      noShadow(ctx)
      ctx.restore()
      lx = L0 + aw + 18
    }
    const pw = text(ctx, usd(q.o.total), R, mid + 10, { size: strip > 100 ? 38 : 32, weight: 700, color: ink, align: 'right' })
    text(ctx, pretty(q.o.item.title), lx, mid - 2, { size: strip > 100 ? 30 : 26, weight: 600, color: ink, maxWidth: R - lx - pw - 24 })
    text(ctx, q.cond, lx, mid + 30, { size: strip > 100 ? 23 : 20, color: soft, maxWidth: R - lx - pw - 24 })
  })

  // Adelante, la recomendada (o la primera) entera.
  const cy = top + back.length * strip
  const ch = H - cy - (H > 1500 ? 110 : 76)
  const light = isLight(accent)
  const ink = light ? '#111111' : '#ffffff'
  const soft = light ? 'rgba(17,17,17,0.62)' : 'rgba(255,255,255,0.74)'
  shadow(ctx, 'rgba(0,0,0,0.25)', 60, 20)
  const card = ctx.createLinearGradient(cx, cy, cx + cw, cy + ch)
  card.addColorStop(0, lighten(accent, 0.12))
  card.addColorStop(1, darken(accent, 0.18))
  fillR(ctx, cx, cy, cw, ch, 44, card)
  noShadow(ctx)
  ctx.save()
  rrect(ctx, cx, cy, cw, ch, 44)
  ctx.clip()

  const L = cx + 56
  const RR = cx + cw - 56
  walletLogo(ctx, p, L, cy + 40, ink)
  text(ctx, p.input.look.title.toUpperCase(), RR, cy + 70, { size: 22, weight: 600, color: soft, align: 'right', tracking: 0.06 })
  text(ctx, p.input.number ? `#${p.input.number}` : p.input.date, RR, cy + 112, { size: 38, weight: 600, color: ink, align: 'right' })

  // De abajo hacia arriba: el pie, los campos y el precio; el equipo usa lo que queda.
  const fy = cy + ch - 52
  let fieldsY = fy - 58 - 52 - 46
  const stripY = cy + 160
  const stripH = fieldsY - 164 - 62 - stripY
  // Sin alto para la franja, el equipo va parado a la derecha del precio; y si ni así entra
  // (cuadrado con cinco opciones), el precio queda centrado en lo que hay.
  const beside = stripH < 180 && stripH >= 60 ? front.back ?? front.art : null
  if (stripH < 60) fieldsY -= Math.max(0, (stripH + 62 - 20) / 2)
  const priceY = fieldsY - 64 - (beside ? 34 : 0)
  const labelY = priceY - 100
  let pw = 0
  if (stripH >= 180) {
    ctx.fillStyle = light ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.06)'
    ctx.fillRect(cx, stripY, cw, stripH)
    backlight(ctx, cx, stripY, cw, stripH, light ? 0.5 : 0.2)
    if (front.art) {
      const ah = Math.min(stripH - 40, H * 0.32)
      shadow(ctx, 'rgba(0,0,0,0.3)', 40, 20)
      drawContain(ctx, front.art.img, front.art.ratio, cx, stripY + (stripH - ah) / 2, cw, ah)
      noShadow(ctx)
    }
    if (front.o.item.pick) pill(ctx, 'Recomendada', L, stripY + 22, 21, ['rgba(255,255,255,0.92)', '#111111'], 'left')
  } else if (beside) {
    const y0 = cy + 146
    const ah = fieldsY - 50 - y0
    pw = ah * beside.ratio
    shadow(ctx, 'rgba(0,0,0,0.3)', 40, 18)
    image(ctx, beside.img, RR - pw, y0, pw, ah)
    noShadow(ctx)
  }
  if (stripH < 180 && front.o.item.pick) {
    const label = (front.o.tradeIn > 0 ? 'Te queda' : 'Precio').toUpperCase()
    pill(ctx, 'Recomendada', L + measure(ctx, label, 22, 600) + 30, labelY - 27, 20, ['rgba(255,255,255,0.92)', '#111111'], 'left')
  }
  text(ctx, (front.o.tradeIn > 0 ? 'Te queda' : 'Precio').toUpperCase(), L, labelY, { size: 22, weight: 600, color: soft, tracking: 0.06 })
  if (beside) text(ctx, pretty(front.o.item.title), L, labelY - 54, { size: 40, weight: 700, color: ink, maxWidth: cw - 112 - pw - 40, minSize: 28 })
  else text(ctx, pretty(front.o.item.title), RR, labelY, { size: 26, weight: 600, color: soft, align: 'right', maxWidth: cw * 0.6 })
  text(ctx, usd(front.o.total), L, priceY, { size: 104, weight: 700, color: ink, tracking: -0.035, maxWidth: cw - 112 - (beside ? pw + 40 : 0), minSize: 60 })
  const fields: [string, string][] = [['Estado', front.cond.replace(' · ', ', ')]]
  if (p.input.look.showArs && front.o.totalArs) fields.push(['En pesos', ars(front.o.totalArs)])
  const best = optCuotas(p, front)
  if (best) fields.push([`${best.installments} cuotas`, ars(best.per)])
  walletFields(ctx, L, RR, fieldsY, fields, ink, soft)

  walletFoot(ctx, p, L, RR, cy + ch - 52, ink, soft, light)
  ctx.restore()
}

// ── Entrada ──────────────────────────────────────────────────────────────────
const DRAW: Record<QuoteTemplate, (ctx: C, p: Prepared) => void> = { caja, keynote, vidriera, ticket, wallet }
const DRAW_OPTIONS: Record<QuoteTemplate, (ctx: C, p: Prepared) => void> = {
  caja: cajaOptions, keynote: keynoteOptions, vidriera: vidrieraOptions, ticket: ticketOptions, wallet: walletOptions,
}

/** Dibuja el presupuesto (a 1080 px de ancho: la escala la pone quien llama). */
export function drawQuote(ctx: Ctx, p: Prepared): void {
  ENV = p.env
  ;(p.options ? DRAW_OPTIONS : DRAW)[p.template](ctx, p)
}

// =============================================================================
// «¿Qué colores tenés?»: los equipos que hay, uno al lado del otro y con su
// nombre. No es un presupuesto, pero sale con las mismas letras y el mismo logo.
// =============================================================================
export interface ColorsInput {
  model: string
  category: string | null
  /** Como mucho seis. `here`: está en el local (si no, se pide). */
  colors: { name: string; here: boolean }[]
  /** «256 GB desde USD 1.160» */
  price: string | null
  look: QuoteLook
  org: QuoteOrg
}

export interface PreparedColors {
  input: ColorsInput
  env: DrawEnv
  W: number
  H: number
  arts: (ArtImage | null)[]
}

export async function prepareColors(input: ColorsInput, env: DrawEnv): Promise<PreparedColors> {
  const colors = input.colors.slice(0, MAX_OPTIONS)
  const arts = await Promise.all(colors.map((c) =>
    env.art({ model: input.model, category: input.category, name: c.name, color: swatch(c.name), view: colors.length === 1 ? 'duo' : 'back', size: 'l' }).catch(() => null)))
  // Con muchos colores los equipos son más angostos: un cuadrado no deja aire de más.
  return { input: { ...input, colors }, env, W: 1080, H: colors.length > 3 ? 1080 : 1350, arts }
}

export function drawColors(ctx: Ctx, p: PreparedColors): void {
  ENV = p.env
  const { W, H, arts } = p
  const { look, org, colors, model, price } = p.input
  const dark = look.template === 'keynote'
  const ink = dark ? '#f5f5f7' : '#1d1d1f'
  const gray = dark ? '#a1a1a6' : '#6e6e73'
  const M = 64
  const base = { input: { look, org, draft: { items: [] }, totals: {}, number: null }, env: p.env, template: look.template, W, H, accent: '#5e6f94' } as unknown as Prepared
  if (dark) keynoteBackground(ctx, base)
  else {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, W, H)
    logo(ctx, base, M, 56, 380, 76, ink)
  }

  const n = colors.length
  const titleY = dark ? 250 : 236
  const align = dark ? 'center' : 'left'
  const tx = dark ? W / 2 : M
  text(ctx, model, tx, titleY, { size: 78, weight: 700, color: ink, align, maxWidth: W - M * 2, minSize: 48 })
  const sub = [n === 1 ? colors[0].name : `En ${n} colores`, price].filter(Boolean).join('  ·  ')
  text(ctx, sub, tx, titleY + 56, { size: 34, color: gray, align, maxWidth: W - M * 2 })

  const biz = businessLine(base)
  const footH = biz ? 96 : 40
  const mixed = colors.some((c) => c.here) && colors.some((c) => !c.here)
  const nameSize = n <= 2 ? 38 : n === 3 ? 32 : n === 4 ? 29 : n === 5 ? 27 : 23
  const slot = (W - (M - 16) * 2) / n
  const lines = colors.map((c) => wrap(ctx, c.name, slot - 14, nameSize, 600, 2))
  const labelH = Math.max(...lines.map((l) => l.length)) * nameSize * 1.16 + (mixed ? 58 : 14) + 26
  const top = titleY + 100
  const bottom = H - footH - 24
  if (!dark) {
    const tray = ctx.createLinearGradient(0, top, 0, bottom)
    tray.addColorStop(0, '#f5f5f7')
    tray.addColorStop(1, '#ebebef')
    fillR(ctx, M - 24, top, W - (M - 24) * 2, bottom - top, 48, tray)
  }
  const room = bottom - top - labelH - 72
  const x0 = M - 16
  // Todos del mismo alto y parados en el mismo piso.
  const ratio = Math.max(...arts.map((a) => a?.ratio ?? 0.49))
  const h = Math.min(room, (slot * (n > 4 ? 0.95 : 0.86)) / ratio)
  const floor = top + 40 + (room + h) / 2
  arts.forEach((a, i) => {
    const cx = x0 + slot * (i + 0.5)
    if (dark) backlight(ctx, cx - slot / 2, floor - h - 30, slot, h + 60, 0.12)
    if (a) {
      const aw = h * a.ratio
      shadow(ctx, dark ? 'rgba(0,0,0,0.6)' : 'rgba(0,0,0,0.26)', 40, 20)
      image(ctx, a.img, cx - aw / 2, floor - h, aw, h)
      noShadow(ctx)
    }
    let y = floor + 34 + nameSize
    for (const l of lines[i]) {
      text(ctx, l, cx, y, { size: nameSize, weight: 600, color: ink, align: 'center', maxWidth: slot - 10, minSize: 18 })
      y += nameSize * 1.16
    }
    if (mixed) {
      const here = colors[i].here
      pill(ctx, here ? 'En el local' : 'A pedido', cx, y - nameSize * 0.6, Math.max(17, nameSize * 0.64), here ? (dark ? ['rgba(48,209,88,0.24)', '#7ee29a'] : ['#dff3e5', '#1f7a3d']) : dark ? ['rgba(255,255,255,0.14)', '#d2d2d7'] : ['#e3e3e8', '#3a3a3c'])
    }
  })
  if (biz) text(ctx, biz, dark ? W / 2 : M, H - 46, { size: 27, color: gray, align, maxWidth: W - M * 2 })
}
