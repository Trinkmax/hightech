// =============================================================================
// Lo que ya estaba en el celular cuando se conectó el número: los chats de los
// últimos seis meses y la agenda.
//
// Meta lo manda UNA sola vez, en avisos que pueden traer miles de mensajes. Por
// eso primero se guarda cada aviso tal como llegó (recién ahí se responde 200) y
// después se procesa de a partes. Si algo se corta, la parte queda en la base y
// la retoma el próximo aviso de esa organización, sea cual sea.
// =============================================================================
import type { Db } from '../_shared/clients.ts'
import { errText } from '../_shared/http.ts'
import { type PastThread, readPhoneNames, readWhatsAppHistory } from './payload.ts'

export type SyncField = 'history' | 'smb_app_state_sync'

export async function keepSync(db: Db, orgId: string, channelId: string, field: SyncField, value: unknown): Promise<void> {
  const { error } = await db.rpc('keep_sync', { p_org: orgId, p_channel: channelId, p_field: field, p_payload: value })
  if (error) throw new Error(`keep_sync: ${errText(error)}`)
}

// Cada llamada a la base tiene que terminar en pocos segundos.
const ROWS_PER_CALL = 800
const NAMES_PER_CALL = 2000
// Lo que puede trabajar una vuelta después de responder. Lo que falte sigue en la próxima.
const BUDGET_MS = 100_000

/** Corta los chats en tandas de hasta `max` mensajes, sin perder de quién es cada uno. */
export function batches(threads: PastThread[], max = ROWS_PER_CALL): PastThread[][] {
  const out: PastThread[][] = []
  let current: PastThread[] = []
  let count = 0
  for (const thread of threads) {
    for (let from = 0; from < thread.rows.length; ) {
      if (count >= max) {
        out.push(current)
        current = []
        count = 0
      }
      const rows = thread.rows.slice(from, from + (max - count))
      current.push({ ...thread, rows })
      count += rows.length
      from += rows.length
    }
  }
  if (current.length) out.push(current)
  return out
}

async function processHistory(db: Db, orgId: string, channelId: string, value: unknown): Promise<void> {
  const page = readWhatsAppHistory(value)
  let saved = 0
  for (const threads of batches(page.threads)) {
    const { data, error } = await db.rpc('import_past', { p_org: orgId, p_channel: channelId, p_threads: threads })
    if (error) throw new Error(`import_past: ${errText(error)}`)
    saved += Number(data ?? 0)
  }
  if (page.declined) {
    await patchChannel(db, orgId, channelId, { history_status: 'declined' })
  } else if (page.progress !== null) {
    // Las partes pueden llegar desordenadas: el avance nunca retrocede.
    const { error } = await db
      .from('channels')
      .update({ history_progress: page.progress, history_status: page.progress >= 100 ? 'done' : 'running' })
      .eq('id', channelId).eq('org_id', orgId).lt('history_progress', page.progress)
    if (error) throw new Error(`channels: ${errText(error)}`)
  }
  console.log('webhook: historial', JSON.stringify({ org: orgId, chats: page.threads.length, saved, progress: page.progress, declined: page.declined }))
}

async function processNames(db: Db, orgId: string, value: unknown): Promise<void> {
  const { names } = readPhoneNames(value)
  let changed = 0
  for (let from = 0; from < names.length; from += NAMES_PER_CALL) {
    const { data, error } = await db.rpc('sync_phone_names', { p_org: orgId, p_rows: names.slice(from, from + NAMES_PER_CALL) })
    if (error) throw new Error(`sync_phone_names: ${errText(error)}`)
    changed += Number(data ?? 0)
  }
  // Sólo cantidades: la agenda del local no va al registro.
  console.log('webhook: agenda', JSON.stringify({ org: orgId, names: names.length, changed }))
}

async function patchChannel(db: Db, orgId: string, channelId: string, patch: Record<string, unknown>): Promise<void> {
  const { error } = await db.from('channels').update(patch).eq('id', channelId).eq('org_id', orgId)
  if (error) throw new Error(`channels: ${errText(error)}`)
}

// Mirar si quedó algo pendiente cuesta una consulta: como mucho una por minuto y
// organización, salvo que acabe de llegar una parte.
const lastLook = new Map<string, number>()

export async function drainSync(db: Db, orgId: string, justArrived: boolean): Promise<void> {
  if (!justArrived && Date.now() - (lastLook.get(orgId) ?? 0) < 60_000) return
  lastLook.set(orgId, Date.now())
  const until = Date.now() + BUDGET_MS
  while (Date.now() < until) {
    const { data, error } = await db.rpc('take_sync', { p_org: orgId })
    if (error) return console.error('webhook: cola del historial', errText(error))
    const job = (Array.isArray(data) ? data[0] : data) as { id: number; channel_id: string; field: string; payload: unknown } | null | undefined
    if (!job?.id) return
    let problem: string | null = null
    try {
      if (job.field === 'history') await processHistory(db, orgId, job.channel_id, job.payload)
      else await processNames(db, orgId, job.payload)
    } catch (err) {
      problem = errText(err)
      console.error('webhook: historial', JSON.stringify({ org: orgId, part: job.id }), problem)
    }
    const done = await db.rpc('finish_sync', { p_id: job.id, p_error: problem })
    if (done.error) console.error('webhook: cola del historial', errText(done.error))
  }
}
