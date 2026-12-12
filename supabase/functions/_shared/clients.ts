// =============================================================================
// Clientes de Supabase para las Edge Functions.
//
// Dos clientes, dos usos:
//  · service  → clave secreta, SALTEA RLS. Cada consulta tiene que filtrar por
//               org_id a mano: es la única barrera entre organizaciones.
//  · usuario  → clave publicable + el JWT de quien llama. RLS decide; sirve
//               para comprobar permisos (si la fila vuelve, es miembro).
//
// Todo fonOS vive en el esquema `fonos`.
// =============================================================================
import { createClient } from 'npm:@supabase/supabase-js@2'
import { bearer, errText, hmacSha256Hex, HttpError } from './http.ts'

/** El nombre del secreto (Vault) con la clave de Anthropic de cada organización. */
export const AI_KEY_SECRET = 'anthropic_api_key'

function env(name: string): string | undefined {
  const v = Deno.env.get(name)
  return v && v.trim() ? v.trim() : undefined
}

/** Las claves nuevas llegan como diccionario JSON { default: 'sb_…', otra: '…' }. */
function fromDict(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  try {
    const dict = JSON.parse(raw) as Record<string, unknown>
    const value = dict?.default ?? Object.values(dict ?? {})[0]
    return typeof value === 'string' && value ? value : undefined
  } catch {
    return undefined
  }
}

function supabaseUrl(): string {
  const url = env('SUPABASE_URL')
  if (!url) throw new Error('Falta SUPABASE_URL en el entorno de la función')
  return url
}

// Supabase está reemplazando anon/service_role (JWT) por claves publicables y
// secretas; las viejas dejan de funcionar a fin de 2026. Se prefieren las
// nuevas y se cae a las viejas para proyectos que todavía no migraron (o para
// el entorno local, que usa SUPABASE_SECRET_KEY / SUPABASE_PUBLISHABLE_KEY).
function secretKey(): string {
  const key = fromDict(env('SUPABASE_SECRET_KEYS')) ?? env('SUPABASE_SECRET_KEY') ?? env('SUPABASE_SERVICE_ROLE_KEY')
  if (!key) throw new Error('Falta la clave secreta de Supabase en el entorno de la función')
  return key
}

function publishableKey(): string {
  const key = fromDict(env('SUPABASE_PUBLISHABLE_KEYS')) ?? env('SUPABASE_PUBLISHABLE_KEY') ?? env('SUPABASE_ANON_KEY')
  if (!key) throw new Error('Falta la clave publicable de Supabase en el entorno de la función')
  return key
}

/** La dirección de otra función de este mismo proyecto. */
export function functionUrl(name: string): string {
  return `${supabaseUrl().replace(/\/+$/, '')}/functions/v1/${name}`
}

/**
 * HMAC-SHA256 con la clave secreta del proyecto. Con esto una función nuestra
 * le prueba a otra que es «de la casa» sin mandar la clave por la red: las dos
 * tienen la misma en su entorno y la clave nunca sale de este archivo.
 */
export async function internalHmac(message: string): Promise<string> {
  return await hmacSha256Hex(secretKey(), new TextEncoder().encode(message))
}

function make(key: string, authorization?: string) {
  // deno-lint-ignore no-explicit-any
  return createClient<any, 'fonos'>(supabaseUrl(), key, {
    db: { schema: 'fonos' },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: authorization ? { headers: { Authorization: authorization } } : undefined,
  })
}

export type Db = ReturnType<typeof make>

let service: Db | undefined
let anonymous: Db | undefined

/** Cliente con la clave secreta. Saltea RLS: filtrar SIEMPRE por org_id. */
export function serviceClient(): Db {
  service ??= make(secretKey())
  return service
}

export interface Caller {
  userId: string
  /** Cliente que actúa como ese usuario (RLS aplicado). */
  db: Db
}

const JWT_SHAPE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/

/**
 * Quién llama. El `Authorization` puede no venir (pg_cron, Meta, la app sin
 * sesión) o traer algo que no es un JWT (una clave `sb_…` o `fonos_…`): nunca
 * se reenvía sin validar. Recién cuando el token resulta ser de un usuario se
 * arma el cliente que actúa en su nombre.
 *
 * Se verifica acá aunque la función tenga verify_jwt: si un día se despliega
 * con la opción equivocada, igual no pasa nadie sin sesión. getClaims valida la
 * firma con las claves públicas del proyecto (o le pregunta a Auth si el
 * proyecto todavía firma con el secreto compartido).
 */
export async function requireUser(req: Request): Promise<Caller> {
  const token = bearer(req)
  if (!token || !JWT_SHAPE.test(token)) throw new HttpError('sin_sesion', 'Iniciá sesión para continuar.')
  anonymous ??= make(publishableKey())
  let userId: string | undefined
  try {
    const { data, error } = await anonymous.auth.getClaims(token)
    if (!error && data?.claims?.role === 'authenticated') userId = data.claims.sub
  } catch {
    // Un token mal formado hace que getClaims tire una excepción en vez de devolver el error.
  }
  if (!userId) throw new HttpError('sin_sesion', 'Tu sesión venció. Volvé a entrar.')
  return { userId, db: make(publishableKey(), `Bearer ${token}`) }
}

/** Miembro = hay una fila en memberships para (org, usuario). RLS sólo la deja ver a miembros. */
export async function requireMember(caller: Caller, orgId: string): Promise<{ role: string }> {
  const { data, error } = await caller.db
    .from('memberships')
    .select('role')
    .eq('org_id', orgId)
    .eq('user_id', caller.userId)
    .maybeSingle()
  if (error) throw new Error(`memberships: ${errText(error)}`)
  if (!data) throw new HttpError('sin_permiso', 'No sos parte de esta organización.')
  return { role: String(data.role) }
}

// ── Secretos por organización (Vault) ────────────────────────────────────────
// El webhook de Meta lee el mismo secreto en cada evento (un mensaje dispara
// tres o cuatro). Se guarda un minuto en memoria; sólo los que existen, para
// que cargar una clave nueva en Ajustes tenga efecto enseguida.
const SECRET_TTL_MS = 60_000
const secretCache = new Map<string, { value: string; at: number }>()

export async function getSecret(db: Db, orgId: string, name: string, opts: { fresh?: boolean } = {}): Promise<string | null> {
  const key = `${orgId}:${name}`
  const hit = secretCache.get(key)
  if (!opts.fresh && hit && Date.now() - hit.at < SECRET_TTL_MS) return hit.value
  const { data, error } = await db.rpc('get_secret', { p_org: orgId, p_name: name })
  if (error) throw new Error(`get_secret(${name}): ${errText(error)}`)
  const value = typeof data === 'string' && data.trim() ? data.trim() : null
  if (value) secretCache.set(key, { value, at: Date.now() })
  else secretCache.delete(key)
  return value
}

/** Cuando un servicio rechaza la clave, se olvida para leer la nueva apenas la carguen. */
export function forgetSecret(orgId: string, name: string): void {
  secretCache.delete(`${orgId}:${name}`)
}

/**
 * Deja una tarea corriendo después de responder (EdgeRuntime.waitUntil).
 * Devuelve false si el entorno no lo soporta: ahí hay que esperarla.
 */
export function runInBackground(task: Promise<unknown>): boolean {
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime
  if (typeof runtime?.waitUntil !== 'function') return false
  runtime.waitUntil(task.catch((err) => console.error('tarea en segundo plano:', errText(err))))
  return true
}
