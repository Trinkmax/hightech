// =============================================================================
// fonos-ai — todo lo que hace Claude (verify_jwt: false; la sesión se valida acá)
//
// Es la única función que carga el SDK de Anthropic, los prompts y el catálogo.
// No carga el parser de listas: ése vive sólo en fonos-ingest.
//
// POST { action, org_id, ... } con la sesión de un miembro de org_id:
//  · draft      { conversation_id, adjust?: 'otra'|'mas_corta'|'mas_calida'|'cerrar', previous? }
//               → text/plain en streaming: la respuesta sugerida, a medida que se escribe.
//                 Al terminar queda guardada en fonos.ai_drafts.
//  · classify   { conversation_id } → { intent, tags: string[], summary } (ya aplicado a la conversación)
//  · parse_list { supplier_id?, text } → { items: [...] } (no guarda: lo hace quien llama). La clave de
//               variante y los colores se los pone fonos-ingest (el único con el parser), por dentro.
//
// Pedidos internos (webhook de Meta, fonos-ingest), firmados con x-fonos-internal:
//  · classify — igual que arriba
//  · parse_list — devuelve los productos como los leyó el modelo; fonos-ingest les da la forma final
//  · reply { conversation_id } → { text, model, media?, quote_id? }  la respuesta ya escrita (modo automático).
//               Si el cliente pidió precio y está en el catálogo, va con el presupuesto en imagen (la plantilla
//               del local, ver _shared/auto-quote.ts): `media` es la imagen ya subida y `text`, su epígrafe.
//
// Errores: JSON { code, message }. Sin sesión ni firma → 401. Sin clave cargada → 422 sin_clave.
// =============================================================================
import {
  ADJUSTS,
  type Adjust,
  aiFailure,
  anthropicFor,
  buildDraftRequest,
  classifyConversation,
  type DraftStream,
  getAiKey,
  openDraftStream,
  parseListWithAi,
  parseModel,
  writeReply,
} from '../_shared/ai.ts'
import { loadQuoteMoney, planAutoQuote, quoteNote, renderAutoQuote } from '../_shared/auto-quote.ts'
import { loadOrg, type OrgRow } from '../_shared/catalog.ts'
import { type Db, requireMember, requireUser, serviceClient } from '../_shared/clients.ts'
import { corsHeaders, preflight } from '../_shared/cors.ts'
import { errText, fail, HttpError, installRejectionGuard, isUuid, json, readJson } from '../_shared/http.ts'
import { callInternal, INTERNAL_HEADER, readInternal } from '../_shared/internal.ts'
import { MAX_LIST_CHARS } from '../_shared/lists.ts'

installRejectionGuard()

type Client = ReturnType<typeof anthropicFor>

interface ConversationRow {
  id: string
  org_id: string
  platform: string
  contact_id: string
  last_inbound_at: string | null
}

/** La conversación, sólo si es de esa organización (el cliente de servicio no tiene RLS que lo frene). */
async function loadConversation(db: Db, orgId: string, id: unknown): Promise<ConversationRow> {
  if (!isUuid(id)) throw new HttpError('invalido', 'Falta indicar la conversación.')
  const { data, error } = await db
    .from('conversations')
    .select('id, org_id, platform, contact_id, last_inbound_at')
    .eq('id', id)
    .eq('org_id', orgId)
    .maybeSingle()
  if (error) throw new Error(`conversations: ${errText(error)}`)
  if (!data) throw new HttpError('no_encontrada', 'No encontramos esa conversación.')
  return data as ConversationRow
}

async function draft(db: Db, client: Client, org: OrgRow, input: Record<string, unknown>): Promise<Response> {
  const conv = await loadConversation(db, org.id, input.conversation_id)
  const adjust = input.adjust === undefined || input.adjust === null || input.adjust === '' ? null : (input.adjust as Adjust)
  if (adjust && !ADJUSTS.includes(adjust)) throw new HttpError('invalido', 'No conocemos ese ajuste para la respuesta.')
  const previous = typeof input.previous === 'string' ? input.previous : null

  const request = await buildDraftRequest(db, org, conv, { adjust, previous })
  // Se espera el primer fragmento ANTES de abrir la respuesta: una clave
  // rechazada o un límite salen como JSON con su estado, no como texto cortado.
  let stream: DraftStream
  try {
    stream = await openDraftStream(client, request)
  } catch (err) {
    throw aiFailure(org.id, err)
  }

  const encoder = new TextEncoder()
  let cancelled = false
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(stream.first))
    },
    async pull(controller) {
      try {
        const next = await stream.rest.next()
        if (!next.done) {
          controller.enqueue(encoder.encode(next.value))
          return
        }
        const result = stream.result()
        // Un rechazo a mitad de camino deja texto incompleto: no se guarda ni se da por bueno.
        if (result.refused || !result.text) {
          controller.error(new Error('respuesta incompleta'))
          return
        }
        // Se guarda antes de cerrar: cuando la app ve el final, el borrador ya está en la base.
        const saved = await db.from('ai_drafts').upsert(
          {
            conversation_id: conv.id,
            org_id: org.id,
            body: result.text,
            model: result.model,
            based_on_message_at: conv.last_inbound_at,
            created_at: new Date().toISOString(),
          },
          { onConflict: 'conversation_id' },
        )
        if (saved.error) console.error('ai_drafts:', errText(saved.error))
        controller.close()
      } catch (err) {
        // Si cortó la app, el «error» es nuestro propio corte: no hay nada que informar.
        if (cancelled) return
        console.error('borrador:', aiFailure(org.id, err).message)
        controller.error(err)
      }
    },
    cancel() {
      // La app cerró la conexión (cambió de chat): se corta el pedido para no pagar tokens que nadie va a leer.
      cancelled = true
      stream.abort()
    },
  })
  return new Response(body, {
    headers: {
      ...corsHeaders,
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    },
  })
}

async function classify(db: Db, client: Client, org: OrgRow, input: Record<string, unknown>): Promise<Response> {
  const conv = await loadConversation(db, org.id, input.conversation_id)
  try {
    return json(await classifyConversation(db, client, org, conv.id))
  } catch (err) {
    throw aiFailure(org.id, err)
  }
}

async function parseList(db: Db, client: Client, org: OrgRow, input: Record<string, unknown>, internal: boolean): Promise<Response> {
  const list = typeof input.text === 'string' ? input.text.trim() : ''
  if (!list) throw new HttpError('invalido', 'Pegá la lista que querés interpretar.')
  if (list.length > MAX_LIST_CHARS) throw new HttpError('invalido', 'La lista es demasiado larga (máximo 30.000 caracteres). Mandala en dos partes.')
  if (input.supplier_id !== undefined && input.supplier_id !== null) {
    if (!isUuid(input.supplier_id)) throw new HttpError('invalido', 'El proveedor no es válido.')
    const supplier = await db.from('suppliers').select('id').eq('id', input.supplier_id).eq('org_id', org.id).maybeSingle()
    if (!supplier.data) throw new HttpError('no_encontrada', 'No encontramos ese proveedor.')
  }
  let items: Record<string, unknown>[]
  try {
    items = await parseListWithAi(client, parseModel(org), list)
  } catch (err) {
    throw aiFailure(org.id, err)
  }
  // Darle a cada producto la clave y los colores del intérprete de reglas es
  // trabajo de fonos-ingest, la única función que carga el parser. Si quien
  // pide es fonos-ingest, lo hace él con lo crudo; a la app se le devuelve listo.
  if (internal) return json({ items })
  return json(await callInternal<{ items: unknown[] }>('fonos-ingest/internal', { action: 'clean_items', items }, 20_000))
}

/** La respuesta ya escrita, de una vez: la usa el webhook para contestar solo (modo automático). */
async function reply(db: Db, client: Client, org: OrgRow, input: Record<string, unknown>): Promise<Response> {
  const conv = await loadConversation(db, org.id, input.conversation_id)
  // ¿Pidió precio de algo que está en el catálogo? Entonces va el presupuesto en imagen. Si algo de eso
  // falla, la respuesta sale igual, sólo con texto.
  const plan = await planAutoQuote(db, org, conv).catch((err) => {
    console.warn('[reply] presupuesto', org.id, errText(err))
    return null
  })
  const money = plan ? await loadQuoteMoney(db, org).catch(() => null) : null
  try {
    const req = await buildDraftRequest(db, org, conv)
    if (plan && money) req.user += `\n\n${quoteNote(plan, money)}`
    const written = await writeReply(client, req)
    const quote = plan && money && written.text.trim()
      ? await renderAutoQuote(db, org, conv, plan, money).catch((err) => {
        console.warn('[reply] dibujar presupuesto', org.id, errText(err))
        return null
      })
      : null
    return json({ text: written.text, model: written.model, ...(quote ? { media: quote.media, quote_id: quote.id } : {}) })
  } catch (err) {
    throw aiFailure(org.id, err)
  }
}

const MAX_BODY = 256 * 1024
// La app puede pedir esto con la sesión de un miembro…
const PUBLIC_ACTIONS = ['draft', 'classify', 'parse_list']
// …y esto otro sólo nuestras funciones (webhook de Meta, fonos-ingest), con un pedido firmado.
const INTERNAL_ACTIONS = ['classify', 'reply', 'parse_list']

Deno.serve(async (req: Request) => {
  const pre = preflight(req)
  if (pre) return pre
  try {
    if (req.method !== 'POST') throw new HttpError('invalido', 'Método no permitido.', 405)

    // Dos puertas, y ninguna deja pasar sin credencial: la firma interna
    // (otra función nuestra, que ya validó a su organización) o la sesión de un
    // usuario, que además tiene que ser miembro de la organización que nombra.
    const internal = req.headers.has(INTERNAL_HEADER)
    let input: Record<string, unknown>
    if (internal) {
      input = await readInternal(req, MAX_BODY)
    } else {
      const caller = await requireUser(req)
      input = await readJson(req, MAX_BODY)
      if (!isUuid(input.org_id)) throw new HttpError('invalido', 'Falta indicar la organización.')
      await requireMember(caller, input.org_id.toLowerCase())
    }
    if (!isUuid(input.org_id)) throw new HttpError('invalido', 'Falta indicar la organización.')
    const orgId = input.org_id.toLowerCase()
    const action = String(input.action ?? '')
    if (!(internal ? INTERNAL_ACTIONS : PUBLIC_ACTIONS).includes(action)) {
      throw new HttpError('invalido', 'No conocemos esa acción.')
    }

    const db = serviceClient()
    const key = await getAiKey(db, orgId)
    if (!key) throw new HttpError('sin_clave', 'Para usar la IA falta cargar tu clave de Anthropic en Ajustes → IA.')
    const org = await loadOrg(db, orgId)
    if (!org) throw new HttpError('no_encontrada', 'No encontramos la organización.')
    const client = anthropicFor(key)

    if (action === 'draft') return await draft(db, client, org, input)
    if (action === 'classify') return await classify(db, client, org, input)
    if (action === 'reply') return await reply(db, client, org, input)
    return await parseList(db, client, org, input, internal)
  } catch (err) {
    return fail(err)
  }
})
