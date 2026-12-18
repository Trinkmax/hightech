// =============================================================================
// Las imágenes de presupuesto en el navegador.
//
// Las plantillas viven en lib/domain/quote-draw.ts (las mismas que usa Tex en
// el servidor); acá sólo se pone lo del navegador: las letras, las fotos de los
// equipos (o su dibujo, como SVG → imagen) y el canvas. La vista previa es
// exactamente la imagen que se manda.
//
// Las letras son Inter y JetBrains Mono (las carga next/font en el layout), no
// las del sistema: así la imagen sale igual desde un iPhone, un Android, una
// compu con Windows o desde Tex.
// =============================================================================

import { artToSvg, deviceArt, svgDataUrl } from '@/lib/domain/device-art'
import { photoOf, photoPath, photoRatio } from '@/lib/domain/photos'
import {
  drawColors, drawQuote, prepareColors, prepareQuote, TEMPLATE_ACCENT, type ColorsInput, type Ctx, type DrawEnv, type QuoteOrg, type QuoteRenderInput,
} from '@/lib/domain/quote-draw'

export { TEMPLATE_ACCENT }
export type { ColorsInput, QuoteOrg, QuoteRenderInput }

const cache = new Map<string, Promise<HTMLImageElement>>()
export function loadImage(src: string): Promise<HTMLImageElement> {
  let p = cache.get(src)
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image()
      img.decoding = 'async'
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('imagen'))
      img.src = src
    })
    cache.set(src, p)
    p.catch(() => cache.delete(src))
  }
  return p
}

function cssVar(name: string): string {
  if (typeof document === 'undefined') return ''
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

let env: DrawEnv | null = null
function browserEnv(): DrawEnv {
  if (env) return env
  const inter = cssVar('--font-inter')
  const mono = cssVar('--font-jetbrains')
  env = {
    fonts: {
      sans: `${inter ? `${inter}, ` : ''}-apple-system, BlinkMacSystemFont, "Helvetica Neue", "Segoe UI", Roboto, Arial, sans-serif`,
      mono: `${mono ? `${mono}, ` : ''}ui-monospace, "SF Mono", Menlo, Consolas, monospace`,
    },
    tracking: typeof CanvasRenderingContext2D !== 'undefined' && 'letterSpacing' in CanvasRenderingContext2D.prototype,
    art: async ({ model, category, color, name, view, size }) => {
      const photo = photoOf(model, name, { cover: true })
      if (photo) {
        // Si la foto no baja (sin señal), va el dibujo: el presupuesto sale igual.
        const img = await loadImage(photoPath(photo, view, size)).catch(() => null)
        if (img) return { img, ratio: photoRatio(photo, view) }
      }
      const art = deviceArt({ model, category: (category as never) ?? null, color, view: 'back', id: 'pr' })
      const img = await loadImage(svgDataUrl(artToSvg(art, { width: art.w * 3, height: art.h * 3 })))
      return { img, ratio: art.w / art.h }
    },
  }
  return env
}

function fit(canvas: HTMLCanvasElement, w: number, h: number, scale: number): Ctx {
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Este navegador no puede dibujar la imagen.')
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
  ctx.imageSmoothingQuality = 'high'
  return ctx as unknown as Ctx
}

async function toBlob(canvas: HTMLCanvasElement): Promise<{ blob: Blob; width: number; height: number }> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('No se pudo armar la imagen.')
  return { blob, width: canvas.width, height: canvas.height }
}

/** Dibuja el presupuesto en el canvas, a escala (1 = 1080 px de ancho). */
export async function renderQuote(canvas: HTMLCanvasElement, input: QuoteRenderInput, scale = 1): Promise<void> {
  const p = await prepareQuote(input, browserEnv())
  drawQuote(fit(canvas, p.W, p.H, scale), p)
}

/** La imagen lista para mandar (PNG de 1080 px de ancho). */
export async function quoteBlob(input: QuoteRenderInput): Promise<{ blob: Blob; width: number; height: number }> {
  const canvas = document.createElement('canvas')
  await renderQuote(canvas, input, 1)
  return toBlob(canvas)
}

/** «¿Qué colores tenés?»: los equipos que hay, con su nombre. */
export async function renderColors(canvas: HTMLCanvasElement, input: ColorsInput, scale = 1): Promise<void> {
  const p = await prepareColors(input, browserEnv())
  drawColors(fit(canvas, p.W, p.H, scale), p)
}

export async function colorsBlob(input: ColorsInput): Promise<{ blob: Blob; width: number; height: number }> {
  const canvas = document.createElement('canvas')
  await fontsReady()
  await renderColors(canvas, input, 1)
  return toBlob(canvas)
}

/** Las letras listas antes de dibujar (si no, el canvas usa la de respaldo y después no se redibuja). */
export async function fontsReady(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return
  const { sans, mono } = browserEnv().fonts
  await Promise.allSettled([
    ...[400, 500, 600, 700, 800].map((w) => document.fonts.load(`${w} 40px ${sans}`)),
    ...[400, 600, 700].map((w) => document.fonts.load(`${w} 40px ${mono}`)),
  ])
}
