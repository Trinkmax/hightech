// =============================================================================
// fonos-signup — alta de una cuenta de fonOS (verify_jwt: false)
//
// Crea el usuario ya confirmado para que pueda entrar en el momento (después
// arma su organización en /bienvenida). Es un endpoint abierto, así que se
// cuida solo: valida los datos, frena por IP (fonos.signup_allowed: 6 por hora)
// y, si el dueño de la plataforma define FONOS_SIGNUP_CODE en los secretos de
// las Edge Functions, exige ese código de invitación.
// =============================================================================

import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}

function secretKey(): string | null {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}')
    if (keys && typeof keys.default === 'string') return keys.default
  } catch {
    // sin claves nuevas: se usa la heredada
  }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? null
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ code: 'invalido', message: 'Método no permitido.' }, 405)

  let body: { email?: unknown; password?: unknown; name?: unknown; code?: unknown }
  try {
    body = await req.json()
  } catch {
    return json({ code: 'invalido', message: 'El pedido no es válido.' }, 400)
  }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 160) {
    return json({ code: 'invalido', message: 'Revisá el mail: no parece válido.' }, 400)
  }
  if (password.length < 8 || password.length > 72) {
    return json({ code: 'invalido', message: 'La contraseña tiene que tener al menos 8 caracteres.' }, 400)
  }
  if (name.length < 2) return json({ code: 'invalido', message: 'Decinos tu nombre.' }, 400)

  const invite = Deno.env.get('FONOS_SIGNUP_CODE')
  if (invite && body.code !== invite) {
    return json({ code: 'sin_permiso', message: 'El código de invitación no es válido.' }, 403)
  }

  const key = secretKey()
  const url = Deno.env.get('SUPABASE_URL')
  if (!key || !url) return json({ code: 'error', message: 'El alta no está disponible en este momento.' }, 500)
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, db: { schema: 'fonos' } })

  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || '?'
  const allowed = await admin.rpc('signup_allowed', { p_ip: ip })
  if (allowed.error) {
    console.error('[signup] freno:', allowed.error.message)
    return json({ code: 'error', message: 'El alta no está disponible en este momento.' }, 500)
  }
  if (allowed.data !== true) {
    return json({ code: 'limite', message: 'Muchas cuentas nuevas desde esta conexión. Probá en un rato.' }, 429)
  }

  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: name, app: 'fonos' },
    app_metadata: { app: 'fonos' },
  })
  if (created.error) {
    const msg = created.error.message ?? ''
    if (/already|registered|exists/i.test(msg)) {
      return json({ code: 'existe', message: 'Ya hay una cuenta con ese mail. Iniciá sesión.' }, 409)
    }
    if (/password/i.test(msg)) {
      return json({ code: 'invalido', message: 'Elegí una contraseña más segura (probá con más caracteres).' }, 400)
    }
    console.error('[signup] createUser:', msg)
    return json({ code: 'error', message: 'No pudimos crear la cuenta. Probá de nuevo.' }, 500)
  }

  return json({ ok: true })
})
