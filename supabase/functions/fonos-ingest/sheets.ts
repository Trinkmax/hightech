// =============================================================================
// Planillas de Google de los proveedores → listas de precios.
//
// El proveedor comparte su planilla («cualquier persona con el enlace») o la
// publica como CSV. Acá se baja como CSV, se interpreta con las reglas y se
// guarda como una lista más. Si el contenido no cambió desde la última vez
// (mismo hash), no se guarda de nuevo.
// =============================================================================
import type { Db } from '../_shared/clients.ts'
import { errText, FetchGuardError, fetchLimited } from '../_shared/http.ts'
import { hasPrice, savePriceList } from '../_shared/lists.ts'
import { csvToText, parsePriceList } from '../_shared/price-list-parser.ts'

const SYNC_EVERY_MS = 30 * 60 * 1000
const MAX_BYTES = 2 * 1024 * 1024
const TIMEOUT_MS = 15_000

/**
 * Sólo se le pide algo a Google. El link lo carga un usuario: sin esta lista
 * blanca (que también vale para cada redirección) podría apuntar a la red
 * interna de la plataforma.
 */
export function isSheetHost(host: string): boolean {
  return host === 'docs.google.com' || host.endsWith('.googleusercontent.com')
}

/**
 * Del link que pega el usuario a la URL que devuelve CSV.
 *  · …/spreadsheets/d/<ID>/edit#gid=<GID>   → …/d/<ID>/export?format=csv&gid=<GID o 0>
 *  · …/spreadsheets/d/e/<PUB>/pubhtml        → …/d/e/<PUB>/pub?output=csv
 *  · un CSV ya publicado                     → igual
 */
export function sheetCsvUrl(raw: string): string | null {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return null
  }
  if (url.protocol === 'http:') url.protocol = 'https:'
  if (url.protocol !== 'https:' || !isSheetHost(url.hostname.toLowerCase())) return null
  if (url.hostname.toLowerCase() !== 'docs.google.com') return url.toString()

  const gid = /[#&?]gid=(\d+)/.exec(url.hash)?.[1] ?? /^\d+$/.exec(url.searchParams.get('gid') ?? '')?.[0] ?? null

  // Los links a veces traen el número de cuenta: /spreadsheets/u/0/d/<ID>/…
  const published = /^\/spreadsheets\/(?:u\/\d+\/)?d\/e\/([A-Za-z0-9_-]+)\//.exec(url.pathname)
  if (published) {
    const out = new URL(`https://docs.google.com/spreadsheets/d/e/${published[1]}/pub`)
    out.searchParams.set('output', 'csv')
    if (gid) {
      out.searchParams.set('gid', gid)
      out.searchParams.set('single', 'true')
    }
    return out.toString()
  }
  const doc = /^\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]+)/.exec(url.pathname)
  if (doc) return `https://docs.google.com/spreadsheets/d/${doc[1]}/export?format=csv&gid=${gid ?? '0'}`
  return null
}

/** `ok:<n> productos:<hash>` — así queda last_status cuando salió bien. */
export function parseStatus(status: string | null | undefined): { items: number; hash: string } | null {
  const m = /^ok:(\d+) productos:([0-9a-f]{12})$/.exec(status ?? '')
  return m ? { items: Number(m[1]), hash: m[2] } : null
}

async function sha12(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 12)
}

const NOT_PUBLIC = 'La planilla no es pública: compartila como «Cualquier persona con el enlace».'

/** Un problema que se le puede contar tal cual al usuario (queda en last_status). */
class SheetError extends Error {}

function problem(err: unknown): string {
  if (err instanceof SheetError) return err.message
  if (err instanceof FetchGuardError) {
    // Una planilla privada redirige al inicio de sesión de Google, que no está en la lista blanca.
    if (err.reason === 'host') return NOT_PUBLIC
    if (err.reason === 'too_large') return 'La planilla pesa más de 2 MB.'
    if (err.reason === 'timeout') return 'Google tardó demasiado en responder.'
    return 'No pudimos conectar con Google Sheets.'
  }
  console.error('planilla:', errText(err))
  return 'No pudimos leer la planilla.'
}

export interface SheetSource {
  id: string
  org_id: string
  supplier_id: string
  sheet_url: string | null
  last_status: string | null
}

export interface SheetResult {
  ok: boolean
  items: number
  /** El contenido es el mismo que la última vez: no se guardó una lista nueva. */
  unchanged?: true
  message?: string
}

/** Baja, interpreta y guarda una planilla. Siempre deja last_sync_at y last_status al día. */
export async function syncSheet(db: Db, source: SheetSource): Promise<SheetResult> {
  const now = new Date().toISOString()
  const mark = (patch: Record<string, unknown>) =>
    db.from('supplier_sources').update({ last_sync_at: now, ...patch }).eq('id', source.id).eq('org_id', source.org_id)

  try {
    const url = sheetCsvUrl(source.sheet_url ?? '')
    if (!url) throw new SheetError('El link no es de una planilla de Google.')

    const res = await fetchLimited(url, {
      headers: { Accept: 'text/csv,text/plain;q=0.9,*/*;q=0.5', 'User-Agent': 'Mozilla/5.0 (compatible)' },
      timeoutMs: TIMEOUT_MS,
      maxBytes: MAX_BYTES,
      allowHost: isSheetHost,
    })
    if (res.status === 404 || res.status === 410) throw new SheetError('No encontramos la planilla: revisá el link.')
    if (res.status === 401 || res.status === 403 || res.contentType.includes('text/html')) throw new SheetError(NOT_PUBLIC)
    if (!res.ok) throw new SheetError(`Google respondió con un error (${res.status}).`)

    // TextDecoder ya descarta la marca de orden de bytes (BOM) con que Google empieza algunos CSV.
    const csv = new TextDecoder().decode(res.bytes)
    const hash = await sha12(csv)
    const previous = parseStatus(source.last_status)
    if (previous && previous.hash === hash) {
      await mark({})
      return { ok: true, items: previous.items, unchanged: true }
    }

    const listText = csvToText(csv)
    const items = parsePriceList(listText).items.filter(hasPrice)
    if (!items.length) throw new SheetError('No encontramos productos con precio en la planilla.')

    const saved = await savePriceList(db, {
      orgId: source.org_id,
      supplierId: source.supplier_id,
      items,
      raw: listText,
      origin: 'sheet',
      parser: 'rules',
      sourceId: source.id,
    })
    await mark({ last_status: `ok:${saved.items} productos:${hash}` })
    return { ok: true, items: saved.items }
  } catch (err) {
    const message = problem(err)
    await mark({ last_status: `error: ${message}`.slice(0, 200) })
    return { ok: false, items: 0, message }
  }
}

export interface SheetsSummary {
  due: number
  synced: number
  unchanged: number
  failed: number
}

/**
 * Las planillas que tocan (sin sincronizar o con más de 30 minutos).
 *
 * Esta consulta es de TODAS las organizaciones a propósito: es la tarea
 * programada. Cada fuente trae su org_id y de ahí en más todo se filtra por él.
 */
export async function syncDueSheets(db: Db, max = 10): Promise<SheetsSummary> {
  const cutoff = new Date(Date.now() - SYNC_EVERY_MS).toISOString()
  const due = `last_sync_at.is.null,last_sync_at.lt."${cutoff}"`
  const { data, error } = await db
    .from('supplier_sources')
    .select('id, org_id, supplier_id, sheet_url, last_status')
    .eq('kind', 'sheet')
    .eq('is_active', true)
    .or(due)
    .order('last_sync_at', { ascending: true, nullsFirst: true })
    .limit(max)
  if (error) throw new Error(`supplier_sources: ${errText(error)}`)

  const sources = (data ?? []) as SheetSource[]
  const summary: SheetsSummary = { due: sources.length, synced: 0, unchanged: 0, failed: 0 }
  const queue = [...sources]

  const worker = async () => {
    for (let source = queue.shift(); source; source = queue.shift()) {
      // Se «reserva» la fuente adelantando last_sync_at sólo si sigue vencida:
      // si dos ejecuciones se pisan, una sola la procesa.
      const claim = await db
        .from('supplier_sources')
        .update({ last_sync_at: new Date().toISOString() })
        .eq('id', source.id)
        .eq('org_id', source.org_id)
        .or(due)
        .select('id')
      if (claim.error || !claim.data?.length) continue
      const result = await syncSheet(db, source)
      if (!result.ok) summary.failed++
      else if (result.unchanged) summary.unchanged++
      else summary.synced++
    }
  }
  // De a tres: sin apurar a Google y sin acercarse al límite de tiempo de la función.
  await Promise.all([worker(), worker(), worker()])
  return summary
}
