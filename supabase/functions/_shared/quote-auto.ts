// ⚠️ COPIA GENERADA de src/lib/domain/quote-auto.ts — no editar acá. Correr: npm run sync:shared
// =============================================================================
// Presupuestos automáticos: de lo que pidió el cliente a las opciones que se
// le mandan.
//
// PURO (lo usan la app y Tex en el servidor). Lee los últimos mensajes del
// cliente, encuentra en el catálogo de hoy el o los modelos que nombró y arma
// las opciones que un buen vendedor pasaría:
//   · un modelo  → nuevo, usado y una capacidad más (lo que pidió, primero);
//   · dos modelos → uno al lado del otro (y sus usados, si entran).
// Si dijo «usado» o «nuevo», eso va adelante. Nunca inventa: si el modelo no
// está en el catálogo, no hay presupuesto (se pregunta, como siempre).
// =============================================================================

import { findInCatalog, type CatalogEntry } from './sale-catalog.ts'
import { MAX_OPTIONS, type QuoteItem, type QuoteMode } from './presupuesto.ts'

export interface AutoQuote {
  mode: QuoteMode
  items: QuoteItem[]
  /** Lo que se entendió, para mostrarlo: «iPhone 15 Pro» / «iPhone 15 Pro y iPhone 16 Pro». */
  about: string
}

const CONDITION_WORD: Record<string, string> = { new: 'Sellado', used: 'Usado', cpo: 'Reacondicionado', openbox: 'Caja abierta' }

/** El renglón chico de un producto: «Naranja cósmico · Sellado», «Desierto · Usado · Batería 91 %». */
export function quoteDetail(i: Pick<QuoteItem, 'color' | 'condition' | 'battery'>): string | null {
  return [i.color, CONDITION_WORD[i.condition ?? 'new'] ?? null, i.battery ? `Batería ${i.battery} %` : null].filter(Boolean).join(' · ') || null
}

/** Un producto del catálogo como renglón de presupuesto. */
export function quoteItemFrom(e: CatalogEntry, key: string): QuoteItem {
  const color = e.stockColors[0] ?? e.offerColors[0] ?? null
  const battery = e.condition !== 'new' && e.battery ? e.battery : null
  return {
    key,
    title: e.label,
    category: e.category,
    model: e.model,
    color,
    condition: e.condition,
    battery,
    qty: 1,
    unitUsd: e.priceUsd,
    variantKey: e.variant_key,
    detail: quoteDetail({ color, condition: e.condition, battery }),
  }
}

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const modelOf = (e: CatalogEntry) => (e.model ?? e.label).trim()
const sizeOf = (e: CatalogEntry) => {
  const m = (e.storage ?? '').match(/(\d+)\s*(tb|gb)?/i)
  return m ? Number(m[1]) * (/tb/i.test(m[2] ?? '') ? 1024 : 1) : 0
}

/** Las capacidades que nombró («256», «1 tb»). */
function saidSizes(text: string): number[] {
  const out: number[] = []
  for (const m of fold(text).matchAll(/\b(64|128|256|512)\s*(?:gb|g|gigas?)?\b|\b(1|2)\s*(?:tb|teras?)\b/g)) out.push(m[1] ? Number(m[1]) : Number(m[2]) * 1024)
  return out
}

const USED = /\b(usad[oa]s?|semi ?nuev[oa]s?|seminuev[oa]s?|segunda mano|reacondicionad[oa]s?)\b/
const NEW = /\b(nuev[oa]s?|sellad[oa]s?|caja cerrada|cero km|0 ?km)\b/

/**
 * Las opciones para lo que pidió. `texts`: los mensajes del cliente, del más
 * viejo al más nuevo (alcanza con los últimos 4–6). `keyOf` da la clave de cada
 * renglón (en la app, un uuid; en las pruebas, algo fijo).
 */
export function autoQuote(
  catalog: CatalogEntry[],
  texts: string[],
  opts: { max?: number; keyOf?: (e: CatalogEntry, i: number) => string } = {},
): AutoQuote | null {
  const max = Math.min(MAX_OPTIONS, Math.max(1, opts.max ?? 4))
  const recent = texts.filter((t) => t && t.trim()).slice(-6)
  if (!recent.length || !catalog.length) return null

  // El mensaje más nuevo que nombra algo del catálogo manda.
  let found: CatalogEntry[] = []
  let said = ''
  for (let i = recent.length - 1; i >= 0 && !found.length; i--) {
    found = findInCatalog(catalog, recent[i])
    said = recent[i]
  }
  if (!found.length) return null

  const all = fold(recent.join(' \n '))
  const wantsUsed = USED.test(all) && !/\bno\b[^.?!]{0,12}usad/.test(all)
  const wantsNew = NEW.test(all)
  const sizes = saidSizes(said)

  // Los modelos que nombró, en orden (como mucho dos: más es otra charla).
  const models: string[] = []
  for (const e of found) {
    const m = modelOf(e)
    if (!models.some((x) => fold(x) === fold(m))) models.push(m)
    if (models.length === 2) break
  }

  const pool = (model: string) => catalog.filter((e) => fold(modelOf(e)) === fold(model))
  const byCondition = (list: CatalogEntry[], used: boolean) =>
    list
      .filter((e) => (used ? e.condition !== 'new' : e.condition === 'new'))
      .sort((a, b) => sizeOf(a) - sizeOf(b) || a.priceUsd - b.priceUsd)
  /** La capacidad que pidió; si no la hay (o no dijo), la más chica. */
  const base = (list: CatalogEntry[]) => list.find((e) => sizes.includes(sizeOf(e))) ?? list[0] ?? null
  const nextUp = (list: CatalogEntry[], from: CatalogEntry | null) => (from ? list.find((e) => sizeOf(e) > sizeOf(from)) ?? null : null)

  const picks: (CatalogEntry | null)[] = []
  if (models.length === 1) {
    const list = pool(models[0])
    const news = byCondition(list, false)
    const useds = byCondition(list, true)
    const a = base(news)
    // El usado de la misma capacidad si hay; si no, el que haya.
    const b = (a && useds.find((e) => sizeOf(e) === sizeOf(a))) ?? base(useds)
    if (wantsUsed && !wantsNew) picks.push(b, nextUp(useds, b), a)
    else if (wantsNew && !wantsUsed) picks.push(a, nextUp(news, a), b)
    else picks.push(a, b, nextUp(news, a))
  } else {
    const lists = models.map((m) => pool(m))
    const news = lists.map((l) => base(byCondition(l, false)))
    const useds = lists.map((l) => base(byCondition(l, true)))
    if (wantsUsed && !wantsNew) picks.push(...useds, ...news)
    else picks.push(...news, ...(wantsNew ? [] : useds))
  }

  const seen = new Set<string>()
  const chosen = picks.filter((e): e is CatalogEntry => {
    if (!e || seen.has(e.key)) return false
    seen.add(e.key)
    return true
  }).slice(0, max)
  // Lo que nombró no está con precio hoy (p. ej. sólo accesorios sueltos): lo que encontró, tal cual.
  if (!chosen.length) chosen.push(found[0])

  const keyOf = opts.keyOf ?? ((e: CatalogEntry, i: number) => `${e.key}#${i}`)
  return {
    mode: chosen.length > 1 ? 'options' : 'total',
    items: chosen.map((e, i) => quoteItemFrom(e, keyOf(e, i))),
    about: models.join(' y '),
  }
}

/** Si el mensaje pide precio o presupuesto (para ofrecer armarlo, o que Tex lo mande). */
export function asksForPrice(text: string): boolean {
  return /\b(precio|precios|cu[aá]nto (sale|est[aá]|cuesta|vale|queda)|valor|presupuesto|cotiz|qu[eé] (sale|precio)|a cu[aá]nto|opciones|tenes|tenés|tienen|hay)\b/i.test(text)
}

const itemSize = (i: Pick<QuoteItem, 'title'>) => {
  const m = i.title.match(/(\d+)\s*(TB|GB)\b/i)
  return m ? Number(m[1]) * (/tb/i.test(m[2]) ? 1024 : 1) : 0
}

export interface Alternative {
  entry: CatalogEntry
  /** «Usado», «256 GB», «Usado 256 GB» */
  label: string
}

/**
 * Lo que se puede sumar como otra opción, a partir de la primera: el otro
 * estado (nuevo ↔ usado), una capacidad más y una menos. Sin repetir lo que ya
 * está.
 */
export function alternativesFor(catalog: CatalogEntry[], items: QuoteItem[], max = 3): Alternative[] {
  const base = items[0]
  if (!base?.model) return []
  const have = new Set(items.map((i) => `${i.variantKey ?? i.title}|${i.condition ?? 'new'}`))
  const pool = catalog.filter((e) => fold(modelOf(e)) === fold(base.model!) && !have.has(`${e.variant_key}|${e.condition}`))
  const size = itemSize(base)
  const isNew = (base.condition ?? 'new') === 'new'
  const same = (e: CatalogEntry) => (e.condition === 'new') === isNew
  const bigger = pool.filter((e) => same(e) && sizeOf(e) > size).sort((a, b) => sizeOf(a) - sizeOf(b))
  const smaller = pool.filter((e) => same(e) && sizeOf(e) < size && sizeOf(e) > 0).sort((a, b) => sizeOf(b) - sizeOf(a))
  const other = pool.filter((e) => !same(e)).sort((a, b) => Math.abs(sizeOf(a) - size) - Math.abs(sizeOf(b) - size) || a.priceUsd - b.priceUsd)
  const picks = [other[0], bigger[0], smaller[0], ...other.slice(1), ...bigger.slice(1)].filter((e): e is CatalogEntry => !!e)
  const seen = new Set<string>()
  const out: Alternative[] = []
  for (const e of picks) {
    if (seen.has(e.key)) continue
    seen.add(e.key)
    const cond = (e.condition === 'new') === isNew ? '' : e.condition === 'new' ? 'Nuevo' : e.condition === 'used' ? 'Usado' : 'Reacondicionado'
    const storage = sizeOf(e) !== size && e.storage ? e.storage.replace(/(\d)\s*(GB|TB)/i, '$1 $2') : ''
    out.push({ entry: e, label: [cond, storage].filter(Boolean).join(' ') || e.label })
    if (out.length === max) break
  }
  return out
}
