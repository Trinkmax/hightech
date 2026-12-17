// =============================================================================
// El presupuesto que manda Tex solo (modo «Responde sola»).
//
// Cuando el último mensaje del cliente pide precio y lo que nombra está en el
// catálogo de hoy, Tex arma las opciones (quote-auto.ts, el mismo código que
// el chip «Presupuesto · N opciones» de la app), las completa en la plantilla
// del local (quote-draw.ts, con Skia) y las manda como imagen con su respuesta
// de epígrafe. No hay nada «generado»: es la plantilla con los campos.
//
// Se apaga en Ajustes → Presupuestos (quotes.auto_send = false). No repite: si
// en esta conversación salió un presupuesto hace menos de 20 minutos, no va.
// =============================================================================

import { agendaConfig, dayPhrase, hhmm, nextClose } from './agenda.ts'
import type { OrgRow } from './catalog.ts'
import type { Db } from './clients.ts'
import { errText } from './http.ts'
import type { PaymentPlan } from './pricing.ts'
import {
  conditionLine, isOptions, optionTotals, type OptionTotals, pickPlans, type QuoteDraft, quoteLook, type QuoteSettings, quoteTotals,
} from './presupuesto.ts'
import { asksForPrice, autoQuote } from './quote-auto.ts'
import { buildCatalog, type CatalogEntry, type OfferLike, type StockLike } from './sale-catalog.ts'

const MEDIA_BUCKET = 'fonos-media'
const REPEAT_MS = 20 * 60_000

type Settings = OrgRow['settings'] & { quotes?: QuoteSettings; agenda?: Record<string, unknown> }

export interface AutoQuotePlan {
  draft: QuoteDraft
  about: string
}

/** Lo que hace falta para poner precios: el dólar de hoy y los planes de cuotas que se muestran. */
export interface QuoteMoney {
  fx: number
  plans: (PaymentPlan & { id: string })[]
}

async function pages<T>(run: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>, label: string, max: number): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await run(from, from + 999)
    if (error) throw new Error(`${label}: ${errText(error)}`)
    const rows = (data ?? []) as T[]
    out.push(...rows)
    if (rows.length < 1000) break
  }
  return out
}

const n = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v))

/** El catálogo de venta de hoy (stock + lo mejor de cada proveedor con el margen), igual que en la app. */
export async function loadSaleCatalog(db: Db, org: OrgRow): Promise<CatalogEntry[]> {
  const [stock, offers] = await Promise.all([
    pages<StockLike>(
      (from, to) =>
        db.from('stock_items')
          .select('id, kind, category, title, model, storage, color, condition, variant_key, battery_health, qty, price_usd, cost_usd, status')
          .eq('org_id', org.id).eq('status', 'available').gt('qty', 0).order('id').range(from, to),
      'stock_items',
      3000,
    ),
    pages<OfferLike>(
      (from, to) =>
        db.from('supplier_offers')
          .select('id, supplier_id, category, model, storage, colors, condition, battery, variant_key, variant_label, price_usd')
          .eq('org_id', org.id).not('price_usd', 'is', null).order('id').range(from, to),
      'supplier_offers',
      6000,
    ),
  ])
  return buildCatalog(
    stock.map((s) => ({ ...s, price_usd: n(s.price_usd) ?? 0, cost_usd: n(s.cost_usd) ?? 0, qty: Number(s.qty) || 0 })),
    offers.map((o) => ({ ...o, price_usd: n(o.price_usd), colors: o.colors ?? [] })),
    org.settings.pricing ?? {},
  )
}

const firstNameOf = (name: string | null | undefined) => {
  const w = (name ?? '').trim().split(/\s+/)[0] ?? ''
  return /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ'-]{2,20}$/.test(w) ? w : ''
}

/** ¿Va un presupuesto con esta respuesta? Devuelve las opciones o null. */
export async function planAutoQuote(db: Db, org: OrgRow, conv: { id: string; contact_id: string }): Promise<AutoQuotePlan | null> {
  const settings = org.settings as Settings
  if (settings.quotes?.auto_send === false) return null

  const { data, error } = await db.from('messages').select('body, direction, created_at')
    .eq('org_id', org.id).eq('conversation_id', conv.id).order('created_at', { ascending: false }).limit(14)
  if (error) throw new Error(`messages: ${errText(error)}`)
  const rows = (data ?? []) as { body: string | null; direction: string }[]
  // Tiene que ser lo último que pasó: si ya le contestaron después, no.
  if (rows[0]?.direction !== 'inbound') return null
  const texts = rows.filter((m) => m.direction === 'inbound' && m.body?.trim()).map((m) => m.body!.trim()).reverse()
  const last = texts.at(-1)
  if (!last || !asksForPrice(last)) return null

  const recent = await db.from('quotes').select('id').eq('org_id', org.id).eq('conversation_id', conv.id)
    .gte('created_at', new Date(Date.now() - REPEAT_MS).toISOString()).limit(1)
  if (recent.error) throw new Error(`quotes: ${errText(recent.error)}`)
  if (recent.data?.length) return null

  const catalog = await loadSaleCatalog(db, org)
  const auto = autoQuote(catalog, texts.slice(-6), { keyOf: () => crypto.randomUUID() })
  if (!auto) return null
  const contact = await db.from('contacts').select('name').eq('id', conv.contact_id).eq('org_id', org.id).maybeSingle()
  return {
    draft: { items: auto.items, mode: auto.mode, tradeIn: null, discountUsd: 0, customerName: firstNameOf(contact.data?.name), note: '' },
    about: auto.about,
  }
}

export async function loadQuoteMoney(db: Db, org: OrgRow): Promise<QuoteMoney> {
  const [fxRes, plansRes] = await Promise.all([
    db.rpc('fx_current', { p_org: org.id }),
    db.from('payment_plans').select('id, name, installments, surcharge_pct').eq('org_id', org.id).eq('is_active', true),
  ])
  if (fxRes.error) throw new Error(`fx_current: ${errText(fxRes.error)}`)
  if (plansRes.error) throw new Error(`payment_plans: ${errText(plansRes.error)}`)
  const row = (Array.isArray(fxRes.data) ? fxRes.data[0] : fxRes.data) as { rate?: unknown } | null
  const fx = Number(row?.rate) > 0 ? Number(row?.rate) : 0
  const look = quoteLook((org.settings as Settings).quotes)
  const all = ((plansRes.data ?? []) as Record<string, unknown>[]).map((p) => ({
    id: String(p.id), name: String(p.name ?? ''), installments: Math.max(1, Math.round(Number(p.installments) || 1)), surcharge_pct: Number(p.surcharge_pct) || 0,
  }))
  return { fx, plans: pickPlans(all, look.planIds) }
}

const money = (v: number) => Math.round(v).toLocaleString('es-AR')

/** Lo que se le cuenta a Tex: qué va en la imagen, para que su texto la acompañe sin repetirla. */
export function quoteNote(plan: AutoQuotePlan, m: QuoteMoney): string {
  const opts = isOptions(plan.draft) ? optionTotals(plan.draft, m.fx, m.plans) : null
  const lines = opts
    ? opts.map((o, i) => `${i + 1}) ${o.item.title}, ${conditionLine(o.item).toLowerCase()}: USD ${money(o.total)}`)
    : plan.draft.items.map((i) => `${i.title}, ${conditionLine(i).toLowerCase()}: USD ${money(i.unitUsd)}`)
  return [
    'IMPORTANTE: junto con tu respuesta sale una IMAGEN de presupuesto (la plantilla del local) con esto:',
    ...lines,
    'Tu texto va como epígrafe de esa imagen: corto y amable, sin repetir la lista ni todos los precios. Podés decir cuál conviene o preguntarle cuál prefiere.',
  ].join('\n')
}

function validText(org: OrgRow, validHours: number, now: number): { text: string | null; until: number | null } {
  if (validHours <= 0) return { text: null, until: null }
  const tz = org.timezone
  const cfg = agendaConfig((org.settings as Settings).agenda as never)
  const cap = now + validHours * 3_600_000
  const close = nextClose(cfg, tz, now)
  const later = close && validHours >= 48 ? nextClose(cfg, tz, close + 60_000) : null
  const until = later ?? (close && close < cap ? close : cap)
  return { text: `Precio válido hasta ${dayPhrase(until, tz, now)} a las ${hhmm(until, tz)}`, until }
}

export interface RenderedQuote {
  id: string
  number: number
  media: { path: string; mime: string; kind: 'image'; meta: Record<string, unknown> }
}

/** Guarda el presupuesto (le da su número), lo dibuja y deja la imagen en el bucket, lista para mandar. */
export async function renderAutoQuote(db: Db, org: OrgRow, conv: { id: string; contact_id: string }, plan: AutoQuotePlan, m: QuoteMoney): Promise<RenderedQuote> {
  const settings = org.settings as Settings
  const look = quoteLook(settings.quotes)
  const draft = plan.draft
  const totals = quoteTotals(draft, m.fx, m.plans)
  const options: OptionTotals[] | null = isOptions(draft) ? optionTotals(draft, m.fx, m.plans) : null
  const headline = options ? (options.find((o) => o.item.pick) ?? options.reduce((a, b) => (b.total < a.total ? b : a))) : null
  const now = Date.now()
  const valid = validText(org, look.validHours, now)

  const { data: row, error } = await db.from('quotes').insert({
    org_id: org.id, contact_id: conv.contact_id, conversation_id: conv.id, customer_name: draft.customerName || null,
    items: draft.items, trade_in: null, discount_usd: 0, total_usd: headline?.total ?? totals.total, fx_rate: m.fx || null,
    total_ars: (headline?.totalArs ?? totals.totalArs) || null, template: look.template,
    options: { format: look.format, accent: look.accent, showArs: look.showArs, showCuotas: look.showCuotas, mode: options ? 'options' : 'total', source: 'tex' },
    valid_until: valid.until ? new Date(valid.until).toISOString() : null, status: 'sent',
  }).select('id, number').single()
  if (error || !row) throw new Error(`quotes: ${errText(error)}`)

  try {
    const { data: orgRow } = await db.from('organizations').select('logo_url').eq('id', org.id).maybeSingle()
    let logo: Uint8Array | null = null
    const ref = String(orgRow?.logo_url ?? '')
    if (ref.startsWith(`${MEDIA_BUCKET}/${org.id}/`)) {
      const dl = await db.storage.from(MEDIA_BUCKET).download(ref.slice(MEDIA_BUCKET.length + 1))
      if (dl.data) logo = new Uint8Array(await dl.data.arrayBuffer())
    }

    const b = org.settings.business ?? {}
    const date = new Intl.DateTimeFormat('es-AR', { timeZone: org.timezone, day: '2-digit', month: '2-digit', year: 'numeric' }).format(now)
    // Skia pesa: se carga sólo cuando hay un presupuesto para dibujar.
    const { renderQuotePng } = await import('./quote-render.ts')
    const out = await renderQuotePng({
      draft, totals, options, look,
      org: { name: org.name, logo: null, address: b.address ?? null, hours: b.hours ?? null, instagram: b.instagram ?? null, phone: b.phone ?? null },
      number: Number(row.number), date, validText: valid.text, firstName: draft.customerName || null,
    }, logo)

    const path = `${org.id}/presupuestos/${row.id}.png`
    const up = await db.storage.from(MEDIA_BUCKET).upload(path, out.png, { contentType: 'image/png', upsert: true })
    if (up.error) throw new Error(`storage: ${errText(up.error)}`)
    return {
      id: String(row.id),
      number: Number(row.number),
      media: { path, mime: 'image/png', kind: 'image', meta: { filename: `presupuesto-${row.number}.png`, size: out.png.length, width: out.width, height: out.height } },
    }
  } catch (err) {
    // El número ya se usó, pero el presupuesto no salió: queda anulado (y la respuesta va sólo con texto).
    await db.from('quotes').update({ status: 'cancelled' }).eq('id', row.id).eq('org_id', org.id)
    throw err
  }
}
