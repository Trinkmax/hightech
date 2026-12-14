'use client'

// Lo propio de la sección Proveedores:
//  · el tablero de «Precios de hoy»: las ofertas agrupadas por modelo y
//    variante, de la más barata a la más cara, con cuánto se movió cada precio
//    contra la lista del día anterior de ese proveedor;
//  · las escrituras del módulo (proveedores, listas, fuentes, pedidos, stock
//    que llega, rendiciones).
// Lo que guarda la caché tiene que poder pasarse a JSON (se persiste en
// IndexedDB): por eso los índices son objetos y no Map.

import { useCallback, useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useOrg } from '@/lib/app/providers'
import type { CartLine } from '@/lib/app/order-cart'
import type { Condition, Conversation, LooseList, Offer, PurchaseOrder, Supplier, SupplierBalance, SupplierSource, SysColor } from '@/lib/db/types'
import type { ListOwner } from '@/lib/domain/list-owner'
import { arsToUsd, publicPriceUsd, usdToArs, type PricingSettings } from '@/lib/domain/pricing'
import { callFunction, readFunctionError, supabase } from '@/lib/supabase/client'
import { chatListTime, daysAgo, fold, matches } from '@/lib/utils'
import { useOffers, usePriceLists, useSuppliers, type OrderWithItems } from './business'
import { fetchAll, qk, unwrap, useFxRate } from './core'

// ── Movimiento de precios contra la lista anterior ───────────────────────────

/** Lo que cada proveedor cobraba en su día de listas anterior al vigente. */
export interface PreviousPrices {
  /** proveedor|variante|condición|batería|colores → USD */
  exact: Record<string, number>
  /** proveedor|variante|condición → USD (null si ese día tenía más de un precio) */
  loose: Record<string, number | null>
}

interface PricedItem {
  supplier_id: string
  variant_key: string
  condition: string
  battery: number | null
  colors: string[] | null
}

const colorsKey = (colors: string[] | null | undefined) => (colors ?? []).map(fold).sort().join(',')
const exactKey = (o: PricedItem) => `${o.supplier_id}|${o.variant_key}|${o.condition}|${o.battery ?? ''}|${colorsKey(o.colors)}`
const looseKey = (o: PricedItem) => `${o.supplier_id}|${o.variant_key}|${o.condition}`

/** El día en la Argentina (UTC−3, sin horario de verano): el mismo corte que usa la vista supplier_offers. */
const dayAR = (iso: string) => new Date(Date.parse(iso) - 3 * 3_600_000).toISOString().slice(0, 10)

/** Tope de listas del día anterior que se consultan (van en la URL del pedido). */
const MAX_PREVIOUS_LISTS = 120

async function fetchPreviousPrices(orgId: string): Promise<PreviousPrices> {
  const lists = unwrap(
    await supabase.from('price_lists').select('id, supplier_id, received_at').eq('org_id', orgId).eq('status', 'parsed')
      .order('received_at', { ascending: false }).limit(400),
  ) as { id: string; supplier_id: string; received_at: string }[]

  // Por proveedor: sus días con listas, del más nuevo al más viejo. El primero
  // es el vigente; el segundo, contra el que se compara.
  const bySupplier = new Map<string, { id: string; day: string; at: number }[]>()
  for (const l of lists) {
    const entry = { id: l.id, day: dayAR(l.received_at), at: Date.parse(l.received_at) }
    const mine = bySupplier.get(l.supplier_id)
    if (mine) mine.push(entry)
    else bySupplier.set(l.supplier_id, [entry])
  }
  const when = new Map<string, number>()
  for (const mine of bySupplier.values()) {
    const days = [...new Set(mine.map((l) => l.day))].sort().reverse()
    if (days.length < 2) continue
    for (const l of mine) if (l.day === days[1] && when.size < MAX_PREVIOUS_LISTS) when.set(l.id, l.at)
  }
  if (when.size === 0) return { exact: {}, loose: {} }

  const items = await fetchAll<PricedItem & { price_list_id: string; price_usd: number | string | null; position: number }>((from, to) =>
    supabase.from('price_list_items')
      .select('price_list_id, supplier_id, variant_key, condition, battery, colors, price_usd, position')
      .eq('org_id', orgId).in('price_list_id', [...when.keys()]).order('id').range(from, to))

  // Si ese día mandó más de una lista, manda la última (igual que en la vista).
  items.sort((a, b) => (when.get(b.price_list_id) ?? 0) - (when.get(a.price_list_id) ?? 0) || a.position - b.position)
  const exact: Record<string, number> = {}
  const all: Record<string, number[]> = {}
  for (const i of items) {
    if (i.price_usd === null || i.price_usd === undefined) continue
    const k = exactKey(i)
    if (k in exact) continue
    const price = Number(i.price_usd)
    exact[k] = price
    const lk = looseKey(i)
    if (all[lk]) all[lk].push(price)
    else all[lk] = [price]
  }
  const loose: Record<string, number | null> = {}
  for (const [k, prices] of Object.entries(all)) loose[k] = new Set(prices).size === 1 ? prices[0] : null
  return { exact, loose }
}

export function usePreviousPrices() {
  const { orgId } = useOrg()
  return useQuery({
    // Cuelga de `lists`: al cargar una lista nueva se vuelve a calcular.
    queryKey: [...qk.lists(orgId), 'previous'],
    staleTime: 5 * 60_000,
    queryFn: () => fetchPreviousPrices(orgId),
  })
}

function movement(o: Offer, price: number, previous: PreviousPrices | undefined): number | null {
  if (!previous) return null
  // Un usado es una unidad puntual: sólo se compara contra esa misma unidad.
  const was = previous.exact[exactKey(o)] ?? (o.condition === 'used' ? undefined : previous.loose[looseKey(o)])
  if (was === null || was === undefined) return null
  const delta = Math.round((price - was) * 100) / 100
  return delta === 0 ? null : delta
}

// ── El tablero ───────────────────────────────────────────────────────────────

export interface BoardSupplier {
  id: string
  name: string
  /** Nombre corto para las pastillas («Zone»). */
  short: string
  color: string
  phone: string | null
  /** Cuándo llegó su lista vigente. */
  lastAt: string | null
  /** «10:02» si es de hoy; «Ayer», «lunes»… si no. */
  lastLabel: string
  /** Su lista vigente no es de hoy (o nunca mandó una). */
  old: boolean
  /**
   * Su lista es vieja y otros proveedores ya mandaron la de hoy: conviene
   * marcarlo junto a cada precio suyo. Si todas son de ayer (bien temprano),
   * alcanza con el aviso de arriba.
   */
  stale: boolean
  offers: number
  /** Ofertas de sellados y del resto (usados, CPO, caja abierta). */
  fresh: number
  used: number
}

/** La oferta de un proveedor para una variante. */
export interface OfferCell {
  offer: Offer
  supplierId: string
  /** Costo en dólares (si la lista vino en pesos, al dólar de hoy). */
  price: number
  /** El precio es una conversión desde pesos. */
  approx: boolean
  /** Cuánto se movió contra la lista anterior de ese proveedor (null = igual o sin dato). */
  move: number | null
  /** Diferencia con la más barata de la variante. */
  diff: number
  /**
   * Ese proveedor tiene más de una oferta para la variante (el mismo equipo a
   * distinto precio según el color, o dos listas en el día): hay que mostrar
   * los colores de cada una para distinguirlas.
   */
  multi: boolean
}

export interface VariantRow {
  key: string
  /** «iPhone 17 Pro Max 256GB» (con «usado» si corresponde). */
  label: string
  /** Lo que se lee dentro del grupo: la capacidad, o el nombre si no tiene. */
  short: string
  /** `short` es una capacidad («256GB»): nunca se corta. */
  compact: boolean
  /** Colores disponibles; en un usado, la batería y el color del más barato. */
  detail: string
  /** El renglón listo para pegarle a un cliente (sin el precio). */
  quote: string
  category: string
  chip: ChipCategory
  condition: Condition
  /** Todas las ofertas, de la más barata a la más cara. */
  cells: OfferCell[]
  bySupplier: Record<string, OfferCell[]>
  best: OfferCell
  publicUsd: number
  publicArs: number
  haystack: string
}

export interface ModelGroup {
  key: string
  title: string
  rows: VariantRow[]
}

export interface PriceBoard {
  groups: ModelGroup[]
  /** Cuántas variantes distintas hay en total. */
  variants: number
  /** Proveedores activos, por nombre. */
  suppliers: BoardSupplier[]
  byId: Record<string, BoardSupplier>
  /** Activos sin lista de hoy. */
  missing: BoardSupplier[]
  lastListAt: string | null
  has: { fresh: boolean; used: boolean }
}

/** Los chips de categoría: lo que no es de Apple va junto en «Otros». */
export type ChipCategory = 'iphone' | 'ipad' | 'mac' | 'watch' | 'airpods' | 'otros'
export const CHIP_LABEL: Record<ChipCategory, string> = {
  iphone: 'iPhone', ipad: 'iPad', mac: 'Mac', watch: 'Watch', airpods: 'AirPods', otros: 'Otros',
}
const CHIP_ORDER: ChipCategory[] = ['iphone', 'ipad', 'mac', 'watch', 'airpods', 'otros']
const CHIPS: Record<string, ChipCategory> = { iphone: 'iphone', ipad: 'ipad', mac: 'mac', watch: 'watch', airpods: 'airpods' }

const CATEGORY_ORDER = ['iphone', 'ipad', 'mac', 'watch', 'airpods', 'console', 'android', 'accessory', 'other']
/** Lo que no tiene capacidad (AirPods, relojes, accesorios) se agrupa por familia en vez de por modelo. */
const FAMILY: Record<string, string> = {
  iphone: 'iPhone', ipad: 'iPad', mac: 'Mac', watch: 'Apple Watch', airpods: 'AirPods', console: 'Consolas',
  android: 'Android', accessory: 'Accesorios', other: 'Otros',
}
const CONDITION_ORDER: Condition[] = ['new', 'openbox', 'cpo', 'used']
const CONDITION_SUFFIX: Record<Condition, string> = { new: '', used: ' usado', cpo: ' CPO', openbox: ' caja abierta' }

const capitalize = (t: string) => (t ? t.charAt(0).toLocaleUpperCase('es-AR') + t.slice(1) : t)
/** El nombre de una oferta. Si la lista no le dio uno, vale el renglón tal como vino: nunca queda en blanco. */
const nameOf = (o: Pick<Offer, 'variant_label' | 'model' | 'raw_line'>) =>
  (o.variant_label ?? '').trim() || (o.model ?? '').trim() || (o.raw_line ?? '').replace(/[*_~]/g, '').trim() || 'Producto sin nombre'
const categoryRank = (c: string) => {
  const i = CATEGORY_ORDER.indexOf(c)
  return i < 0 ? CATEGORY_ORDER.length : i
}

/** «iPhone 17 Pro Max» arriba de «iPhone 13»: generación y después la línea. */
function modelRank(title: string): number {
  const l = title.toLowerCase()
  // El iPhone Air no lleva número: salió con la línea 17.
  const gen = Number(l.match(/(\d{1,2})/)?.[1] ?? (l.includes('iphone air') ? 17 : 0))
  const tier = l.includes('pro max') ? 4 : l.includes('pro') ? 3 : l.includes('air') || l.includes('plus') ? 2 : /\d{2}e\b/.test(l) ? 0 : 1
  return gen * 10 + tier
}

/** «256GB» → 256 · «1TB» → 1024 · «16GB/256GB» → 256 (lo último es el disco). */
function storageRank(storage: string | null): number {
  const all = [...(storage ?? '').toLowerCase().matchAll(/(\d+(?:[.,]\d+)?)\s*(tb|gb)/g)]
  const last = all.at(-1)
  if (!last) return 0
  return Number(last[1].replace(',', '.')) * (last[2] === 'tb' ? 1024 : 1)
}

const GENERIC = new Set([
  'apple', 'iphone', 'iphones', 'import', 'imports', 'importados', 'mayorista', 'mayoristas', 'cell', 'cel', 'celulares',
  'store', 'shop', 'tecnologia', 'de', 'del', 'la', 'el', 'los', 'y', 'srl', 'sa', 'sas',
])

/** «Apple Zone» → «Zone», «Tecno Import» → «Tecno». Si dos quedan iguales, van con el nombre entero. */
export function shortNames(suppliers: { id: string; name: string }[]): Record<string, string> {
  const out: Record<string, string> = {}
  const count = new Map<string, number>()
  for (const s of suppliers) {
    const words = s.name.trim().split(/\s+/).filter(Boolean)
    const pick = words.find((w) => !GENERIC.has(fold(w).replace(/[^a-z0-9]/g, ''))) ?? words[0] ?? s.name
    out[s.id] = pick
    count.set(fold(pick), (count.get(fold(pick)) ?? 0) + 1)
  }
  for (const s of suppliers) if ((count.get(fold(out[s.id])) ?? 0) > 1) out[s.id] = s.name
  return out
}

const NO_PRICING: PricingSettings = {}

export function buildPriceBoard(
  offers: Offer[], suppliers: SupplierBalance[], previous: PreviousPrices | undefined, pricing: PricingSettings, fx: number,
  now = new Date(),
): PriceBoard {
  const active = suppliers.filter((s) => s.is_active)
  const short = shortNames(active)
  const byId: Record<string, BoardSupplier> = {}
  const lastAt: Record<string, number> = {}
  for (const s of active) {
    byId[s.id] = {
      id: s.id, name: s.name, short: short[s.id], color: s.color, phone: s.phone, lastAt: null, lastLabel: '', old: true,
      stale: false, offers: 0, fresh: 0, used: 0,
    }
  }

  const drafts = new Map<string, { first: Offer; cells: OfferCell[] }>()
  let newest = 0
  let lastListAt: string | null = null
  for (const o of offers) {
    const s = byId[o.supplier_id]
    if (!s) continue // proveedor archivado o borrado
    const approx = o.price_usd === null
    const price = approx ? (o.price_ars !== null ? arsToUsd(o.price_ars, fx) : 0) : (o.price_usd as number)
    if (!(price > 0)) continue

    s.offers += 1
    if (o.condition === 'new') s.fresh += 1
    else s.used += 1
    const at = Date.parse(o.received_at)
    if (!(lastAt[s.id] >= at)) {
      lastAt[s.id] = at
      s.lastAt = o.received_at
    }
    if (at > newest) {
      newest = at
      lastListAt = o.received_at
    }

    const key = `${o.variant_key}|${o.condition}`
    const cell: OfferCell = {
      offer: o, supplierId: o.supplier_id, price, approx, move: approx ? null : movement(o, price, previous), diff: 0, multi: false,
    }
    const draft = drafts.get(key)
    if (draft) draft.cells.push(cell)
    else drafts.set(key, { first: o, cells: [cell] })
  }
  for (const s of Object.values(byId)) {
    s.old = !s.lastAt || daysAgo(s.lastAt, now) > 0
    s.lastLabel = s.lastAt ? chatListTime(s.lastAt, now) : ''
  }
  const someToday = Object.values(byId).some((s) => s.offers > 0 && !s.old)
  for (const s of Object.values(byId)) s.stale = s.old && s.offers > 0 && someToday

  interface GroupDraft extends ModelGroup { category: string; family: boolean; rank: number }
  const groups = new Map<string, GroupDraft>()
  const order = new Map<VariantRow, number>()
  let fresh = false
  let used = false

  for (const [key, { first: o, cells }] of drafts) {
    cells.sort((a, b) => a.price - b.price || byId[a.supplierId].name.localeCompare(byId[b.supplierId].name))
    const best = cells[0]
    const bySupplier: Record<string, OfferCell[]> = {}
    for (const c of cells) {
      c.diff = Math.round((c.price - best.price) * 100) / 100
      if (bySupplier[c.supplierId]) bySupplier[c.supplierId].push(c)
      else bySupplier[c.supplierId] = [c]
    }
    for (const c of cells) c.multi = bySupplier[c.supplierId].length > 1

    const colors: string[] = []
    for (const c of cells) {
      for (const color of c.offer.colors ?? []) if (!colors.some((x) => fold(x) === fold(color))) colors.push(capitalize(color))
    }
    const bestColor = best.offer.colors?.[0] ? capitalize(best.offer.colors[0]) : null
    const sealed = o.condition === 'new'
    // Lo que la lista aclara de la oferta más barata («eSIM», «sin Face ID»): cambia qué se está comparando.
    const bestNote = (best.offer.notes ?? '').trim() || null
    const detail = (
      sealed
        ? [colors.join(' · '), bestNote]
        : [best.offer.battery ? `Batería ${best.offer.battery}%` : null, bestColor, bestNote]
    ).filter(Boolean).join(' · ')
    const name = nameOf(o)
    const label = `${name}${CONDITION_SUFFIX[o.condition] ?? ''}`
    const publicUsd = publicPriceUsd(best.price, { condition: o.condition, category: o.category }, pricing)
    const family = FAMILY[o.category] ?? FAMILY.other

    const row: VariantRow = {
      key,
      label,
      short: o.storage || name,
      compact: !!o.storage,
      detail,
      quote: `${label}${!sealed && best.offer.battery ? ` (batería ${best.offer.battery}%)` : ''}${bestNote && bestNote.length <= 28 ? ` · ${bestNote}` : ''}`,
      category: o.category,
      chip: CHIPS[o.category] ?? 'otros',
      condition: o.condition,
      cells,
      bySupplier,
      best,
      publicUsd,
      publicArs: usdToArs(publicUsd, fx),
      haystack: `${label} ${o.model ?? ''} ${o.storage ?? ''} ${colors.join(' ')} ${family}`,
    }
    order.set(row, storageRank(o.storage))
    if (sealed) fresh = true
    else used = true

    // Con capacidad se agrupa por modelo («iPhone 17 Pro»: 256GB, 512GB…);
    // sin capacidad, por familia («AirPods»: AirPods 4, AirPods Pro 2…).
    const title = o.storage ? (o.model ?? '').trim() || name : family
    const gKey = o.storage ? `m:${fold(title)}` : `f:${o.category}`
    const group = groups.get(gKey)
    if (group) group.rows.push(row)
    else groups.set(gKey, { key: gKey, title, rows: [row], category: o.category, family: !o.storage, rank: modelRank(title) })
  }

  const sorted = [...groups.values()].sort(
    (a, b) =>
      categoryRank(a.category) - categoryRank(b.category) ||
      Number(a.family) - Number(b.family) ||
      b.rank - a.rank ||
      a.title.localeCompare(b.title),
  )
  for (const g of sorted) {
    g.rows.sort(
      (a, b) =>
        (g.family ? 0 : (order.get(a) ?? 0) - (order.get(b) ?? 0)) ||
        CONDITION_ORDER.indexOf(a.condition) - CONDITION_ORDER.indexOf(b.condition) ||
        a.best.price - b.best.price ||
        a.label.localeCompare(b.label),
    )
  }

  const list = Object.values(byId).sort((a, b) => a.name.localeCompare(b.name))
  return {
    groups: sorted.map((g) => ({ key: g.key, title: g.title, rows: g.rows })),
    variants: drafts.size,
    suppliers: list,
    byId,
    missing: list.filter((s) => s.old),
    lastListAt,
    has: { fresh, used },
  }
}

export interface BoardFilter {
  query: string
  category: ChipCategory | 'todos'
  condition: 'new' | 'used'
}

export interface BoardView {
  groups: ModelGroup[]
  rows: number
  /** Los proveedores con algo para ofrecer en esta condición: las columnas de la tabla. */
  columns: BoardSupplier[]
  /** Las categorías que existen en esta condición. */
  categories: ChipCategory[]
  /** Lo que quedó aplicado (si lo pedido no existe, se corrige solo). */
  category: ChipCategory | 'todos'
  condition: 'new' | 'used'
}

export function filterBoard(board: PriceBoard, filter: BoardFilter): BoardView {
  const condition = !board.has.used ? 'new' : !board.has.fresh ? 'used' : filter.condition
  const inCondition = (r: VariantRow) => (condition === 'new' ? r.condition === 'new' : r.condition !== 'new')

  const present = new Set<ChipCategory>()
  for (const g of board.groups) for (const r of g.rows) if (inCondition(r)) present.add(r.chip)
  const categories = CHIP_ORDER.filter((c) => present.has(c))
  const category = filter.category !== 'todos' && present.has(filter.category) ? filter.category : 'todos'

  const groups: ModelGroup[] = []
  let rows = 0
  for (const g of board.groups) {
    const kept = g.rows.filter(
      (r) => inCondition(r) && (category === 'todos' || r.chip === category) && matches(r.haystack, filter.query),
    )
    if (kept.length === 0) continue
    rows += kept.length
    groups.push(kept.length === g.rows.length ? g : { ...g, rows: kept })
  }
  return {
    groups,
    rows,
    columns: board.suppliers.filter((s) => (condition === 'new' ? s.fresh > 0 : s.used > 0)),
    categories,
    category,
    condition,
  }
}

/** «Precios de hoy», listo para dibujar. */
export function usePriceBoard() {
  const { org } = useOrg()
  const offers = useOffers()
  const suppliers = useSuppliers()
  const previous = usePreviousPrices()
  const fx = useFxRate()
  const pricing = org.settings.pricing ?? NO_PRICING
  const board = useMemo(
    () => buildPriceBoard(offers.data ?? [], suppliers.data ?? [], previous.data, pricing, fx),
    [offers.data, suppliers.data, previous.data, pricing, fx],
  )
  return {
    board,
    loading: offers.isPending || suppliers.isPending,
    error: offers.error ?? suppliers.error,
    retry: () => {
      void offers.refetch()
      void suppliers.refetch()
    },
  }
}

// ── Refrescar la caché después de escribir ───────────────────────────────────

export function useInvalidate() {
  const qc = useQueryClient()
  return useCallback(
    (...keys: (readonly unknown[])[]) => Promise.all(keys.map((queryKey) => qc.invalidateQueries({ queryKey }))),
    [qc],
  )
}

// ── Proveedores ──────────────────────────────────────────────────────────────

export const SUPPLIER_COLORS: SysColor[] = [
  'blue', 'purple', 'orange', 'green', 'pink', 'teal', 'indigo', 'red', 'mint', 'cyan', 'yellow', 'brown', 'gray',
]

/** El primer color que todavía no usa otro proveedor. */
export function nextSupplierColor(suppliers: { color: string }[]): SysColor {
  return SUPPLIER_COLORS.find((c) => !suppliers.some((s) => s.color === c)) ?? 'blue'
}

/**
 * Deja el teléfono como lo quiere WhatsApp: sólo dígitos con código de país.
 * Un número de acá tipeado sin código («351 555 0111») se completa con 54 9.
 */
export function normalizePhone(input: string): string | null {
  let digits = input.replace(/\D/g, '').replace(/^00/, '')
  if (!digits) return null
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1)
  if (digits.length === 10) digits = `549${digits}`
  else if (digits.length === 12 && digits.startsWith('54')) digits = `549${digits.slice(2)}`
  return `+${digits}`
}

export interface SupplierInput {
  name: string
  phone: string | null
  color: SysColor
  default_ownership: 'consignment' | 'own'
  notes: string | null
}

export async function createSupplier(orgId: string, input: Partial<SupplierInput> & { name: string }): Promise<Supplier> {
  return unwrap(await supabase.from('suppliers').insert({ org_id: orgId, ...input }).select('*').single()) as Supplier
}

export async function updateSupplier(id: string, patch: Partial<SupplierInput> & { is_active?: boolean }): Promise<void> {
  const { error } = await supabase.from('suppliers').update(patch).eq('id', id)
  if (error) throw error
}

// ── Listas de precios ────────────────────────────────────────────────────────

/** Un renglón de lista ya interpretado (lo que devuelven las reglas y la IA). */
export interface ListItemInput {
  raw_line: string
  category: string
  model: string | null
  storage: string | null
  colors: string[]
  condition: Condition
  battery: number | null
  variant_key: string
  variant_label: string
  price_usd: number | null
  price_ars: number | null
  notes: string | null
  confidence: number
}

export async function ingestPriceList(p: {
  orgId: string
  supplierId: string
  items: ListItemInput[]
  raw: string
  parser: 'rules' | 'ai'
  /** Si llegó por WhatsApp y acá sólo se dijo de quién era: cuándo llegó y con qué mensaje. */
  arrived?: { at: string; messageId: string | null }
}): Promise<string> {
  return unwrap(
    await supabase.rpc('ingest_price_list', {
      p_org: p.orgId,
      p_supplier: p.supplierId,
      p_items: p.items,
      p_raw: p.raw.slice(0, 20_000),
      p_origin: p.arrived ? 'whatsapp' : 'manual',
      p_parser: p.parser,
      ...(p.arrived ? { p_received_at: p.arrived.at, p_message: p.arrived.messageId } : {}),
    }),
  ) as string
}

const CONDITIONS: Condition[] = ['new', 'used', 'cpo', 'openbox']

function cleanItems(raw: unknown): ListItemInput[] {
  if (!Array.isArray(raw)) return []
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
  const amount = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)
  const out: ListItemInput[] = []
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue
    const x = r as Record<string, unknown>
    const variant_key = text(x.variant_key)
    const variant_label = text(x.variant_label)
    if (!variant_key || !variant_label) continue
    out.push({
      raw_line: text(x.raw_line) ?? '',
      category: text(x.category) ?? 'other',
      model: text(x.model),
      storage: text(x.storage),
      colors: Array.isArray(x.colors) ? x.colors.filter((c): c is string => typeof c === 'string' && !!c.trim()) : [],
      condition: CONDITIONS.find((c) => c === x.condition) ?? 'new',
      battery: typeof x.battery === 'number' && x.battery >= 1 && x.battery <= 100 ? Math.round(x.battery) : null,
      variant_key,
      variant_label,
      price_usd: amount(x.price_usd),
      price_ars: amount(x.price_ars),
      notes: text(x.notes),
      confidence: typeof x.confidence === 'number' && Number.isFinite(x.confidence) ? x.confidence : 0.5,
    })
  }
  return out
}

export type AiListResult = { ok: true; items: ListItemInput[] } | { ok: false; code: string; message: string }

/** Le pide a la IA que lea la lista (no guarda nada). */
export async function readListWithAi(p: {
  orgId: string
  supplierId: string | null
  text: string
  signal?: AbortSignal
}): Promise<AiListResult> {
  const res = await callFunction(
    'fonos-ai',
    { action: 'parse_list', org_id: p.orgId, supplier_id: p.supplierId ?? undefined, text: p.text },
    { signal: p.signal },
  )
  if (!res.ok) return { ok: false, ...(await readFunctionError(res)) }
  const body = (await res.json().catch(() => null)) as { items?: unknown } | null
  return { ok: true, items: cleanItems(body?.items) }
}

// ── De quién es una lista ────────────────────────────────────────────────────

/** Cada proveedor con sus últimas listas, para reconocer de quién es una nueva (ver domain/list-owner). */
export function useListOwners(): ListOwner[] {
  const suppliers = useSuppliers()
  const lists = usePriceLists()
  return useMemo(
    () =>
      (suppliers.data ?? []).filter((s) => s.is_active).map((s) => ({
        id: s.id,
        name: s.name,
        lists: (lists.data ?? []).filter((l) => l.supplier_id === s.id && l.raw_text).slice(0, 3).map((l) => l.raw_text as string),
      })),
    [suppliers.data, lists.data],
  )
}

/** Las que llegaron y esperan que alguien diga de quién son. */
export function useLooseLists() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.looseLists(orgId),
    queryFn: async () =>
      unwrap(
        await supabase.from('loose_lists').select('*').eq('org_id', orgId).eq('status', 'pending').order('received_at', { ascending: false }).limit(30),
      ) as LooseList[],
  })
}

/** Queda resuelta: se cargó (y de quién era) o no servía. Devuelve false si ya la había resuelto otra persona. */
export async function settleLooseList(id: string, supplierId: string | null): Promise<boolean> {
  const { data, error } = await supabase
    .from('loose_lists')
    .update(supplierId ? { status: 'done', supplier_id: supplierId } : { status: 'dismissed' })
    .eq('id', id)
    .eq('status', 'pending')
    .select('id')
  if (error) throw error
  return ((data as unknown[] | null) ?? []).length > 0
}

/** El chat desde el que alguien del local reenvía listas: se leen solas y deja de contar como un cliente. */
export async function setListInbox(c: Pick<Conversation, 'id' | 'supplier_id'>, on: boolean): Promise<void> {
  const { error } = await supabase
    .from('conversations')
    .update({ reads_lists: on, kind: on || c.supplier_id ? 'supplier' : 'customer', ...(on ? { waiting_since: null } : {}) })
    .eq('id', c.id)
  if (error) throw error
}

// ── Fuentes (de dónde llegan las listas) ─────────────────────────────────────

/** ¿Es un link de una planilla de Google? (la función sólo acepta esos). */
export function isSheetUrl(raw: string): boolean {
  try {
    const url = new URL(raw.trim())
    const host = url.hostname.toLowerCase()
    return (url.protocol === 'https:' || url.protocol === 'http:') && (host === 'docs.google.com' || host.endsWith('.googleusercontent.com'))
  } catch {
    return false
  }
}

export async function addSource(p: {
  orgId: string
  supplierId: string
  kind: SupplierSource['kind']
  sheet_url?: string
  conversation_id?: string
  external_ref?: string
  label?: string
}): Promise<SupplierSource> {
  const { orgId, supplierId, ...rest } = p
  return unwrap(
    await supabase.from('supplier_sources').insert({ org_id: orgId, supplier_id: supplierId, ...rest }).select('*').single(),
  ) as SupplierSource
}

export async function updateSource(id: string, patch: Partial<Pick<SupplierSource, 'auto_parse' | 'sheet_url' | 'is_active' | 'label'>>): Promise<void> {
  const { error } = await supabase.from('supplier_sources').update(patch).eq('id', id)
  if (error) throw error
}

export async function removeSource(id: string): Promise<void> {
  const { error } = await supabase.from('supplier_sources').delete().eq('id', id)
  if (error) throw error
}

/** Marca un chat como «del proveedor»: deja de contar como un cliente esperando respuesta. */
export async function markSupplierChat(conversationId: string, supplierId: string): Promise<void> {
  const { error } = await supabase.from('conversations').update({ kind: 'supplier', supplier_id: supplierId }).eq('id', conversationId)
  if (error) throw error
}

export interface SheetSync {
  ok: boolean
  /** Cuántos productos leyó (null si la función no lo informó). */
  items: number | null
  unchanged: boolean
  message: string | null
}

/** Sincroniza YA una planilla. No tira error: devuelve el mensaje para mostrar. */
export async function syncSheet(sourceId: string): Promise<SheetSync> {
  try {
    const res = await callFunction('fonos-tick', { action: 'sheet', source_id: sourceId })
    if (!res.ok) return { ok: false, items: null, unchanged: false, message: (await readFunctionError(res)).message }
    const body = (await res.json().catch(() => null)) as { ok?: boolean; items?: unknown; unchanged?: boolean; message?: unknown } | null
    const message = typeof body?.message === 'string' ? body.message : null
    if (!body || body.ok === false) return { ok: false, items: null, unchanged: false, message: message ?? 'No pudimos leer la planilla.' }
    return { ok: true, items: typeof body.items === 'number' ? body.items : null, unchanged: body.unchanged === true, message }
  } catch {
    return { ok: false, items: null, unchanged: false, message: 'Sin conexión. Revisá internet y probá de nuevo.' }
  }
}

/** Lo que dejó la última sincronización de una fuente, para leerlo. */
export function sourceStatus(source: Pick<SupplierSource, 'last_status'>): { text: string; failed: boolean } | null {
  const status = (source.last_status ?? '').trim()
  if (!status) return null
  const ok = /^ok:(\d+) productos/.exec(status)
  if (ok) return { text: `${ok[1]} ${ok[1] === '1' ? 'producto' : 'productos'}`, failed: false }
  if (status.startsWith('error:')) return { text: status.slice(6).trim(), failed: true }
  return { text: status, failed: false }
}

// ── Pedidos ──────────────────────────────────────────────────────────────────

type OrderLine = Pick<CartLine, 'offerId' | 'title' | 'variantKey' | 'color' | 'qty' | 'unitPriceUsd' | 'note'>

export async function saveOrder(p: {
  orgId: string
  supplierId: string
  status: 'draft' | 'sent'
  message: string
  lines: OrderLine[]
}): Promise<string> {
  const total = Math.round(p.lines.reduce((sum, l) => sum + l.qty * l.unitPriceUsd, 0) * 100) / 100
  const order = unwrap(
    await supabase.from('purchase_orders').insert({
      org_id: p.orgId,
      supplier_id: p.supplierId,
      status: p.status,
      message_text: p.message,
      total_usd: total,
      sent_at: p.status === 'sent' ? new Date().toISOString() : null,
    }).select('id').single(),
  ) as { id: string }

  const rows = (linked: boolean) =>
    p.lines.map((l) => ({
      org_id: p.orgId,
      order_id: order.id,
      offer_id: linked ? l.offerId : null,
      title: l.title,
      variant_key: l.variantKey,
      color: l.color,
      qty: l.qty,
      unit_price_usd: l.unitPriceUsd,
      note: l.note.trim() || null,
    }))
  let { error } = await supabase.from('purchase_order_items').insert(rows(true))
  // El pedido pudo armarse con una lista que ya se borró: se guarda igual, sin el vínculo a la oferta.
  if (error && (error as { code?: string }).code === '23503') ({ error } = await supabase.from('purchase_order_items').insert(rows(false)))
  if (error) {
    // Sin renglones el pedido no sirve: no se deja la cabecera huérfana.
    await supabase.from('purchase_orders').delete().eq('id', order.id)
    throw error
  }
  return order.id
}

export async function setOrderStatus(id: string, status: PurchaseOrder['status'], extra: { sent_at?: string } = {}): Promise<void> {
  const { error } = await supabase.from('purchase_orders').update({ status, ...extra }).eq('id', id)
  if (error) throw error
}

/** Así queda marcado en `notes` un pedido cuyos equipos ya entraron al stock. */
export const STOCKED_MARK = 'Cargado al stock'
export const isStocked = (order: Pick<PurchaseOrder, 'notes'>) => (order.notes ?? '').startsWith(STOCKED_MARK)

/** Lo que se puede deducir del título de un renglón cuando la oferta original ya no está. */
function guessFromItem(title: string, variantKey: string | null) {
  const key = (variantKey ?? fold(title)).toLowerCase()
  const category = key.startsWith('iphone') ? 'iphone'
    : key.startsWith('ipad') ? 'ipad'
    : /^(macbook|imac|mac)/.test(key) ? 'mac'
    : key.includes('watch') ? 'watch'
    : key.startsWith('airpods') ? 'airpods'
    : 'other'
  const condition: Condition = /\busado\b/i.test(title) ? 'used' : /\bCPO\b/.test(title) ? 'cpo' : /caja abierta/i.test(title) ? 'openbox' : 'new'
  const battery = Number(title.match(/\b(\d{2,3})\s*%/)?.[1] ?? 0)
  return {
    category,
    condition,
    battery: battery >= 1 && battery <= 100 ? battery : null,
    // El título del pedido es «modelo + condición + batería + (aclaración)»: acá queda sólo el modelo.
    label: title.replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+(usado|CPO|caja abierta)(\s+\d{2,3}\s*%)?\s*$/i, '').trim(),
  }
}

/**
 * Los equipos de un pedido recibido entran al stock: una fila por equipo (cada
 * uno va a tener su IMEI); los accesorios, una sola fila con su cantidad.
 */
export async function stockFromOrder(p: {
  orgId: string
  order: OrderWithItems
  ownership: 'consignment' | 'own'
  pricing: PricingSettings | undefined
}): Promise<{ devices: number; accessories: number }> {
  const ids = [...new Set(p.order.items.map((i) => i.offer_id).filter((x): x is string => !!x))]
  // La oferta original sigue en su lista aunque ya no sea la de hoy.
  const offers = ids.length
    ? (unwrap(await supabase.from('price_list_items').select('*').in('id', ids)) as Offer[])
    : []
  const byId = new Map(offers.map((o) => [o.id, o]))

  const rows: Record<string, unknown>[] = []
  // Se manda explícita (la base la pondría sola; el modo demo no): «días en el local» sale de acá.
  const receivedAt = new Date().toISOString()
  let devices = 0
  let accessories = 0
  for (const item of p.order.items) {
    const offer = item.offer_id ? byId.get(item.offer_id) : undefined
    const guess = guessFromItem(item.title, item.variant_key)
    const category = offer?.category ?? guess.category
    const condition = offer?.condition ?? guess.condition
    const color = item.color ? capitalize(item.color) : null
    const cost = Number(item.unit_price_usd)
    const accessory = category === 'airpods' || category === 'accessory'
    const row = {
      org_id: p.orgId,
      kind: accessory ? 'accessory' : 'device',
      category,
      title: [offer?.variant_label ?? guess.label, color].filter(Boolean).join(' '),
      model: offer?.model ?? null,
      storage: offer?.storage ?? null,
      color,
      condition,
      variant_key: item.variant_key ?? offer?.variant_key ?? null,
      battery_health: offer?.battery ?? guess.battery,
      supplier_id: p.order.supplier_id,
      ownership: p.ownership,
      cost_usd: cost,
      price_usd: publicPriceUsd(cost, { condition, category }, p.pricing ?? NO_PRICING),
      status: 'available',
      received_at: receivedAt,
    }
    if (accessory) {
      rows.push({ ...row, qty: item.qty })
      accessories += item.qty
    } else {
      for (let n = 0; n < item.qty; n++) rows.push({ ...row, qty: 1 })
      devices += item.qty
    }
  }
  if (rows.length === 0) return { devices: 0, accessories: 0 }

  const { error } = await supabase.from('stock_items').insert(rows)
  if (error) throw error
  const units = devices + accessories
  // Queda anotado en el pedido para no cargarlo dos veces.
  await supabase.from('purchase_orders').update({ notes: `${STOCKED_MARK} · ${units} ${units === 1 ? 'unidad' : 'unidades'}` }).eq('id', p.order.id)
  return { devices, accessories }
}

// ── Rendiciones ──────────────────────────────────────────────────────────────

export async function settleSupplier(p: {
  orgId: string
  supplierId: string
  amountUsd: number
  accountId: string
  /** Lo que sale de la cuenta, en su moneda. */
  amount: number
  fxRate: number | null
  notes: string | null
}): Promise<string> {
  return unwrap(
    await supabase.rpc('settle_supplier', {
      p_org: p.orgId,
      p_supplier: p.supplierId,
      p_amount_usd: p.amountUsd,
      p_account: p.accountId,
      p_amount: p.amount,
      p_fx_rate: p.fxRate,
      p_notes: p.notes,
    }),
  ) as string
}
