// =============================================================================
// fonos-ingest — entrada para integraciones externas (verify_jwt: false)
//
// Se autentica con una clave de API de la organización (Ajustes → Integraciones):
//   Authorization: Bearer fonos_…      o      x-api-key: fonos_…
//
//  · POST /fonos-ingest/price-list  { supplier_id? | supplier_name?, text, received_at? }
//      → { ok: true, list_id, items, ignored, parser }
//      → { ok: false, list_id: null, items: 0, ignored, reason: 'sin_productos', message }
//    Una lista de precios de un proveedor (si supplier_name no existe, se crea).
//
//  · POST /fonos-ingest/message  { chat_id, chat_name?, from?, text, timestamp? }
//      → { ok: true, list_id, items, parser }
//      → 202 { ok: true, ignored: true, reason: 'chat_sin_proveedor', held?: true }
//      → { ok: true, ignored: true, reason: 'sin_lista' | 'sin_texto' | 'lectura_apagada' }
//    Para gateways de WhatsApp que leen GRUPOS y difusiones (Evolution API,
//    WAHA, puentes de Baileys): la API oficial de Meta no los entrega. El chat
//    se asocia a un proveedor con una fuente cuyo external_ref = chat_id. Si el
//    chat no tiene fuente pero trae una lista clara (3 productos o más, sólo
//    reglas), queda guardada para que alguien diga de quién es (`held`); de
//    cualquier otro texto de un chat sin fuente no se guarda nada.
//
//  · POST /fonos-ingest/internal — sólo para nuestras funciones (pedido firmado,
//    ver _shared/internal.ts). Es la ÚNICA función que carga el parser de listas:
//    cuando el parser cambia se vuelve a desplegar ésta sola, y las demás le piden:
//      { action: 'supplier_message', org_id, source_id, message_id?, text }  (webhook de Meta)
//          lo que escribe un proveedor por WhatsApp → { ok, list_id, items, parser } | { ok, ignored, reason }
//      { action: 'sync_sheets' }                       (fonos-tick, tarea programada)
//          las planillas que tocan → { due, synced, unchanged, failed }
//      { action: 'sync_sheet', org_id, source_id }     (fonos-tick, «sincronizar ahora» de la app)
//          una planilla → { ok, items, unchanged?, message? }
//      { action: 'clean_items', items }                (fonos-ai, parse_list de la app)
//          lo que leyó la IA → { items } con la clave de variante y los colores del parser
//      { action: 'forwarded_list', org_id, conversation_id, message_id?, text }   (webhook de Meta)
//      { action: 'assign_list', org_id, conversation_id, reply_to_external_id?, text }
//          listas reenviadas al número del negocio y la respuesta a «¿de quién es?»: ver forwarded.ts
// =============================================================================
import { type Db, serviceClient } from '../_shared/clients.ts'
import { preflight } from '../_shared/cors.ts'
import { bearer, errText, fail, HttpError, installRejectionGuard, isUuid, json, readJson, text } from '../_shared/http.ts'
import { readInternal } from '../_shared/internal.ts'
import { interpretPriceList } from '../_shared/interpret.ts'
import { askAiForList, cleanAiItems } from '../_shared/list-items.ts'
import { savePriceList } from '../_shared/lists.ts'
import { assignList, forwardedList, holdFromBridge } from './forwarded.ts'
import { type SheetSource, syncDueSheets, syncSheet } from './sheets.ts'

installRejectionGuard()

const MAX_BODY = 200 * 1024
// Los pedidos internos pueden traer una lista entera ya leída por la IA.
const MAX_INTERNAL_BODY = 1024 * 1024

function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
}

/** Fecha de recepción: ISO, o segundos / milisegundos desde 1970. Lo que no se entiende → null (= ahora). */
function when(value: unknown): string | null {
  let ms = Number.NaN
  if (typeof value === 'number') ms = value
  else if (typeof value === 'string' && value.trim()) ms = /^\d+$/.test(value.trim()) ? Number(value.trim()) : Date.parse(value.trim())
  if (!Number.isFinite(ms)) return null
  if ((typeof value === 'number' || /^\d+$/.test(String(value).trim())) && ms < 1e12) ms *= 1000
  // Las ofertas vigentes son las del último día con listas: una fecha futura
  // dejaría a esta lista tapando a todas las que lleguen después.
  if (ms > Date.now() + 5 * 60_000 || ms < Date.UTC(2015, 0, 1)) return null
  return new Date(ms).toISOString()
}

async function authenticate(req: Request, db: Db): Promise<string> {
  const key = (req.headers.get('x-api-key') ?? '').trim() || bearer(req) || ''
  if (!key.startsWith('fonos_') || key.length > 200) {
    throw new HttpError('sin_sesion', 'Falta la clave de API. Mandala en Authorization: Bearer fonos_… o en x-api-key.')
  }
  const { data, error } = await db.rpc('verify_api_key', { p_key: key })
  if (error) throw new Error(`verify_api_key: ${errText(error)}`)
  if (!isUuid(data)) throw new HttpError('sin_sesion', 'La clave de API no es válida o fue revocada.')
  return data
}

async function resolveSupplier(db: Db, orgId: string, input: Record<string, unknown>): Promise<string> {
  if (input.supplier_id !== undefined && input.supplier_id !== null && input.supplier_id !== '') {
    if (!isUuid(input.supplier_id)) throw new HttpError('invalido', 'supplier_id no es válido.')
    const found = await db.from('suppliers').select('id').eq('id', input.supplier_id).eq('org_id', orgId).maybeSingle()
    if (found.error) throw new Error(`suppliers: ${errText(found.error)}`)
    if (!found.data) throw new HttpError('no_encontrada', 'No encontramos ese proveedor en tu organización.')
    return String(found.data.id)
  }
  const name = (text(input.supplier_name) ?? '').replace(/\s+/g, ' ').slice(0, 80)
  if (name.length < 2) throw new HttpError('invalido', 'Indicá el proveedor: supplier_id o supplier_name.')

  // Se compara sin mayúsculas ni acentos: «Juan Importados» y «juan importados» son el mismo.
  const all = await db.from('suppliers').select('id, name').eq('org_id', orgId).order('created_at').limit(1000)
  if (all.error) throw new Error(`suppliers: ${errText(all.error)}`)
  const hit = (all.data ?? []).find((s) => fold(String(s.name ?? '')) === fold(name))
  if (hit) return String(hit.id)

  const created = await db.from('suppliers').insert({ org_id: orgId, name }).select('id').single()
  if (created.error) throw new Error(`suppliers insert: ${errText(created.error)}`)
  return String(created.data.id)
}

async function priceList(db: Db, orgId: string, input: Record<string, unknown>): Promise<Response> {
  const list = typeof input.text === 'string' ? input.text.trim() : ''
  if (!list) throw new HttpError('invalido', 'Falta el texto de la lista (text).')
  const supplierId = await resolveSupplier(db, orgId, input)

  const read = await interpretPriceList(list, { explicit: true, ai: askAiForList(orgId) })
  if (!read.items.length) {
    return json({
      ok: false,
      list_id: null,
      items: 0,
      ignored: read.ignored,
      reason: 'sin_productos',
      message: 'No encontramos productos con precio en ese texto.',
    })
  }
  const saved = await savePriceList(db, {
    orgId,
    supplierId,
    items: read.items,
    raw: list,
    origin: 'api',
    parser: read.parser,
    receivedAt: when(input.received_at),
  })
  return json({ ok: true, list_id: saved.listId, items: saved.items, ignored: read.ignored, parser: read.parser })
}

async function message(db: Db, orgId: string, input: Record<string, unknown>): Promise<Response> {
  const chatId = text(input.chat_id)
  if (!chatId || chatId.length > 200) throw new HttpError('invalido', 'Falta el identificador del chat (chat_id).')

  const found = await db
    .from('supplier_sources')
    .select('id, supplier_id, auto_parse')
    .eq('org_id', orgId)
    .eq('external_ref', chatId)
    .eq('is_active', true)
    .order('created_at')
    .limit(1)
  if (found.error) throw new Error(`supplier_sources: ${errText(found.error)}`)
  const source = found.data?.[0]
  if (!source) {
    // 202: el mensaje llegó bien, pero ese chat no está asociado a ningún proveedor.
    // Si trae una lista clara queda guardada para preguntar de quién es.
    const held = await holdFromBridge(db, orgId, {
      id: chatId,
      name: (text(input.chat_name) ?? '').slice(0, 120) || null,
      text: typeof input.text === 'string' ? input.text : '',
      receivedAt: when(input.timestamp),
    })
    return json({ ok: true, ignored: true, reason: 'chat_sin_proveedor', ...(held ? { held: true } : {}) }, 202)
  }
  if (source.auto_parse === false) return json({ ok: true, ignored: true, reason: 'lectura_apagada' })

  const body = typeof input.text === 'string' ? input.text.trim() : ''
  if (!body) return json({ ok: true, ignored: true, reason: 'sin_texto' })

  // En un grupo se charla: sólo se guarda lo que de verdad es una lista.
  const read = await interpretPriceList(body, { explicit: false, ai: askAiForList(orgId) })
  if (!read.items.length) return json({ ok: true, ignored: true, reason: 'sin_lista' })

  const saved = await savePriceList(db, {
    orgId,
    supplierId: String(source.supplier_id),
    items: read.items,
    raw: body,
    origin: 'api',
    parser: read.parser,
    sourceId: String(source.id),
    receivedAt: when(input.timestamp),
  })
  return json({ ok: true, list_id: saved.listId, items: saved.items, parser: read.parser })
}

/** Lo que escribió un proveedor por WhatsApp (lo manda el webhook de Meta, que ya validó el evento). */
async function supplierMessage(db: Db, input: Record<string, unknown>): Promise<Response> {
  if (!isUuid(input.org_id) || !isUuid(input.source_id)) throw new HttpError('invalido', 'Falta indicar la organización y la fuente.')
  const orgId = input.org_id.toLowerCase()
  // El cliente de servicio no tiene RLS: la fuente y el mensaje tienen que ser de ESA organización.
  const [source, msg] = await Promise.all([
    db.from('supplier_sources').select('id, supplier_id').eq('id', input.source_id).eq('org_id', orgId).maybeSingle(),
    isUuid(input.message_id)
      ? db.from('messages').select('id').eq('id', input.message_id).eq('org_id', orgId).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ])
  if (source.error) throw new Error(`supplier_sources: ${errText(source.error)}`)
  if (!source.data) return json({ ok: true, ignored: true, reason: 'chat_sin_proveedor' })
  const body = typeof input.text === 'string' ? input.text.trim() : ''
  if (!body) return json({ ok: true, ignored: true, reason: 'sin_texto' })

  // En un chat se charla: sólo se guarda lo que de verdad es una lista.
  const read = await interpretPriceList(body, { explicit: false, ai: askAiForList(orgId) })
  if (!read.items.length) return json({ ok: true, ignored: true, reason: 'sin_lista' })
  const saved = await savePriceList(db, {
    orgId,
    supplierId: String(source.data.supplier_id),
    items: read.items,
    raw: body,
    origin: 'whatsapp',
    parser: read.parser,
    sourceId: String(source.data.id),
    messageId: msg.data?.id ? String(msg.data.id) : null,
  })
  return json({ ok: true, list_id: saved.listId, items: saved.items, parser: read.parser })
}

/** «Sincronizar ahora» una planilla. fonos-tick ya validó al usuario; acá se vuelve a mirar que la fuente sea de esa organización. */
async function syncOneSheet(db: Db, input: Record<string, unknown>): Promise<Response> {
  if (!isUuid(input.org_id) || !isUuid(input.source_id)) throw new HttpError('invalido', 'Falta indicar la organización y la planilla.')
  const { data, error } = await db
    .from('supplier_sources')
    .select('id, org_id, supplier_id, kind, sheet_url, last_status')
    .eq('id', input.source_id)
    .eq('org_id', input.org_id.toLowerCase())
    .maybeSingle()
  if (error) throw new Error(`supplier_sources: ${errText(error)}`)
  if (!data) throw new HttpError('no_encontrada', 'No encontramos esa fuente.')
  if (data.kind !== 'sheet') throw new HttpError('invalido', 'Esa fuente no es una planilla de Google.')
  return json(await syncSheet(db, data as SheetSource))
}

/** Los pedidos de nuestras otras funciones. La firma ya se comprobó (readInternal). */
async function internal(db: Db, input: Record<string, unknown>): Promise<Response> {
  switch (input.action) {
    case 'supplier_message':
      return await supplierMessage(db, input)
    case 'sync_sheets':
      return json(await syncDueSheets(db, 10))
    case 'sync_sheet':
      return await syncOneSheet(db, input)
    case 'clean_items':
      return json({ items: cleanAiItems(input.items) })
    case 'forwarded_list':
      return await forwardedList(db, input)
    case 'assign_list':
      return await assignList(db, input)
    default:
      throw new HttpError('invalido', 'Pedido interno desconocido.')
  }
}

Deno.serve(async (req: Request) => {
  const pre = preflight(req)
  if (pre) return pre
  try {
    if (req.method !== 'POST') throw new HttpError('invalido', 'Método no permitido.', 405)
    const route = new URL(req.url).pathname.split('/').filter(Boolean).pop()
    if (route !== 'price-list' && route !== 'message' && route !== 'internal') {
      throw new HttpError('no_encontrada', 'Ruta desconocida. Usá /fonos-ingest/price-list o /fonos-ingest/message.')
    }
    const db = serviceClient()
    // La puerta interna no usa clave de API sino la firma de nuestras funciones.
    if (route === 'internal') return await internal(db, await readInternal(req, MAX_INTERNAL_BODY))
    // Primero la clave: no se lee el cuerpo de quien no la tiene.
    const orgId = await authenticate(req, db)
    const input = await readJson(req, MAX_BODY)
    return route === 'price-list' ? await priceList(db, orgId, input) : await message(db, orgId, input)
  } catch (err) {
    return fail(err)
  }
})
