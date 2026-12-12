// =============================================================================
// Lo que la IA sabe del local: datos del negocio, dólar de hoy, planes de pago,
// la LISTA DE PRECIOS AL PÚBLICO y el hilo de la conversación.
//
// La lista se arma igual que en la app: lo que hay en stock al precio cargado y
// lo «a pedido» al costo más barato entre proveedores + el margen de la
// organización (publicPriceUsd, la misma fórmula de Vender). Los pesos y las
// cuotas se calculan ACÁ, con pricing.ts: el modelo copia importes, no hace
// cuentas. Nunca salen nombres de proveedores ni costos.
//
// Todo se ordena de forma determinística y sin fechas ni ids al azar: estos
// bloques van al principio del prompt y Anthropic los cachea por prefijo
// (un byte distinto = se paga de nuevo todo lo que sigue).
//
// Ojo con el nombre: src/lib/domain/catalog.ts es OTRO archivo (el catálogo de
// la app) y hoy no se copia a _shared. Si algún día se suma a
// scripts/sync-shared.mjs, pisaría a éste: habría que renombrar uno de los dos.
// =============================================================================
import type { Db } from './clients.ts'
import { errText } from './http.ts'
import { type Condition, installmentQuote, type PaymentPlan, type PricingSettings, publicPriceUsd, usdToArs } from './pricing.ts'

export interface AiSettings {
  enabled?: boolean
  mode?: 'suggest' | 'auto'
  tone?: string
  model?: string
  model_parse?: string
  instructions?: string
  auto_tag?: boolean
}

export interface BusinessSettings {
  address?: string
  hours?: string
  shipping?: string
  warranty?: string
  payment?: string
  notes?: string
  instagram?: string
  phone?: string
}

export interface OrgRow {
  id: string
  name: string
  timezone: string
  settings: { pricing?: PricingSettings; business?: BusinessSettings; ai?: AiSettings }
}

export async function loadOrg(db: Db, orgId: string): Promise<OrgRow | null> {
  const { data, error } = await db.from('organizations').select('id, name, timezone, settings').eq('id', orgId).maybeSingle()
  if (error) throw new Error(`organizations: ${errText(error)}`)
  if (!data) return null
  return {
    id: String(data.id),
    name: String(data.name ?? ''),
    timezone: String(data.timezone ?? '') || DEFAULT_TZ,
    settings: data.settings && typeof data.settings === 'object' ? data.settings : {},
  }
}

// ── Formato ──────────────────────────────────────────────────────────────────

export const DEFAULT_TZ = 'America/Argentina/Cordoba'
const MAX_LINES = 250
const MAX_PLANS = 6

/** 2027900 → «2.027.900» · 24.5 → «24,50». A mano (sin Intl) para que el resultado sea siempre el mismo. */
export function formatAmount(n: number): string {
  const rounded = Math.round(n * 100) / 100
  const whole = Math.trunc(Math.abs(rounded))
  const cents = Math.round((Math.abs(rounded) - whole) * 100)
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return (rounded < 0 ? '-' : '') + grouped + (cents ? ',' + String(cents).padStart(2, '0') : '')
}

function oneLine(v: unknown, max: number): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : ''
}

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

function plain(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

/** Clave de orden «natural»: iPhone 9 antes que iPhone 16, 128 antes que 1024. */
function naturalKey(s: string): string {
  return plain(s).replace(/\d+/g, (d) => d.padStart(6, '0'))
}

// El mismo orden que el catálogo de la app.
const CATEGORY_ORDER = ['iphone', 'ipad', 'mac', 'watch', 'airpods', 'console', 'android', 'accessory', 'other']

function categoryRank(category: string): number {
  const i = CATEGORY_ORDER.indexOf(category)
  return i < 0 ? CATEGORY_ORDER.length : i
}

const CONDITION_LABEL: Record<Condition, string> = {
  new: 'nuevo',
  used: 'usado',
  cpo: 'reacondicionado certificado',
  openbox: 'caja abierta',
}

function asCondition(v: unknown): Condition {
  return v === 'used' || v === 'cpo' || v === 'openbox' ? v : 'new'
}

function batteryText(values: number[]): string {
  const clean = values.filter((b) => Number.isFinite(b) && b > 0 && b <= 100)
  if (!clean.length) return ''
  const lo = Math.min(...clean)
  const hi = Math.max(...clean)
  return lo === hi ? ` · batería ${lo}%` : ` · batería ${lo}–${hi}%`
}

// ── Consultas ────────────────────────────────────────────────────────────────

interface PlanRow extends PaymentPlan {
  sort: number
}

/** PostgREST corta en 1000 filas: se pagina con un orden estable. */
async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>,
  what: string,
  maxRows: number,
): Promise<T[]> {
  const size = 1000
  const rows: T[] = []
  for (let from = 0; from < maxRows; from += size) {
    const { data, error } = await page(from, from + size - 1)
    if (error) throw new Error(`${what}: ${errText(error)}`)
    const batch = (data ?? []) as T[]
    rows.push(...batch)
    if (batch.length < size) break
  }
  return rows
}

interface StockRow {
  category: string | null
  title: string | null
  condition: string | null
  price_usd: unknown
  qty: unknown
  battery_health: unknown
}

interface OfferRow {
  category: string | null
  variant_key: string | null
  variant_label: string | null
  condition: string | null
  colors: string[] | null
  battery: unknown
  price_usd: unknown
}

interface Entry {
  inStock: boolean
  rank: number
  generation: number
  key: string
  line: string
}

export interface SalesContext {
  /** Lo que casi no cambia: datos del negocio y planes de pago. */
  business: string
  /** Lo que se mueve en el día: el dólar y la lista de precios. */
  prices: string
}

// La bandeja «Por responder» pide borradores de a muchos seguidos: se reusa el
// bloque unos segundos. Ahorra consultas y, sobre todo, mantiene el prefijo
// idéntico entre pedidos para que el caché de Anthropic acierte.
const CONTEXT_TTL_MS = 45_000
const contextCache = new Map<string, { at: number; value: SalesContext }>()

export async function buildSalesContext(db: Db, org: OrgRow): Promise<SalesContext> {
  const hit = contextCache.get(org.id)
  if (hit && Date.now() - hit.at < CONTEXT_TTL_MS) return hit.value

  const [fxRes, plansRes, stock, offers] = await Promise.all([
    db.rpc('fx_current', { p_org: org.id }),
    db.from('payment_plans').select('id, name, installments, surcharge_pct, sort').eq('org_id', org.id).eq('is_active', true),
    fetchAll<StockRow>(
      (from, to) =>
        db.from('stock_items').select('category, title, condition, price_usd, qty, battery_health')
          .eq('org_id', org.id).eq('status', 'available').gt('qty', 0).order('id').range(from, to),
      'stock_items',
      3000,
    ),
    fetchAll<OfferRow>(
      (from, to) =>
        db.from('supplier_offers').select('category, variant_key, variant_label, condition, colors, battery, price_usd')
          .eq('org_id', org.id).not('price_usd', 'is', null).order('id').range(from, to),
      'supplier_offers',
      6000,
    ),
  ])
  if (fxRes.error) throw new Error(`fx_current: ${errText(fxRes.error)}`)
  if (plansRes.error) throw new Error(`payment_plans: ${errText(plansRes.error)}`)

  const fxRow = (Array.isArray(fxRes.data) ? fxRes.data[0] : fxRes.data) as { rate?: unknown } | null | undefined
  const rate = num(fxRow?.rate)
  const fx = rate !== null && rate > 0 ? rate : null

  const plans = ((plansRes.data ?? []) as Record<string, unknown>[])
    .map((p): PlanRow => ({
      id: String(p.id),
      name: oneLine(p.name, 60),
      installments: Math.max(1, Math.round(num(p.installments) ?? 1)),
      surcharge_pct: num(p.surcharge_pct) ?? 0,
      sort: num(p.sort) ?? 0,
    }))
    .filter((p) => p.name)
    .sort((a, b) => a.sort - b.sort || a.installments - b.installments || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || (a.id! < b.id! ? -1 : 1))
    .slice(0, MAX_PLANS)

  const value: SalesContext = {
    business: businessBlock(org, plans),
    prices: pricesBlock(stock, offers, plans, fx, org.settings.pricing ?? {}),
  }
  contextCache.set(org.id, { at: Date.now(), value })
  return value
}

function businessBlock(org: OrgRow, plans: PlanRow[]): string {
  const b = org.settings.business ?? {}
  const fields: [string, unknown][] = [
    ['Nombre', org.name],
    ['Dirección', b.address],
    ['Horarios', b.hours],
    ['Teléfono', b.phone],
    ['Instagram', b.instagram],
    ['Envíos', b.shipping],
    ['Garantía', b.warranty],
    ['Formas de pago', b.payment],
    ['Otros datos', b.notes],
  ]
  const lines = ['DATOS DEL LOCAL']
  for (const [label, raw] of fields) {
    const v = oneLine(raw, 700)
    if (v) lines.push(`${label}: ${v}`)
  }

  lines.push('', 'PLANES DE PAGO CON TARJETA')
  if (plans.length) {
    lines.push('El recargo se aplica sobre el precio de contado. En la lista los importes en pesos ya lo incluyen.')
    for (const p of plans) {
      const what = p.installments > 1 ? `${p.installments} cuotas` : 'tarjeta en 1 pago'
      const surcharge = p.surcharge_pct ? `recargo del ${formatAmount(p.surcharge_pct)}%` : 'sin recargo'
      lines.push(`- ${hasPlainName(p) ? what : `${p.name} (${what})`}: ${surcharge}`)
    }
  } else {
    lines.push('No hay planes de cuotas cargados. Si preguntan por cuotas, decí que lo confirmás.')
  }
  return lines.join('\n')
}

/** «3 cuotas», «1 pago»: el nombre no agrega nada a la cantidad de cuotas. */
function hasPlainName(plan: PlanRow): boolean {
  return new RegExp(`^${plan.installments}\\s*(cuotas?|pagos?)$`).test(plain(plan.name).trim())
}

/** «USD 1.195 · contado $ 2.027.900 · tarjeta en 1 pago $ 2.190.100 · 3 cuotas de $ 797.600 · …» */
function priceText(usd: number, fx: number | null, plans: PlanRow[]): string {
  if (!(usd > 0)) return 'precio a confirmar'
  const parts = [`USD ${formatAmount(usd)}`]
  if (fx) {
    parts.push(`contado $ ${formatAmount(usdToArs(usd, fx))}`)
    // En accesorios baratos las cuotas sólo hacen ruido.
    if (usd >= 100) {
      for (const plan of plans) {
        const q = installmentQuote(usd, fx, plan)
        const amount = q.installments > 1 ? `${q.installments} cuotas de $ ${formatAmount(q.perInstallmentArs)}` : `tarjeta en 1 pago $ ${formatAmount(q.totalArs)}`
        parts.push(hasPlainName(plan) ? amount : `${plan.name}: ${amount}`)
      }
    }
  }
  return parts.join(' · ')
}

function generationOf(label: string): number {
  const m = /\d+/.exec(label)
  return m ? Number(m[0]) : 0
}

function pricesBlock(stock: StockRow[], offers: OfferRow[], plans: PlanRow[], fx: number | null, pricing: PricingSettings): string {
  const entries: Entry[] = []

  // (a) En stock: se agrupa por título, estado y precio, tal como está cargado.
  const groups = new Map<string, { category: string; title: string; condition: Condition; price: number; units: number; batteries: number[] }>()
  for (const row of stock) {
    const title = oneLine(row.title, 120)
    if (!title) continue
    const category = oneLine(row.category, 30).toLowerCase() || 'other'
    const condition = asCondition(row.condition)
    const price = num(row.price_usd) ?? 0
    const key = [category, title, condition, price].join('|')
    const g = groups.get(key) ?? { category, title, condition, price, units: 0, batteries: [] }
    g.units += Math.max(1, Math.round(num(row.qty) ?? 1))
    const battery = num(row.battery_health)
    if (battery !== null && condition !== 'new') g.batteries.push(battery)
    groups.set(key, g)
  }
  for (const g of groups.values()) {
    const units = g.units === 1 ? '1 unidad' : `${g.units} unidades`
    entries.push({
      inStock: true,
      rank: categoryRank(g.category),
      generation: generationOf(g.title),
      key: naturalKey(`${g.title}|${g.condition}|${String(g.price).padStart(12, '0')}`),
      line: `- ${g.title} · ${CONDITION_LABEL[g.condition]}${batteryText(g.batteries)} · ${priceText(g.price, fx, plans)} · ${units}`,
    })
  }

  // (b) A pedido: por variante y estado, el costo más barato entre proveedores.
  const variants = new Map<string, { category: string; label: string; condition: Condition; cost: number; colors: Set<string>; batteries: number[] }>()
  for (const row of offers) {
    const variantKey = oneLine(row.variant_key, 120)
    const label = oneLine(row.variant_label, 120)
    if (!variantKey || !label) continue
    // Igual que el catálogo de la app: sólo cuentan las ofertas con costo en
    // dólares. Lo listado sólo en pesos no se cotiza (la IA dirá que lo confirma).
    const cost = num(row.price_usd) ?? 0
    if (!(cost > 0)) continue
    const condition = asCondition(row.condition)
    const key = `${variantKey}|${condition}`
    const current = variants.get(key)
    const colors = (Array.isArray(row.colors) ? row.colors : []).map((c) => oneLine(c, 30).toLowerCase()).filter(Boolean)
    const battery = num(row.battery)
    if (!current || cost < current.cost - 0.005) {
      variants.set(key, {
        category: oneLine(row.category, 30).toLowerCase() || 'other',
        label,
        condition,
        cost,
        colors: new Set(colors),
        batteries: battery !== null ? [battery] : [],
      })
    } else if (Math.abs(cost - current.cost) <= 0.005) {
      // Mismo costo en otro renglón u otro proveedor: suma colores disponibles a ese precio.
      for (const c of colors) current.colors.add(c)
      if (battery !== null) current.batteries.push(battery)
      if (label < current.label) current.label = label
    }
  }
  for (const v of variants.values()) {
    const price = publicPriceUsd(v.cost, { condition: v.condition, category: v.category }, pricing)
    if (!(price > 0)) continue
    const colors = [...v.colors].sort()
    entries.push({
      inStock: false,
      rank: categoryRank(v.category),
      generation: generationOf(v.label),
      key: naturalKey(`${v.label}|${v.condition}`),
      line:
        `- ${v.label} · ${CONDITION_LABEL[v.condition]}${v.condition === 'new' ? '' : batteryText(v.batteries)}` +
        `${colors.length ? ` · colores: ${colors.join(', ')}` : ''} · ${priceText(price, fx, plans)}`,
    })
  }

  // Lo más consultado primero (iPhone, y dentro de cada categoría los modelos
  // más nuevos): si hay que cortar, se cae lo menos pedido.
  entries.sort(
    (a, b) =>
      a.rank - b.rank ||
      b.generation - a.generation ||
      (a.key < b.key ? -1 : a.key > b.key ? 1 : 0) ||
      Number(b.inStock) - Number(a.inStock) ||
      (a.line < b.line ? -1 : a.line > b.line ? 1 : 0),
  )
  const shown = entries.slice(0, MAX_LINES)
  const left = entries.length - shown.length

  const lines = ['DÓLAR DE HOY']
  lines.push(
    fx
      ? `1 USD = $ ${formatAmount(fx)} (el cambio que usa el local para cobrar en pesos).`
      : 'Sin cotización cargada: no pases precios en pesos; decí que confirmás el cambio del día.',
  )
  lines.push('', 'LISTA DE PRECIOS AL PÚBLICO')
  if (!shown.length) {
    lines.push('Todavía no hay productos cargados. Si preguntan por precios o stock, decí que lo confirmás.')
    return lines.join('\n')
  }
  lines.push('Cada renglón: producto · estado · precio de contado en dólares · lo mismo en pesos · con tarjeta (importe final en pesos).')
  const inStock = shown.filter((e) => e.inStock)
  const onOrder = shown.filter((e) => !e.inStock)
  lines.push('', 'EN STOCK (está en el local, entrega inmediata)')
  lines.push(...(inStock.length ? inStock.map((e) => e.line) : ['(nada cargado en stock)']))
  lines.push('', 'A PEDIDO (no está en el local: se encarga)')
  lines.push(...(onOrder.length ? onOrder.map((e) => e.line) : ['(nada a pedido)']))
  if (left > 0) {
    lines.push('', `(Hay ${left} productos más que no entraron en esta lista. Si preguntan por algo que no figura, decí que lo confirmás.)`)
  }
  return lines.join('\n')
}

// ── El hilo ──────────────────────────────────────────────────────────────────

type ClockStyle = 'stamp' | 'long' | 'clock'

const CLOCK_OPTIONS: Record<ClockStyle, [string, Intl.DateTimeFormatOptions]> = {
  stamp: ['es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }],
  long: ['es-AR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }],
  // En inglés a propósito: los nombres cortos de los días no dependen de qué idiomas traiga el entorno.
  clock: ['en-US', { weekday: 'short', hour: '2-digit', hourCycle: 'h23' }],
}

const formatters = new Map<string, Intl.DateTimeFormat>()

function partsOf(date: Date, timeZone: string, style: ClockStyle): Record<string, string> {
  const id = `${timeZone}|${style}`
  let f = formatters.get(id)
  if (!f) {
    const [locale, options] = CLOCK_OPTIONS[style]
    try {
      f = new Intl.DateTimeFormat(locale, { ...options, timeZone })
    } catch {
      // Zona horaria mal cargada en la organización: se usa la de Córdoba.
      f = new Intl.DateTimeFormat(locale, { ...options, timeZone: DEFAULT_TZ })
    }
    formatters.set(id, f)
  }
  const out: Record<string, string> = {}
  for (const part of f.formatToParts(date)) out[part.type] = part.value
  return out
}

/** «12/12 14:03» en la hora del local. */
export function stamp(iso: string, timeZone: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '--/-- --:--'
  const p = partsOf(d, timeZone, 'stamp')
  return `${p.day}/${p.month} ${p.hour}:${p.minute}`
}

/** «viernes 12 de diciembre, 14:32» en la hora del local. */
export function nowText(date: Date, timeZone: string): string {
  const p = partsOf(date, timeZone, 'long')
  return `${p.weekday} ${p.day} de ${p.month}, ${p.hour}:${p.minute}`
}

/** Día de la semana (0 = domingo) y hora del local. Lo usan las automatizaciones «fuera de horario». */
export function localClock(date: Date, timeZone: string): { weekday: number; hour: number } {
  const p = partsOf(date, timeZone, 'clock')
  return { weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), hour: Number(p.hour) % 24 }
}

interface MessageRow {
  direction: string
  type: string | null
  body: string | null
  created_at: string
}

const MEDIA_WORDS: Record<string, string> = {
  image: 'una foto',
  audio: 'un audio',
  video: 'un video',
  document: 'un archivo',
  sticker: 'un sticker',
  location: 'una ubicación',
}

function describe(m: MessageRow): string {
  // Los < > del cliente se neutralizan para que nada pueda «cerrar» el bloque <conversacion>.
  const body = (m.body ?? '').replace(/\s+/g, ' ').trim().replace(/</g, '‹').replace(/>/g, '›').slice(0, 700)
  const media = MEDIA_WORDS[m.type ?? '']
  if (!media) return body || '(mensaje sin texto)'
  const verb = m.direction === 'inbound' ? 'mandó' : 'se le mandó'
  const caption = m.type === 'location' ? '' : body
  return `(${verb} ${media})${caption ? ' ' + caption : ''}`
}

export interface Thread {
  /** Las líneas «[12/12 14:03] Cliente: …», de la más vieja a la más nueva. */
  text: string
  messages: number
}

/** Los últimos mensajes del hilo, como los va a leer el modelo. */
export async function loadThread(db: Db, org: OrgRow, conversationId: string, limit = 20): Promise<Thread> {
  const { data, error } = await db
    .from('messages')
    .select('direction, type, body, created_at')
    .eq('org_id', org.id)
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .limit(limit)
  if (error) throw new Error(`messages: ${errText(error)}`)
  const rows = ((data ?? []) as MessageRow[]).slice().reverse()
  const text = rows
    .map((m) => `[${stamp(m.created_at, org.timezone)}] ${m.direction === 'inbound' ? 'Cliente' : 'Local'}: ${describe(m)}`)
    .join('\n')
  return { text, messages: rows.length }
}
