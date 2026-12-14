// =============================================================================
// Listas reenviadas: las que llegan sin un remitente que diga de quién son.
//
// Los proveedores pasan sus listas por comunidades y grupos, que la conexión
// oficial de WhatsApp no deja leer. Alguien del local las reenvía al número del
// negocio (todas desde su celular) o entran por un puente desde un chat que
// nadie asoció a un proveedor. De quién es cada una se deduce del texto
// (_shared/list-owner.ts, sin IA); si no hay certeza se guarda aparte
// (fonos.loose_lists) y lo dice una persona: atribuirle precios al proveedor
// equivocado es peor que preguntar.
// =============================================================================
import type { Db } from '../_shared/clients.ts'
import { errText, HttpError, isUuid, json, text } from '../_shared/http.ts'
import { interpretPriceList } from '../_shared/interpret.ts'
import { askAiForList } from '../_shared/list-items.ts'
import { guessOwner, type ListOwner } from '../_shared/list-owner.ts'
import { savePriceList } from '../_shared/lists.ts'

const DAY = 24 * 60 * 60 * 1000
// Lo mismo que guarda savePriceList de una lista.
const MAX_RAW = 20_000

function chunks<T>(list: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

interface Supplier {
  id: string
  name: string
}

async function activeSuppliers(db: Db, orgId: string): Promise<Supplier[]> {
  const { data, error } = await db.from('suppliers').select('id, name').eq('org_id', orgId).eq('is_active', true).order('name').limit(200)
  if (error) throw new Error(`suppliers: ${errText(error)}`)
  return (data ?? []).map((s) => ({ id: String(s.id), name: String(s.name ?? '').trim() })).filter((s) => s.name)
}

/**
 * Los proveedores activos con el texto de sus últimas listas (hasta 3 cada uno,
 * de los últimos 45 días): contra eso se compara una lista sin remitente.
 */
export async function loadOwners(db: Db, orgId: string): Promise<ListOwner[]> {
  const owners = new Map<string, ListOwner>((await activeSuppliers(db, orgId)).map((s) => [s.id, { ...s, lists: [] }]))
  if (!owners.size) return []

  // Primero sólo CUÁLES son (sin el texto, que pesa) y después el texto de las elegidas.
  const since = new Date(Date.now() - 45 * DAY).toISOString()
  const recent = await db
    .from('price_lists')
    .select('id, supplier_id')
    .eq('org_id', orgId)
    .in('status', ['parsed', 'ignored'])
    .gte('received_at', since)
    .order('received_at', { ascending: false })
    .limit(2000)
  if (recent.error) throw new Error(`price_lists: ${errText(recent.error)}`)
  const picked: string[] = []
  const taken = new Map<string, number>()
  for (const list of recent.data ?? []) {
    const supplier = String(list.supplier_id)
    const n = taken.get(supplier) ?? 0
    if (!owners.has(supplier) || n >= 3) continue
    taken.set(supplier, n + 1)
    picked.push(String(list.id))
  }
  for (const ids of chunks(picked, 60)) {
    const texts = await db.from('price_lists').select('supplier_id, raw_text').eq('org_id', orgId).in('id', ids)
    if (texts.error) throw new Error(`price_lists: ${errText(texts.error)}`)
    for (const t of texts.data ?? []) {
      if (typeof t.raw_text === 'string' && t.raw_text.trim()) owners.get(String(t.supplier_id))?.lists.push(t.raw_text)
    }
  }
  return [...owners.values()]
}

/** El chat, sólo si es de esa organización y es uno donde se reenvían listas. */
async function listsChat(db: Db, input: Record<string, unknown>): Promise<{ orgId: string; conversationId: string }> {
  if (!isUuid(input.org_id) || !isUuid(input.conversation_id)) throw new HttpError('invalido', 'Falta indicar la organización y el chat.')
  const orgId = input.org_id.toLowerCase()
  const { data, error } = await db.from('conversations').select('id, reads_lists').eq('id', input.conversation_id).eq('org_id', orgId).maybeSingle()
  if (error) throw new Error(`conversations: ${errText(error)}`)
  if (!data) throw new HttpError('no_encontrada', 'No encontramos ese chat.')
  if (data.reads_lists !== true) throw new HttpError('invalido', 'En ese chat no se reenvían listas.')
  return { orgId, conversationId: String(data.id) }
}

async function hold(db: Db, args: Record<string, unknown>): Promise<string | null> {
  const { data, error } = await db.rpc('hold_list', args)
  if (error) throw new Error(`hold_list: ${errText(error)}`)
  return typeof data === 'string' ? data : null
}

/**
 * { action: 'forwarded_list', org_id, conversation_id, message_id?, text }
 *   → { ok, list_id, items, supplier_id, supplier_name, by }   se reconoció de quién es y quedó cargada
 *   → { ok, held: true, id, items }                             no se reconoció: espera que alguien lo diga
 *   → { ok, ignored: true, reason: 'sin_lista' | 'sin_texto' }  en ese chat también se charla
 */
export async function forwardedList(db: Db, input: Record<string, unknown>): Promise<Response> {
  const { orgId, conversationId } = await listsChat(db, input)
  const body = (text(input.text) ?? '').slice(0, MAX_RAW)
  if (!body) return json({ ok: true, ignored: true, reason: 'sin_texto' })
  const read = await interpretPriceList(body, { explicit: false, ai: askAiForList(orgId) })
  if (!read.items.length) return json({ ok: true, ignored: true, reason: 'sin_lista' })

  // El mensaje tiene que ser de ESE chat: el cliente de servicio no tiene RLS que lo frene.
  let messageId: string | null = null
  if (isUuid(input.message_id)) {
    const msg = await db.from('messages').select('id').eq('id', input.message_id).eq('org_id', orgId).eq('conversation_id', conversationId).maybeSingle()
    messageId = msg.data?.id ? String(msg.data.id) : null
  }

  const owners = await loadOwners(db, orgId)
  const owner = guessOwner(body, owners)
  if (!owner) {
    const id = await hold(db, { p_org: orgId, p_text: body, p_items: read.items.length, p_message: messageId, p_conversation: conversationId })
    return json({ ok: true, held: true, id, items: read.items.length })
  }
  const saved = await savePriceList(db, { orgId, supplierId: owner.id, items: read.items, raw: body, origin: 'whatsapp', parser: read.parser, messageId })
  return json({
    ok: true, list_id: saved.listId, items: saved.items, supplier_id: owner.id,
    supplier_name: owners.find((o) => o.id === owner.id)?.name ?? '', by: owner.by,
  })
}

/**
 * Un mensaje de un puente (grupo, comunidad) en un chat que nadie asoció a un
 * proveedor. Puede ser cualquier chat personal: se mira SÓLO con reglas (nada
 * de mandarle el texto a la IA) y, si no es claramente una lista, no se guarda
 * nada. Devuelve si quedó guardada para preguntar de quién es.
 */
export async function holdFromBridge(
  db: Db,
  orgId: string,
  chat: { id: string; name: string | null; text: string; receivedAt: string | null },
): Promise<boolean> {
  const body = chat.text.trim().slice(0, MAX_RAW)
  if (!body) return false
  const read = await interpretPriceList(body, { explicit: false })
  if (read.items.length < 3) return false
  const owner = guessOwner(body, await loadOwners(db, orgId))
  await hold(db, {
    p_org: orgId, p_text: body, p_items: read.items.length, p_external_ref: chat.id, p_chat_name: chat.name,
    p_supplier: owner?.id ?? null, p_received_at: chat.receivedAt,
  })
  return true
}

// ── «Es de Fulano»: la respuesta a la pregunta ───────────────────────────────

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** El proveedor que nombraron: el de nombre igual o, si no, el único cuyo nombre tiene todas las palabras escritas. */
function namedSupplier(said: string, suppliers: Supplier[]): { one?: Supplier; candidates: Supplier[]; chatting: boolean } {
  const want = fold(said)
  const same = suppliers.filter((s) => fold(s.name) === want)
  if (same.length === 1) return { one: same[0], candidates: same, chatting: false }
  const words = want.split(' ').filter((w) => w.length >= 3)
  // «ok», «si», «ja»: no es el nombre de nadie.
  if (!same.length && !words.length) return { candidates: [], chatting: true }
  const close = same.length ? same : suppliers.filter((s) => words.every((w) => fold(s.name).includes(w)))
  return close.length === 1 ? { one: close[0], candidates: close, chatting: false } : { candidates: close, chatting: false }
}

interface Loose {
  id: string
  raw_text: string
  message_id: string | null
  supplier_id: string | null
  received_at: string
}

const LOOSE_COLUMNS = 'id, raw_text, message_id, supplier_id, received_at'

/** La lista por la que están contestando: la que citaron o, sin cita, la última que quedó esperando en ese chat. */
async function waitingList(db: Db, orgId: string, conversationId: string, quotedExternalId: unknown): Promise<Loose | null> {
  const pending = () => db.from('loose_lists').select(LOOSE_COLUMNS).eq('org_id', orgId).eq('status', 'pending')
  const quotedId = text(quotedExternalId)
  if (quotedId) {
    const quoted = await db
      .from('messages')
      .select('id, direction, created_at')
      .eq('org_id', orgId)
      .eq('conversation_id', conversationId)
      .eq('external_id', quotedId)
      .maybeSingle()
    if (!quoted.data) return null
    if (quoted.data.direction === 'inbound') {
      const own = await pending().eq('message_id', quoted.data.id).maybeSingle()
      return (own.data as Loose | null) ?? null
    }
    // Citó NUESTRA pregunta («No reconocí de quién es…»): es la lista que quedó esperando justo antes.
    const before = await pending().eq('conversation_id', conversationId).lte('received_at', quoted.data.created_at)
      .order('received_at', { ascending: false }).limit(1)
    return ((before.data ?? [])[0] as Loose | undefined) ?? null
  }
  const since = new Date(Date.now() - DAY).toISOString()
  const last = await pending().eq('conversation_id', conversationId).gte('received_at', since).order('received_at', { ascending: false }).limit(1)
  if (last.error) throw new Error(`loose_lists: ${errText(last.error)}`)
  return ((last.data ?? [])[0] as Loose | undefined) ?? null
}

/**
 * { action: 'assign_list', org_id, conversation_id, reply_to_external_id?, text }
 *   → { ok, list_id, items, supplier_id, supplier_name }   era de ese proveedor: cargada
 *   → { ok, unknown: true, names: [...] }                  no se sabe a quién nombraron (ninguno, o más de uno)
 *   → { ok, ignored: true }                                no había ninguna lista esperando: están charlando
 */
export async function assignList(db: Db, input: Record<string, unknown>): Promise<Response> {
  const { orgId, conversationId } = await listsChat(db, input)
  const said = text(input.text)
  if (!said) return json({ ok: true, ignored: true })
  const loose = await waitingList(db, orgId, conversationId, input.reply_to_external_id)
  if (!loose) return json({ ok: true, ignored: true })

  const suppliers = await activeSuppliers(db, orgId)
  const named = namedSupplier(said, suppliers)
  if (named.chatting) return json({ ok: true, ignored: true })
  if (!named.one) {
    // Si nombró a varios, se muestran ésos; si a ninguno, los que hay.
    const names = (named.candidates.length ? named.candidates : suppliers).slice(0, 8).map((s) => s.name)
    return json({ ok: true, unknown: true, names })
  }
  const supplier = named.one

  // Primero se reclama (si dos contestan a la vez, o alguien la resolvió desde la
  // app, sólo uno pasa) y recién después se guarda.
  const claim = await db.from('loose_lists').update({ status: 'done', supplier_id: supplier.id }).eq('id', loose.id).eq('org_id', orgId).eq('status', 'pending').select('id')
  if (claim.error) throw new Error(`loose_lists: ${errText(claim.error)}`)
  if (!claim.data?.length) return json({ ok: true, ignored: true })
  try {
    // Ahora una persona dijo que ES una lista: alcanza con un producto.
    const read = await interpretPriceList(loose.raw_text, { explicit: true, ai: askAiForList(orgId) })
    if (!read.items.length) throw new Error('la lista guardada ya no tiene productos con precio')
    const saved = await savePriceList(db, {
      orgId, supplierId: supplier.id, items: read.items, raw: loose.raw_text, origin: 'whatsapp', parser: read.parser,
      messageId: loose.message_id, receivedAt: loose.received_at,
    })
    return json({ ok: true, list_id: saved.listId, items: saved.items, supplier_id: supplier.id, supplier_name: supplier.name })
  } catch (err) {
    // No se guardó: vuelve a esperar, para que no se pierda.
    const back = await db.from('loose_lists').update({ status: 'pending', supplier_id: loose.supplier_id }).eq('id', loose.id).eq('org_id', orgId).eq('status', 'done')
    if (back.error) console.error('lista reenviada: no se pudo devolver a pendiente', errText(back.error))
    throw err
  }
}
