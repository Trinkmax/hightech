// =============================================================================
// Llamadas entre nuestras propias funciones.
//
// Cada cosa pesada vive en UNA función y las demás se la piden por HTTP, así
// todas quedan chicas (arrancan más rápido y se despliegan sin dolor):
//  · fonos-ai     → el SDK de Anthropic, los prompts y el catálogo.
//  · fonos-ingest → el parser: leer listas (reglas + IA), planillas, y guardarlas.
//
// Para que quien recibe sepa que el pedido viene de otra función nuestra (y no
// de un usuario), va firmado: `x-fonos-internal: v1.<milisegundos>.<HMAC-SHA256>` de
// «<milisegundos>.<cuerpo>» con la clave secreta del proyecto, que las dos
// funciones tienen en su entorno. La clave no viaja; una firma capturada no
// sirve para otro cuerpo ni pasados cinco minutos.
// =============================================================================
import { functionUrl, internalHmac } from './clients.ts'
import { type ErrorCode, HttpError, parseJsonObject, readBody, safeEqual } from './http.ts'

export const INTERNAL_HEADER = 'x-fonos-internal'

const MAX_SKEW_MS = 5 * 60 * 1000

/**
 * Lee un pedido interno: comprueba la firma y devuelve el cuerpo como objeto.
 * Quien no la trae bien recibe 401, y nunca se lo trata como a un usuario.
 */
export async function readInternal(req: Request, maxBytes: number): Promise<Record<string, unknown>> {
  const denied = new HttpError('sin_sesion', 'La firma interna no es válida.')
  const m = /^v1\.(\d{13})\.([0-9a-f]{64})$/.exec((req.headers.get(INTERNAL_HEADER) ?? '').trim())
  // Primero la forma y la fecha: no se lee el cuerpo de quien ni siquiera trae una firma creíble.
  if (!m || Math.abs(Date.now() - Number(m[1])) > MAX_SKEW_MS) throw denied
  const raw = new TextDecoder().decode(await readBody(req, maxBytes))
  if (!safeEqual(await internalHmac(`${m[1]}.${raw}`), m[2])) throw denied
  return parseJsonObject(raw)
}

const CODES: readonly string[] = ['invalido', 'sin_sesion', 'sin_permiso', 'no_encontrada', 'sin_clave', 'limite', 'error']

/**
 * Llama a otra función nuestra con el pedido firmado y devuelve su JSON. Si
 * responde con un error { code, message }, se relanza tal cual (mismo código y
 * estado) para que quien llama decida qué hacer.
 */
export async function callInternal<T>(fn: string, payload: Record<string, unknown>, timeoutMs: number): Promise<T> {
  const body = JSON.stringify(payload)
  const ts = String(Date.now())
  let res: Response
  try {
    res = await fetch(functionUrl(fn), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [INTERNAL_HEADER]: `v1.${ts}.${await internalHmac(`${ts}.${body}`)}` },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
    throw new HttpError('error', timedOut ? `${fn} tardó demasiado en responder.` : `No se pudo llamar a ${fn}.`, timedOut ? 504 : 502)
  }
  const data = (await res.json().catch(() => null)) as { code?: unknown; message?: unknown } | null
  if (res.ok && data) return data as T
  const code = typeof data?.code === 'string' && CODES.includes(data.code) ? (data.code as ErrorCode) : 'error'
  throw new HttpError(code, typeof data?.message === 'string' ? data.message : `${fn} respondió ${res.status}.`, res.status >= 400 ? res.status : 502)
}
