// =============================================================================
// De lo que lee la IA en una lista a productos con la forma del intérprete de
// reglas: misma clave de variante, mismos colores, mismos estados.
//
// Usa el parser, así que sólo lo carga fonos-ingest: es la única función que
// lo empaqueta. Cuando el parser cambia, se vuelve a desplegar una sola.
// =============================================================================
import { HttpError } from './http.ts'
import { callInternal } from './internal.ts'
import { LIST_CATEGORIES, LIST_CONDITIONS, type ListItem, MAX_LIST_CHARS } from './lists.ts'
import { type Category, normalizeColor, type ParsedItem, variantKey } from './price-list-parser.ts'

// Si el parser suma o saca una categoría, esto deja de compilar: las dos listas tienen que coincidir.
const CATEGORIES: readonly Category[] = LIST_CATEGORIES
const CONDITIONS = LIST_CONDITIONS

function clip(v: unknown, max: number): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}
function plain(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
}
function positive(v: unknown): number | null {
  const n = typeof v === 'number' ? v : Number.NaN
  return Number.isFinite(n) && n > 0 && n < 1e12 ? Math.round(n * 100) / 100 : null
}

/** «256 gb» → «256GB» · «1tb» → «1TB» · «16/256» → «16GB/256GB» (la forma que usa el parser de reglas). */
function tidyStorage(v: unknown): string | null {
  const tokens = clip(v, 30).toUpperCase().replace(/\s+/g, '').match(/\d+(?:GB|TB)?/g) ?? []
  if (tokens.length < 1 || tokens.length > 2) return null
  return tokens.map((t) => (/\d$/.test(t) ? `${t}GB` : t)).join('/')
}

/** El color con el nombre que usa el resto del sistema («black» → «Negro»); si no lo conoce, como vino. */
function tidyColor(v: unknown): string {
  const raw = clip(v, 30)
  if (!raw) return ''
  return normalizeColor(raw) ?? raw[0].toUpperCase() + raw.slice(1).toLowerCase()
}

/**
 * Lo que devolvió el modelo, revisado: el esquema garantiza la forma, no que
 * los valores tengan sentido. La clave y la etiqueta de variante se arman acá
 * con la función del parser de reglas (no se usan las del modelo): es lo que
 * hace que el mismo producto coincida entre proveedores, lo lea quien lo lea.
 */
function cleanItem(raw: Record<string, unknown>): ParsedItem | null {
  const usd = positive(raw.price_usd)
  const ars = positive(raw.price_ars)
  if (usd === null && ars === null) return null
  const category = CATEGORIES.find((c) => c === plain(String(raw.category ?? ''))) ?? 'other'
  const condition = CONDITIONS.find((c) => c === plain(String(raw.condition ?? ''))) ?? 'new'
  const model = clip(raw.model, 80) || null
  const storage = tidyStorage(raw.storage)
  const fallback = clip(raw.variant_label, 120)
  const label = model ? `${model}${storage ? ` ${storage}` : ''}` : fallback
  const key = variantKey(category, model, storage, fallback).slice(0, 80)
  // Sin modelo ni etiqueta la clave sería sólo la categoría: eso no identifica nada.
  if (!label || !key || (!model && !fallback)) return null
  const battery = typeof raw.battery === 'number' && raw.battery >= 1 && raw.battery <= 100 ? Math.round(raw.battery) : null
  const confidence = typeof raw.confidence === 'number' && Number.isFinite(raw.confidence) ? Math.min(1, Math.max(0, raw.confidence)) : 0.5
  const colors = [...new Set((Array.isArray(raw.colors) ? raw.colors : []).map(tidyColor).filter(Boolean))].slice(0, 20)
  return {
    raw_line: clip(raw.raw_line, 300),
    category,
    model,
    storage,
    colors,
    condition,
    battery,
    variant_key: key,
    variant_label: label,
    price_usd: usd,
    price_ars: ars,
    notes: clip(raw.notes, 200) || null,
    confidence,
  }
}

/** Los productos que devolvió fonos-ai (`parse_list`), ya listos para guardar. Lo que no sirve se descarta. */
export function cleanAiItems(raw: unknown): ParsedItem[] {
  const items: ParsedItem[] = []
  for (const one of Array.isArray(raw) ? raw : []) {
    const item = one && typeof one === 'object' ? cleanItem(one as Record<string, unknown>) : null
    if (item) items.push(item)
  }
  return items
}

/**
 * «Cómo pedirle a la IA» que lea una lista, para interpretPriceList: se lo pide
 * a fonos-ai. Devuelve null si no hay IA (la organización no cargó su clave) o
 * si falló: la IA es el plan B y ahí vale lo que hayan encontrado las reglas.
 */
export function askAiForList(orgId: string): (text: string) => Promise<ListItem[] | null> {
  return async (text) => {
    try {
      const payload = { action: 'parse_list', org_id: orgId, text: text.slice(0, MAX_LIST_CHARS) }
      const { items } = await callInternal<{ items?: unknown }>('fonos-ai', payload, 140_000)
      return Array.isArray(items) ? cleanAiItems(items) : null
    } catch (err) {
      const code = err instanceof HttpError ? err.code : 'error'
      // Sin clave cargada es lo normal en quien no usa IA: no se registra.
      if (code !== 'sin_clave') console.warn('lista: la IA no pudo leerla:', code, err instanceof Error ? err.message : '')
      return null
    }
  }
}
