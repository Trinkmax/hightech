// Guardar una lista de precios ya interpretada, y lo poco que comparten quienes
// trabajan con listas. No importa ni el parser ni el SDK de Anthropic.
import type { Db } from './clients.ts'
import { errText } from './http.ts'

/** Lo máximo de una lista que se le manda a la IA: más que eso no llega a leerlo en el tiempo que hay. */
export const MAX_LIST_CHARS = 30_000

// Las categorías y los estados que puede tener un producto de una lista. Viven
// acá (y no en el parser) porque también los necesita el esquema que se le pide a la IA.
export const LIST_CATEGORIES = ['iphone', 'ipad', 'mac', 'watch', 'airpods', 'accessory', 'console', 'android', 'other'] as const
export const LIST_CONDITIONS = ['new', 'used', 'cpo', 'openbox'] as const

/** Lo mínimo que tiene que tener un item (venga de las reglas o de la IA) para guardarse. */
export interface ListItem {
  variant_key: string
  variant_label: string
  price_usd?: number | null
  price_ars?: number | null
}

export function hasPrice(item: ListItem): boolean {
  return Boolean(item.variant_key && item.variant_label) && (item.price_usd != null || item.price_ars != null)
}

export interface SavedList {
  listId: string
  items: number
}

/** Llama a fonos.ingest_price_list y dice cuántos productos quedaron guardados. */
export async function savePriceList(
  db: Db,
  p: {
    orgId: string
    supplierId: string
    items: ListItem[]
    raw: string
    origin: 'whatsapp' | 'sheet' | 'api'
    parser: 'rules' | 'ai'
    sourceId?: string | null
    messageId?: string | null
    receivedAt?: string | null
  },
): Promise<SavedList> {
  const { data, error } = await db.rpc('ingest_price_list', {
    p_org: p.orgId,
    p_supplier: p.supplierId,
    p_items: p.items,
    p_raw: p.raw.slice(0, 20_000),
    p_origin: p.origin,
    p_parser: p.parser,
    p_source: p.sourceId ?? null,
    p_message: p.messageId ?? null,
    // null = «ahora» según el reloj de la base (la función hace coalesce con now()).
    p_received_at: p.receivedAt ?? null,
  })
  if (error || typeof data !== 'string') throw new Error(`ingest_price_list: ${errText(error ?? 'sin id')}`)
  // La función descarta renglones sin clave o sin precio: se lee cuántos guardó de verdad.
  const saved = await db.from('price_lists').select('items_count').eq('id', data).eq('org_id', p.orgId).maybeSingle()
  return { listId: data, items: Number(saved.data?.items_count ?? p.items.length) }
}
