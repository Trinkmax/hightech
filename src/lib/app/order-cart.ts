'use client'

// El pedido que se está armando para los proveedores (el «carrito»).
//
// Vive en localStorage, separado por organización: se arma a la mañana mientras
// se miran los precios, se puede cerrar la app y mandarlo más tarde. Como los
// precios cambian todos los días, `reconcile` lo pone al día con las listas
// vigentes: si un precio cambió se actualiza (y se recuerda el anterior para
// avisar) y si el producto ya no figura, queda marcado.

import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { Condition } from '@/lib/db/types'
import { fold, usd } from '@/lib/utils'

export interface CartLine {
  /** Identificador local del renglón (una misma oferta puede ir en dos colores). */
  id: string
  offerId: string
  supplierId: string
  /** «iPhone 17 Pro 256GB» (los usados llevan «usado 89%»). */
  title: string
  variantKey: string
  color: string | null
  qty: number
  unitPriceUsd: number
  /** Nota interna («para Juan»): no viaja en el mensaje al proveedor. */
  note: string
  /** Los colores en los que el proveedor lo ofrece. */
  colors: string[]
  condition: Condition
  battery: number | null
  /** El precio con el que se agregó, si después cambió. */
  priceWas?: number
  /** Ya no figura en las listas vigentes de ese proveedor. */
  gone?: boolean
}

/** Lo que hace falta de una oferta para sumarla al pedido. */
export interface CartOffer {
  id: string
  supplier_id: string
  variant_key: string
  variant_label: string
  condition: Condition
  battery: number | null
  colors: string[]
  price_usd: number | null
  /** Lo que aclara la lista sobre esa oferta: «eSIM», «GPS», «sin Face ID». */
  notes?: string | null
}

const EMPTY: CartLine[] = []
const MAX_QTY = 99
const SUFFIX: Record<Condition, string> = { new: '', used: ' usado', cpo: ' CPO', openbox: ' caja abierta' }

const uid = () => `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
const sameColor = (a: string, b: string) => fold(a) === fold(b)
const looseKey = (supplier: string, variant: string, condition: string, battery: number | null) =>
  `${supplier}|${variant}|${condition}|${battery ?? ''}`

/**
 * El nombre del renglón tal como lo va a leer el proveedor. Si su lista
 * aclaraba algo corto («eSIM», «sin Face ID»), va también: es parte de qué se pide.
 */
export function offerTitle(o: Pick<CartOffer, 'variant_label' | 'condition' | 'battery' | 'notes'>): string {
  const note = (o.notes ?? '').trim()
  return `${o.variant_label}${SUFFIX[o.condition] ?? ''}${o.battery ? ` ${o.battery}%` : ''}${note && note.length <= 28 ? ` (${note})` : ''}`
}

type Totals = Pick<CartLine, 'qty' | 'unitPriceUsd'>

export function orderTotal(lines: Totals[]): number {
  return Math.round(lines.reduce((sum, l) => sum + l.qty * l.unitPriceUsd, 0) * 100) / 100
}

export function orderUnits(lines: Pick<CartLine, 'qty'>[]): number {
  return lines.reduce((sum, l) => sum + l.qty, 0)
}

/** El mensaje para mandarle al proveedor (después se puede editar a mano). */
export function orderMessage(lines: Pick<CartLine, 'title' | 'color' | 'qty' | 'unitPriceUsd'>[]): string {
  const rows = lines.map((l) => {
    const color = l.color ? ` ${l.color.charAt(0).toLocaleUpperCase('es-AR')}${l.color.slice(1)}` : ''
    return `• ${l.qty} × ${l.title}${color} — ${usd(l.unitPriceUsd)}${l.qty > 1 ? ' c/u' : ''}`
  })
  return [
    'Hola! Te paso el pedido de hoy 👇',
    ...rows,
    `Total: ${usd(orderTotal(lines))}`,
    '¿Me confirmás disponibilidad? ¡Gracias!',
  ].join('\n')
}

interface CartState {
  byOrg: Record<string, CartLine[]>
  /** Suma una unidad de esa oferta (otro toque al mismo precio suma otra). */
  add: (org: string, offer: CartOffer, priceUsd: number) => void
  setQty: (org: string, id: string, qty: number) => void
  setColor: (org: string, id: string, color: string | null) => void
  setNote: (org: string, id: string, note: string) => void
  /** Abre otro renglón de la misma oferta para pedirla en otro color. */
  split: (org: string, id: string) => void
  remove: (org: string, id: string) => void
  removeSupplier: (org: string, supplierId: string) => void
  clear: (org: string) => void
  /** Pone el pedido al día con las ofertas vigentes. Devuelve cuántos precios cambiaron. */
  reconcile: (org: string, offers: CartOffer[]) => number
}

export const useCart = create<CartState>()(
  persist(
    (set, get) => {
      const update = (org: string, fn: (lines: CartLine[]) => CartLine[]) =>
        set((s) => {
          const prev = s.byOrg[org] ?? EMPTY
          const next = fn(prev)
          return next === prev ? s : { byOrg: { ...s.byOrg, [org]: next } }
        })
      const patch = (org: string, id: string, change: (l: CartLine) => CartLine) =>
        update(org, (lines) => {
          const i = lines.findIndex((l) => l.id === id)
          if (i < 0) return lines
          const next = lines.slice()
          next[i] = change(lines[i])
          return next
        })

      return {
        byOrg: {},

        add: (org, offer, priceUsd) =>
          update(org, (lines) => {
            let last = -1
            for (let i = lines.length - 1; i >= 0; i--) {
              if (lines[i].offerId === offer.id) {
                last = i
                break
              }
            }
            if (last >= 0) {
              const l = lines[last]
              if (l.qty >= MAX_QTY) return lines
              const next = lines.slice()
              next[last] = { ...l, qty: l.qty + 1 }
              return next
            }
            const colors = offer.colors ?? []
            return [
              ...lines,
              {
                id: uid(),
                offerId: offer.id,
                supplierId: offer.supplier_id,
                title: offerTitle(offer),
                variantKey: offer.variant_key,
                // Si viene en un solo color no hay nada que elegir.
                color: colors.length === 1 ? colors[0] : null,
                qty: 1,
                unitPriceUsd: priceUsd,
                note: '',
                colors,
                condition: offer.condition,
                battery: offer.battery,
              },
            ]
          }),

        setQty: (org, id, qty) => patch(org, id, (l) => ({ ...l, qty: Math.min(MAX_QTY, Math.max(1, Math.round(qty))) })),
        setColor: (org, id, color) => patch(org, id, (l) => ({ ...l, color })),
        setNote: (org, id, note) => patch(org, id, (l) => ({ ...l, note })),

        split: (org, id) =>
          update(org, (lines) => {
            const i = lines.findIndex((l) => l.id === id)
            if (i < 0) return lines
            const l = lines[i]
            const taken = lines.filter((x) => x.offerId === l.offerId && x.color).map((x) => fold(x.color as string))
            const color = l.colors.find((c) => !taken.includes(fold(c))) ?? null
            const next = lines.slice()
            next.splice(i + 1, 0, { ...l, id: uid(), qty: 1, color, note: '' })
            return next
          }),

        remove: (org, id) => update(org, (lines) => (lines.some((l) => l.id === id) ? lines.filter((l) => l.id !== id) : lines)),
        removeSupplier: (org, supplierId) =>
          update(org, (lines) => (lines.some((l) => l.supplierId === supplierId) ? lines.filter((l) => l.supplierId !== supplierId) : lines)),
        clear: (org) => update(org, (lines) => (lines.length ? [] : lines)),

        reconcile: (org, offers) => {
          const lines = get().byOrg[org]
          if (!lines || lines.length === 0) return 0
          const byId = new Map<string, CartOffer>()
          const similar = new Map<string, CartOffer[]>()
          for (const o of offers) {
            byId.set(o.id, o)
            if (o.price_usd === null) continue
            const k = looseKey(o.supplier_id, o.variant_key, o.condition, o.battery)
            const list = similar.get(k)
            if (list) list.push(o)
            else similar.set(k, [o])
          }

          let repriced = 0
          let changed = false
          const next = lines.map((l) => {
            let o = byId.get(l.offerId)
            if (!o) {
              // Llegó una lista nueva: la misma oferta tiene otro id. Se busca la
              // del mismo proveedor y variante (la del color elegido, o la más barata).
              const options = (similar.get(looseKey(l.supplierId, l.variantKey, l.condition, l.battery)) ?? [])
                .slice()
                .sort((a, b) => (a.price_usd as number) - (b.price_usd as number))
              const color = l.color
              o = (color ? options.find((c) => (c.colors ?? []).some((x) => sameColor(x, color))) : undefined) ?? options[0]
            }
            if (!o) {
              if (l.gone) return l
              changed = true
              return { ...l, gone: true }
            }
            // Una oferta en pesos no tiene precio en dólares para comparar: se deja como está.
            if (o.price_usd === null) {
              if (!l.gone) return l
              changed = true
              return { ...l, gone: false }
            }
            const price = o.price_usd
            const samePrice = Math.abs(price - l.unitPriceUsd) < 0.005
            if (o.id === l.offerId && samePrice && !l.gone) return l

            changed = true
            if (!samePrice) repriced += 1
            const colors = (o.colors ?? []).length ? o.colors : l.colors
            const was = samePrice ? l.priceWas : l.priceWas ?? l.unitPriceUsd
            // El color elegido se conserva si la lista nueva lo sigue trayendo (con su forma de escribirlo).
            const chosen = l.color
            const kept = chosen === null ? undefined : colors.find((c) => sameColor(c, chosen))
            return {
              ...l,
              offerId: o.id,
              gone: false,
              colors,
              unitPriceUsd: price,
              priceWas: was !== undefined && Math.abs(was - price) < 0.005 ? undefined : was,
              color: kept ?? (colors.length === 1 ? colors[0] : chosen !== null && colors.length > 1 ? null : chosen),
            }
          })
          if (changed) set((s) => ({ byOrg: { ...s.byOrg, [org]: next } }))
          return repriced
        },
      }
    },
    {
      name: 'fonos-order-cart',
      version: 1,
      // Sin ventana (prerender) no hay dónde guardar: createJSONStorage lo toma como «sin almacenamiento».
      storage: createJSONStorage(() => {
        if (typeof window === 'undefined') throw new Error('sin localStorage')
        return window.localStorage
      }),
      partialize: (s) => ({ byOrg: s.byOrg }),
    },
  ),
)

/** Los renglones del pedido de una organización (la misma referencia mientras no cambien). */
export function useCartLines(org: string): CartLine[] {
  return useCart((s) => s.byOrg[org] ?? EMPTY)
}

/** Cuántas unidades de una oferta hay en el pedido: lo usa cada precio para su globito. */
export function useCartQty(org: string, offerId: string): number {
  return useCart((s) => {
    const lines = s.byOrg[org]
    if (!lines) return 0
    let n = 0
    for (const l of lines) if (l.offerId === offerId) n += l.qty
    return n
  })
}
