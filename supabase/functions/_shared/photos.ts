// ⚠️ COPIA GENERADA de src/lib/domain/photos.ts — no editar acá. Correr: npm run sync:shared
// =============================================================================
// Las fotos de los equipos: qué foto le toca a «iPhone 17 Pro» + «Azul».
//
// PURO (lo usan la app y Tex en el servidor). Los archivos están en
// public/equipos y sus datos en photos-data.ts; los dos los genera
// scripts/fotos/procesar.py.
//
// El color de una lista viene como lo escribe cada proveedor («Azul»,
// «Borgoña», «Púrpura profundo») y el mismo nombre es otro color según el
// modelo: el «Azul» del 15 es casi blanco y el del 17 Pro, marino. Por eso se
// busca por FAMILIA de color dentro del modelo: en cada iPhone hay un solo azul,
// un solo negro, un solo verde. Lo que no tiene foto devuelve null y se dibuja
// (device-art.ts).
// =============================================================================

import { swatch } from './colors.ts'
import { findModel, IPHONES } from './devices.ts'
import { PHOTOS, PHOTOS_VERSION, type PhotoData } from './photos-data.ts'

export type PhotoView = 'duo' | 'back' | 'front'
export type PhotoSize = 's' | 'm' | 'l'

export interface DevicePhoto {
  model: string
  /** Carpeta y archivo. */
  slug: string
  color: string
  /** El nombre del color en ese modelo («Naranja cósmico»). */
  colorName: string
  /** El tono del equipo, medido en la foto. */
  tone: string
  /** false: no se sabe el color y va uno neutro del modelo. */
  known: boolean
  /** Ancho / alto de cada vista (el plegable sólo tiene el par). */
  ratio: { duo: number; back: number | null; front: number | null }
  /** Alto en px de cada tamaño, por vista. */
  px: Record<PhotoView, number>
}

const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

// ── Familias de color ────────────────────────────────────────────────────────
type Hue = 'verde' | 'rojo' | 'naranja' | 'rosa' | 'violeta' | 'natural' | 'dorado' | 'amarillo' | 'negro' | 'azul' | 'blanco'

// En orden: «verde azulado» es verde, «cielo nocturno» es oscuro y no celeste.
const HUES: [Hue, RegExp][] = [
  ['verde', /\b(verde|green|salvia|sage|teal|menta|alpino|alpine)\b/],
  ['rojo', /\b(burdeos|borgona|bordo|burgundy|vino|rojo|roja|red)\b/],
  ['naranja', /\b(naranja|orange|cosmico|cosmic|coral)\b/],
  ['rosa', /\b(rosa|rosado|rosada|pink|blush)\b/],
  ['violeta', /\b(violeta|purple|morado|morada|purpura|lavanda|lavender|lila)\b/],
  ['natural', /\bnatural\b/],
  ['dorado', /\b(desierto|desert|dorado|dorada|oro|gold|champagne)\b/],
  ['amarillo', /\b(amarillo|amarilla|yellow)\b/],
  ['negro', /\b(nocturno|night|negro|negra|black|medianoche|midnight|grafito|graphite|espacial|gris|gray|grey)\b/],
  ['azul', /\b(azul|blue|celeste|sierra|pacifico|pacific|ultramar|ultramarine|ultramarino|niebla|neblina|mist|sky|cielo|glacial|glaciar|glacier|hielo)\b/],
  ['blanco', /\b(blanco|blanca|white|estelar|estrella|starlight|plata|plateado|plateada|silver|nube|cloud)\b/],
]

/** La familia de un color escrito de cualquier manera («Púrpura profundo» → violeta). */
export function hueOf(color: string | null | undefined): Hue | null {
  if (!color) return null
  const f = fold(color)
  // «Azul sierra» y «azul alpino» son el mismo azul del 13 Pro: la palabra azul manda sobre la montaña.
  if (/\bazul\b|\bblue\b/.test(f) && !/\bverde\b|\bgreen\b|\bnocturno\b/.test(f)) return 'azul'
  return HUES.find(([, re]) => re.test(f))?.[0] ?? null
}

const INDEX = new Map<string, { name: string; data: PhotoData; hues: Map<Hue, PhotoData['colors'][number]> }>()
for (const [name, data] of Object.entries(PHOTOS)) {
  const hues = new Map<Hue, PhotoData['colors'][number]>()
  for (const c of data.colors) {
    const h = hueOf(c[1])
    if (h && !hues.has(h)) hues.set(h, c)
  }
  INDEX.set(fold(name), { name, data, hues })
}

// Sin color, uno que no engañe: el más neutro que tenga el modelo.
const NEUTRAL: Hue[] = ['negro', 'natural', 'blanco']
// El color con el que se presentó cada línea, para cuando se muestra el modelo y no una unidad.
const COVER: Record<string, Hue> = {
  'iPhone 18 Pro': 'rojo', 'iPhone 18 Pro Max': 'rojo', 'iPhone 17 Pro': 'naranja', 'iPhone 17 Pro Max': 'naranja', 'iPhone Air': 'azul',
  'iPhone 17': 'violeta', 'iPhone 17e': 'rosa', 'iPhone 16 Pro': 'dorado', 'iPhone 16 Pro Max': 'dorado', 'iPhone 16': 'azul',
  'iPhone 16 Plus': 'azul', 'iPhone 15 Pro': 'natural', 'iPhone 15 Pro Max': 'natural', 'iPhone 15': 'rosa', 'iPhone 15 Plus': 'rosa',
  'iPhone 14 Pro': 'violeta', 'iPhone 14 Pro Max': 'violeta', 'iPhone 14': 'azul', 'iPhone 14 Plus': 'azul', 'iPhone 13 Pro': 'azul',
  'iPhone 13 Pro Max': 'azul', 'iPhone 13': 'rosa', 'iPhone 13 mini': 'rosa',
}

/**
 * La foto de un equipo, o null si no hay. Sin color (o con uno que no es de ese
 * modelo) va uno neutro, o el de presentación con `cover`.
 */
export function photoOf(model: string | null | undefined, color?: string | null, opts: { cover?: boolean } = {}): DevicePhoto | null {
  if (!model) return null
  const hit = INDEX.get(fold(model))
  if (!hit) return null
  const { name, data, hues } = hit
  const f = color ? fold(color) : ''
  const hue = hueOf(color)
  const exact = f ? data.colors.find((c) => fold(c[1]) === f) : undefined
  // «Gris» a secas en un titanio es el natural.
  const asked = exact ?? (hue === 'negro' && /^(gris|gray|grey)( titanio)?$/.test(f) ? hues.get('natural') : undefined) ?? (hue ? hues.get(hue) : undefined)
  const other = () => (opts.cover && COVER[name] && hues.get(COVER[name])) || NEUTRAL.map((h) => hues.get(h)).find(Boolean) || data.colors[0]
  const c = asked ?? other()
  return {
    model: name, slug: data.slug, color: c[0], colorName: c[1], tone: c[2], known: !!asked,
    ratio: { duo: data.duo, back: data.back ?? null, front: data.front ?? null },
    px: { duo: data.px[0], back: data.px[1], front: data.px[2] },
  }
}

/** La dirección de una foto, desde la raíz del sitio. Si el modelo no tiene esa vista, va el par. */
export function photoPath(p: DevicePhoto, view: PhotoView = 'duo', size: PhotoSize = 'm'): string {
  const v = p.ratio[view] ? view : 'duo'
  return `/equipos/${p.slug}/${p.color}-${v}-${size}.webp?v=${PHOTOS_VERSION}`
}

export const photoRatio = (p: DevicePhoto, view: PhotoView): number => p.ratio[view] ?? p.ratio.duo

/** Los tres tamaños para `srcset`: el navegador baja el justo para la pantalla (una miniatura pesa 1 KB). */
export function photoSrcSet(p: DevicePhoto, view: PhotoView): string {
  const ratio = photoRatio(p, view)
  const heights: [PhotoSize, number][] = [['s', 144], ['m', 380], ['l', p.px[p.ratio[view] ? view : 'duo']]]
  return heights.map(([size, h]) => `${photoPath(p, view, size)} ${Math.round(h * ratio)}w`).join(', ')
}

export interface ModelColor {
  name: string
  tone: string
  photo: DevicePhoto | null
}

/** Los colores de un modelo, en el orden en que los presenta Apple, cada uno con su foto y su tono. */
export function modelColors(model: string | null | undefined): ModelColor[] {
  const hit = model ? INDEX.get(fold(model)) : undefined
  const names = findModel(model)?.colors ?? []
  if (!hit) return names.map((name) => ({ name, tone: swatch(name) ?? '#8e8e93', photo: null }))
  const out: ModelColor[] = []
  const used = new Set<string>()
  for (const name of [...names, ...hit.data.colors.map((c) => c[1])]) {
    const photo = photoOf(hit.name, name)
    if (!photo?.known || used.has(photo.color)) continue
    used.add(photo.color)
    out.push({ name, tone: photo.tone, photo })
  }
  return out
}

/** El tono de un equipo: el medido en su foto; si no hay foto, el del nombre del color. */
export function toneOf(model: string | null | undefined, color: string | null | undefined): string | null {
  const p = photoOf(model, color)
  return p?.known ? p.tone : swatch(color)
}

// ── Leer un título ───────────────────────────────────────────────────────────
const NAMES = [...IPHONES.map((d) => d.name)].sort((a, b) => b.length - a.length).map((name) => ({ name, key: fold(name) }))

/** «iPhone 17 Pro 256GB Azul» → el modelo y el color (para lo que sólo guarda el título, como una venta). */
export function readDevice(title: string | null | undefined): { model: string; color: string | null } | null {
  if (!title) return null
  const f = ` ${fold(title)} `
  const hit = NAMES.find(({ key }) => f.includes(` ${key} `))
  if (!hit) return null
  const rest = f.replace(` ${hit.key} `, ' ').replace(/\b\d+ ?(gb|tb)\b/g, ' ').trim()
  return { model: hit.name, color: hueOf(rest) ? rest : null }
}

/** Lo que nombra un turno: qué se lleva y, en un canje, qué entrega («iPhone 17 Pro 256GB Azul · entrega su 13»). */
export function devicesInText(text: string | null | undefined): { takes: { model: string; color: string | null } | null; gives: string | null } {
  const t = text ?? ''
  const given = /\b(?:entrega|deja|trae|da)\b(?:\s+(?:su|un|el|mi))?\s+(?:iphone\s+)?(\d{2}e?(?:\s*(?:pro\s*max|pro|plus|mini))?|iphone\s+(?:air|se\s*\d?))/i.exec(t)
  const gives = given ? findModel(/^iphone/i.test(given[1]) ? given[1] : `iPhone ${given[1]}`)?.name ?? null : null
  return { takes: readDevice(given ? t.slice(0, given.index) : t), gives }
}
