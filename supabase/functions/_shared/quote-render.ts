// =============================================================================
// Presupuestos en el servidor: las mismas plantillas de la app (quote-draw.ts),
// dibujadas con Skia (canvaskit-wasm) para cuando Tex responde solo y no hay
// nadie con fonOS abierto. No es una imagen «generada»: es la plantilla del
// local con los campos completos, igual que cuando la arma un vendedor.
//
// Lo que cambia con el navegador es sólo el entorno:
//  · las letras: Inter y JetBrains Mono (las mismas que usa la app), bajadas
//    una vez por instancia de Google Fonts en TTF (sin datos del cliente en el
//    pedido: se baja la letra entera, no «el texto a dibujar»);
//  · los equipos: las mismas fotos de la app, bajadas del sitio (una vez por
//    instancia); lo que no tiene foto, el árbol de device-art pintado con
//    art-paint.ts;
//  · el logo: llega en bytes (PNG) y lo decodifica Skia.
// =============================================================================

import CanvasKitInit from 'npm:canvaskit-wasm@0.40.0'
import { paintArt, type PaintCtx } from './art-paint.ts'
import { deviceArt } from './device-art.ts'
import { photoOf, photoPath, photoRatio } from './photos.ts'
import { FORMATS } from './presupuesto.ts'
import { type Ctx, drawQuote, type DrawEnv, prepareQuote, type QuoteRenderInput } from './quote-draw.ts'

// deno-lint-ignore no-explicit-any
type CK = any
// deno-lint-ignore no-explicit-any
type Emulated = any

// Los tipos del paquete no declaran bien la exportación por defecto (en Deno sí se puede llamar).
const init = CanvasKitInit as unknown as (opts: Record<string, unknown>) => Promise<CK>
let kit: Promise<CK> | null = null
const canvasKit = (): Promise<CK> => (kit ??= init({}))

interface FontFile {
  family: string
  weight: string
  bytes: ArrayBuffer
}
const FONT_SOURCES: [family: string, css: string][] = [
  ['Inter', 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800'],
  // Sin espacios en el nombre: el lector de «font» de Skia no entiende comillas.
  ['JBMono', 'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;600;700'],
]
let fontFiles: Promise<FontFile[]> | null = null

async function loadFonts(): Promise<FontFile[]> {
  const out: FontFile[] = []
  for (const [family, url] of FONT_SOURCES) {
    // Sin un navegador conocido, Google Fonts devuelve TTF (lo que Skia lee).
    const css = await (await fetch(url, { signal: AbortSignal.timeout(10_000) })).text()
    const faces = [...css.matchAll(/font-weight:\s*(\d+);[\s\S]*?src:\s*url\((.+?)\)\s*format\('(?:truetype|opentype)'\)/g)]
    if (!faces.length) throw new Error(`No se pudo bajar la letra ${family}.`)
    await Promise.all(faces.map(async (m) => {
      const res = await fetch(m[2], { signal: AbortSignal.timeout(10_000) })
      if (!res.ok) throw new Error(`No se pudo bajar la letra ${family} ${m[1]}.`)
      out.push({ family, weight: m[1], bytes: await res.arrayBuffer() })
    }))
  }
  return out
}
function fonts(): Promise<FontFile[]> {
  fontFiles ??= loadFonts().catch((err) => {
    fontFiles = null
    throw err
  })
  return fontFiles
}

function fromDataUrl(url: string): Uint8Array {
  const b64 = url.slice(url.indexOf(',') + 1)
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

// De dónde se bajan las fotos: el sitio de fonOS y, si no contesta, el repositorio. Son archivos
// públicos: en el pedido no viaja nada del local ni del cliente.
const PHOTO_SITES = [Deno.env.get('FONOS_APP_URL'), 'https://hightech-tan.vercel.app', 'https://raw.githubusercontent.com/Trinkmax/hightech/main/public']
  .filter((u): u is string => !!u).map((u) => u.replace(/\/$/, ''))
const photoCache = new Map<string, Promise<Uint8Array | null>>()

async function downloadPhoto(path: string): Promise<Uint8Array | null> {
  for (const site of PHOTO_SITES) {
    try {
      const res = await fetch(`${site}${path}`, { signal: AbortSignal.timeout(4000) })
      const type = res.headers.get('content-type') ?? ''
      if (res.ok && /image|octet-stream/.test(type)) return new Uint8Array(await res.arrayBuffer())
      await res.body?.cancel()
    } catch {
      // Se prueba con el siguiente; si ninguno anda, va el dibujo.
    }
  }
  return null
}

function photoBytes(path: string): Promise<Uint8Array | null> {
  let hit = photoCache.get(path)
  if (!hit) {
    if (photoCache.size > 80) photoCache.clear()
    hit = downloadPhoto(path)
    photoCache.set(path, hit)
    // Un corte momentáneo no deja a la instancia sin fotos.
    void hit.then((b) => { if (!b) photoCache.delete(path) })
  }
  return hit
}

/** Los equipos ya pintados (PNG), por modelo y color: se repiten mucho. */
const artCache = new Map<string, { png: Uint8Array; ratio: number }>()

function artPng(ck: CK, spec: { model: string | null; category: string | null; color: string | null }) {
  const key = JSON.stringify(spec)
  const hit = artCache.get(key)
  if (hit) return hit
  const art = deviceArt({ model: spec.model, category: (spec.category as never) ?? null, color: spec.color, view: 'back', id: 'pr' })
  const s = 2
  const c: Emulated = ck.MakeCanvas(Math.ceil(art.w * s), Math.ceil(art.h * s))
  try {
    const x = c.getContext('2d')
    x.scale(s, s)
    paintArt(x as PaintCtx, art, (d) => c.makePath2D(d))
    const out = { png: fromDataUrl(c.toDataURL('image/png')), ratio: art.w / art.h }
    if (artCache.size > 200) artCache.clear()
    artCache.set(key, out)
    return out
  } finally {
    c.dispose()
  }
}

/**
 * La imagen del presupuesto (PNG, 1080 px de ancho). `input.org.logo` se
 * ignora: el logo llega en `logoPng`.
 */
export async function renderQuotePng(input: QuoteRenderInput, logoPng?: Uint8Array | null): Promise<{ png: Uint8Array; width: number; height: number }> {
  const [ck, files] = await Promise.all([canvasKit(), fonts()])
  const f = FORMATS.find((x) => x.key === input.look.format) ?? FORMATS[0]
  const canvas: Emulated = ck.MakeCanvas(f.w, f.h)
  try {
    for (const ff of files) canvas.loadFont(ff.bytes, { family: ff.family, style: 'normal', weight: ff.weight })
    let logo: unknown = null
    let logoRatio = 1
    if (logoPng?.length) {
      try {
        // La imagen del canvas emulado trae width/height como números (no como en la API de Skia).
        const img = canvas.decodeImage(logoPng)
        logo = img
        logoRatio = Number(img.width) / Math.max(1, Number(img.height))
      } catch {
        // Un logo que no se puede leer no frena el presupuesto: va el nombre del local.
      }
    }
    const env: DrawEnv = {
      fonts: { sans: 'Inter', mono: 'JBMono' },
      tracking: false,
      art: async ({ model, category, color, name, view, size }) => {
        const photo = photoOf(model, name, { cover: true })
        const bytes = photo ? await photoBytes(photoPath(photo, view, size)) : null
        if (photo && bytes) {
          try {
            return { img: canvas.decodeImage(bytes), ratio: photoRatio(photo, view) }
          } catch {
            // Un archivo que Skia no puede leer no frena el presupuesto.
          }
        }
        const a = artPng(ck, { model, category, color })
        return { img: canvas.decodeImage(a.png), ratio: a.ratio }
      },
    }
    const p = await prepareQuote({ ...input, org: { ...input.org, logo, logoRatio } }, env)
    drawQuote(canvas.getContext('2d') as Ctx, p)
    return { png: fromDataUrl(canvas.toDataURL('image/png')), width: f.w, height: f.h }
  } finally {
    canvas.dispose()
  }
}
