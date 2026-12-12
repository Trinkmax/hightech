// =============================================================================
// fonos-tick — la única tarea programada (verify_jwt: false)
//
// La llama pg_cron cada 15 minutos y también la app («Actualizar ahora»).
//
//  · GET o POST {} →
//      { ok, scraped, inserted, skipped, message?, last: { kind:'blue', region:'cordoba', sell, quoted_at } | null, sheets }
//      a) Dólar: lee InfoDolar y guarda las cotizaciones nuevas en fonos.fx_readings.
//         Cada consulta queda anotada en fonos.fx_sync (cuándo y cómo salió).
//      b) Planillas: le pide a fonos-ingest que sincronice las fuentes `sheet`
//         que llevan más de 30 minutos sin mirarse (en segundo plano).
//
//  · POST { action: 'sheet', source_id } con el JWT de un miembro →
//      { ok, items, unchanged?, message? }   sincroniza YA esa planilla.
//
// Las planillas las lee fonos-ingest, que es quien tiene el intérprete de
// listas: acá sólo se decide cuándo y se le pasa el pedido (firmado, ver
// _shared/internal.ts). Así esta función no cambia cuando mejora el intérprete.
//
// Es un endpoint abierto: tiene que salir barato. Por eso el freno de 4 minutos
// para InfoDolar y la regla de 30 minutos para las planillas.
// =============================================================================
import { type Db, requireUser, runInBackground, serviceClient } from '../_shared/clients.ts'
import { preflight } from '../_shared/cors.ts'
import { errText, fail, fetchLimited, HttpError, installRejectionGuard, isUuid, json, readJson } from '../_shared/http.ts'
import { INFODOLAR_BLUE, INFODOLAR_HOME, isPlausible, parseNational, parseProvinces } from '../_shared/infodolar.ts'
import { callInternal } from '../_shared/internal.ts'

installRejectionGuard()

const THROTTLE_MS = 4 * 60 * 1000
const BROWSER_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

// El freno tiene dos capas:
//  · fonos.fx_sync (una sola fila): cuándo se consultó InfoDolar por última vez
//    y cómo salió. Vale para todas las instancias y también de noche o un
//    domingo, cuando no entra ninguna cotización nueva a fx_readings.
//  · esta variable: lo mismo, recordado por ESTA instancia, para no ir ni
//    siquiera a la base cuando alguien golpea el endpoint.
let lastScrapeAt = 0

const SKIPPED: DollarResult = { ok: true, scraped: 0, inserted: 0, skipped: true }

async function fetchPage(url: string): Promise<string | null> {
  try {
    const res = await fetchLimited(url, {
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'es-AR,es;q=0.9',
      },
      timeoutMs: 12_000,
      maxBytes: 3 * 1024 * 1024,
      allowHost: (host) => host === 'www.infodolar.com' || host === 'infodolar.com',
    })
    if (!res.ok) {
      console.warn('infodolar: respondió', res.status)
      return null
    }
    return new TextDecoder().decode(res.bytes)
  } catch (err) {
    console.warn('infodolar:', errText(err))
    return null
  }
}

interface DollarResult {
  ok: boolean
  scraped: number
  inserted: number
  skipped: boolean
  /** Qué falló, cuando ok es false. */
  message?: string
}

async function refreshDollar(db: Db): Promise<DollarResult> {
  const now = Date.now()
  if (now - lastScrapeAt < THROTTLE_MS) return SKIPPED

  // fx_sync y fx_readings son globales (no tienen org_id): el dólar es el mismo para todos.
  const sync = await db.from('fx_sync').select('checked_at').eq('id', true).maybeSingle()
  if (sync.error) throw new Error(`fx_sync: ${errText(sync.error)}`)
  const checkedAt = sync.data?.checked_at ? Date.parse(String(sync.data.checked_at)) : 0
  if (now - checkedAt < THROTTLE_MS) {
    lastScrapeAt = checkedAt
    return SKIPPED
  }

  // Se reserva el turno ANTES de salir a la red, y sólo si la fila sigue
  // vencida: si dos ejecuciones llegan juntas, una sola consulta a InfoDolar.
  lastScrapeAt = now
  const claimedAt = new Date(now).toISOString()
  const claim = sync.data
    ? await db.from('fx_sync').update({ checked_at: claimedAt }).eq('id', true).lt('checked_at', new Date(now - THROTTLE_MS).toISOString()).select('id')
    : await db.from('fx_sync').upsert({ id: true, checked_at: claimedAt }, { onConflict: 'id', ignoreDuplicates: true }).select('id')
  if (claim.error) throw new Error(`fx_sync: ${errText(claim.error)}`)
  if (!claim.data?.length) return SKIPPED

  const [home, blue] = await Promise.all([fetchPage(INFODOLAR_HOME), fetchPage(INFODOLAR_BLUE)])
  const at = Date.now()
  const national = (home ? parseNational(home) : []).filter((r) => isPlausible(r, at))
  const provinces = (blue ? parseProvinces(blue) : []).filter((r) => isPlausible(r, at))
  const readings = [...national, ...provinces]
  // Una página caída o con el maquetado cambiado da cero filas de ese lado.
  const problem = !readings.length
    ? 'No se pudo leer InfoDolar.'
    : !national.length
      ? 'No se pudo leer la portada de InfoDolar (dólar nacional).'
      : !provinces.length
        ? 'No se pudo leer el dólar blue por provincia.'
        : null
  const ok = problem === null

  // El resultado se anota ANTES de guardar las lecturas y pase lo que pase con
  // ellas: aunque no haya ninguna cotización nueva, el freno ya quedó puesto.
  const noted = await db.from('fx_sync').update({ checked_at: new Date(at).toISOString(), ok, readings: readings.length, message: problem }).eq('id', true)
  if (noted.error) console.error('fx_sync:', errText(noted.error))
  if (problem) console.error('infodolar:', problem, JSON.stringify({ home: Boolean(home), blue: Boolean(blue), national: national.length, provinces: provinces.length }))
  const failure = problem ? { message: problem } : {}
  // Sin ninguna fila se conserva lo que había.
  if (!readings.length) return { ok, scraped: 0, inserted: 0, skipped: false, ...failure }

  // La restricción única (fuente, tipo, región, hora, compra, venta) hace que
  // repetir la misma lectura no agregue nada: sólo entra lo que cambió.
  const saved = await db
    .from('fx_readings')
    .upsert(readings, { onConflict: 'source,kind,region,quoted_at,buy,sell', ignoreDuplicates: true })
    .select('id')
  if (saved.error) {
    await db.from('fx_sync').update({ ok: false, message: 'Se leyó InfoDolar pero no se pudieron guardar las cotizaciones.' }).eq('id', true)
    throw new Error(`fx_readings upsert: ${errText(saved.error)}`)
  }
  return { ok, scraped: readings.length, inserted: saved.data?.length ?? 0, skipped: false, ...failure }
}

async function lastCordobaBlue(db: Db) {
  const { data } = await db
    .from('fx_readings')
    .select('sell, quoted_at')
    .eq('source', 'infodolar')
    .eq('kind', 'blue')
    .eq('region', 'cordoba')
    .order('quoted_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (!data) return null
  return { kind: 'blue', region: 'cordoba', sell: data.sell === null ? null : Number(data.sell), quoted_at: String(data.quoted_at) }
}

async function tick(): Promise<Response> {
  const db = serviceClient()
  const dollar = await refreshDollar(db)

  // Las planillas pueden tardar (hasta 15 s cada una): van después de responder.
  const sheetsTask = callInternal<Record<string, unknown>>('fonos-ingest/internal', { action: 'sync_sheets' }, 140_000)
  const sheets = runInBackground(sheetsTask) ? { background: true } : await sheetsTask.catch((err) => {
    console.error('planillas:', errText(err))
    return { error: true }
  })

  return json({ ...dollar, last: await lastCordobaBlue(db), sheets })
}

async function syncOneSheet(req: Request, input: Record<string, unknown>): Promise<Response> {
  const caller = await requireUser(req)
  if (!isUuid(input.source_id)) throw new HttpError('invalido', 'Falta indicar la planilla.')
  // Con el cliente del usuario: RLS sólo devuelve la fuente a los miembros de su organización.
  const found = await caller.db
    .from('supplier_sources')
    .select('id, org_id, kind')
    .eq('id', input.source_id)
    .maybeSingle()
  if (found.error) throw new Error(`supplier_sources: ${errText(found.error)}`)
  if (!found.data) throw new HttpError('no_encontrada', 'No encontramos esa planilla.')
  if (found.data.kind !== 'sheet') throw new HttpError('invalido', 'Esa fuente no es una planilla de Google.')
  // Ya se comprobó que quien pide es miembro: fonos-ingest la baja, la interpreta y la guarda.
  const result = await callInternal<Record<string, unknown>>(
    'fonos-ingest/internal',
    { action: 'sync_sheet', org_id: String(found.data.org_id), source_id: String(found.data.id) },
    60_000,
  )
  return json(result)
}

Deno.serve(async (req: Request) => {
  const pre = preflight(req)
  if (pre) return pre
  try {
    if (req.method !== 'GET' && req.method !== 'POST') throw new HttpError('invalido', 'Método no permitido.', 405)
    // pg_cron manda {} (o nada): un cuerpo que no es JSON se toma como «sin parámetros».
    const input: Record<string, unknown> = req.method === 'POST' ? await readJson(req, 4096).catch(() => ({})) : {}
    if (input.action === 'sheet') return await syncOneSheet(req, input)
    return await tick()
  } catch (err) {
    return fail(err)
  }
})
