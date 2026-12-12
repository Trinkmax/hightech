import { createClient } from '@supabase/supabase-js'
import { createFakeClient } from '@/lib/demo/fake-client'
import { demoFunction } from '@/lib/demo/functions'

// El navegador habla directo con Supabase con la clave publicable: RLS decide
// qué ve cada usuario (sólo lo de su organización). Todo lo de fonOS vive en el
// esquema `fonos`. Lo privilegiado (Meta, IA, dólar) corre en Edge Functions.

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!
export const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!

/**
 * Modo demo (/demo): datos de ejemplo en memoria, sin cuenta y sin tocar la
 * base. Se decide una vez, al cargar la página.
 */
export const DEMO = (() => {
  if (typeof window === 'undefined') return false
  try {
    return window.sessionStorage.getItem('fonos-demo') === '1'
  } catch {
    return false
  }
})()

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = ReturnType<typeof createClient<any, 'fonos'>>

function createReal(): Client {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return createClient<any, 'fonos'>(SUPABASE_URL, SUPABASE_KEY, {
    db: { schema: 'fonos' },
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      storageKey: 'fonos-auth',
    },
    realtime: { params: { eventsPerSecond: 10 } },
  })
}

// El cliente de mentira se arma recién al primer uso (y sólo en modo demo).
let fake: Client | null = null
export const supabase: Client = DEMO
  ? (new Proxy({} as Client, {
      get: (_t, key) => {
        fake ??= createFakeClient() as unknown as Client
        return (fake as unknown as Record<PropertyKey, unknown>)[key]
      },
    }) as Client)
  : createReal()

export const FUNCTIONS_URL = `${SUPABASE_URL}/functions/v1`

/** Llama a una Edge Function con la sesión del usuario. Devuelve la Response cruda (sirve para streaming). */
export async function callFunction(name: string, body: unknown, init?: { signal?: AbortSignal }): Promise<Response> {
  if (DEMO) return demoFunction(name, body as Record<string, unknown>, init?.signal)
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  // La clave publicable no es un JWT: va sólo en `apikey`. El Authorization
  // lleva el token del usuario, y sólo si hay sesión.
  const headers: Record<string, string> = { 'Content-Type': 'application/json', apikey: SUPABASE_KEY }
  if (token) headers.Authorization = `Bearer ${token}`
  return fetch(`${FUNCTIONS_URL}/${name}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: init?.signal,
  })
}

export interface FunctionError {
  code: string
  message: string
}

/** Lee el error {code, message} de una Edge Function (o arma uno legible). */
export async function readFunctionError(res: Response): Promise<FunctionError> {
  try {
    const j = await res.clone().json()
    if (j && typeof j.message === 'string') return { code: String(j.code ?? 'error'), message: j.message }
  } catch {
    // no era JSON
  }
  if (res.status === 404) return { code: 'no_disponible', message: 'Esta función todavía no está disponible.' }
  return { code: 'error', message: 'Algo falló. Probá de nuevo.' }
}

/** Mensaje legible de un error de PostgREST / RPC. */
export function errorMessage(err: unknown, fallback = 'Algo falló. Probá de nuevo.'): string {
  if (!err) return fallback
  if (typeof err === 'string') return err
  const e = err as { message?: string; code?: string; details?: string }
  if (e.code === '42501') return 'No tenés permiso para hacer esto.'
  if (e.code === '23505') return 'Ya existe uno igual.'
  if (e.message && e.message.length < 180 && !/^(JWT|fetch|TypeError|Failed)/i.test(e.message)) return e.message
  if (e.message && /fetch|network|Failed/i.test(e.message)) return 'Sin conexión. Revisá internet y probá de nuevo.'
  return fallback
}
