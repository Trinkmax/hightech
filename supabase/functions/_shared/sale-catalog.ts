// ⚠️ COPIA GENERADA de src/lib/domain/sale-catalog.ts — no editar acá. Correr: npm run sync:shared
// =============================================================================
// El catálogo de venta: lo que el local puede ofrecerle HOY a un cliente.
//
// Junta dos fuentes por variante («iPhone 16 Pro 256GB» + condición):
//   - lo que está en el local (stock), al precio que se le puso;
//   - lo que está en las listas de los proveedores («a pedido»): se toma el
//     costo más bajo y se le suma el margen de la organización.
// Lo usan Vender (para vender a pedido), Chats (para pasar precios), el
// borrador rápido de respuestas y los presupuestos automáticos (también Tex,
// en el servidor). Sin dependencias de la app.
//
// Se llama sale-catalog y no catalog porque _shared ya tiene un catalog.ts (el
// contexto de la IA) y sync:shared copia por nombre de archivo.
// =============================================================================

import { publicPriceUsd, type Condition, type PricingSettings } from './pricing.ts'

export interface StockLike {
  id: string
  kind: 'device' | 'accessory'
  category: string
  title: string
  model: string | null
  storage: string | null
  color: string | null
  condition: Condition
  variant_key: string | null
  battery_health: number | null
  qty: number
  price_usd: number
  cost_usd: number
  status: string
}

export interface OfferLike {
  id: string
  supplier_id: string
  category: string
  model: string | null
  storage: string | null
  colors: string[]
  condition: Condition
  battery: number | null
  variant_key: string
  variant_label: string
  price_usd: number | null
}

export interface CatalogEntry {
  key: string
  variant_key: string
  label: string
  category: string
  model: string | null
  storage: string | null
  condition: Condition
  /** Unidades disponibles en el local. */
  inStock: number
  stockColors: string[]
  stockPriceUsd: number | null
  stockIds: string[]
  /** La mejor oferta de proveedor (lo más barato). */
  offerId: string | null
  offerSupplierId: string | null
  offerCostUsd: number | null
  offerPriceUsd: number | null
  offerColors: string[]
  offersCount: number
  battery: number | null
  /** El precio para pasarle al cliente: el del local si hay stock; si no, a pedido. */
  priceUsd: number
}

const CATEGORY_ORDER = ['iphone', 'ipad', 'mac', 'watch', 'airpods', 'console', 'android', 'accessory', 'other']

function modelRank(label: string): number {
  // «iPhone 17 Pro Max» arriba de «iPhone 13»: generación y después variante.
  const gen = Number(label.match(/\b(\d{1,2})\b/)?.[1] ?? 0)
  const l = label.toLowerCase()
  const tier = l.includes('pro max') ? 4 : l.includes('pro') ? 3 : l.includes('air') || l.includes('plus') ? 2 : 1
  return gen * 10 + tier
}

export function buildCatalog(stock: StockLike[], offers: OfferLike[], pricing: PricingSettings = {}): CatalogEntry[] {
  const map = new Map<string, CatalogEntry>()
  const entry = (variant_key: string, condition: Condition, seed: Partial<CatalogEntry>): CatalogEntry => {
    const key = `${variant_key}|${condition}`
    let e = map.get(key)
    if (!e) {
      e = {
        key, variant_key, condition, label: seed.label ?? variant_key, category: seed.category ?? 'other', model: seed.model ?? null,
        storage: seed.storage ?? null, inStock: 0, stockColors: [], stockPriceUsd: null, stockIds: [], offerId: null, offerSupplierId: null,
        offerCostUsd: null, offerPriceUsd: null, offerColors: [], offersCount: 0, battery: null, priceUsd: 0,
      }
      map.set(key, e)
    }
    return e
  }

  for (const s of stock) {
    if (s.status !== 'available' || s.qty <= 0) continue
    const vk = s.variant_key ?? `stock:${s.title.toLowerCase()}`
    const label = s.model ? `${s.model}${s.storage ? ` ${s.storage}` : ''}` : s.title
    const e = entry(vk, s.condition, { label, category: s.category, model: s.model, storage: s.storage })
    e.inStock += s.qty
    e.stockIds.push(s.id)
    if (s.color && !e.stockColors.includes(s.color)) e.stockColors.push(s.color)
    if (e.stockPriceUsd === null || Number(s.price_usd) < e.stockPriceUsd) e.stockPriceUsd = Number(s.price_usd)
    if (s.battery_health && (e.battery === null || s.battery_health > e.battery)) e.battery = s.battery_health
  }

  for (const o of offers) {
    if (o.price_usd === null || o.price_usd === undefined) continue
    const e = entry(o.variant_key, o.condition, { label: o.variant_label, category: o.category, model: o.model, storage: o.storage })
    e.offersCount += 1
    for (const c of o.colors ?? []) if (!e.offerColors.includes(c)) e.offerColors.push(c)
    const cost = Number(o.price_usd)
    if (e.offerCostUsd === null || cost < e.offerCostUsd) {
      e.offerCostUsd = cost
      e.offerId = o.id
      e.offerSupplierId = o.supplier_id
      e.offerPriceUsd = publicPriceUsd(cost, { condition: o.condition, category: o.category }, pricing)
      if (e.inStock === 0 && o.battery) e.battery = o.battery
    }
  }

  const list = [...map.values()]
  for (const e of list) e.priceUsd = e.inStock > 0 && e.stockPriceUsd !== null ? e.stockPriceUsd : e.offerPriceUsd ?? e.stockPriceUsd ?? 0

  const cat = (c: string) => {
    const i = CATEGORY_ORDER.indexOf(c)
    return i < 0 ? CATEGORY_ORDER.length : i
  }
  return list
    .filter((e) => e.priceUsd > 0)
    .sort(
      (a, b) =>
        cat(a.category) - cat(b.category) ||
        (a.condition === b.condition ? 0 : a.condition === 'new' ? -1 : 1) ||
        modelRank(b.label) - modelRank(a.label) ||
        a.priceUsd - b.priceUsd,
    )
}

// ── Buscar en el catálogo lo que nombra un texto libre ───────────────────────
const VARIANT_WORDS = ['pro', 'max', 'plus', 'mini', 'air', 'ultra', 'se']
const GENERIC = new Set(['iphone', 'apple', 'ipad', 'macbook', 'watch', 'airpods', 'gb', 'tb', 'de', 'el', 'la', 'los', 'las'])

function tokens(text: string): string[] {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/(\d)\s*(gb|g|tb)\b/g, '$1')
    .replace(/promax/g, 'pro max')
    .replace(/(\d{2})(pro|plus|e)\b/g, '$1 $2')
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
}

const FAMILIES = ['iphone', 'ipad', 'macbook', 'watch', 'airpods', 'ps5']
const esc = (w: string) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Las entradas que el texto nombra («el 16 pro de 256»), de la más a la menos
 * parecida. El modelo tiene que aparecer como frase («17 pro» no es «17» ni
 * «17 pro max») y lo que viene después de «mi» es el equipo del cliente (el
 * que quiere entregar), no lo que busca.
 */
export function findInCatalog(catalog: CatalogEntry[], text: string): CatalogEntry[] {
  const said = ` ${tokens(text).join(' ')} `
  if (said.trim().length === 0) return []
  const words = said.trim().split(' ')
  const has = (w: string) => words.includes(w)
  const saidStorage = words.filter((w) => ['64', '128', '256', '512'].includes(w))
  const scored: [number, CatalogEntry][] = []

  for (const e of catalog) {
    const model = tokens(e.model ?? e.label)
    const need = model.filter((w) => !GENERIC.has(w))
    if (need.length === 0) continue
    const family = model.find((w) => FAMILIES.includes(w))
    // Fuera de los iPhone (lo que más se pide) la familia tiene que nombrarse: «pro 2» solo no es un AirPods.
    if (family && family !== 'iphone' && !has(family)) continue

    let hit = false
    if (!e.model || e.category === 'accessory' || e.category === 'other') {
      // Accesorios: alcanza con la palabra principal («cargador», «funda»).
      hit = need[0].length > 3 && has(need[0])
    } else {
      const phrase = new RegExp(` ${need.map(esc).join(' ')}(?= )`, 'g')
      for (let m = phrase.exec(said); m; m = phrase.exec(said)) {
        const before = said.slice(0, m.index).trimEnd()
        if (/(^| )mi( (iphone|ipad|celu|celular|telefono|equipo))?$/.test(before)) continue
        const next = said.slice(m.index + m[0].length).trim().split(' ')[0]
        // «16» seguido de «pro» es otro modelo.
        if (next && VARIANT_WORDS.concat('e').includes(next) && !(next === 'e' && need.includes('e'))) continue
        hit = true
        break
      }
    }
    if (!hit) continue

    let score = need.length * 10 + (family && has(family) ? 3 : 0)
    const storage = (e.storage ?? '').match(/\d+/)?.[0]
    if (storage && saidStorage.length > 0) score += saidStorage.includes(storage) ? 8 : -6
    if (e.inStock > 0) score += 2
    if (e.condition === 'new') score += 1
    scored.push([score, e])
  }
  if (scored.length === 0) {
    // Nombró la familia y nada más («¿tienen iPad?»): lo que haya de eso, primero lo del local.
    const byFamily: Record<string, string> = { ipad: 'ipad', airpods: 'airpods', watch: 'watch', macbook: 'mac', ps5: 'console' }
    const category = Object.keys(byFamily).find(has)
    if (category) {
      return catalog
        .filter((e) => e.category === byFamily[category])
        .sort((a, b) => Number(b.inStock > 0) - Number(a.inStock > 0) || a.priceUsd - b.priceUsd)
        .slice(0, 4)
    }
  }
  return scored.sort((a, b) => b[0] - a[0] || a[1].priceUsd - b[1].priceUsd).map(([, e]) => e)
}
