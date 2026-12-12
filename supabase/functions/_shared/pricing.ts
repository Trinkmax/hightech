// ⚠️ COPIA GENERADA de src/lib/domain/pricing.ts — no editar acá. Correr: npm run sync:shared
// =============================================================================
// Precios al público y cuotas.
//
// PURO y sin imports: lo usan la app (Vender, Chats, Proveedores) y las Edge
// Functions (la IA cotiza con esto). `npm run sync:shared` lo copia a
// supabase/functions/_shared/. Una sola fórmula para todos.
//
// El negocio está dolarizado: el costo viene del proveedor en dólares, se le
// suma el margen de la organización y se redondea. Los pesos salen del dólar
// del día (InfoDolar, el más alto) y las cuotas del recargo de cada plan.
// =============================================================================

export type Condition = 'new' | 'used' | 'cpo' | 'openbox'

export interface PricingRule {
  /** iphone | ipad | mac | watch | airpods | accessory | console | other */
  category?: string
  condition?: Condition
  min_cost?: number
  max_cost?: number
  markup_usd?: number
  markup_pct?: number
}

export interface PricingSettings {
  /** Margen fijo en dólares sobre el costo (sellados). */
  markup_usd?: number
  /** Margen porcentual sobre el costo. Se suma al fijo. */
  markup_pct?: number
  /** Margen fijo para usados (si falta, usa markup_usd). */
  used_markup_usd?: number
  /** Redondea hacia arriba a múltiplos de esto (5 → 1.195 pasa a 1.195, 1.192 a 1.195). */
  round_to?: number
  /** La primera regla que coincide gana a los valores generales. */
  rules?: PricingRule[]
}

export interface PaymentPlan {
  id?: string
  name: string
  installments: number
  surcharge_pct: number
}

export interface InstallmentQuote {
  installments: number
  surchargePct: number
  totalArs: number
  perInstallmentArs: number
}

function matches(rule: PricingRule, cost: number, condition: Condition, category?: string): boolean {
  if (rule.category && rule.category !== category) return false
  if (rule.condition && rule.condition !== condition) return false
  if (typeof rule.min_cost === 'number' && cost < rule.min_cost) return false
  if (typeof rule.max_cost === 'number' && cost > rule.max_cost) return false
  return true
}

/** El margen en dólares que le corresponde a un costo. */
export function markupUsd(
  costUsd: number,
  opts: { condition?: Condition; category?: string } = {},
  s: PricingSettings = {},
): number {
  const condition = opts.condition ?? 'new'
  const rule = (s.rules ?? []).find((r) => matches(r, costUsd, condition, opts.category))
  const fixed = rule
    ? rule.markup_usd ?? 0
    : condition === 'new'
      ? s.markup_usd ?? 0
      : s.used_markup_usd ?? s.markup_usd ?? 0
  const pct = rule ? rule.markup_pct ?? 0 : s.markup_pct ?? 0
  return fixed + (costUsd * pct) / 100
}

/** Precio de venta en dólares: costo + margen, redondeado hacia arriba. */
export function publicPriceUsd(
  costUsd: number,
  opts: { condition?: Condition; category?: string } = {},
  s: PricingSettings = {},
): number {
  if (!Number.isFinite(costUsd) || costUsd <= 0) return 0
  const raw = costUsd + markupUsd(costUsd, opts, s)
  const step = s.round_to && s.round_to > 0 ? s.round_to : 1
  return Math.ceil(raw / step - 1e-9) * step
}

/** Pesos al dólar del día, redondeado a la centena (nadie cobra $ 1.697.341). */
export function usdToArs(usd: number, fxRate: number, roundTo = 100): number {
  if (!Number.isFinite(usd) || !Number.isFinite(fxRate) || fxRate <= 0) return 0
  const raw = usd * fxRate
  return roundTo > 0 ? Math.round(raw / roundTo) * roundTo : raw
}

export function arsToUsd(ars: number, fxRate: number): number {
  if (!Number.isFinite(ars) || !Number.isFinite(fxRate) || fxRate <= 0) return 0
  return Math.round((ars / fxRate) * 100) / 100
}

/** Cuánto queda cada cuota de un plan para un precio en dólares. */
export function installmentQuote(priceUsd: number, fxRate: number, plan: PaymentPlan): InstallmentQuote {
  const n = Math.max(1, Math.round(plan.installments || 1))
  const totalArs = usdToArs(priceUsd * (1 + (plan.surcharge_pct || 0) / 100), fxRate)
  return {
    installments: n,
    surchargePct: plan.surcharge_pct || 0,
    totalArs,
    perInstallmentArs: Math.round(totalArs / n / 100) * 100,
  }
}

/** Ganancia de una venta: precio − costo (en dólares) y su porcentaje sobre el precio. */
export function margin(priceUsd: number, costUsd: number): { usd: number; pct: number } {
  const usd = priceUsd - costUsd
  return { usd, pct: priceUsd > 0 ? (usd / priceUsd) * 100 : 0 }
}
