// Las reglas de Stock, sin interfaz: filtros, búsqueda, orden por modelo, el
// resumen y la carga de IMEI. Todo puro: no depende de React ni de la base.

import type { Condition, Ownership, StockItem } from '@/lib/db/types'
import { fold } from '@/lib/utils'

export type StockFilter = 'all' | 'new' | 'used' | 'consignment' | 'own' | 'reserved' | 'accessory'

export const CONDITION_LABEL: Record<Condition, string> = {
  new: 'Sellado',
  used: 'Usado',
  cpo: 'Reacondicionado',
  openbox: 'Open box',
}

/** De quién es cada unidad. El color es un color del sistema (para `Pill`). */
export const OWNERSHIP_META: Record<Ownership, { label: string; color: string; hint: string }> = {
  consignment: { label: 'Consignación', color: 'gray', hint: 'Es del proveedor: recién le debés el costo cuando se vende.' },
  own: { label: 'Propio', color: 'green', hint: 'Ya lo pagaste: el costo es plata tuya puesta en stock.' },
  trade_in: { label: 'Parte de pago', color: 'teal', hint: 'Lo tomaste de un cliente como parte de pago.' },
}

export const STATUS_META: Partial<Record<StockItem['status'], { label: string; color: string }>> = {
  reserved: { label: 'Reservado', color: 'orange' },
  service: { label: 'En servicio', color: 'purple' },
}

/** Lo que se cuenta por cantidad aunque venga en una lista de proveedor. */
export const ACCESSORY_CATEGORIES = ['airpods', 'accessory']

// ── Filtros y búsqueda ───────────────────────────────────────────────────────
export function matchesFilter(s: StockItem, f: StockFilter): boolean {
  switch (f) {
    case 'new': return s.kind === 'device' && s.condition === 'new'
    case 'used': return s.kind === 'device' && s.condition !== 'new'
    case 'consignment': return s.ownership === 'consignment'
    case 'own': return s.ownership !== 'consignment'
    case 'reserved': return s.status === 'reserved'
    case 'accessory': return s.kind === 'accessory'
    default: return true
  }
}

export function countByFilter(items: StockItem[]): Record<StockFilter, number> {
  const out: Record<StockFilter, number> = { all: items.length, new: 0, used: 0, consignment: 0, own: 0, reserved: 0, accessory: 0 }
  for (const s of items) {
    for (const f of ['new', 'used', 'consignment', 'own', 'reserved', 'accessory'] as const) if (matchesFilter(s, f)) out[f] += 1
  }
  return out
}

/**
 * El buscador: tienen que estar todas las palabras (modelo, capacidad, color,
 * proveedor, notas). Un número además vale como final del IMEI, que es lo que
 * se lee en la caja: «12873» encuentra el equipo cuyo IMEI termina así.
 */
export function buildSearch(query: string, supplierName: (id: string | null) => string): ((s: StockItem) => boolean) | null {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return null
  return (s) => {
    const hay = fold(
      [s.title, s.model, s.storage, s.color, CONDITION_LABEL[s.condition], supplierName(s.supplier_id), s.serial, s.notes]
        .filter(Boolean)
        .join(' '),
    )
    const imei = s.imei ?? ''
    return words.every((w) => hay.includes(w) || (/^\d{3,}$/.test(w) && (imei.endsWith(w) || (w.length >= 6 && imei.includes(w)))))
  }
}

/** Cuántos dígitos del final del IMEI coinciden con lo buscado (para resaltarlos en la fila). */
export function imeiHit(query: string, imei: string | null): number {
  if (!imei) return 0
  let best = 0
  for (const w of query.trim().split(/\s+/)) if (/^\d{3,}$/.test(w) && imei.endsWith(w)) best = Math.max(best, w.length)
  return best
}

// ── Orden: la generación más nueva primero ───────────────────────────────────
const CATEGORY_ORDER = ['iphone', 'ipad', 'mac', 'watch', 'airpods', 'console', 'android', 'accessory', 'other']

export const categoryRank = (c: string) => {
  const i = CATEGORY_ORDER.indexOf(c)
  return i < 0 ? CATEGORY_ORDER.length : i
}

/** Generación × 10 + variante: Pro Max › Pro › Air › Plus › base › «e» › mini. */
export function modelRank(model: string): number {
  const m = fold(model)
  const iphone = m.includes('iphone')
  const digits = m.match(/\b(\d{1,2})e?\b/)
  let gen = digits ? Number(digits[1]) : 0
  // Los que no llevan número de generación se ubican donde les toca.
  if (iphone && /\bse\b/.test(m)) gen = 9
  // El Air salió con la línea 17: «iPhone Air» y «iPhone 17 Air» son esa; un «iPhone Air 2» sería la siguiente.
  else if (iphone && /\bair\b/.test(m)) gen = gen >= 10 ? gen : 17 + Math.max(0, gen - 1)
  else if (iphone && !digits && /\bx[sr]?\b/.test(m)) gen = 10
  const tier =
    m.includes('pro max') || m.includes('ultra') ? 6
    : m.includes('pro') ? 5
    : /\bair\b/.test(m) ? 4
    : m.includes('plus') || /\bmax\b/.test(m) ? 3
    : m.includes('mini') ? 0
    : /\d+e\b/.test(m) ? 1
    : 2
  return gen * 10 + tier
}

/** «256GB» → 256 · «1TB» → 1024 (para ordenar de menor a mayor). */
export function storageGb(storage: string | null): number {
  const m = fold(storage ?? '').match(/(\d+(?:[.,]\d+)?)\s*(tb|gb)?/)
  if (!m) return 0
  const v = Number(m[1].replace(',', '.'))
  return m[2] === 'tb' ? v * 1024 : v
}

function byUnit(a: StockItem, b: StockItem): number {
  return (
    storageGb(a.storage) - storageGb(b.storage) ||
    (a.condition === b.condition ? 0 : a.condition === 'new' ? -1 : b.condition === 'new' ? 1 : 0) ||
    (a.color ?? '').localeCompare(b.color ?? '', 'es') ||
    Date.parse(b.received_at) - Date.parse(a.received_at)
  )
}

export interface StockGroup {
  key: string
  title: string
  accessory: boolean
  items: StockItem[]
}

/** Equipos agrupados por modelo (lo más nuevo arriba) y los accesorios juntos al final. */
export function groupStock(items: StockItem[]): StockGroup[] {
  const devices = new Map<string, StockGroup & { category: string; rank: number }>()
  const accessories: StockItem[] = []
  for (const s of items) {
    if (s.kind === 'accessory') {
      accessories.push(s)
      continue
    }
    const title = s.model?.trim() || s.title
    const key = `${s.category}|${fold(title)}`
    let g = devices.get(key)
    if (!g) {
      g = { key, title, accessory: false, items: [], category: s.category, rank: modelRank(title) }
      devices.set(key, g)
    }
    g.items.push(s)
  }
  const out: StockGroup[] = [...devices.values()]
    .sort((a, b) => categoryRank(a.category) - categoryRank(b.category) || b.rank - a.rank || a.title.localeCompare(b.title, 'es'))
    .map(({ key, title, accessory, items: rows }) => ({ key, title, accessory, items: rows.sort(byUnit) }))
  if (accessories.length > 0) {
    accessories.sort((a, b) => categoryRank(a.category) - categoryRank(b.category) || a.title.localeCompare(b.title, 'es'))
    out.push({ key: 'accesorios', title: 'Accesorios', accessory: true, items: accessories })
  }
  return out
}

/** El título de una fila dentro de su grupo: lo que la distingue de sus hermanas. */
export function unitTitle(s: StockItem): string {
  const own = [s.storage, s.color].filter(Boolean).join(' ')
  return own || (s.model ? CONDITION_LABEL[s.condition] : s.title)
}

// ── Resumen ──────────────────────────────────────────────────────────────────
export interface StockSummary {
  /** Equipos listos para vender. */
  available: number
  accessoryUnits: number
  /** Si se vendiera todo (equipos y accesorios) al precio cargado. */
  valueUsd: number
  marginUsd: number
  /** Equipos del proveedor, y lo que se le debería si se vendiera todo lo suyo (accesorios incluidos). */
  consignedUnits: number
  consignedCostUsd: number
  /** Equipos propios (comprados o tomados en parte de pago), y la plata propia puesta en stock. */
  ownUnits: number
  ownCostUsd: number
  reserved: number
  reservedValueUsd: number
}

export function summarize(items: StockItem[]): StockSummary {
  const s: StockSummary = {
    available: 0, accessoryUnits: 0, valueUsd: 0, marginUsd: 0, consignedUnits: 0, consignedCostUsd: 0, ownUnits: 0,
    ownCostUsd: 0, reserved: 0, reservedValueUsd: 0,
  }
  // Como en el tablero de Inicio: las unidades son equipos; la plata suma también los accesorios.
  for (const it of items) {
    const q = it.qty
    const device = it.kind === 'device'
    if (!device) s.accessoryUnits += q
    else if (it.status === 'available') s.available += q
    s.valueUsd += q * it.price_usd
    s.marginUsd += q * (it.price_usd - it.cost_usd)
    if (it.ownership === 'consignment') {
      if (device) s.consignedUnits += q
      s.consignedCostUsd += q * it.cost_usd
    } else {
      if (device) s.ownUnits += q
      s.ownCostUsd += q * it.cost_usd
    }
    if (it.status === 'reserved') {
      s.reserved += q
      s.reservedValueUsd += q * it.price_usd
    }
  }
  return s
}

// ── Batería ──────────────────────────────────────────────────────────────────
export function batteryTone(pct: number): 'green' | 'yellow' | 'red' {
  return pct >= 90 ? 'green' : pct >= 80 ? 'yellow' : 'red'
}

// ── Alta ─────────────────────────────────────────────────────────────────────
export function capitalize(t: string): string {
  const s = t.trim()
  return s ? s.charAt(0).toLocaleUpperCase('es-AR') + s.slice(1) : ''
}

/** «iPhone 17 Pro 256GB Azul» */
export function composeTitle(model: string, storage: string | null, color: string | null): string {
  return [model.trim(), storage?.trim(), color?.trim()].filter(Boolean).join(' ')
}

/** La categoría de un modelo escrito a mano (la de una lista ya viene resuelta). */
export function guessCategory(model: string): string {
  const m = fold(model)
  if (/\bipad\b/.test(m)) return 'ipad'
  if (/\b(macbook|imac|mac)\b/.test(m)) return 'mac'
  if (/\bwatch\b/.test(m)) return 'watch'
  if (/\bairpods?\b/.test(m)) return 'airpods'
  if (/\b(ps ?5|playstation|xbox|switch|nintendo)\b/.test(m)) return 'console'
  if (/\b(samsung|galaxy|xiaomi|redmi|poco|motorola|moto)\b/.test(m)) return 'android'
  if (/\biphone\b/.test(m) || /^\d{2}\b/.test(m)) return 'iphone'
  return 'other'
}

/**
 * Lo que se tipea en el campo de IMEI, ordenado: sólo dígitos, uno por renglón.
 * Cualquier separador vale como renglón nuevo; un bloque pegado sin separar se
 * corta de a 15, y al completar un IMEI salta de renglón solo (el teclado
 * numérico del iPhone no tiene «intro»).
 */
export function tidyImeiInput(next: string, prev: string, caretAtEnd: boolean): string {
  let t = next.replace(/[^\d\n]+/g, '\n').replace(/\n{2,}/g, '\n').replace(/^\n+/, '')
  // Sólo al escribir al final: corregir un dígito del medio no reacomoda los renglones.
  if (next.length > prev.length && caretAtEnd) {
    t = t.split('\n').map((line) => (line.length > 15 ? (line.match(/\d{1,15}/g) ?? []).join('\n') : line)).join('\n')
    if (t.length - (t.lastIndexOf('\n') + 1) === 15) t += '\n'
  }
  return t
}

export interface ImeiCheck {
  /** Los IMEI válidos, en orden. */
  imeis: string[]
  /** Lo que hay que corregir antes de guardar, en castellano. */
  problems: string[]
}

export function checkImeis(text: string, inStock: Set<string>): ImeiCheck {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  const imeis: string[] = []
  const problems: string[] = []
  lines.forEach((line, i) => {
    const where = lines.length > 1 ? `Renglón ${i + 1}: ` : ''
    const say = (msg: string) => problems.push(where ? `${where}${msg}` : capitalize(msg))
    const off = Math.abs(15 - line.length)
    if (off !== 0) say(`${line.length < 15 ? (off === 1 ? 'falta' : 'faltan') : off === 1 ? 'sobra' : 'sobran'} ${off} ${off === 1 ? 'dígito' : 'dígitos'} (un IMEI tiene 15).`)
    else if (imeis.includes(line)) say('está repetido.')
    else if (inStock.has(line)) say('ese IMEI ya está en tu stock.')
    else imeis.push(line)
  })
  return { imeis, problems }
}
