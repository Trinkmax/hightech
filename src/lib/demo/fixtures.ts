/* eslint-disable @typescript-eslint/no-explicit-any */
// Los datos del modo demo (/demo): la misma casa de iPhone de ejemplo que carga
// fonos.seed_demo en la base, pero armada en memoria.

import { addDays, dayKey, zoned } from '@/lib/domain/agenda'
import { csvToText, parsePriceList } from '@/lib/domain/price-list-parser'
import { DEMO_LISTS, DEMO_UNKNOWN } from './list-texts'

type Row = Record<string, any>

export const DEMO_ORG_ID = '00000000-0000-4000-8000-00000000d0e0'
export const DEMO_USER_ID = '00000000-0000-4000-8000-00000000d0e1'

export interface DemoDb {
  organizations: Row[]; memberships: Row[]; fx_readings: Row[]; accounts: Row[]; account_movements: Row[]
  contacts: Row[]; suppliers: Row[]; supplier_sources: Row[]; price_lists: Row[]; price_list_items: Row[]
  stock_items: Row[]; payment_plans: Row[]; promotions: Row[]; sales: Row[]; sale_items: Row[]; sale_payments: Row[]
  supplier_ledger: Row[]; supplier_settlements: Row[]; purchase_orders: Row[]; purchase_order_items: Row[]
  channels: Row[]; conversations: Row[]; messages: Row[]; tags: Row[]; conversation_tags: Row[]; quick_replies: Row[]
  automations: Row[]; follow_ups: Row[]; loose_lists: Row[]; ai_drafts: Row[]; api_keys: Row[]
  appointments: Row[]; calendar_feeds: Row[]; appraisals: Row[]; quotes: Row[]
}

let counter = 0
const id = (p: string) => `${p}-${(++counter).toString(36).padStart(4, '0')}-demo`
const ago = (ms: number) => new Date(Date.now() - ms).toISOString()
const MIN = 60_000
const H = 3_600_000
const D = 86_400_000

export function buildDemoDb(): DemoDb {
  counter = 0
  const org = DEMO_ORG_ID
  const FX = 1697

  const db: DemoDb = {
    organizations: [{
      id: org, name: 'HighTech', slug: 'hightech', logo_url: null, timezone: 'America/Argentina/Cordoba', created_at: ago(40 * D),
      settings: {
        fx: { mode: 'max_dia', kind: 'blue', region: 'cordoba', adjust_pct: 0, adjust_abs: 0 },
        pricing: { markup_usd: 60, markup_pct: 0, used_markup_usd: 80, round_to: 5 },
        business: {
          address: 'Av. Colón 1234, local 5, Córdoba', hours: 'Lunes a sábado de 10 a 20 h',
          warranty: 'Sellados: garantía oficial Apple de 1 año. Usados: 3 meses de garantía nuestra.',
          payment: 'Efectivo en dólares o pesos, transferencia y tarjeta en cuotas.', shipping: 'Retiro en el local o envío a todo el país.',
        },
        ai: { enabled: true, mode: 'suggest', tone: 'cercano', auto_tag: true },
        // Abierto a la hora en que se lo mire: si no, de noche el demo no mostraría ningún toque.
        followups: { enabled: true, mode: 'review', from: Math.min(9, new Date().getHours()), to: Math.max(21, new Date().getHours() + 1), sundays: true },
      },
    }],
    memberships: [{ org_id: org, user_id: DEMO_USER_ID, role: 'owner', display_name: 'Ignacio', email: 'demo@fonos.app', created_at: ago(40 * D) }],
    fx_readings: [], accounts: [], account_movements: [], contacts: [], suppliers: [], supplier_sources: [], price_lists: [],
    price_list_items: [], stock_items: [], payment_plans: [], promotions: [], sales: [], sale_items: [], sale_payments: [],
    supplier_ledger: [], supplier_settlements: [], purchase_orders: [], purchase_order_items: [], channels: [], conversations: [],
    messages: [], tags: [], conversation_tags: [], quick_replies: [], automations: [], follow_ups: [], loose_lists: [], ai_drafts: [], api_keys: [],
    appointments: [], calendar_feeds: [], appraisals: [], quotes: [],
  }

  // Dólar: 14 días hábiles con varias lecturas (el de hoy sube durante el día).
  const closes = [1612, 1618, 1625, 1621, 1634, 1640, 1638, 1652, 1660, 1671, 1668, 1680, 1687, FX]
  let day = 0
  for (let i = closes.length - 1; i >= 0; i--) {
    const base = new Date(Date.now() - day * D)
    while (base.getDay() === 0) { day++; base.setTime(Date.now() - day * D) }
    for (const [hour, delta] of [[11, -9], [13, -4], [15, 0], [17, -2]] as const) {
      const at = new Date(base)
      at.setHours(hour, 0, 0, 0)
      if (at.getTime() > Date.now()) continue
      const sell = closes[i] + delta
      db.fx_readings.push({ id: id('fx'), source: 'infodolar', kind: 'blue', region: 'cordoba', buy: sell - 32, sell, quoted_at: at.toISOString(), captured_at: at.toISOString() })
      db.fx_readings.push({ id: id('fx'), source: 'infodolar', kind: 'blue', region: 'nacional', buy: sell - 37, sell: sell - 17, quoted_at: at.toISOString(), captured_at: at.toISOString() })
    }
    day++
  }
  if (!db.fx_readings.some((r) => r.region === 'cordoba' && Date.now() - Date.parse(r.quoted_at) < 20 * H)) {
    db.fx_readings.push({ id: id('fx'), source: 'infodolar', kind: 'blue', region: 'cordoba', buy: FX - 32, sell: FX, quoted_at: ago(30 * MIN), captured_at: ago(30 * MIN) })
  }

  // Cuentas.
  const acc = (name: string, kind: string, currency: string, color: string, opening: number, extra: Row = {}) => {
    const row = { id: id('acc'), org_id: org, name, kind, currency, color, opening_balance: opening, is_active: true, sort: db.accounts.length + 1, holder: null, alias: null, cbu: null, created_at: ago(40 * D), ...extra }
    db.accounts.push(row)
    return row.id as string
  }
  const aUsd = acc('Efectivo USD', 'cash', 'USD', 'green', 2400)
  const aArs = acc('Efectivo ARS', 'cash', 'ARS', 'mint', 380000)
  const aMp = acc('Mercado Pago', 'wallet', 'ARS', 'cyan', 640000, { alias: 'hightech.mp', holder: 'HighTech SAS' })
  const aBank = acc('Banco', 'bank', 'ARS', 'indigo', 1850000, { alias: 'hightech.banco', cbu: '0000003100012345678901', holder: 'HighTech SAS' })
  acc('USDT', 'crypto', 'USDT', 'teal', 450)

  // Etiquetas, cuotas, respuestas rápidas.
  const tag = (name: string, color: string, slug: string) => {
    const row = { id: id('tag'), org_id: org, name, color, slug, sort: db.tags.length + 1, created_at: ago(40 * D) }
    db.tags.push(row)
    return row.id as string
  }
  const tPrecio = tag('Consulta de precio', 'blue', 'consulta_precio')
  const tCompra = tag('Quiere comprar', 'green', 'compra')
  const tCanje = tag('Plan canje', 'orange', 'canje')
  const tCuotas = tag('Cuotas', 'purple', 'cuotas')
  const tSoporte = tag('Servicio técnico', 'pink', 'soporte')
  tag('Seguimiento', 'yellow', 'seguimiento')
  const tVenta = tag('Venta cerrada', 'mint', 'venta')
  for (const [name, n, s] of [['1 pago', 1, 8], ['3 cuotas', 3, 18], ['6 cuotas', 6, 34], ['12 cuotas', 12, 65]] as const) {
    db.payment_plans.push({ id: id('plan'), org_id: org, name, installments: n, surcharge_pct: s, account_id: null, is_active: true, sort: db.payment_plans.length + 1 })
  }
  for (const [title, shortcut, body] of [
    ['Saludo', 'hola', '¡Hola! 👋 Gracias por escribirnos. ¿Qué modelo estás buscando?'],
    ['Formas de pago', 'pago', 'Podés pagar en efectivo (dólares o pesos al cambio del día), por transferencia o con tarjeta en cuotas.'],
    ['Garantía', 'garantia', 'Los equipos sellados tienen 1 año de garantía oficial Apple. Los usados, 3 meses de garantía con nosotros.'],
    ['Plan canje', 'canje', 'Sí, tomamos tu equipo en parte de pago. ¿Me pasás modelo, capacidad, estado de batería y si tiene algún detalle?'],
    ['Ubicación', 'donde', 'Estamos en Av. Colón 1234, local 5. De lunes a sábado de 10 a 20 h 📍'],
  ]) db.quick_replies.push({ id: id('qr'), org_id: org, title, shortcut, body, sort: db.quick_replies.length + 1 })

  const chWa = id('ch')
  const chIg = id('ch')
  db.channels.push(
    { id: chWa, org_id: org, platform: 'whatsapp', name: 'WhatsApp del local', display_id: '+54 9 351 555-0100', external_id: null, waba_id: null, graph_version: 'v24.0', status: 'disconnected', last_event_at: null, last_error: null, on_phone: false, history_status: null, history_progress: 0, history_at: null },
    { id: chIg, org_id: org, platform: 'instagram', name: 'Instagram', display_id: '@hightech.cba', external_id: null, waba_id: null, graph_version: 'v24.0', status: 'disconnected', last_event_at: null, last_error: null, on_phone: false, history_status: null, history_progress: 0, history_at: null },
  )

  // Chats: un armador que deja la conversación igual que los disparadores de la base.
  const chat = (
    contact: Row, platform: 'whatsapp' | 'instagram', msgs: [dir: 'in' | 'out', body: string | null, agoMs: number, extra?: Row][],
    extra: Row = {}, tags: [string, string][] = [],
  ) => {
    const cid = id('ct')
    db.contacts.push({ id: cid, org_id: org, kind: 'customer', name: null, phone: null, wa_id: null, wa_user_id: null, wa_username: null, merged_into: null, ig_id: null, ig_username: null, email: null, avatar_url: null, notes: null, created_at: ago(30 * D), ...contact })
    const conv: Row = {
      id: id('cv'), org_id: org, channel_id: platform === 'whatsapp' ? chWa : chIg, contact_id: cid, platform, kind: 'customer', supplier_id: null,
      title: null, status: 'open', unread_count: 0, pinned: false, archived: false, muted: false, last_message_at: null, last_message_preview: null,
      last_message_dir: null, last_message_type: null, last_message_status: null, last_inbound_at: null, waiting_since: null, snoozed_until: null,
      ai_mode: null, intent: null, summary: null, reads_lists: false, created_at: ago(30 * D), ...extra,
    }
    for (const [dir, body, t, more] of msgs) {
      const inbound = dir === 'in'
      const m: Row = {
        id: id('m'), org_id: org, conversation_id: conv.id, direction: inbound ? 'inbound' : 'outbound', type: 'text', body, media_url: null,
        media_mime: null, media_meta: null, status: inbound ? 'received' : 'read', external_id: null, reply_to_id: null,
        sender: inbound ? 'customer' : 'user', error: null, created_at: ago(t), ...more,
      }
      db.messages.push(m)
      Object.assign(conv, {
        last_message_at: m.created_at, last_message_preview: m.body ?? '', last_message_dir: m.direction, last_message_type: m.type, last_message_status: m.status,
        unread_count: inbound ? conv.unread_count + 1 : 0,
        last_inbound_at: inbound ? m.created_at : conv.last_inbound_at,
        waiting_since: inbound && conv.kind === 'customer' ? conv.waiting_since ?? m.created_at : inbound ? conv.waiting_since : null,
      })
    }
    if (Date.now() - Date.parse(conv.last_message_at) > 90 * MIN && extra.unread_count === undefined) conv.unread_count = 0
    db.conversations.push(conv)
    for (const [t, source] of tags) db.conversation_tags.push({ conversation_id: conv.id, tag_id: t, org_id: org, source, created_at: conv.last_message_at })
    return { conv, contactId: cid }
  }

  // Proveedores, sus chats y sus listas.
  const sup: Record<string, { id: string; conv: string }> = {}
  for (const [key, name, phone, color, notes, label] of [
    ['tecno', 'Tecno Import', '+5493515550111', 'blue', 'Sellados. Manda la lista por difusión todos los días a las 10.', 'Difusión de WhatsApp'],
    ['ipoint', 'iPoint Mayorista', '+5493515550122', 'purple', 'Ecosistema Apple completo. Comparte una planilla de Google.', 'Difusión de WhatsApp'],
    ['cba', 'CBA Cell', '+5493515550133', 'orange', 'Usados seleccionados, con batería informada.', 'Difusión de WhatsApp'],
    ['zone', 'Apple Zone', '+5493515550144', 'green', 'Sellados y accesorios. Lista por grupo de WhatsApp.', 'Grupo «Apple Zone mayoristas»'],
  ] as const) {
    const sid = id('sup')
    const { conv, contactId } = chat({ name, phone, wa_id: phone.replace(/\D/g, ''), kind: 'supplier' }, 'whatsapp', [], { kind: 'supplier', supplier_id: sid, pinned: key === 'tecno' })
    db.suppliers.push({ id: sid, org_id: org, name, phone, contact_id: contactId, color, default_ownership: 'consignment', notes, is_active: true, created_at: ago(40 * D) })
    db.supplier_sources.push({ id: id('src'), org_id: org, supplier_id: sid, kind: 'whatsapp', conversation_id: conv.id, sheet_url: null, external_ref: null, label, auto_parse: true, is_active: true, last_sync_at: null, last_status: null, created_at: ago(40 * D) })
    sup[key] = { id: sid, conv: conv.id }
  }
  db.supplier_sources.push({ id: id('src'), org_id: org, supplier_id: sup.ipoint.id, kind: 'sheet', conversation_id: null, sheet_url: 'https://docs.google.com/spreadsheets/d/ejemplo', external_ref: null, label: 'Planilla de precios (Google Sheets)', auto_parse: true, is_active: true, last_sync_at: ago(35 * MIN), last_status: '18 productos', created_at: ago(40 * D) })

  const nine = new Date()
  nine.setHours(9, 0, 0, 0)
  for (const list of DEMO_LISTS) {
    const s = sup[list.key]
    const text = list.origin === 'sheet' ? csvToText(list.text) : list.text
    const at = Math.min(nine.getTime() + list.minute * MIN, Date.now() - (150 - list.minute) * 20_000)
    const entries: [string, number][] = [[text, at]]
    if (list.previous) entries.unshift([list.previous, at - D])
    for (const [raw, when] of entries) {
      const parsed = parsePriceList(raw)
      const lid = id('pl')
      const receivedAt = new Date(when).toISOString()
      db.price_lists.push({ id: lid, org_id: org, supplier_id: s.id, source_id: null, origin: list.origin, raw_text: raw, status: 'parsed', parser: 'rules', items_count: parsed.items.length, error: null, received_at: receivedAt, created_at: receivedAt })
      parsed.items.forEach((it, n) => db.price_list_items.push({ id: id('pi'), org_id: org, price_list_id: lid, supplier_id: s.id, position: n + 1, created_at: receivedAt, ...it }))
      if (list.origin === 'whatsapp') {
        const conv = db.conversations.find((c) => c.id === s.conv)!
        db.messages.push({ id: id('m'), org_id: org, conversation_id: conv.id, direction: 'inbound', type: 'text', body: raw, media_url: null, media_mime: null, media_meta: null, status: 'received', external_id: null, reply_to_id: null, sender: 'customer', error: null, created_at: receivedAt })
        Object.assign(conv, { last_message_at: receivedAt, last_message_preview: raw.slice(0, 240), last_message_dir: 'inbound', last_message_type: 'text', last_message_status: 'received', last_inbound_at: receivedAt, unread_count: when === at ? 1 : 0 })
      }
    }
  }

  // Las que pasan por una comunidad las reenvía alguien del local, y el WhatsApp le contesta.
  const reenviada = { media_meta: { forwarded: true } }
  const auto = { sender: 'automation' }
  const zona = DEMO_LISTS.find((l) => l.key === 'zone')!
  const nuevas = parsePriceList(DEMO_UNKNOWN).items.length
  const { conv: deListas } = chat({ name: 'Nacho (depósito)', phone: '+5493515550199', wa_id: '5493515550199' }, 'whatsapp', [
    ['in', zona.text, 58 * MIN, reenviada], ['out', `✅ *Apple Zone* · ${parsePriceList(zona.text).items.length} productos cargados`, 57.9 * MIN, auto],
    ['in', DEMO_UNKNOWN, 16 * MIN, reenviada],
    ['out', `No reconocí de quién es esta lista (${nuevas} productos). Respondeme con el nombre del proveedor y la cargo.`, 15.9 * MIN, auto],
  ], { kind: 'supplier', reads_lists: true, unread_count: 0 })
  db.loose_lists.push({
    id: id('ll'), org_id: org, raw_text: DEMO_UNKNOWN, items_count: nuevas, message_id: db.messages.at(-2)!.id, conversation_id: deListas.id,
    external_ref: null, chat_name: null, status: 'pending', supplier_id: null, received_at: ago(16 * MIN), created_at: ago(16 * MIN),
  })

  // Stock.
  const stock = (title: string, r: Row) =>
    db.stock_items.push({
      id: id('st'), org_id: org, kind: 'device', category: 'iphone', title, model: null, storage: null, color: null, condition: 'new', variant_key: null,
      imei: null, serial: null, battery_health: null, qty: 1, supplier_id: null, ownership: 'consignment', cost_usd: 0, price_usd: 0, status: 'available',
      notes: null, reserved_for: null, sale_id: null, received_at: ago(3 * D), sold_at: null, created_at: ago(3 * D), ...r,
    })
  const T = sup.tecno.id, I = sup.ipoint.id, C = sup.cba.id, Z = sup.zone.id
  stock('iPhone 17 Pro Max 256GB Plata', { model: 'iPhone 17 Pro Max', storage: '256GB', color: 'Plata', variant_key: 'iphone-17-pro-max-256', imei: '356789104512873', supplier_id: T, cost_usd: 1340, price_usd: 1420, received_at: ago(2 * D), status: 'reserved' })
  stock('iPhone 17 Pro Max 256GB Naranja', { model: 'iPhone 17 Pro Max', storage: '256GB', color: 'Naranja', variant_key: 'iphone-17-pro-max-256', imei: '356789104518266', supplier_id: T, cost_usd: 1340, price_usd: 1420, received_at: ago(2 * D) })
  stock('iPhone 17 Pro 256GB Azul', { model: 'iPhone 17 Pro', storage: '256GB', color: 'Azul', variant_key: 'iphone-17-pro-256', imei: '356789104521874', supplier_id: T, cost_usd: 1240, price_usd: 1310, received_at: ago(4 * D) })
  stock('iPhone 17 256GB Azul', { model: 'iPhone 17', storage: '256GB', color: 'Azul', variant_key: 'iphone-17-256', imei: '356789104533061', supplier_id: T, cost_usd: 920, price_usd: 985, received_at: ago(1 * D) })
  stock('iPhone Air 256GB Celeste', { model: 'iPhone Air', storage: '256GB', color: 'Celeste', variant_key: 'iphone-air-256', imei: '356789104540017', supplier_id: Z, cost_usd: 1050, price_usd: 1115, received_at: ago(6 * D) })
  stock('iPhone 16 Pro 256GB Desierto', { model: 'iPhone 16 Pro', storage: '256GB', color: 'Desierto', variant_key: 'iphone-16-pro-256', imei: '353901117620453', supplier_id: Z, cost_usd: 1090, price_usd: 1160 })
  stock('iPhone 16 128GB Blanco', { model: 'iPhone 16', storage: '128GB', color: 'Blanco', variant_key: 'iphone-16-128', imei: '353901117635110', supplier_id: T, cost_usd: 790, price_usd: 855, received_at: ago(5 * D) })
  stock('iPhone 16e 128GB Negro', { model: 'iPhone 16e', storage: '128GB', color: 'Negro', variant_key: 'iphone-16e-128', imei: '353901117641902', supplier_id: I, cost_usd: 590, price_usd: 650, received_at: ago(8 * D) })
  stock('iPhone 15 128GB Rosa', { model: 'iPhone 15', storage: '128GB', color: 'Rosa', variant_key: 'iphone-15-128', imei: '352846110093274', supplier_id: T, ownership: 'own', cost_usd: 700, price_usd: 770, received_at: ago(12 * D) })
  stock('iPhone 15 Pro Max 256GB Natural', { model: 'iPhone 15 Pro Max', storage: '256GB', color: 'Natural', condition: 'used', battery_health: 91, variant_key: 'iphone-15-pro-max-256', imei: '352846110120988', supplier_id: C, cost_usd: 940, price_usd: 1030 })
  stock('iPhone 14 Pro 128GB Violeta', { model: 'iPhone 14 Pro', storage: '128GB', color: 'Violeta', condition: 'used', battery_health: 90, variant_key: 'iphone-14-pro-128', imei: '350291880447215', supplier_id: C, cost_usd: 610, price_usd: 695, received_at: ago(7 * D) })
  stock('iPhone 13 128GB Medianoche', { model: 'iPhone 13', storage: '128GB', color: 'Medianoche', condition: 'used', battery_health: 89, variant_key: 'iphone-13-128', imei: '350291880451672', supplier_id: C, cost_usd: 390, price_usd: 470, received_at: ago(9 * D) })
  stock('iPhone 12 128GB Negro', { model: 'iPhone 12', storage: '128GB', color: 'Negro', condition: 'used', battery_health: 86, variant_key: 'iphone-12-128', imei: '356420105518830', ownership: 'trade_in', cost_usd: 300, price_usd: 380, received_at: ago(6 * D), notes: 'Tomado en parte de pago' })
  stock('iPhone 11 64GB Blanco', { model: 'iPhone 11', storage: '64GB', color: 'Blanco', condition: 'used', battery_health: 84, variant_key: 'iphone-11-64', imei: '356420105523391', ownership: 'trade_in', cost_usd: 215, price_usd: 290, received_at: ago(15 * D), notes: 'Tomado en parte de pago' })
  stock('Apple Watch Series 10 46mm Negro', { category: 'watch', model: 'Apple Watch Series 10 46mm', color: 'Negro', variant_key: 'apple-watch-series-10-46mm', supplier_id: I, cost_usd: 420, price_usd: 480, received_at: ago(10 * D) })
  stock('iPad 11" A16 128GB Plata', { category: 'ipad', model: 'iPad 11" A16', storage: '128GB', color: 'Plata', variant_key: 'ipad-11-a16-128', supplier_id: I, cost_usd: 390, price_usd: 450, received_at: ago(4 * D) })
  stock('AirPods Pro 2', { kind: 'accessory', category: 'airpods', model: 'AirPods Pro 2', variant_key: 'airpods-pro-2', qty: 4, supplier_id: I, cost_usd: 215, price_usd: 275, received_at: ago(4 * D) })
  stock('AirPods 4', { kind: 'accessory', category: 'airpods', model: 'AirPods 4', variant_key: 'airpods-4', qty: 3, supplier_id: I, cost_usd: 140, price_usd: 185, received_at: ago(4 * D) })
  stock('Cargador 20W original', { kind: 'accessory', category: 'accessory', variant_key: 'cargador-20w', qty: 12, ownership: 'own', cost_usd: 22, price_usd: 35, received_at: ago(20 * D) })
  stock('Funda MagSafe transparente', { kind: 'accessory', category: 'accessory', variant_key: 'funda-magsafe', qty: 20, ownership: 'own', cost_usd: 8, price_usd: 20, received_at: ago(20 * D) })
  stock('Vidrio templado', { kind: 'accessory', category: 'accessory', variant_key: 'vidrio-templado', qty: 35, ownership: 'own', cost_usd: 3, price_usd: 10, received_at: ago(20 * D) })
  stock('Cable USB-C 1 m', { kind: 'accessory', category: 'accessory', variant_key: 'cable-usb-c', qty: 15, ownership: 'own', cost_usd: 9, price_usd: 18, received_at: ago(20 * D) })

  // Ventas de 14 días.
  const titles = ['iPhone 16 128GB Negro', 'AirPods Pro 2', 'iPhone 15 Pro 256GB Natural', 'iPhone 17 Pro 256GB Azul', 'iPhone 13 128GB Medianoche', 'iPhone 16e 128GB Blanco', 'Apple Watch Series 10 46mm', 'iPhone 17 256GB Azul', 'iPhone 14 Pro 128GB Violeta', 'iPhone 16 Pro Max 256GB Desierto', 'Funda MagSafe + vidrio templado', 'iPhone 15 128GB Rosa']
  const prices = [855, 275, 930, 1310, 470, 650, 480, 985, 695, 1260, 30, 770]
  const costs = [790, 215, 850, 1240, 390, 590, 420, 920, 610, 1190, 11, 700]
  const sups = [T, I, C, T, C, I, I, T, C, Z, null, T]
  const names = ['Sofía Bustos', 'Marcos Paz', 'Julieta Sosa', 'Ramiro Quiroga', 'Florencia Díaz', 'Bruno Castillo', 'Micaela Ríos', 'Ignacio Vera', 'Carla Benítez', 'Emiliano Torres', 'Paula Acosta', 'Gonzalo Herrera']
  const midnight = new Date()
  midnight.setHours(0, 0, 0, 0)
  for (let i = 0; i < 24; i++) {
    // Las últimas cinco: dos ayer y tres hoy, para que el tablero arranque con movimiento.
    const k = i >= 19 ? [3, 0, 7, 1, 10][i - 19] : (i * 5 + 3) % 12
    const dayN = i >= 21 ? 0 : i >= 19 ? 1 : 13 - Math.floor((i * 13) / 23)
    let when = midnight.getTime() - dayN * D + (10 + ((i * 7) % 9)) * H + ((i * 11) % 50) * MIN
    if (when > Date.now() - 20 * MIN) when = Date.now() - (35 + (23 - i) * 50) * MIN
    const at = new Date(when).toISOString()
    const rate = FX - dayN * 3
    const saleId = id('sale')
    db.sales.push({ id: saleId, org_id: org, number: i + 1, contact_id: null, customer_name: names[k], seller_id: DEMO_USER_ID, seller_name: 'Ignacio', status: 'completed', subtotal_usd: prices[k], discount_usd: 0, discount_reason: null, promo_id: null, total_usd: prices[k], fx_rate: rate, total_ars: Math.round(prices[k] * rate), cost_usd: costs[k], profit_usd: prices[k] - costs[k], conversation_id: null, notes: null, occurred_at: at, voided_at: null, created_at: at })
    const itemId = id('si')
    db.sale_items.push({ id: itemId, org_id: org, sale_id: saleId, stock_item_id: null, supplier_id: sups[k], ownership: sups[k] ? 'consignment' : 'own', title: titles[k], imei: null, qty: 1, unit_price_usd: prices[k], unit_cost_usd: costs[k], discount_usd: 0, total_usd: prices[k], created_at: at })
    if (sups[k]) db.supplier_ledger.push({ id: id('sl'), org_id: org, supplier_id: sups[k], kind: 'consignment_sale', amount_usd: costs[k], sale_id: saleId, sale_item_id: itemId, settlement_id: null, description: `Venta #${i + 1} · ${titles[k]}`, occurred_at: at, created_at: at })
    const usd = i % 4 === 0 || i % 4 === 3
    const account = usd ? aUsd : i % 4 === 1 ? aBank : aMp
    const amount = usd ? prices[k] : Math.round((prices[k] * rate) / 100) * 100
    db.sale_payments.push({ id: id('sp'), org_id: org, sale_id: saleId, account_id: account, method: usd ? 'cash' : 'transfer', currency: usd ? 'USD' : 'ARS', amount, fx_rate: rate, amount_usd: prices[k], surcharge_pct: 0, installments: 1, plan_id: null, reference: null, trade_in_item_id: null, created_at: at })
    db.account_movements.push({ id: id('mv'), org_id: org, account_id: account, amount, amount_usd: prices[k], fx_rate: rate, kind: 'sale', category: null, description: `Venta #${i + 1} · ${names[k]}`, sale_id: saleId, settlement_id: null, transfer_id: null, occurred_at: at, created_at: at })
  }

  // Rendiciones y gastos.
  const settle = (supplier: string, name: string, usd: number, account: string, amount: number, when: number, rate: number | null) => {
    const sid = id('set')
    db.supplier_settlements.push({ id: sid, org_id: org, supplier_id: supplier, amount_usd: usd, account_id: account, currency: rate ? 'ARS' : 'USD', amount, fx_rate: rate, notes: null, occurred_at: ago(when), created_at: ago(when) })
    db.account_movements.push({ id: id('mv'), org_id: org, account_id: account, amount: -amount, amount_usd: -usd, fx_rate: rate, kind: 'settlement', category: 'Proveedores', description: `Rendición a ${name}`, sale_id: null, settlement_id: sid, transfer_id: null, occurred_at: ago(when), created_at: ago(when) })
    db.supplier_ledger.push({ id: id('sl'), org_id: org, supplier_id: supplier, kind: 'settlement', amount_usd: -usd, sale_id: null, sale_item_id: null, settlement_id: sid, description: 'Rendición', occurred_at: ago(when), created_at: ago(when) })
  }
  settle(T, 'Tecno Import', 2400, aUsd, 2400, 5 * D, null)
  settle(C, 'CBA Cell', 1000, aBank, 1673000, 8 * D, 1673)
  for (const [account, amount, category, description, when] of [
    [aBank, 650000, 'Alquiler', 'Alquiler del local', 10 * D], [aMp, 120000, 'Publicidad', 'Publicidad en Instagram', 6 * D],
    [aArs, 48000, 'Varios', 'Bolsas y packaging', 3 * D], [aBank, 900000, 'Sueldos', 'Sueldo vendedor', 11 * D],
  ] as const) {
    db.account_movements.push({ id: id('mv'), org_id: org, account_id: account, amount: -amount, amount_usd: -Math.round((amount / FX) * 100) / 100, fx_rate: FX, kind: 'expense', category, description, sale_id: null, settlement_id: null, transfer_id: null, occurred_at: ago(when), created_at: ago(when) })
  }

  db.promotions.push(
    { id: id('pr'), org_id: org, name: 'Efectivo en dólares', description: '5% de descuento pagando todo en dólares billete', kind: 'percent', value: 5, applies_to: { method: 'cash', currency: 'USD' }, starts_at: null, ends_at: null, is_active: true, created_at: ago(20 * D) },
    { id: id('pr'), org_id: org, name: 'Combo protección', description: 'Funda + vidrio de regalo con tu iPhone sellado', kind: 'amount_usd', value: 30, applies_to: { category: 'iphone', condition: 'new' }, starts_at: null, ends_at: null, is_active: true, created_at: ago(20 * D) },
  )
  db.automations.push(
    { id: id('au'), org_id: org, name: 'Bienvenida fuera de horario', description: 'Avisa cuándo abrimos si escriben con el local cerrado', trigger: { event: 'message_received', outside_hours: true, only_first: true }, actions: [{ type: 'reply', body: '¡Hola! 👋 Ahora estamos cerrados, pero mañana a las 10 te respondemos. Si querés, dejanos qué modelo buscás.' }], is_active: true, runs_count: 14, last_run_at: ago(14 * H) },
    { id: id('au'), org_id: org, name: 'Detectar plan canje', description: 'Etiqueta la conversación cuando preguntan por entregar su equipo', trigger: { event: 'message_received', keywords: ['canje', 'parte de pago', 'entrego mi', 'toman mi'] }, actions: [{ type: 'tag', tag_id: tCanje }], is_active: true, runs_count: 9, last_run_at: ago(70 * MIN) },
    { id: id('au'), org_id: org, name: 'Responder precios con IA', description: 'La IA contesta sola las consultas de precio con la lista del día', trigger: { event: 'message_received', keywords: ['precio', 'cuanto sale', 'cuánto sale'] }, actions: [{ type: 'ai_reply' }], is_active: false, runs_count: 0, last_run_at: null },
  )

  // Chats de clientes.
  chat({ name: 'Agustina Ledesma', phone: '+5493515551201', wa_id: '5493515551201' }, 'whatsapp',
    [['in', 'Hola! Buen día 🙌', 5 * MIN], ['in', 'Tienen el iPhone 16 Pro de 256? En qué colores?', 4 * MIN]],
    { intent: 'consulta_precio', summary: 'Pregunta por iPhone 16 Pro 256 y colores' }, [[tPrecio, 'ai']])
  chat({ name: 'Lautaro Méndez', phone: '+5493515551202', wa_id: '5493515551202' }, 'whatsapp',
    [['in', 'Buenas! Cuánto está el 15 de 128gb?', 27 * MIN], ['in', 'Y en cuotas se puede?', 26 * MIN]],
    { intent: 'cuotas', summary: 'Quiere el iPhone 15 de 128 en cuotas' }, [[tPrecio, 'ai'], [tCuotas, 'ai']])
  chat({ name: 'Martina Roldán', ig_id: '17841400000000001', ig_username: 'marti.roldan' }, 'instagram',
    [['in', 'Holaa vi la publi del 17 pro 😍', 72 * MIN], ['in', 'Toman mi 13 en parte de pago? Es de 128, batería 87%', 70 * MIN]],
    { intent: 'canje', summary: 'Quiere el 17 Pro entregando un iPhone 13', unread_count: 2 }, [[tCanje, 'automation']])
  chat({ name: 'Camila Ferreyra', ig_id: '17841400000000002', ig_username: 'cami.ferreyra' }, 'instagram',
    [['in', 'Precio de los airpods pro 2?', 95 * MIN], ['out', '¡Hola Cami! Los AirPods Pro 2 están USD 275. Los tenemos en stock para retirar hoy 🙌', 88 * MIN], ['in', 'Y si pago en efectivo hay descuento?', 13 * MIN]],
    { intent: 'consulta_precio', summary: 'Pregunta por AirPods Pro 2 y descuento en efectivo' }, [[tPrecio, 'ai']])
  chat({ name: 'Tomás Villalba', phone: '+5493515551203', wa_id: '5493515551203' }, 'whatsapp',
    [['in', 'Hola, el iPhone que les compré la semana pasada no me carga con el cable que vino en la caja', 190 * MIN], ['in', null, 189 * MIN, { type: 'image', media_url: '/demo/cable.svg', media_mime: 'image/svg+xml', media_meta: { width: 800, height: 600 } }]],
    { intent: 'soporte', summary: 'El iPhone que compró no carga con el cable', unread_count: 2 }, [[tSoporte, 'ai']])
  const nico = chat({ name: 'Nicolás Ávila', phone: '+5493515551204', wa_id: '5493515551204' }, 'whatsapp',
    [['in', 'Me guardás el 17 Pro Max plata hasta el sábado?', 21 * H], ['out', 'Dale Nico, te lo reservo con una seña de USD 100. Te paso el alias: hightech.mp', 20.8 * H], ['in', 'Listo, ahí te transferí', 20.5 * H], ['in', null, 20.48 * H, { type: 'image', media_url: '/demo/comprobante.svg', media_mime: 'image/svg+xml', media_meta: { width: 600, height: 800 } }], ['out', 'Recibido 🙌 Queda reservado a tu nombre. Te esperamos el sábado.', 20.2 * H], ['in', null, 48 * MIN, { type: 'audio', media_url: '/demo/voz.wav', media_mime: 'audio/wav', media_meta: { voice: true, duration: 7 } }]],
    { intent: 'compra', summary: 'Reservó el 17 Pro Max plata con seña', pinned: true }, [[tCompra, 'user']])
  db.stock_items[0].reserved_for = nico.contactId
  const sofia = chat({ name: 'Sofía Bustos', phone: '+5493515551205', wa_id: '5493515551205' }, 'whatsapp',
    [['in', 'Hola! Sigue disponible el 16 negro?', 5 * H], ['out', `¡Hola Sofi! Sí, lo tenemos. USD 855 de contado o $ ${Math.round((855 * FX) / 1000).toLocaleString('es-AR')}.000 por transferencia.`, 4.9 * H], ['in', 'Genial, paso en un rato', 4.8 * H], ['out', '¡Gracias por tu compra, Sofi! Cualquier cosa nos escribís 🙌', 2.3 * H, { status: 'delivered' }]],
    { intent: 'compra', summary: 'Compró un iPhone 16 de 128' }, [[tVenta, 'user']])
  for (const s of db.sales.filter((x) => x.customer_name === 'Sofía Bustos')) Object.assign(s, { contact_id: sofia.contactId, conversation_id: sofia.conv.id })
  chat({ name: 'Juan Cruz Pereyra', phone: '+5493515551206', wa_id: '5493515551206' }, 'whatsapp',
    [['in', 'Me pasás la ubicación?', 125 * MIN], ['out', 'Estamos en Av. Colón 1234, local 5. De lunes a sábado de 10 a 20 h 📍', 120 * MIN], ['in', 'Genial, gracias!', 118 * MIN]])
  chat({ name: 'Valentina Gómez', phone: '+5493515551207', wa_id: '5493515551207' }, 'whatsapp',
    [['in', 'Hola, tienen iPad?', 51 * H], ['out', '¡Hola Valen! Sí, tenemos el iPad 11" de 128 GB a USD 450. ¿Lo querés para estudiar o para trabajar?', 50.8 * H]],
    { intent: 'consulta_precio' })
  chat({ name: 'Franco Luna', phone: '+5493515551208', wa_id: '5493515551208' }, 'whatsapp',
    [['in', 'Buenas, tenés usados? Busco algo hasta 500 dólares', 49 * H]], { intent: 'consulta_precio' }, [[tPrecio, 'ai']])
  chat({ name: 'Lucía Moyano', ig_id: '17841400000000003', ig_username: 'lu.moyano' }, 'instagram',
    [['in', 'Hacen envíos a Río Cuarto?', 28 * H], ['out', '¡Hola Lu! Sí, enviamos a todo el país por correo con seguro. A Río Cuarto llega en 24 a 48 h.', 27.7 * H], ['in', 'Buenísimo, gracias!! 🙏', 27.5 * H]])


  // Seguimientos: gente que preguntó, le contestamos y no escribió más.
  const toque = (c: { conv: Row }, anchorAgo: number, step: number, lastTouchAgo: number | null) => {
    const msgs = db.messages.filter((m) => m.conversation_id === c.conv.id && m.direction === 'outbound')
    db.follow_ups.push({
      id: id('sg'), org_id: org, conversation_id: c.conv.id, status: 'active', anchor_message_id: msgs[0]?.id ?? null, anchor_at: ago(anchorAgo),
      step, touches: step, last_touch_at: lastTouchAgo === null ? null : ago(lastTouchAgo), last_touch_message_id: null, next_at: null, claimed_at: null,
      reason: null, ended_at: null, created_at: ago(anchorAgo), updated_at: ago(lastTouchAgo ?? anchorAgo),
    })
  }
  const ia = { sender: 'ai' }
  toque(chat({ name: 'Rocío Maldonado', phone: '+5493515551209', wa_id: '5493515551209' }, 'whatsapp',
    [['in', 'Hola! Cuánto sale el 16 pro de 256?', 4.4 * H], ['out', `¡Hola Ro! El iPhone 16 Pro de 256 GB está USD 1.160, o $ ${Math.round((1160 * FX) / 1000).toLocaleString('es-AR')}.000 por transferencia. Lo tenemos en Desierto para retirar hoy 🙌`, 4.2 * H]],
    { intent: 'consulta_precio', summary: 'Pregunta por el iPhone 16 Pro de 256' }, [[tPrecio, 'ai']]), 4.2 * H, 0, null)
  toque(chat({ name: 'Joaquín Peralta', phone: '+5493515551210', wa_id: '5493515551210' }, 'whatsapp',
    [['in', 'Buenas, toman un 14 en parte de pago por el 17?', 22.4 * H], ['out', 'Sí, lo tomamos. El iPhone 17 de 256 GB está USD 985. ¿Qué batería tiene el tuyo y en qué estado está?', 22.2 * H], ['out', '¡Hola Joaquín! ¿Pudiste ver lo que te pasé del iPhone 17? Cualquier duda te la respondo por acá.', 19 * H, ia]],
    { intent: 'canje', summary: 'Quiere el 17 entregando un iPhone 14' }, [[tCanje, 'automation']]), 22.2 * H, 1, 19 * H)
  toque(chat({ name: 'Milagros Cáceres', ig_id: '17841400000000004', ig_username: 'mili.caceres' }, 'instagram',
    [['in', 'Tenés el apple watch series 10?', 75 * H], ['out', '¡Hola Mili! Sí, el Apple Watch Series 10 de 46 mm está USD 480. ¿Lo buscás en negro?', 74.8 * H], ['out', '¡Hola Milagros! ¿Llegaste a ver lo que te mandé del Apple Watch Series 10? Si te quedó alguna duda, decime.', 71 * H, ia], ['out', '¡Hola Milagros! ¿Cómo venís con el Apple Watch Series 10? Si te falta algún dato para decidir, decime y te lo paso.', 54 * H, ia]],
    { intent: 'consulta_precio', summary: 'Pregunta por el Apple Watch Series 10' }, [[tPrecio, 'ai']]), 74.8 * H, 2, 54 * H)
  toque(chat({ name: 'Bruno Arce', phone: '+5493515551211', wa_id: '5493515551211' }, 'whatsapp',
    // Lo de hace dos meses ya estaba en el celular del local: vino el texto, no los archivos.
    [['in', 'Buenas! Impecable el iPhone 13, gracias', 64 * D], ['in', 'Así quedó con la funda', 64 * D - 4 * MIN, { type: 'image', media_meta: { on_phone: true } }], ['out', null, 64 * D - 20 * MIN, { type: 'audio', media_meta: { on_phone: true } }],
      ['in', 'Hola, precio del macbook air?', 46 * MIN], ['out', '¡Hola Bruno! La MacBook Air 13" M4 de 16/256 está USD 1.150. ¿La querés para estudiar o para trabajar?', 40 * MIN]],
    { intent: 'consulta_precio', summary: 'Pregunta por la MacBook Air' }, [[tPrecio, 'ai']]), 40 * MIN, 0, null)
  // Lo que ya pasó, para ver cómo vienen: contestaron, compraron o no hubo caso.
  ;(['replied', 'won', 'done', 'replied', 'replied', 'done', 'won', 'replied', 'done', 'replied', 'done'] as const).forEach((status, i) => {
    const when = (3 + i * 2) * D
    db.follow_ups.push({
      id: id('sg'), org_id: org, conversation_id: db.conversations[i % 8].id, status, anchor_message_id: null, anchor_at: ago(when + 5 * H), step: 1 + (i % 3),
      touches: 1 + (i % 3), last_touch_at: ago(when), last_touch_message_id: null, next_at: null, claimed_at: null,
      reason: status === 'won' ? 'Compró' : status === 'replied' ? 'Contestó' : 'Sin respuesta', ended_at: ago(when - 2 * H), created_at: ago(when + 5 * H), updated_at: ago(when - 2 * H),
      ...(status === 'won' ? { usd: i === 1 ? 985 : 855 } : {}),
    })
  })

  // Turnos: los de hoy (lo que ya pasó, vino o no vino) y los de la semana.
  const TZ = 'America/Argentina/Cordoba'
  const today = dayKey(Date.now(), TZ)
  const who = (name: string) => {
    const ct = db.contacts.find((c) => c.name === name)
    const cv = ct && db.conversations.find((c) => c.contact_id === ct.id)
    return { contact_id: ct?.id ?? null, conversation_id: cv?.id ?? null }
  }
  // Los días del local (de lunes a sábado): el domingo cerrado no lleva turnos.
  const openDay = (offset: number) => {
    let d = today
    let left = Math.abs(offset)
    const step = offset < 0 ? -1 : 1
    while (new Date(zoned(d, '12:00', TZ)).getUTCDay() === 0) d = addDays(d, 1)
    while (left > 0) {
      d = addDays(d, step)
      if (new Date(zoned(d, '12:00', TZ)).getUTCDay() !== 0) left -= 1
    }
    return d
  }
  const turno = (dayOffset: number, hhmm: string, minutes: number, service: string, extra: Row) => {
    const start = zoned(openDay(dayOffset), hhmm, TZ)
    const past = start < Date.now()
    db.appointments.push({
      id: id('tu'), org_id: org, service, title: null, product: null, customer_name: null, customer_phone: null,
      starts_at: new Date(start).toISOString(), ends_at: new Date(start + minutes * MIN).toISOString(),
      status: past ? 'done' : 'confirmed', source: 'staff', hold_until: null, customer_confirmed_at: null, notified_at: ago(2 * D),
      reminded_day_at: null, reminded_hours_at: null, reminder_claimed_at: null, reminder_note: null, notes: null, assigned_to: null,
      cancel_reason: null, created_by: DEMO_USER_ID, created_at: ago(3 * D), updated_at: ago(3 * D), contact_id: null, conversation_id: null,
      ...extra,
    })
  }
  turno(0, '11:00', 20, 'retiro', { ...who('Sofía Bustos'), product: 'iPhone 16 128GB Negro', customer_confirmed_at: ago(26 * H) })
  turno(0, '12:30', 30, 'tecnico', { customer_name: 'Rubén Oviedo', customer_phone: '+5493515551299', product: 'iPhone 12: no carga', status: Date.now() > zoned(today, '12:30', TZ) ? 'no_show' : 'confirmed' })
  turno(0, '16:00', 30, 'canje', { ...who('Martina Roldán'), product: 'iPhone 17 Pro 256GB · entrega su 13', customer_confirmed_at: ago(5 * H), reminded_day_at: ago(20 * H) })
  turno(0, '17:30', 20, 'retiro', { ...who('Agustina Ledesma'), product: 'iPhone 16 Pro 256GB Desierto', source: 'customer', customer_confirmed_at: ago(3 * MIN) })
  turno(0, '19:00', 30, 'tecnico', { ...who('Tomás Villalba'), product: 'Revisar carga y cable', notes: 'Trae la caja y el cable original.' })
  turno(1, '10:30', 30, 'visita', { ...who('Lautaro Méndez'), product: 'iPhone 15 128GB en cuotas', status: 'pending', source: 'customer', hold_until: new Date(Date.now() + 12 * MIN).toISOString(), notified_at: null })
  turno(1, '15:00', 20, 'visita', { ...who('Camila Ferreyra'), product: 'AirPods Pro 2' })
  turno(1, '18:00', 30, 'visita', { ...who('Rocío Maldonado'), product: 'iPhone 16 Pro 256GB', customer_confirmed_at: ago(40 * MIN) })
  turno(2, '11:30', 20, 'retiro', { ...who('Nicolás Ávila'), product: 'iPhone 17 Pro Max 256GB Plata (reservado)', customer_confirmed_at: ago(20 * H), notes: 'Dejó seña de USD 100.' })
  turno(3, '17:00', 30, 'canje', { ...who('Joaquín Peralta'), product: 'iPhone 17 256GB · entrega su 14' })
  turno(-1, '18:30', 30, 'visita', { ...who('Franco Luna'), product: 'Usados hasta USD 500', status: 'no_show' })

  // Una tasación y un presupuesto que ya salieron.
  const marti = who('Martina Roldán')
  db.appraisals.push({
    id: id('ta'), org_id: org, ...marti, category: 'iphone', model: 'iPhone 13', storage: '128GB', color: 'Medianoche', battery: 87,
    answers: { pantalla: 'detalles', tapa: 'impecable', marco: 'detalles', bateria: 87, biometria: 'anda', camaras: 'anda', extras: ['caja'] },
    base_usd: 330, offer_usd: 305, grade: 'A', status: 'sent', created_by: DEMO_USER_ID, created_at: ago(65 * MIN),
  })
  db.quotes.push({
    id: id('pr'), org_id: org, number: 1, ...marti, message_id: null, customer_name: 'Martina Roldán',
    items: [{ key: 'q1', title: 'iPhone 17 Pro 256GB', detail: 'Azul profundo · Sellado', category: 'iphone', model: 'iPhone 17 Pro', color: 'Azul profundo', condition: 'new', qty: 1, unitUsd: 1310, variantKey: 'iphone-17-pro-256' }],
    trade_in: { title: 'iPhone 13 128GB', detail: 'Batería 87 % · Muy bueno', valueUsd: 305, model: 'iPhone 13', category: 'iphone', color: 'Medianoche' },
    discount_usd: 0, total_usd: 1005, fx_rate: FX, total_ars: Math.round((1005 * FX) / 100) * 100, template: 'keynote', options: {},
    valid_until: new Date(Date.now() + 23 * H).toISOString(), status: 'sent', created_by: DEMO_USER_ID, created_at: ago(60 * MIN), updated_at: ago(60 * MIN),
  })

  return db
}
