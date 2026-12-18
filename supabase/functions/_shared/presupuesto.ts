// ⚠️ COPIA GENERADA de src/lib/domain/presupuesto.ts — no editar acá. Correr: npm run sync:shared
// =============================================================================
// Presupuestos: qué lleva, cuánto da y cómo se ve.
//
// PURO. Un presupuesto son productos (del catálogo o escritos a mano), un
// equipo en parte de pago (de la tasación), un descuento y las cuotas del día.
// Puede ser de dos maneras:
//  · «todo junto» (total): una compra; los productos se suman;
//  · «opciones» (options): alternativas para elegir (nuevo, usado, otra
//    capacidad…); cada una tiene su precio, con el canje ya descontado.
// Los pesos salen del dólar de hoy con las mismas fórmulas que Vender
// (pricing.ts): el cliente ve lo mismo que después se cobra.
// El dibujo de la imagen vive en quote-draw.ts (lo usan la app y Tex).
// =============================================================================

import { installmentQuote, usdToArs, type PaymentPlan } from './pricing.ts'

export type QuoteTemplate = 'caja' | 'keynote' | 'ticket' | 'vidriera' | 'wallet'
export type QuoteFormat = 'post' | 'story' | 'square'
/** total: una compra (se suma todo) · options: alternativas para elegir. */
export type QuoteMode = 'total' | 'options'
/** Más opciones no entran en una imagen que se lea en el celular. */
export const MAX_OPTIONS = 6

export interface QuoteItem {
  key: string
  title: string
  /** «256GB · Naranja cósmico · Sellado» */
  detail?: string | null
  category: string
  model?: string | null
  color?: string | null
  condition?: string | null
  qty: number
  unitUsd: number
  variantKey?: string | null
  /** Salud de batería de un usado (%). */
  battery?: number | null
  /** La opción que el local recomienda (modo opciones). */
  pick?: boolean
}

export interface QuoteTradeIn {
  title: string
  detail?: string | null
  valueUsd: number
  model?: string | null
  category?: string | null
  color?: string | null
}

export interface QuoteDraft {
  items: QuoteItem[]
  tradeIn: QuoteTradeIn | null
  discountUsd: number
  customerName: string
  note: string
  /** Sin decir: todo junto. */
  mode?: QuoteMode
}

/** Si son opciones para elegir (con una sola, es un presupuesto común). */
export const isOptions = (d: Pick<QuoteDraft, 'mode' | 'items'>): boolean => d.mode === 'options' && d.items.length > 1

const CONDITION: Record<string, string> = { new: 'Nuevo', used: 'Usado', cpo: 'Reacondicionado', openbox: 'Caja abierta' }

/** El estado en pocas palabras: «Nuevo · sellado», «Usado · batería 89 %». */
export function conditionLine(i: Pick<QuoteItem, 'condition' | 'battery'>): string {
  const c = i.condition ?? 'new'
  if (c === 'new') return 'Nuevo · sellado'
  if (c === 'used') return i.battery ? `Usado · batería ${Math.round(i.battery)} %` : 'Usado'
  return CONDITION[c] ?? 'Nuevo'
}

/** Cómo se ve (Ajustes → Presupuestos, y se puede cambiar en cada uno). */
export interface QuoteSettings {
  template?: QuoteTemplate
  format?: QuoteFormat
  /** El color de la marca (#hex), «equipo» (el del equipo que se presupuesta) o null (el de la plantilla). Sin elegir: el del equipo. */
  accent?: string | null
  title?: string
  show_ars?: boolean
  show_cuotas?: boolean
  /** Los planes de cuotas que se muestran (ids). Vacío: los dos más largos. */
  plan_ids?: string[]
  /** Horas que vale el precio (el dólar cambia). 0: no se dice. */
  valid_hours?: number
  show_business?: boolean
  footer?: string
  /** Cuando Tex responde solo y le piden precio, manda el presupuesto en imagen (sin decir: sí). */
  auto_send?: boolean
}

export interface QuoteLook {
  template: QuoteTemplate
  format: QuoteFormat
  accent: string | null
  title: string
  showArs: boolean
  showCuotas: boolean
  planIds: string[]
  validHours: number
  showBusiness: boolean
  footer: string
}

/** El presupuesto toma el color del equipo: un 17 Pro naranja sale sobre naranja. */
export const ACCENT_DEVICE = 'equipo'

export const TEMPLATES: { key: QuoteTemplate; name: string; hint: string }[] = [
  { key: 'caja', name: 'Caja', hint: 'Blanco y limpio, como la caja de un iPhone' },
  { key: 'keynote', name: 'Keynote', hint: 'Fondo oscuro con brillo, como una presentación' },
  { key: 'vidriera', name: 'Vidriera', hint: 'Tu color de punta a punta, para historias' },
  { key: 'ticket', name: 'Ticket', hint: 'Un comprobante de papel, con el total bien grande' },
  { key: 'wallet', name: 'Wallet', hint: 'Una tarjeta como las de la billetera del iPhone' },
]

export const FORMATS: { key: QuoteFormat; name: string; w: number; h: number }[] = [
  { key: 'post', name: 'Vertical', w: 1080, h: 1350 },
  { key: 'story', name: 'Historia', w: 1080, h: 1920 },
  { key: 'square', name: 'Cuadrado', w: 1080, h: 1080 },
]

const HEX = /^#[0-9a-f]{6}$/i

export function quoteLook(s: QuoteSettings | null | undefined): QuoteLook {
  const valid = Number(s?.valid_hours)
  return {
    template: TEMPLATES.some((t) => t.key === s?.template) ? (s!.template as QuoteTemplate) : 'caja',
    format: FORMATS.some((f) => f.key === s?.format) ? (s!.format as QuoteFormat) : 'post',
    accent: s?.accent === undefined || s.accent === ACCENT_DEVICE ? ACCENT_DEVICE : s.accent && HEX.test(s.accent) ? s.accent : null,
    title: s?.title?.trim().slice(0, 28) || 'Presupuesto',
    showArs: s?.show_ars !== false,
    showCuotas: s?.show_cuotas !== false,
    planIds: Array.isArray(s?.plan_ids) ? s.plan_ids.filter((x) => typeof x === 'string') : [],
    validHours: Number.isFinite(valid) ? Math.min(168, Math.max(0, Math.round(valid))) : 24,
    showBusiness: s?.show_business !== false,
    footer: s?.footer?.trim().slice(0, 140) ?? '',
  }
}

export interface CuotaLine {
  name: string
  installments: number
  per: number
  total: number
}

export interface QuoteTotals {
  subtotal: number
  discount: number
  tradeIn: number
  /** Lo que paga, en dólares (con el canje y el descuento ya restados). */
  total: number
  /** El total en pesos al dólar de hoy (0 si no hay dólar). */
  totalArs: number
  cuotas: CuotaLine[]
  units: number
}

/** Las cuotas que se muestran: las elegidas o, si no, las dos más largas (sin «1 pago»). */
export function pickPlans<T extends PaymentPlan & { id?: string }>(plans: T[], ids: string[]): T[] {
  const withCuotas = plans.filter((p) => p.installments > 1)
  const chosen = ids.length ? withCuotas.filter((p) => p.id && ids.includes(p.id)) : []
  return (chosen.length ? chosen : withCuotas.slice().sort((a, b) => b.installments - a.installments).slice(0, 2))
    .sort((a, b) => a.installments - b.installments)
    .slice(0, 3)
}

export function quoteTotals(d: Pick<QuoteDraft, 'items' | 'tradeIn' | 'discountUsd'>, fx: number, plans: PaymentPlan[]): QuoteTotals {
  const subtotal = d.items.reduce((a, i) => a + Math.max(0, i.unitUsd) * Math.max(1, i.qty), 0)
  const discount = Math.min(subtotal, Math.max(0, d.discountUsd || 0))
  const tradeIn = Math.min(subtotal - discount, Math.max(0, d.tradeIn?.valueUsd ?? 0))
  const total = Math.max(0, Math.round((subtotal - discount - tradeIn) * 100) / 100)
  const cuotas = fx > 0 && total > 0
    ? plans.map((p) => {
      const q = installmentQuote(total, fx, p)
      return { name: p.name, installments: q.installments, per: q.perInstallmentArs, total: q.totalArs }
    })
    : []
  return {
    subtotal, discount, tradeIn, total, totalArs: fx > 0 ? usdToArs(total, fx) : 0, cuotas,
    units: d.items.reduce((a, i) => a + Math.max(1, i.qty), 0),
  }
}

/** Lo de cada opción: su precio, lo que queda con el canje y el descuento, y sus cuotas. */
export interface OptionTotals {
  key: string
  item: QuoteItem
  price: number
  discount: number
  tradeIn: number
  total: number
  totalArs: number
  cuotas: CuotaLine[]
}

export function optionTotals(d: Pick<QuoteDraft, 'items' | 'tradeIn' | 'discountUsd'>, fx: number, plans: PaymentPlan[]): OptionTotals[] {
  return d.items.slice(0, MAX_OPTIONS).map((item) => {
    const t = quoteTotals({ items: [{ ...item, qty: Math.max(1, item.qty) }], tradeIn: d.tradeIn, discountUsd: d.discountUsd }, fx, plans)
    return { key: item.key, item, price: t.subtotal, discount: t.discount, tradeIn: t.tradeIn, total: t.total, totalArs: t.totalArs, cuotas: t.cuotas }
  })
}

const money = (n: number) => Math.round(n).toLocaleString('es-AR')

/** El texto que acompaña a la imagen (y lo que se manda si el canal no acepta imágenes). */
export function quoteCaption(
  d: QuoteDraft,
  t: QuoteTotals,
  opts: { firstName?: string | null; validText?: string | null; number?: number | null; options?: OptionTotals[] | null },
): string {
  const lines: string[] = []
  if (isOptions(d) && opts.options?.length) {
    lines.push(`${opts.firstName ? `${opts.firstName}, te` : 'Te'} paso ${opts.options.length === 2 ? 'las dos' : 'las'} opciones${opts.number ? ` (presupuesto #${opts.number})` : ''} 👆`)
    opts.options.forEach((o, i) => {
      const state = o.item.condition === 'new' ? 'nuevo' : conditionLine(o.item).toLowerCase()
      lines.push(`${i + 1}. ${o.item.title}, ${state}: *USD ${money(o.total)}*${o.item.pick ? ' ⭐' : ''}`)
    })
    const first = opts.options[0]
    if (first.tradeIn > 0) lines.push(`Ya con tu ${d.tradeIn?.title ?? 'equipo'} tomado en USD ${money(first.tradeIn)}.`)
    const best = first.cuotas.at(-1)
    if (best) lines.push(`Todas en hasta ${best.installments} cuotas.`)
    if (opts.validText) lines.push(opts.validText)
    return lines.join('\n')
  }
  lines.push(`${opts.firstName ? `${opts.firstName}, te` : 'Te'} paso el presupuesto${opts.number ? ` #${opts.number}` : ''} 👆`)
  if (d.items.length === 1) lines.push(`${d.items[0].title}: *USD ${money(t.subtotal)}*`)
  if (t.tradeIn > 0) lines.push(`Tomando tu ${d.tradeIn?.title ?? 'equipo'} en USD ${money(t.tradeIn)}, te queda *USD ${money(t.total)}*`)
  else if (d.items.length > 1) lines.push(`Total: *USD ${money(t.total)}*`)
  if (t.totalArs > 0) lines.push(`En pesos: $ ${money(t.totalArs)}${t.cuotas[0] ? ` · o en ${t.cuotas.at(-1)!.installments} cuotas de $ ${money(t.cuotas.at(-1)!.per)}` : ''}`)
  if (opts.validText) lines.push(opts.validText)
  return lines.join('\n')
}
