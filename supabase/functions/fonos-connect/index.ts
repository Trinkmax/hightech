// =============================================================================
// fonos-connect — deja andando un canal de Meta y dice qué falta
// (verify_jwt: false; la sesión se valida acá)
//
// POST { channel_id, pin? }, con la sesión del dueño o de un administrador
//   → 200 { ok, message, checks: [{ key, state: 'ok' | 'warn' | 'error', text }] }
//   → 4xx/5xx { code, message }   no se llegó a probar
//
// Cargar el token no alcanza. Meta sólo avisa de los mensajes si la cuenta de
// WhatsApp (o de Instagram) está SUSCRITA a la app, y en su panel no hay un
// botón para eso: todo figura en verde y no llega nada. Acá se suscribe, y de
// paso se prueba que la clave sirva, que no venza y que la firma sea la de esa
// app. Se puede llamar las veces que haga falta: suscribir de nuevo no cambia
// nada. Cómo quedó se guarda en el canal (`status`, `last_error`).
//
// Con `pin` (6 números) antes registra el número en la API: es el último paso
// del alta de un número propio, y Meta tampoco tiene un botón. El PIN queda
// como verificación en dos pasos de ese número; acá no se guarda ni se anota.
//
// Si el número sigue andando también en la app de WhatsApp Business, no hace falta
// registrarlo, y Meta deja traer una vez su agenda y sus chats de seis meses, en
// las 24 horas de conectarlo: se piden acá, la primera vez que todo da bien. Los
// recibe el webhook (fonos-meta-webhook/past.ts).
//
// POST /fonos-connect/historial, sin sesión: lo llama el reloj de la base. Vuelve
// a pedir los chats que Meta rechazó (a veces tarda en reconocer el número recién
// conectado; un rechazo no gasta la única oportunidad). No recibe ni devuelve
// datos, y la base limita cada cuánto se insiste (claim_phone_history).
// =============================================================================
import { type Db, getSecret, requireMember, requireUser, serviceClient } from '../_shared/clients.ts'
import { preflight } from '../_shared/cors.ts'
import { errText, fail, hmacSha256Hex, HttpError, installRejectionGuard, isUuid, json, readJson, text } from '../_shared/http.ts'
import { type ChannelRef, type GraphAnswer, graphCall, isInstagramToken } from '../_shared/meta.ts'

installRejectionGuard()

interface Check {
  key: 'numero' | 'registro' | 'avisos' | 'historial' | 'firma' | 'clave'
  state: 'ok' | 'warn' | 'error'
  /** Lo lee quien atiende el local: qué pasa y, si hay que hacer algo, dónde. */
  text: string
}

interface Report {
  checks: Check[]
  /** Lo que Meta sabe mejor que nosotros (el número, el @usuario). */
  patch: {
    display_id?: string
    external_id?: string
    waba_id?: string
    on_phone?: boolean
  }
}

type Channel = ChannelRef & { org_id: string; history_status: string | null; history_progress: number; on_phone?: boolean; phone_since?: string | null }

interface Context {
  db: Db
  orgId: string
  timezone: string
  channel: Channel
  token: string
}

// Los identificadores de Meta son sólo números. Van en la ruta del pedido.
const META_ID = /^\d{5,30}$/
const NO_ANSWER = 'Meta no respondió. Probá de nuevo en un minuto.'
const EVENTS = 'messages,message_reactions'

// Lo que da Meta para pedir los chats, desde que se conecta el número.
const HISTORY_WINDOW_MS = 24 * 60 * 60 * 1000

type Failure = Extract<GraphAnswer, { ok: false }>

/** Queda en el registro con el texto original de Meta, que nombra el permiso que falta. Nunca lleva el token. */
function note(ctx: Context, step: string, failure: Failure): void {
  console.warn('connect: Meta rechazó', JSON.stringify({ org: ctx.orgId, channel: ctx.channel.id, step, code: failure.error.code, subcode: failure.error.subcode, message: failure.message }))
}

const isPermission = (code: number | null) => code === 10 || code === 100 || code === 803 || (code !== null && code >= 200 && code <= 299)

// ── La clave ─────────────────────────────────────────────────────────────────

interface TokenInfo {
  expiresAt: number | null
  scopes: string[] | null
  /** Si la clave se dio para UNA cuenta de WhatsApp, cuál. */
  account: string | null
}

async function inspectToken(ctx: Context): Promise<TokenInfo | null> {
  const res = await graphCall(ctx.channel, ctx.token, 'GET', 'debug_token', { input_token: ctx.token })
  if (!res.ok) return null
  const d = (res.data.data ?? {}) as { expires_at?: unknown; scopes?: unknown; granular_scopes?: unknown }
  const granular = Array.isArray(d.granular_scopes) ? (d.granular_scopes as { scope?: unknown; target_ids?: unknown }[]) : []
  const targets = granular.find((g) => g?.scope === 'whatsapp_business_management')?.target_ids
  return {
    expiresAt: typeof d.expires_at === 'number' ? d.expires_at : null,
    scopes: Array.isArray(d.scopes) ? d.scopes.map(String) : null,
    account: Array.isArray(targets) && targets.length === 1 && META_ID.test(String(targets[0])) ? String(targets[0]) : null,
  }
}

function expiryCheck(info: TokenInfo | null, timezone: string): Check[] {
  if (!info || info.expiresAt === null) return []
  if (info.expiresAt === 0) return [{ key: 'clave', state: 'ok', text: 'La clave no vence' }]
  const at = new Date(info.expiresAt * 1000)
  const soon = at.getTime() - Date.now() < 3 * 24 * 60 * 60 * 1000
  const when = new Intl.DateTimeFormat('es-AR', {
    timeZone: timezone, day: 'numeric', month: 'long', ...(soon ? { hour: '2-digit', minute: '2-digit', hour12: false } : { year: 'numeric' }),
  }).format(at)
  return [{ key: 'clave', state: 'warn', text: `La clave vence el ${when} y ahí se corta la conexión. Generá una desde un usuario del sistema, con caducidad «Nunca».` }]
}

// ── La firma ─────────────────────────────────────────────────────────────────

/**
 * Con el secreto de otra app, fonOS rechazaría cada mensaje en silencio. Meta
 * deja comprobarlo: `appsecret_proof` sólo vale si el secreto es el de la app
 * que generó el token.
 */
async function signatureChecks(ctx: Context, probe: string): Promise<Check[]> {
  const [secret, verify] = await Promise.all([
    getSecret(ctx.db, ctx.orgId, 'meta_app_secret', { fresh: true }),
    getSecret(ctx.db, ctx.orgId, 'meta_verify_token', { fresh: true }),
  ])
  if (!secret) {
    return [{ key: 'firma', state: 'error', text: 'Falta la clave secreta de la app, en «App de Meta». Sin ella no podemos comprobar que los mensajes vengan de Meta, y se rechazan.' }]
  }
  if (!verify) return [{ key: 'firma', state: 'error', text: 'Falta el token de verificación, en «App de Meta». Meta lo pide para conectar el webhook.' }]
  const proof = await hmacSha256Hex(secret, new TextEncoder().encode(ctx.token))
  const res = await graphCall(ctx.channel, ctx.token, 'GET', probe, { fields: 'id', appsecret_proof: proof })
  if (!res.ok && /appsecret_proof/i.test(res.message)) {
    note(ctx, 'firma', res)
    return [{ key: 'firma', state: 'error', text: 'La clave secreta cargada en «App de Meta» no es la de la app que generó el token. Copiala de nuevo desde esa app.' }]
  }
  return [{ key: 'firma', state: 'ok', text: 'La clave secreta es la de tu app' }]
}

// ── WhatsApp ─────────────────────────────────────────────────────────────────

function registerProblem(code: number | null): string {
  switch (code) {
    case 133005:
      return 'Ese PIN no es el de este número. Si nadie lo recuerda, se cambia en el administrador de WhatsApp de Meta, en «Verificación en dos pasos».'
    case 133006:
      return 'Falta verificar el número en Meta con el código que llega por SMS o por llamada. Hacelo y probá de nuevo.'
    case 133004:
      return 'Meta tiene un problema momentáneo. Probá de nuevo en unos minutos.'
    case 133008:
    case 133009:
      return 'Hubo demasiados intentos con el PIN. Esperá un rato y probá de nuevo.'
    case 133015:
      return 'La cuenta de WhatsApp de ese número se borró hace muy poco. Esperá cinco minutos y probá de nuevo.'
    case 133016:
      return 'Ese número se intentó registrar demasiadas veces. Meta pide esperar 72 horas.'
    case null:
      return NO_ANSWER
    default:
      return isPermission(code)
        ? 'La clave no tiene permiso para registrar el número. Dale al usuario del sistema «Acceso total» a la cuenta de WhatsApp y a la de mensajes.'
        : `Meta no pudo registrar el número (código ${code}). Probá de nuevo en unos minutos.`
  }
}

/** Pide la agenda y los chats del celular. `true` si Meta aceptó mandar los chats. */
async function askHistory(ctx: Context, number: string): Promise<boolean> {
  const { db, channel, token, orgId } = ctx
  const ask = (sync_type: string) => graphCall(channel, token, 'POST', `${number}/smb_app_data`, { messaging_product: 'whatsapp', sync_type })
  // Primero la agenda: así los chats ya entran con el nombre que les puso el local.
  const names = await ask('smb_app_state_sync')
  if (!names.ok) note(ctx, 'agenda', names)
  const chats = await ask('history')
  if (!chats.ok) {
    note(ctx, 'historial', chats)
    // Con esto se ve (o se le muestra al soporte de Meta) en qué estado tiene el número.
    for (const fields of ['status,platform_type,is_on_biz_app,account_mode,health_status', 'last_onboarded_time']) {
      const about = await graphCall(channel, token, 'GET', number, { fields })
      console.warn('connect: el número según Meta', JSON.stringify(about.ok ? about.data : { message: about.message }))
    }
    return false
  }
  // Meta abrió el pase entre un pedido y el otro: la agenda se pide de nuevo.
  if (!names.ok) await ask('smb_app_state_sync')
  // Las primeras partes pueden llegar antes que esta línea: sólo se anota si el webhook no anotó nada.
  const { error } = await db
    .from('channels')
    .update({ history_status: 'running', history_progress: 0, history_at: new Date().toISOString() })
    .eq('id', channel.id)
    .eq('org_id', orgId)
    .is('history_status', null)
  if (error) console.error('connect: historial', errText(error))
  return true
}

/** Los chats y la agenda del celular. Se piden una sola vez; después sólo se cuenta cómo va. */
async function phoneHistory(ctx: Context, number: string): Promise<Check> {
  const { channel } = ctx
  if (channel.history_status === 'declined') {
    return { key: 'historial', state: 'ok', text: 'Los chats anteriores quedan sólo en el celular: así se eligió al conectarlo' }
  }
  if (channel.history_status === 'done') return { key: 'historial', state: 'ok', text: 'Los chats del celular ya están en fonOS' }
  if (channel.history_status === 'running') return { key: 'historial', state: 'ok', text: `Trayendo los chats del celular: ${channel.history_progress} %` }
  if (await askHistory(ctx, number)) {
    return { key: 'historial', state: 'ok', text: 'Trayendo los chats del celular. Dejá WhatsApp Business abierto hasta que termine' }
  }
  const since = channel.on_phone && channel.phone_since ? Date.parse(channel.phone_since) : Date.now()
  return {
    key: 'historial',
    state: 'warn',
    text: Date.now() - since < HISTORY_WINDOW_MS
      ? 'Meta todavía no deja traer los chats del celular. fonOS lo vuelve a pedir solo, hasta 24 horas después de conectar el número. Lo nuevo llega igual.'
      : 'Meta no dejó traer los chats del celular en las 24 horas que da para pedirlos. Quedan en el celular; lo nuevo llega igual.',
  }
}

async function whatsapp(ctx: Context, pin: string | null): Promise<Report> {
  const { channel, token } = ctx
  const number = channel.external_id ?? ''
  const checks: Check[] = []
  const patch: Report['patch'] = {}
  if (!META_ID.test(number)) {
    return { checks: [{ key: 'numero', state: 'error', text: 'El identificador del número (Phone number ID) tiene que ser sólo números. No es el teléfono: lo da Meta.' }], patch }
  }

  if (pin) {
    const done = await graphCall(channel, token, 'POST', `${number}/register`, { messaging_product: 'whatsapp', pin })
    if (!done.ok) {
      note(ctx, 'registro', done)
      return { checks: [{ key: 'registro', state: 'error', text: registerProblem(done.error.code) }], patch }
    }
  }

  let phone = await graphCall(channel, token, 'GET', number, { fields: 'display_phone_number,verified_name,platform_type,is_on_biz_app' })
  // Una versión vieja de la API puede no conocer el último dato.
  if (!phone.ok && /nonexisting field/i.test(phone.message)) phone = await graphCall(channel, token, 'GET', number)
  if (!phone.ok) {
    note(ctx, 'numero', phone)
    const { code } = phone.error
    checks.push(
      code === 190
        ? { key: 'clave', state: 'error', text: 'La clave no sirve o ya venció. Generá otra en Meta y pegala de nuevo.' }
        : isPermission(code)
          ? { key: 'numero', state: 'error', text: 'Esta clave no llega a ese número. Revisá el Phone number ID y que el usuario del sistema tenga asignada la cuenta de WhatsApp.' }
          : { key: 'numero', state: 'error', text: NO_ANSWER },
    )
    return { checks, patch }
  }
  const shown = text(phone.data.display_phone_number)
  const name = text(phone.data.verified_name)
  if (shown) patch.display_id = shown.slice(0, 40)
  checks.push({ key: 'numero', state: 'ok', text: [shown ?? 'Número encontrado', name].filter(Boolean).join(' · ') })
  const onPhone = phone.data.is_on_biz_app === true
  patch.on_phone = onPhone
  const platform = text(phone.data.platform_type)
  if (platform && platform !== 'CLOUD_API') {
    checks.push({ key: 'registro', state: 'error', text: 'Falta el último paso: registrar el número en la API de WhatsApp, con un PIN.' })
  }

  const info = await inspectToken(ctx)
  if (info?.scopes && !info.scopes.includes('whatsapp_business_messaging')) {
    checks.push({ key: 'clave', state: 'error', text: 'A la clave le falta el permiso whatsapp_business_messaging: sin él no se pueden mandar mensajes. Generá otra con ese permiso.' })
  }

  // El aviso de los mensajes: sin esto Meta no manda ninguno.
  const account = channel.waba_id && META_ID.test(channel.waba_id) ? channel.waba_id : (info?.account ?? null)
  if (!account) {
    checks.push({ key: 'avisos', state: 'error', text: 'Falta el ID de la cuenta de WhatsApp Business (WABA ID). Sin él no podemos pedirle a Meta que nos avise de los mensajes.' })
  } else {
    const sub = await graphCall(channel, token, 'POST', `${account}/subscribed_apps`)
    if (sub.ok) {
      if (!channel.waba_id) patch.waba_id = account
      checks.push({ key: 'avisos', state: 'ok', text: 'Meta le avisa a fonOS de cada mensaje' })
      if (onPhone) checks.push(await phoneHistory(ctx, number))
    } else {
      note(ctx, 'avisos', sub)
      checks.push({
        key: 'avisos',
        state: 'error',
        text: info?.scopes && !info.scopes.includes('whatsapp_business_management')
          ? 'A la clave le falta el permiso whatsapp_business_management: sin él Meta no nos avisa de los mensajes. Generá otra con ese permiso.'
          : isPermission(sub.error.code)
            ? 'Meta no deja activar los avisos de mensajes. Revisá el WABA ID y, en Meta, dale al usuario del sistema «Acceso total» a esa cuenta de WhatsApp.'
            : NO_ANSWER,
      })
    }
  }

  checks.push(...(await signatureChecks(ctx, number)), ...expiryCheck(info, ctx.timezone))
  return { checks, patch }
}

// ── Instagram ────────────────────────────────────────────────────────────────

// Los permisos que necesita la clave para llegar a Instagram por la página de Facebook.
const PAGE_SCOPE_LIST = ['instagram_basic', 'instagram_manage_messages', 'pages_show_list', 'pages_read_engagement', 'pages_manage_metadata', 'business_management']
/** «a, b y c». */
const enumerate = (xs: string[]): string => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}` : xs[0] ?? '')
const PAGE_SCOPES = enumerate(PAGE_SCOPE_LIST)

/** Meta suele nombrar el permiso que falta: «… one of these permissions is needed: pages_messaging». */
const namedScope = (message: string): string | null => message.match(/\b(pages_[a-z_]+|instagram_[a-z_]+|business_management)\b/)?.[1] ?? null

/**
 * La página de Facebook vinculada a la cuenta de Instagram. Por ella se llega a la
 * cuenta sin que nadie inicie sesión en Instagram desde Meta: alcanza con
 * asignarle la página al usuario del sistema. Con la clave de la página misma,
 * «me» es la página.
 */
async function linkedPage(ctx: Context): Promise<string | null> {
  const { channel, token } = ctx
  const want = channel.external_id
  const res = await graphCall(channel, token, 'GET', 'me/accounts', { fields: 'id,instagram_business_account{id}', limit: '100' })
  if (res.ok) {
    const pages = (Array.isArray(res.data.data) ? res.data.data : []) as { id?: unknown; instagram_business_account?: { id?: unknown } | null }[]
    const linked = pages.filter((p) => META_ID.test(String(p.id ?? '')) && META_ID.test(String(p.instagram_business_account?.id ?? '')))
    const hit = want ? linked.find((p) => String(p.instagram_business_account?.id) === want) : linked.length === 1 ? linked[0] : undefined
    return hit ? String(hit.id) : null
  }
  const me = await graphCall(channel, token, 'GET', 'me', { fields: 'id,instagram_business_account{id}' })
  if (!me.ok) return null
  const id = String(me.data.id ?? '')
  const ig = String((me.data.instagram_business_account as { id?: unknown } | null | undefined)?.id ?? '')
  return META_ID.test(id) && META_ID.test(ig) && (!want || ig === want) ? id : null
}

/** Lo que se le pide a Meta para saber a qué cuenta llega la clave. Por la página, también la clave de la página. */
async function findInstagram(ctx: Context, page: string | null, viaSystem: boolean): Promise<GraphAnswer & { account?: { id: string | null; username: string | null }; pageToken?: string | null }> {
  const { channel, token } = ctx
  if (page) {
    const res = await graphCall(channel, token, 'GET', page, { fields: 'access_token,instagram_business_account{id,username}' })
    if (!res.ok) return res
    const linked = (res.data.instagram_business_account ?? {}) as { id?: unknown; username?: unknown }
    const pageToken = typeof res.data.access_token === 'string' && res.data.access_token.length > 20 ? res.data.access_token : null
    return { ...res, account: { id: META_ID.test(String(linked.id ?? '')) ? String(linked.id) : null, username: text(linked.username) }, pageToken }
  }
  if (viaSystem) {
    // El usuario del sistema llega a las cuentas que el negocio le asignó: con el ID se va directo; sin él, si hay una sola, es esa.
    if (channel.external_id) {
      const res = await graphCall(channel, token, 'GET', channel.external_id, { fields: 'id,username' })
      if (!res.ok) return res
      return { ...res, account: { id: META_ID.test(String(res.data.id ?? '')) ? String(res.data.id) : null, username: text(res.data.username) } }
    }
    const res = await graphCall(channel, token, 'GET', 'me/assigned_instagram_accounts', { fields: 'id,username' })
    if (!res.ok) return res
    const list = (Array.isArray(res.data.data) ? res.data.data : []) as { id?: unknown; username?: unknown }[]
    const one = list.length === 1 ? list[0] : null
    return { ...res, account: { id: one && META_ID.test(String(one.id ?? '')) ? String(one.id) : null, username: one ? text(one.username) : null } }
  }
  const res = await graphCall(channel, token, 'GET', 'me', { fields: 'user_id,username' })
  if (!res.ok) return res
  return { ...res, account: { id: META_ID.test(String(res.data.user_id ?? '')) ? String(res.data.user_id) : null, username: text(res.data.username) } }
}

/**
 * Con una clave de Facebook (no de Instagram) se busca primero la página vinculada:
 * es el camino que no pide iniciar sesión en Instagram desde Meta. Los avisos y los
 * mensajes van con la clave de la página, que se saca de la que pegaron y queda
 * guardada en su lugar (sacada de la de un usuario del sistema, tampoco vence).
 * `keep` la guarda con la sesión de quien conecta.
 */
async function instagram(ctx: Context, keep: (token: string) => Promise<void>): Promise<Report> {
  const { channel } = ctx
  const checks: Check[] = []
  const patch: Report['patch'] = {}
  let page = channel.waba_id
  if (page && !META_ID.test(page)) {
    return { checks: [{ key: 'numero', state: 'error', text: 'El ID de la Página de Facebook tiene que ser sólo números.' }], patch }
  }
  if (channel.external_id && !META_ID.test(channel.external_id)) {
    return { checks: [{ key: 'numero', state: 'error', text: 'El ID de la cuenta de Instagram tiene que ser sólo números. No es el @usuario: lo da Meta.' }], patch }
  }
  const facebook = !isInstagramToken(ctx.token)
  // Los permisos y el vencimiento son los de la clave que pegaron: la de la página los hereda.
  const info = facebook ? await inspectToken(ctx) : null
  if (!page && facebook) page = await linkedPage(ctx)
  // Una clave de Facebook sin página es la de un usuario del sistema con la cuenta de Instagram asignada: no vence.
  const viaSystem = !page && facebook

  const found = await findInstagram(ctx, page, viaSystem)
  if (!found.ok) {
    note(ctx, 'cuenta', found)
    const { code } = found.error
    // Con los permisos de la clave a la vista se nombra el que falta, en vez de mandar a revisar todo.
    const lacking = facebook && info?.scopes ? PAGE_SCOPE_LIST.filter((s) => !info.scopes!.includes(s)) : []
    checks.push(
      code === 190
        ? { key: 'clave', state: 'error', text: 'La clave no sirve o ya venció. Generá otra en Meta y pegala de nuevo.' }
        : isPermission(code)
          ? {
              key: 'numero',
              state: 'error',
              text: !facebook
                ? 'Esta clave no llega a la cuenta de Instagram. Generala de nuevo entrando con esa cuenta.'
                : lacking.length
                  ? `A la clave le falta${lacking.length > 1 ? 'n los permisos' : ' el permiso'} ${enumerate(lacking)}: sin ${lacking.length > 1 ? 'ellos' : 'él'} no llega a la cuenta de Instagram. Generá otra desde el usuario del sistema con ${PAGE_SCOPES}.`
                  : `Esta clave no llega a la cuenta de Instagram. En Meta, asignale al usuario del sistema la página de Facebook vinculada a la cuenta, con «Mensajes y llamadas» y «Actividad de la comunidad», y generá la clave con ${PAGE_SCOPES}.`,
            }
          : { key: 'numero', state: 'error', text: NO_ANSWER },
    )
    return { checks, patch }
  }
  const id = found.account?.id ?? null
  const username = found.account?.username ?? null
  if (!id) {
    const problem = viaSystem && !channel.external_id
      ? 'La clave no tiene una sola cuenta de Instagram asignada. Escribí el ID de la cuenta del local.'
      : page
        ? 'Esa página de Facebook no tiene vinculada una cuenta profesional de Instagram.'
        : 'Meta no devolvió la cuenta de Instagram. Revisá que sea una cuenta profesional.'
    return { checks: [{ key: 'numero', state: 'error', text: problem }], patch }
  }
  if (channel.external_id && channel.external_id !== id) {
    checks.push({ key: 'numero', state: 'error', text: `La clave es de ${username ? `@${username}` : 'otra cuenta'}, con el ID ${id}. En este canal hay otro ID: corregilo.` })
    return { checks, patch }
  }
  if (!channel.external_id) patch.external_id = id
  if (username) patch.display_id = `@${username}`.slice(0, 40)
  checks.push({ key: 'numero', state: 'ok', text: username ? `@${username}` : 'Cuenta encontrada' })

  if (page) {
    if (page !== channel.waba_id) patch.waba_id = page
    if (found.pageToken && found.pageToken !== ctx.token) {
      await keep(found.pageToken)
      ctx.token = found.pageToken
    }
  }

  const needed = ['instagram_manage_messages', ...(page ? ['pages_manage_metadata'] : [])]
  const missing = info?.scopes ? needed.filter((s) => !info.scopes!.includes(s)) : []
  if (missing.length) {
    const many = missing.length > 1
    checks.push({
      key: 'clave', state: 'error',
      text: `A la clave le falta${many ? 'n los permisos' : ' el permiso'} ${missing.join(' y ')}: sin ${many ? 'ellos' : 'él'} fonOS no recibe ni manda mensajes. Generá otra con ${many ? 'esos permisos' : 'ese permiso'}.`,
    })
  }

  const account = page ?? (viaSystem ? id : 'me')
  let sub = await graphCall(channel, ctx.token, 'POST', `${account}/subscribed_apps`, { subscribed_fields: EVENTS })
  if (!sub.ok && page && isPermission(sub.error.code)) {
    // Por la página, Meta pide que esté suscrita a la app con cualquiera de sus campos;
    // «messages» puede pedir un permiso de Messenger que Instagram no necesita.
    note(ctx, 'avisos', sub)
    sub = await graphCall(channel, ctx.token, 'POST', `${account}/subscribed_apps`, { subscribed_fields: 'feed' })
  }
  if (sub.ok) checks.push({ key: 'avisos', state: 'ok', text: 'Meta le avisa a fonOS de cada mensaje' })
  else {
    note(ctx, 'avisos', sub)
    const scope = namedScope(sub.message)
    checks.push({
      key: 'avisos', state: 'error',
      text: !isPermission(sub.error.code)
        ? NO_ANSWER
        : scope
          ? `Meta no deja activar los avisos de mensajes: a la clave le falta el permiso ${scope}. Agregalo a la app en Meta si no está y generá la clave de nuevo con ese permiso.`
          : facebook
            ? 'Meta no deja activar los avisos de mensajes. Revisá que la clave tenga instagram_manage_messages y que en la app de Instagram esté prendido «Permitir acceso a los mensajes».'
            : 'Meta no deja activar los avisos de mensajes. Generá la clave de nuevo, con los permisos de mensajes de Instagram.',
    })
  }

  checks.push(...(await signatureChecks(ctx, account)), ...expiryCheck(info, ctx.timezone))
  return { checks, patch }
}

// ── El reloj ─────────────────────────────────────────────────────────────────

/** Vuelve a pedir los chats de los números a los que Meta se los rechazó. */
async function retryHistory(db: Db): Promise<Response> {
  const { data, error } = await db.rpc('claim_phone_history')
  if (error) throw new Error(`claim_phone_history: ${errText(error)}`)
  const pending = (data ?? []) as Channel[]
  let started = 0
  for (const channel of pending) {
    try {
      const token = await getSecret(db, channel.org_id, `channel:${channel.id}:token`)
      if (!token || !META_ID.test(channel.external_id ?? '')) continue
      if (await askHistory({ db, orgId: channel.org_id, timezone: '', channel, token }, channel.external_id!)) started += 1
    } catch (err) {
      console.error('connect: historial', JSON.stringify({ channel: channel.id }), errText(err))
    }
  }
  if (pending.length) console.log('connect: historial', JSON.stringify({ pending: pending.length, started }))
  return json({ ok: true })
}

// ── El pedido ────────────────────────────────────────────────────────────────

Deno.serve(async (req: Request) => {
  const pre = preflight(req)
  if (pre) return pre
  try {
    if (req.method !== 'POST') throw new HttpError('invalido', 'Método no permitido.', 405)
    if (new URL(req.url).pathname.endsWith('/historial')) return await retryHistory(serviceClient())
    const caller = await requireUser(req)
    const input = await readJson(req, 4 * 1024)
    if (!isUuid(input.channel_id)) throw new HttpError('invalido', 'Falta indicar el canal.')
    const pin = text(input.pin)
    if (pin && !/^\d{6}$/.test(pin)) throw new HttpError('invalido', 'El PIN tiene que tener 6 números.')

    // Con el cliente del usuario: RLS sólo devuelve canales de sus organizaciones.
    const found = await caller.db
      .from('channels')
      .select('id, org_id, platform, external_id, waba_id, graph_version, status, history_status, history_progress, on_phone, phone_since')
      .eq('id', input.channel_id)
      .maybeSingle()
    if (found.error) throw new Error(`channels: ${errText(found.error)}`)
    if (!found.data) throw new HttpError('no_encontrada', 'No encontramos ese canal.')
    const channel = found.data as Channel
    const orgId = channel.org_id
    const { role } = await requireMember(caller, orgId)
    if (role !== 'owner' && role !== 'admin') throw new HttpError('sin_permiso', 'Sólo el dueño o un administrador puede conectar canales.')

    const db = serviceClient()
    const [token, org] = await Promise.all([
      getSecret(db, orgId, `channel:${channel.id}:token`, { fresh: true }),
      db.from('organizations').select('timezone').eq('id', orgId).maybeSingle(),
    ])
    if (!token) throw new HttpError('sin_clave', 'Falta pegar el token de acceso de este canal.')

    const ctx: Context = { db, orgId, timezone: text(org.data?.timezone) ?? 'America/Argentina/Buenos_Aires', channel, token }
    // Con la sesión de quien conecta, como cuando pega la clave: la base sólo deja al dueño o a un administrador.
    const keep = async (value: string) => {
      const { error } = await caller.db.rpc('set_secret', { p_org: orgId, p_name: `channel:${channel.id}:token`, p_value: value })
      if (error) throw new Error(`set_secret: ${errText(error)}`)
    }
    const { checks, patch } = channel.platform === 'whatsapp' ? await whatsapp(ctx, pin) : await instagram(ctx, keep)
    const problem = checks.find((c) => c.state === 'error') ?? null

    const saved = await db
      .from('channels')
      .update({ ...patch, status: problem ? 'error' : 'connected', last_error: problem?.text ?? null })
      .eq('id', channel.id)
      .eq('org_id', orgId)
    if (saved.error) throw new Error(`channels: ${errText(saved.error)}`)
    return json({ ok: !problem, message: problem?.text ?? null, checks })
  } catch (err) {
    return fail(err)
  }
})
