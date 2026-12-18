'use client'

// El ticket del punto de venta. Vive fuera de la pantalla (zustand) para que la
// venta a medio armar no se pierda al ir a mirar un chat o el stock.

import { create } from 'zustand'
import type { AccountBalance, Condition } from '@/lib/db/types'

export interface Line {
  key: string
  /** Una unidad del stock… */
  stockId: string | null
  /** …o algo «a pedido» de la lista de un proveedor. */
  offerId: string | null
  supplierId: string | null
  costUsd: number
  kind: 'device' | 'accessory' | 'pedido'
  title: string
  model: string | null
  storage: string | null
  color: string | null
  imei: string | null
  category: string
  condition: Condition
  qty: number
  maxQty: number
  /** Lo que se cobra por unidad (se puede retocar en el ticket). */
  unitPrice: number
  /** El precio de lista, para mostrar la rebaja. */
  listPrice: number
}

export interface Pay {
  key: string
  accountId: string
  method: 'cash' | 'transfer' | 'card' | 'crypto'
  /** En la moneda de la cuenta, con el recargo incluido. */
  amount: number
  surchargePct: number
  installments: number
  planId: string | null
}

export interface TradeIn {
  key: string
  title: string
  model: string
  storage: string
  color: string
  battery: number | null
  imei: string
  /** Lo que se le reconoce al cliente. */
  valueUsd: number
  /** A cuánto se piensa revender. */
  resaleUsd: number
}

export interface Discount {
  mode: 'usd' | 'pct'
  value: number
  reason: string
  promoId: string | null
}

interface PosState {
  lines: Line[]
  pays: Pay[]
  tradeIns: TradeIn[]
  customer: { contactId: string | null; name: string; phone: string }
  conversationId: string | null
  discount: Discount
  /** Dólar de esta venta, si se cambió a mano. */
  fxOverride: number | null
  notes: string
  addLine: (l: Line) => void
  removeLine: (key: string) => void
  setQty: (key: string, qty: number) => void
  setPrice: (key: string, price: number) => void
  addPay: (p: Pay) => void
  setPayAmount: (key: string, amount: number) => void
  removePay: (key: string) => void
  addTradeIn: (t: TradeIn) => void
  removeTradeIn: (key: string) => void
  setCustomer: (c: Partial<PosState['customer']>) => void
  setConversation: (id: string | null) => void
  setDiscount: (d: Partial<Discount>) => void
  setFx: (n: number | null) => void
  setNotes: (t: string) => void
  reset: () => void
}

const EMPTY = {
  lines: [] as Line[],
  pays: [] as Pay[],
  tradeIns: [] as TradeIn[],
  customer: { contactId: null as string | null, name: '', phone: '' },
  conversationId: null as string | null,
  discount: { mode: 'usd' as const, value: 0, reason: '', promoId: null as string | null },
  fxOverride: null as number | null,
  notes: '',
}

export const usePos = create<PosState>((set) => ({
  ...EMPTY,
  addLine: (l) =>
    set((s) => {
      const found = s.lines.find((x) => x.key === l.key)
      if (!found) return { lines: [...s.lines, l] }
      // Un equipo ya está en el ticket: tocarlo de nuevo no lo duplica. Un accesorio suma uno.
      if (found.kind === 'device') return s
      return { lines: s.lines.map((x) => (x.key === l.key ? { ...x, qty: Math.min(x.maxQty, x.qty + 1) } : x)) }
    }),
  removeLine: (key) => set((s) => ({ lines: s.lines.filter((x) => x.key !== key) })),
  setQty: (key, qty) => set((s) => ({ lines: s.lines.map((x) => (x.key === key ? { ...x, qty: Math.max(1, Math.min(x.maxQty, qty)) } : x)) })),
  setPrice: (key, price) => set((s) => ({ lines: s.lines.map((x) => (x.key === key ? { ...x, unitPrice: Math.max(0, price) } : x)) })),
  addPay: (p) => set((s) => ({ pays: [...s.pays, p] })),
  setPayAmount: (key, amount) => set((s) => ({ pays: s.pays.map((x) => (x.key === key ? { ...x, amount: Math.max(0, amount) } : x)) })),
  removePay: (key) => set((s) => ({ pays: s.pays.filter((x) => x.key !== key) })),
  addTradeIn: (t) => set((s) => ({ tradeIns: [...s.tradeIns, t] })),
  removeTradeIn: (key) => set((s) => ({ tradeIns: s.tradeIns.filter((x) => x.key !== key) })),
  setCustomer: (c) => set((s) => ({ customer: { ...s.customer, ...c } })),
  setConversation: (id) => set({ conversationId: id }),
  setDiscount: (d) => set((s) => ({ discount: { ...s.discount, ...d } })),
  setFx: (n) => set({ fxOverride: n }),
  setNotes: (t) => set({ notes: t }),
  reset: () => set({ ...EMPTY, customer: { ...EMPTY.customer }, discount: { ...EMPTY.discount } }),
}))

export interface Totals {
  units: number
  subtotal: number
  /** Rebajas hechas renglón por renglón (precio retocado). */
  lineDiscount: number
  discount: number
  total: number
  cost: number
  profit: number
  paid: number
  tradeIn: number
  /** > 0 falta cobrar; < 0 sobra (vuelto). */
  remaining: number
  fx: number
  totalArs: number
}

/** Lo que cancela de la venta, en dólares, un cobro en la moneda de su cuenta. */
export function payUsd(p: Pay, currency: string, fx: number): number {
  const neto = p.amount / (1 + p.surchargePct / 100)
  if (currency === 'ARS') return fx > 0 ? neto / fx : 0
  return neto
}

export function computeTotals(
  s: Pick<PosState, 'lines' | 'pays' | 'tradeIns' | 'discount' | 'fxOverride'>,
  fxToday: number,
  accounts: AccountBalance[],
): Totals {
  const fx = s.fxOverride && s.fxOverride > 0 ? s.fxOverride : fxToday
  const subtotal = s.lines.reduce((a, l) => a + l.qty * l.unitPrice, 0)
  const list = s.lines.reduce((a, l) => a + l.qty * l.listPrice, 0)
  const raw = s.discount.mode === 'pct' ? (subtotal * s.discount.value) / 100 : s.discount.value
  const discount = Math.min(subtotal, Math.max(0, Math.round(raw * 100) / 100))
  const total = Math.max(0, subtotal - discount)
  const cost = s.lines.reduce((a, l) => a + l.qty * l.costUsd, 0)
  const paid = s.pays.reduce((a, p) => a + payUsd(p, accounts.find((x) => x.id === p.accountId)?.currency ?? 'USD', fx), 0)
  const tradeIn = s.tradeIns.reduce((a, t) => a + t.valueUsd, 0)
  return {
    units: s.lines.reduce((a, l) => a + l.qty, 0),
    subtotal,
    lineDiscount: Math.max(0, list - subtotal),
    discount,
    total,
    cost,
    profit: total - cost,
    paid,
    tradeIn,
    remaining: Math.round((total - paid - tradeIn) * 100) / 100,
    fx,
    totalArs: Math.round(total * fx),
  }
}
