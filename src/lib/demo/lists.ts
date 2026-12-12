// Las listas de ejemplo de los proveedores, tal como llegan por WhatsApp o por
// una planilla. Al crear una organización con datos de ejemplo se interpretan
// con el mismo intérprete que las listas de verdad (parsePriceList) y se
// guardan: así «Precios de hoy» arranca lleno y se ve cómo trabaja el sistema.

import { csvToText, parsePriceList } from '@/lib/domain/price-list-parser'
import { supabase } from '@/lib/supabase/client'
import { DEMO_LISTS } from './list-texts'

export async function seedDemoLists(orgId: string, seed: unknown): Promise<void> {
  const suppliers =
    (seed as { suppliers?: { key: string; id: string; conversation_id: string }[] } | null)?.suppliers ?? []
  const now = Date.now()
  const nine = new Date()
  nine.setHours(9, 0, 0, 0)

  for (const list of DEMO_LISTS) {
    const supplier = suppliers.find((s) => s.key === list.key)
    if (!supplier) continue
    // Si todavía no son esas horas, «llegó» hace un rato.
    const at = Math.min(nine.getTime() + list.minute * 60_000, now - (150 - list.minute) * 20_000)
    const today = list.origin === 'sheet' ? csvToText(list.text) : list.text
    const entries: [string, number][] = [[today, at]]
    if (list.previous) entries.unshift([list.previous, at - 24 * 3_600_000])

    for (const [text, when] of entries) {
      const parsed = parsePriceList(text)
      if (parsed.items.length === 0) continue
      const receivedAt = new Date(when).toISOString()
      const { error } = await supabase.rpc('ingest_price_list', {
        p_org: orgId,
        p_supplier: supplier.id,
        p_items: parsed.items,
        p_raw: text,
        p_origin: list.origin,
        p_parser: 'rules',
        p_received_at: receivedAt,
      })
      if (error) throw error
      if (list.origin === 'whatsapp' && supplier.conversation_id) {
        await supabase.from('messages').insert({
          org_id: orgId,
          conversation_id: supplier.conversation_id,
          direction: 'inbound',
          type: 'text',
          body: text,
          status: 'received',
          sender: 'customer',
          created_at: receivedAt,
        })
      }
    }
  }
}
