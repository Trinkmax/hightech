// =============================================================================
// Respuestas, errores y lectura de pedidos: lo mismo en todas las funciones.
//
// Un error es siempre JSON { code, message } con su estado HTTP. `message` va
// en español y la app lo muestra tal cual, así que tiene que poder leerlo una
// persona que atiende un local, no un programador.
// =============================================================================
import { corsHeaders } from './cors.ts'

export type ErrorCode = 'invalido' | 'sin_sesion' | 'sin_permiso' | 'no_encontrada' | 'sin_clave' | 'limite' | 'error'

const STATUS: Record<ErrorCode, number> = {
  invalido: 400,
  sin_sesion: 401,
  sin_permiso: 403,
  no_encontrada: 404,
  sin_clave: 422,
  limite: 429,
  error: 500,
}

export class HttpError extends Error {
  code: ErrorCode
  status: number

  constructor(code: ErrorCode, message: string, status?: number) {
    super(message)
    this.name = 'HttpError'
    this.code = code
    this.status = status ?? STATUS[code]
  }
}

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', ...headers },
  })
}

/** Convierte cualquier error en la respuesta { code, message }. Lo inesperado se registra y sale genérico. */
export function fail(err: unknown): Response {
  if (err instanceof HttpError) return json({ code: err.code, message: err.message }, err.status)
  console.error('error no controlado:', errText(err))
  return json({ code: 'error', message: 'Algo falló de nuestro lado. Probá de nuevo en un rato.' }, 500)
}

/**
 * Un error en una línea para el log. Nunca incluye `details`: Postgres pone
 * ahí la fila que falló («Failing row contains…»), con el texto del mensaje.
 */
export function errText(err: unknown): string {
  if (err instanceof Error) return `${err.name}: ${err.message}`.slice(0, 300)
  if (err && typeof err === 'object') {
    const e = err as { code?: unknown; message?: unknown; status?: unknown }
    return [e.status, e.code, e.message].filter((x) => typeof x === 'string' || typeof x === 'number').join(' ').slice(0, 300) || 'error'
  }
  return String(err).slice(0, 300)
}

/**
 * Una promesa suelta que falla (una tarea en segundo plano, un stream que se
 * corta) no tiene que tirar abajo al worker, que puede estar atendiendo otros
 * pedidos. Se registra y se sigue. Llamar una vez al cargar la función.
 */
export function installRejectionGuard(): void {
  addEventListener('unhandledrejection', (event) => {
    console.error('promesa sin manejar:', errText((event as PromiseRejectionEvent).reason))
    event.preventDefault()
  })
}

const TOO_BIG = 'El pedido es demasiado grande.'

/** Lee el cuerpo crudo con tope de tamaño (corta apenas se pasa, sin cargarlo entero). */
export async function readBody(req: Request, maxBytes: number) {
  const declared = Number(req.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > maxBytes) throw new HttpError('invalido', TOO_BIG, 413)
  return await drain(req.body, maxBytes, () => new HttpError('invalido', TOO_BIG, 413))
}

async function drain(body: ReadableStream<Uint8Array> | null, maxBytes: number, tooBig: () => Error) {
  if (!body) return new Uint8Array(0)
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => {})
      throw tooBig()
    }
    chunks.push(value)
  }
  const out = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

/** Un texto JSON como objeto. Cualquier otra cosa es un pedido inválido. */
export function parseJsonObject(raw: string): Record<string, unknown> {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new HttpError('invalido', 'El pedido no es un JSON válido.')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new HttpError('invalido', 'El pedido no es un JSON válido.')
  }
  return parsed as Record<string, unknown>
}

/** El cuerpo como objeto JSON. */
export async function readJson(req: Request, maxBytes: number): Promise<Record<string, unknown>> {
  return parseJsonObject(new TextDecoder().decode(await readBody(req, maxBytes)))
}

/** Comparación en tiempo constante: no filtra por tiempos cuánto del valor coincide. */
export function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a)
  const y = new TextEncoder().encode(b)
  let diff = x.length ^ y.length
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ (y[i % (y.length || 1)] ?? 0)
  return diff === 0
}

/** HMAC-SHA256 en hexadecimal. */
export async function hmacSha256Hex(secret: string, data: BufferSource): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const signature = await crypto.subtle.sign('HMAC', key, data)
  return [...new Uint8Array(signature)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID.test(v)
}

/** Un texto no vacío (recortado) o null. */
export function text(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t ? t : null
}

/** El token de `Authorization: Bearer …` (o null). */
export function bearer(req: Request): string | null {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') ?? '')
  return m ? m[1].trim() : null
}

// ── Descargas acotadas ───────────────────────────────────────────────────────
// Todo lo que se baja de afuera (planillas, medios de Meta) pasa por acá:
// sólo https, sólo los hosts permitidos (también en cada redirección, para que
// un link no nos lleve a la red interna), con tiempo y tamaño máximos.

export type FetchGuardReason = 'url' | 'host' | 'redirects' | 'too_large' | 'timeout' | 'network'

export class FetchGuardError extends Error {
  reason: FetchGuardReason

  constructor(reason: FetchGuardReason, message: string) {
    super(message)
    this.name = 'FetchGuardError'
    this.reason = reason
  }
}

export interface LimitedFetchOptions {
  headers?: Record<string, string>
  timeoutMs: number
  maxBytes: number
  allowHost: (host: string) => boolean
  maxRedirects?: number
}

export interface LimitedResponse {
  status: number
  ok: boolean
  contentType: string
  finalHost: string
  bytes: Uint8Array
}

export async function fetchLimited(url: string, opts: LimitedFetchOptions): Promise<LimitedResponse> {
  const signal = AbortSignal.timeout(opts.timeoutMs)
  let headers = { ...(opts.headers ?? {}) }
  let current: URL
  try {
    current = new URL(url)
  } catch {
    throw new FetchGuardError('url', 'dirección inválida')
  }
  try {
    for (let hop = 0; hop <= (opts.maxRedirects ?? 5); hop++) {
      if (current.protocol !== 'https:') throw new FetchGuardError('url', 'sólo se aceptan direcciones https')
      if (!opts.allowHost(current.hostname.toLowerCase())) throw new FetchGuardError('host', `host no permitido: ${current.hostname}`)
      const res = await fetch(current, { headers, redirect: 'manual', signal })
      if (res.status >= 300 && res.status < 400 && res.headers.has('location')) {
        await res.body?.cancel().catch(() => {})
        const next = new URL(res.headers.get('location')!, current)
        // Como hace el navegador: la credencial no viaja a otro origen.
        if (next.origin !== current.origin) {
          headers = Object.fromEntries(Object.entries(headers).filter(([k]) => k.toLowerCase() !== 'authorization'))
        }
        current = next
        continue
      }
      const declared = Number(res.headers.get('content-length') ?? '')
      if (Number.isFinite(declared) && declared > opts.maxBytes) {
        await res.body?.cancel().catch(() => {})
        throw new FetchGuardError('too_large', 'archivo demasiado grande')
      }
      const bytes = await drain(res.body, opts.maxBytes, () => new FetchGuardError('too_large', 'archivo demasiado grande'))
      return {
        status: res.status,
        ok: res.ok,
        contentType: (res.headers.get('content-type') ?? '').toLowerCase(),
        finalHost: current.hostname.toLowerCase(),
        bytes,
      }
    }
    throw new FetchGuardError('redirects', 'demasiadas redirecciones')
  } catch (err) {
    if (err instanceof FetchGuardError) throw err
    const name = err instanceof Error ? err.name : ''
    if (name === 'TimeoutError' || name === 'AbortError') throw new FetchGuardError('timeout', 'tardó demasiado')
    throw new FetchGuardError('network', errText(err))
  }
}
