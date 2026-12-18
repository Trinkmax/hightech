'use client'

// La vitrina: el stock visto como en la página de Apple, por modelo y con sus
// colores. Junta lo que está en el local con lo que se puede pedir (las listas
// de hoy), así con un modelo abierto se contesta «¿lo tenés en plata?» sin
// cambiar de pantalla. La usan Stock y Vender.

import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { Condition, Offer, StockItem } from '@/lib/db/types'
import { findModel } from '@/lib/domain/devices'
import { modelColors, photoOf, toneOf } from '@/lib/domain/photos'
import { publicPriceUsd, type PricingSettings } from '@/lib/domain/pricing'
import { fold } from '@/lib/utils'
import { categoryRank, modelRank, storageGb } from '@/components/stock/stock-lib'

export interface ShowUnit {
  key: string
  /** La unidad del local… */
  stock: StockItem | null
  /** …o lo que ofrece un proveedor. */
  offer: Offer | null
  color: string | null
  colorKey: string
  storage: string | null
  condition: Condition
  battery: number | null
  priceUsd: number
}

export interface ShowColor {
  key: string
  /** Como se llama en ese modelo («Naranja cósmico»). */
  name: string
  color: string | null
  tone: string
  /** Cuántos hay en el local (0: sólo a pedido)… */
  local: number
  /** …y cuántos de ésos se pueden vender ya (ni reservados ni en servicio). */
  free: number
}

export interface ShowModel {
  key: string
  title: string
  category: string
  units: ShowUnit[]
  /** Primero los que se pueden vender ya, en el orden en que los presenta Apple. */
  colors: ShowColor[]
  local: number
  /** El precio más bajo: de lo que hay en el local o, si no hay nada, a pedido. */
  fromUsd: number
  /** Todo lo que se ve es usado. */
  used: boolean
}

const cap = (s: string) => (s ? s.charAt(0).toLocaleUpperCase('es-AR') + s.slice(1) : s)

/** Dos nombres del mismo color («Azul» y «Azul oscuro» en un 17 Pro) son el mismo renglón. */
function colorKey(model: string, color: string | null): string {
  const p = color ? photoOf(model, color) : null
  return p?.known ? p.color : color ? fold(color) : '-'
}

export function showModels(stock: StockItem[], offers: Offer[], pricing: PricingSettings = {}): ShowModel[] {
  const map = new Map<string, { title: string; category: string; units: ShowUnit[]; have: Set<string> }>()
  const at = (title: string, category: string) => {
    const key = `${category}|${fold(title)}`
    let g = map.get(key)
    if (!g) {
      g = { title, category, units: [], have: new Set() }
      map.set(key, g)
    }
    return g
  }

  for (const s of stock) {
    if (s.kind !== 'device' || s.qty <= 0) continue
    const title = s.model?.trim() || s.title
    const g = at(title, s.category)
    const ck = colorKey(title, s.color)
    g.have.add(`${ck}|${fold(s.storage ?? '')}|${s.condition}`)
    g.units.push({
      key: `s:${s.id}`, stock: s, offer: null, color: s.color, colorKey: ck, storage: s.storage, condition: s.condition, battery: s.battery_health,
      priceUsd: s.price_usd,
    })
  }

  // De cada color y capacidad que no está en el local, la oferta más barata. Los usados son unidades sueltas: van todos.
  const best = new Map<string, { g: ReturnType<typeof at>; unit: ShowUnit; cost: number }>()
  for (const o of offers) {
    if (o.price_usd === null || !o.model) continue
    const g = at(o.model, o.category)
    for (const color of o.colors.length ? o.colors : [null]) {
      const ck = colorKey(o.model, color)
      const variant = `${ck}|${fold(o.storage ?? '')}|${o.condition}`
      if (o.condition === 'new' && g.have.has(variant)) continue
      const key = o.condition === 'new' ? `${o.category}|${fold(o.model)}|${variant}` : `${o.id}|${ck}`
      const found = best.get(key)
      if (found && found.cost <= o.price_usd) continue
      best.set(key, {
        g, cost: o.price_usd,
        unit: {
          key: `o:${o.id}:${ck}`, stock: null, offer: o, color, colorKey: ck, storage: o.storage, condition: o.condition, battery: o.battery,
          priceUsd: publicPriceUsd(o.price_usd, { condition: o.condition, category: o.category }, pricing),
        },
      })
    }
  }
  for (const { g, unit } of best.values()) g.units.push(unit)

  const out: ShowModel[] = []
  for (const [key, g] of map) {
    if (!g.units.length) continue
    const names = modelColors(g.title)
    const order = new Map(names.map((c, i) => [c.photo?.color ?? fold(c.name), i]))
    const colors = new Map<string, ShowColor>()
    for (const u of g.units) {
      const c = colors.get(u.colorKey) ?? {
        key: u.colorKey, color: u.color, local: 0, free: 0, tone: toneOf(g.title, u.color) ?? '#8e8e93',
        name: names.find((n) => (n.photo?.color ?? fold(n.name)) === u.colorKey)?.name ?? (u.color ? cap(u.color) : 'Sin color'),
      }
      if (u.stock) {
        c.local += u.stock.qty
        if (u.stock.status === 'available') c.free += u.stock.qty
      }
      colors.set(u.colorKey, c)
    }
    const local = g.units.filter((u) => u.stock)
    const shown = local.length ? local : g.units
    out.push({
      key, title: g.title, category: g.category,
      units: g.units.sort((a, b) => Number(!!b.stock) - Number(!!a.stock) || storageGb(a.storage) - storageGb(b.storage) || a.priceUsd - b.priceUsd),
      colors: [...colors.values()].sort((a, b) => Number(b.free > 0) - Number(a.free > 0) || Number(b.local > 0) - Number(a.local > 0) || (order.get(a.key) ?? 99) - (order.get(b.key) ?? 99)),
      local: local.reduce((a, u) => a + (u.stock?.qty ?? 0), 0),
      fromUsd: Math.min(...shown.map((u) => u.priceUsd).filter((v) => v > 0), Number.POSITIVE_INFINITY),
      used: shown.every((u) => u.condition !== 'new'),
    })
  }
  return out.sort((a, b) =>
    Number(b.local > 0) - Number(a.local > 0) || categoryRank(a.category) - categoryRank(b.category)
    || (findModel(b.title)?.year ?? 0) - (findModel(a.title)?.year ?? 0) || modelRank(b.title) - modelRank(a.title) || a.title.localeCompare(b.title, 'es'))
}

// ── Cómo se ve cada pantalla (vitrina o lista) ───────────────────────────────
export type View = 'vitrina' | 'lista'

interface ViewState {
  views: Record<string, View>
  set: (screen: string, view: View) => void
}

/** Lo que eligió cada uno en este equipo. */
const useViews = create<ViewState>()(
  persist(
    (set) => ({ views: {}, set: (screen, view) => set((s) => ({ views: { ...s.views, [screen]: view } })) }),
    {
      name: 'fonos-vistas',
      // Sin ventana (prerender) no hay dónde guardar: createJSONStorage lo toma como «sin almacenamiento».
      storage: createJSONStorage(() => {
        if (typeof window === 'undefined') throw new Error('sin localStorage')
        return window.localStorage
      }),
    },
  ),
)

export function useView(screen: string, fallback: View): [View, (v: View) => void] {
  const view = useViews((s) => s.views[screen]) ?? fallback
  const set = useViews((s) => s.set)
  return [view, (v) => set(screen, v)]
}
