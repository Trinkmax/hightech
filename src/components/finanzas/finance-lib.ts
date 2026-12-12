// Las reglas de Finanzas, sin pantalla: pasar todo a dólares, agrupar por día,
// qué es cada movimiento y el texto del comprobante. Puro (sin React).

import {
  ArrowDownLeft, ArrowsLeftRight, ArrowUpRight, ArrowUUpLeft, Bank, CreditCard, CurrencyBtc, DeviceMobile, DotsThree,
  Handshake, Money, Plus, SlidersHorizontal, Wallet, type Icon,
} from '@phosphor-icons/react'
import type { SaleFull } from '@/lib/data/business'
import type { Account, AccountBalance, Currency, Movement, SaleItem, SalePayment, SysColor } from '@/lib/db/types'
import { dayKey, daysAgo, hora, money, num } from '@/lib/utils'

// ── Plata ────────────────────────────────────────────────────────────────────
/** A dólares: los pesos al dólar que se le pase; USD y USDT valen uno a uno. null si faltan datos para convertir. */
export function toUsd(amount: number, currency: string, fx: number): number | null {
  if (currency !== 'ARS') return amount
  return fx > 0 ? Math.round((amount / fx) * 100) / 100 : null
}

/** «+USD 855» · «−$ 48.000»: el signo siempre adelante, en la moneda de la cuenta. */
export function signed(amount: number, currency: string): string {
  return `${amount > 0 ? '+' : amount < 0 ? '−' : ''}${money(Math.abs(amount), currency)}`
}

const CURRENCIES: Currency[] = ['USD', 'ARS', 'USDT']
export const CURRENCY_TITLE: Record<Currency, string> = { USD: 'En dólares', ARS: 'En pesos', USDT: 'En USDT' }

export interface Holdings {
  /** Todo junto, en dólares al cambio de hoy. */
  totalUsd: number
  byCurrency: { currency: Currency; amount: number; usd: number | null }[]
  /** Una parte por cuenta con saldo a favor, para la barra. */
  parts: { id: string; name: string; color: string; usd: number }[]
  /** Hay pesos pero no cotización: el total no los incluye. */
  missingFx: boolean
}

/** Lo que tiene el local: por moneda, por cuenta y todo junto en dólares. Sólo cuentas activas. */
export function holdings(accounts: AccountBalance[], fx: number): Holdings {
  const active = accounts.filter((a) => a.is_active)
  const byCurrency = CURRENCIES.filter((c) => active.some((a) => a.currency === c)).map((currency) => {
    const amount = active.filter((a) => a.currency === currency).reduce((s, a) => s + a.balance, 0)
    return { currency, amount, usd: toUsd(amount, currency, fx) }
  })
  const parts = active
    .map((a) => ({ id: a.id, name: a.name, color: a.color, usd: toUsd(a.balance, a.currency, fx) ?? 0 }))
    .filter((p) => p.usd > 0)
  return {
    totalUsd: byCurrency.reduce((s, c) => s + (c.usd ?? 0), 0),
    byCurrency,
    parts,
    missingFx: byCurrency.some((c) => c.usd === null && c.amount !== 0),
  }
}

// ── Cuentas ──────────────────────────────────────────────────────────────────
export const ACCOUNT_KIND: Record<Account['kind'], { label: string; icon: Icon }> = {
  cash: { label: 'Efectivo', icon: Money },
  bank: { label: 'Banco', icon: Bank },
  wallet: { label: 'Billetera', icon: Wallet },
  crypto: { label: 'Cripto', icon: CurrencyBtc },
}

export const ACCOUNT_COLORS: SysColor[] = [
  'green', 'mint', 'teal', 'cyan', 'blue', 'indigo', 'purple', 'pink', 'red', 'orange', 'yellow', 'brown', 'gray',
]

/** Cómo se llama cada dato según la cuenta: una billetera tiene CVU, una cripto tiene dirección. */
export function transferLabels(kind: Account['kind']): { alias: string; cbu: string } {
  return { alias: kind === 'crypto' ? 'Dirección' : 'Alias', cbu: kind === 'wallet' ? 'CVU' : 'CBU' }
}

/** Lo que se le manda al cliente para que transfiera: «Alias: hightech.mp · Titular: HighTech SAS». */
export function transferText(a: Pick<Account, 'kind' | 'alias' | 'cbu' | 'holder'>): string | null {
  if (!a.alias && !a.cbu) return null
  const l = transferLabels(a.kind)
  return [a.alias && `${l.alias}: ${a.alias}`, a.cbu && `${l.cbu}: ${a.cbu}`, a.holder && `Titular: ${a.holder}`]
    .filter(Boolean)
    .join(' · ')
}

// ── Movimientos ──────────────────────────────────────────────────────────────
export type MovementFilter = 'all' | 'sale' | 'expense' | 'income' | 'settlement' | 'transfer'

export const EXPENSE_CATEGORIES = ['Alquiler', 'Sueldos', 'Publicidad', 'Servicios', 'Impuestos', 'Envíos', 'Varios']
export const INCOME_CATEGORIES = ['Seña', 'Servicio técnico', 'Aporte', 'Comisión', 'Varios']

export interface KindMeta {
  label: string
  /** Color del sistema (sin el «--»). */
  color: string
  icon: Icon
}

/** Qué es un movimiento: nombre, color e ícono. Una venta anulada (el contraasiento) se distingue de una venta. */
export function movementMeta(m: Pick<Movement, 'kind' | 'amount'>): KindMeta {
  switch (m.kind) {
    case 'sale':
      return m.amount < 0
        ? { label: 'Venta anulada', color: 'red', icon: ArrowUUpLeft }
        : { label: 'Venta', color: 'green', icon: ArrowDownLeft }
    case 'expense': return { label: 'Gasto', color: 'red', icon: ArrowUpRight }
    case 'income': return { label: 'Ingreso', color: 'green', icon: Plus }
    case 'settlement': return { label: 'Rendición a proveedor', color: 'orange', icon: Handshake }
    case 'transfer': return { label: 'Pase entre cuentas', color: 'blue', icon: ArrowsLeftRight }
    default: return { label: 'Ajuste de saldo', color: 'gray', icon: SlidersHorizontal }
  }
}

export function movementTitle(m: Pick<Movement, 'kind' | 'amount' | 'description' | 'category'>): string {
  return m.description?.trim() || m.category?.trim() || movementMeta(m).label
}

// ── Días ─────────────────────────────────────────────────────────────────────
const DIA = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })
const DIA_CON_ANIO = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

/** «Hoy» · «Ayer» · «Lunes 8 de diciembre» (con el año si no es este). `now` es el reloj de la pantalla (useNow). */
export function longDay(d: Date, now: Date): string {
  const days = daysAgo(d, now)
  if (days <= 0) return 'Hoy'
  if (days === 1) return 'Ayer'
  const text = (d.getFullYear() === now.getFullYear() ? DIA : DIA_CON_ANIO).format(d).replace(',', '')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export interface DayGroup<T> {
  key: string
  label: string
  rows: T[]
}

/** Agrupa por día (hora local) respetando el orden en que vienen las filas. `today` es cualquier momento de hoy. */
export function groupByDay<T>(rows: T[], when: (row: T) => string, today: Date): DayGroup<T>[] {
  const groups = new Map<string, DayGroup<T>>()
  for (const row of rows) {
    const d = new Date(when(row))
    const key = dayKey(d)
    let g = groups.get(key)
    if (!g) {
      g = { key, label: longDay(d, today), rows: [] }
      groups.set(key, g)
    }
    g.rows.push(row)
  }
  return [...groups.values()]
}

/** Los primeros `max` renglones, sin romper los grupos (para dibujar de a tandas). */
export function takeRows<G extends DayGroup<unknown>>(groups: G[], max: number): G[] {
  const out: G[] = []
  let left = max
  for (const g of groups) {
    if (left <= 0) break
    out.push(g.rows.length <= left ? g : ({ ...g, rows: g.rows.slice(0, left) } as G))
    left -= g.rows.length
  }
  return out
}

/** El neto de un grupo de movimientos, por moneda (sin las que quedan en cero). */
export function netByCurrency(rows: Movement[], currencyOf: (accountId: string) => string | undefined): { currency: string; amount: number }[] {
  const sums = new Map<string, number>()
  for (const m of rows) {
    const c = currencyOf(m.account_id)
    if (c) sums.set(c, (sums.get(c) ?? 0) + m.amount)
  }
  return CURRENCIES.filter((c) => Math.abs(sums.get(c) ?? 0) >= 0.005).map((c) => ({ currency: c, amount: sums.get(c)! }))
}

// ── Ventas ───────────────────────────────────────────────────────────────────
export const METHOD: Record<SalePayment['method'], { label: string; icon: Icon }> = {
  cash: { label: 'Efectivo', icon: Money },
  transfer: { label: 'Transferencia', icon: Bank },
  card: { label: 'Tarjeta', icon: CreditCard },
  crypto: { label: 'Cripto', icon: CurrencyBtc },
  trade_in: { label: 'Equipo en parte de pago', icon: DeviceMobile },
  other: { label: 'Otro medio', icon: DotsThree },
}

/** «iPhone 16 128GB Negro + 1 más» */
export function itemsSummary(items: SaleItem[]): string {
  if (items.length === 0) return 'Sin productos'
  const first = `${items[0].qty > 1 ? `${items[0].qty} × ` : ''}${items[0].title}`
  return items.length === 1 ? first : `${first} + ${items.length - 1} más`
}

/** Todo lo que se puede buscar de una venta: número, cliente, productos, IMEI y vendedor. */
export function saleSearchText(s: SaleFull): string {
  return [`#${s.number}`, s.customer_name, s.seller_name, ...s.items.flatMap((i) => [i.title, i.imei])].filter(Boolean).join(' ')
}

/**
 * El comprobante para mandar por WhatsApp. Mismo formato que el que arma
 * Vender al cobrar: el cliente recibe lo mismo lo mande quien lo mande.
 */
export function receiptText(
  sale: SaleFull,
  org: { name: string; warranty?: string },
  accountName: (id: string | null) => string | undefined,
): string {
  const at = new Date(sale.occurred_at)
  // Reloj de 24 h, como se usa acá (toLocaleString con timeStyle da «2:34 p. m.»).
  const when = `${at.toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric', year: 'numeric' })} · ${hora(at)}`
  const lines = [`*${org.name}* · Comprobante #${sale.number}`, when, '']
  for (const i of sale.items) {
    lines.push(`• ${i.qty > 1 ? `${i.qty} × ` : ''}${i.title}${i.imei ? ` (IMEI …${i.imei.slice(-5)})` : ''} — USD ${num(i.total_usd)}`)
  }
  if (sale.discount_usd > 0) {
    lines.push(`Descuento${sale.discount_reason ? ` (${sale.discount_reason})` : ''}: −USD ${num(sale.discount_usd)}`)
  }
  lines.push('', `*Total: USD ${num(sale.total_usd)}*${sale.fx_rate > 0 ? ` ($ ${num(sale.total_ars)} al dólar $ ${num(sale.fx_rate)})` : ''}`)
  const paid = sale.payments.map((p) => {
    if (p.method === 'trade_in') return `Equipo en parte de pago USD ${num(p.amount_usd)}`
    // El efectivo se nombra por lo que es; una transferencia, por la cuenta a la que entró.
    const where = p.method === 'transfer' ? accountName(p.account_id) ?? METHOD.transfer.label : METHOD[p.method].label
    return `${where} ${money(p.amount, p.currency)}${p.installments > 1 ? ` en ${p.installments} cuotas` : ''}`
  })
  if (paid.length) lines.push(`Pagado: ${paid.join(' · ')}`)
  if (org.warranty) lines.push('', org.warranty)
  lines.push('', '¡Gracias por tu compra! 🙌')
  return lines.join('\n')
}
