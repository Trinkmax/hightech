/* eslint-disable @typescript-eslint/no-explicit-any */
// =============================================================================
// Modo demo: un Supabase de mentira, en memoria.
//
// /demo abre fonOS con datos de ejemplo SIN cuenta y sin tocar la base: sirve
// para mostrarle el sistema a alguien y para diseñar pantallas. Este archivo
// imita la parte de supabase-js que usa la app (from/select/insert/update/
// delete con filtros, rpc, canales de tiempo real y auth) sobre tablas en
// memoria. Las vistas y las RPC de negocio se calculan acá con las mismas
// reglas que las de Postgres (ver supabase/migrations).
// =============================================================================

import { agendaConfig } from '@/lib/domain/agenda'
import { COLUMNS } from './columns'
import { buildDemoDb, DEMO_ORG_ID, DEMO_USER_ID, type DemoDb } from './fixtures'

type Row = Record<string, any>
type Listener = (payload: { eventType: 'INSERT' | 'UPDATE' | 'DELETE'; new: Row; old: Row; table: string }) => void

const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `d-${Math.random().toString(16).slice(2)}-${Date.now().toString(16)}`
const nowIso = () => new Date().toISOString()
const ok = <T,>(data: T) => ({ data, error: null })
const fail = (message: string, code = 'P0001', hint?: string) => ({ data: null, error: { message, code, ...(hint ? { hint } : {}) } })
const dayAR = (iso: string) => new Date(Date.parse(iso) - 3 * 3_600_000).toISOString().slice(0, 10)

class FakeDb {
  t: DemoDb
  listeners = new Map<string, Set<Listener>>()

  constructor() {
    this.t = buildDemoDb()
  }

  emit(table: string, eventType: 'INSERT' | 'UPDATE' | 'DELETE', row: Row, old: Row = {}) {
    // Como en la base: el aviso llega después de la respuesta.
    setTimeout(() => this.listeners.get(table)?.forEach((l) => l({ eventType, new: row, old, table })), 30)
  }

  /** Lo que la base arrastra sola al borrar una ficha: sus charlas y lo que cuelga de ellas. Las ventas quedan. */
  dropContact(contactId: string) {
    const t = this.t as unknown as Record<string, Row[]>
    const chats = new Set(t.conversations.filter((c) => c.contact_id === contactId).map((c) => c.id))
    const drop = (table: string, gone: (r: Row) => boolean) => {
      const out = (t[table] ?? []).filter(gone)
      t[table] = (t[table] ?? []).filter((r) => !gone(r))
      for (const r of out) this.emit(table, 'DELETE', {}, r)
    }
    for (const table of ['messages', 'conversation_tags', 'ai_drafts', 'follow_ups']) drop(table, (r) => chats.has(r.conversation_id))
    // Como en la base: sus turnos, tasaciones y presupuestos se van con la ficha.
    for (const table of ['appointments', 'appraisals', 'quotes']) drop(table, (r) => r.contact_id === contactId)
    drop('conversations', (r) => chats.has(r.id))
    for (const s of t.sales) {
      if (s.contact_id === contactId) s.contact_id = null
      if (chats.has(s.conversation_id)) s.conversation_id = null
    }
  }

  // ── Vistas ────────────────────────────────────────────────────────────────
  rows(table: string): Row[] {
    const t = this.t as unknown as Record<string, Row[]>
    switch (table) {
      case 'thread_messages':
        return t.messages
      case 'account_balances':
        return t.accounts.map((a) => {
          const ms = t.account_movements.filter((m) => m.account_id === a.id)
          return {
            ...a,
            balance: Number(a.opening_balance) + ms.reduce((s, m) => s + Number(m.amount), 0),
            movements_count: ms.length,
            last_movement_at: ms.map((m) => m.occurred_at).sort().at(-1) ?? null,
          }
        })
      case 'supplier_balances':
        return t.suppliers.map((s) => {
          const ledger = t.supplier_ledger.filter((l) => l.supplier_id === s.id)
          const stock = t.stock_items.filter(
            (x) => x.supplier_id === s.id && x.ownership === 'consignment' && ['available', 'reserved', 'service'].includes(x.status),
          )
          const lists = t.price_lists.filter((p) => p.supplier_id === s.id && p.status === 'parsed')
          return {
            ...s,
            balance_usd: ledger.reduce((a, l) => a + Number(l.amount_usd), 0),
            last_ledger_at: ledger.map((l) => l.occurred_at).sort().at(-1) ?? null,
            consigned_units: stock.reduce((a, x) => a + x.qty, 0),
            consigned_value_usd: stock.reduce((a, x) => a + x.qty * Number(x.cost_usd), 0),
            last_list_at: lists.map((l) => l.received_at).sort().at(-1) ?? null,
            lists_count: lists.length,
          }
        })
      case 'supplier_offers': {
        // Como la vista: valen las listas del último día de cada proveedor; de cada
        // producto (variante + estado) manda la lista más nueva que lo nombra.
        const out: Row[] = []
        for (const s of t.suppliers) {
          const lists = t.price_lists.filter((p) => p.supplier_id === s.id && p.status === 'parsed')
          if (lists.length === 0) continue
          const lastDay = lists.map((l) => dayAR(l.received_at)).sort().at(-1)
          const ids = new Map(lists.filter((l) => dayAR(l.received_at) === lastDay).map((l) => [l.id, l]))
          const winner = new Map<string, string>()
          const seen = new Set<string>()
          const items = t.price_list_items
            .filter((i) => ids.has(i.price_list_id))
            .sort((a, b) => Date.parse(ids.get(b.price_list_id)!.received_at) - Date.parse(ids.get(a.price_list_id)!.received_at) || a.position - b.position)
          for (const i of items) {
            const product = `${i.variant_key}|${i.condition}`
            if (!winner.has(product)) winner.set(product, i.price_list_id)
            if (winner.get(product) !== i.price_list_id) continue
            const k = `${product}|${(i.colors ?? []).join(',')}|${i.battery ?? ''}`
            if (seen.has(k)) continue
            seen.add(k)
            const l = ids.get(i.price_list_id)!
            out.push({ ...i, received_at: l.received_at, origin: l.origin })
          }
        }
        return out
      }
      case 'fx_daily': {
        const groups = new Map<string, Row[]>()
        for (const r of t.fx_readings) {
          const k = `${r.kind}|${r.region}|${dayAR(r.quoted_at)}`
          groups.set(k, [...(groups.get(k) ?? []), r])
        }
        return [...groups.entries()].map(([k, rs]) => {
          const [kind, region, day] = k.split('|')
          const sorted = rs.slice().sort((a, b) => Date.parse(a.quoted_at) - Date.parse(b.quoted_at))
          return {
            source: 'infodolar', kind, region, day,
            max_sell: Math.max(...rs.map((r) => Number(r.sell))),
            min_sell: Math.min(...rs.map((r) => Number(r.sell))),
            max_buy: Math.max(...rs.map((r) => Number(r.buy))),
            close_sell: Number(sorted.at(-1)!.sell),
            readings: rs.length,
            last_at: sorted.at(-1)!.quoted_at,
          }
        })
      }
      default:
        return t[table] ?? []
    }
  }

  /** Lo que PostgREST resuelve con «tabla(*)» en el select. */
  expand(table: string, row: Row, select: string): Row {
    const t = this.t as unknown as Record<string, Row[]>
    if (table === 'conversations' && select.includes('contact:')) {
      return {
        ...row,
        contact: t.contacts.find((c) => c.id === row.contact_id) ?? null,
        tags: t.conversation_tags
          .filter((x) => x.conversation_id === row.id)
          .map((x) => ({ source: x.source, tag: t.tags.find((g) => g.id === x.tag_id) }))
          .filter((x) => x.tag),
      }
    }
    if (table === 'memberships' && select.includes('org:')) {
      return { ...row, org: t.organizations.find((o) => o.id === row.org_id) ?? null }
    }
    if (table === 'sales' && select.includes('items:')) {
      return {
        ...row,
        items: t.sale_items.filter((i) => i.sale_id === row.id),
        payments: t.sale_payments.filter((p) => p.sale_id === row.id),
      }
    }
    if (table === 'purchase_orders' && select.includes('items:')) {
      return { ...row, items: t.purchase_order_items.filter((i) => i.order_id === row.id) }
    }
    if (table === 'appointments' && select.includes('contact:')) {
      return { ...row, contact: t.contacts.find((c) => c.id === row.contact_id) ?? null }
    }
    return row
  }

  /** ¿Cuántos turnos vivos se pisan con ese rango? (como fonos_private.appointment_busy) */
  busy(org: string, starts: number, ends: number, except?: string): number {
    const now = Date.now()
    return this.t.appointments.filter((a) =>
      a.org_id === org && a.id !== except && Date.parse(a.starts_at) < ends && Date.parse(a.ends_at) > starts &&
      (a.status === 'confirmed' || (a.status === 'pending' && (!a.hold_until || Date.parse(a.hold_until) > now)))).length
  }
  capacity(org: string): number {
    return agendaConfig(this.t.organizations.find((o) => o.id === org)?.settings?.agenda).capacity
  }

  // ── Lo que en la base hacen los disparadores ──────────────────────────────
  afterInsert(table: string, row: Row) {
    if (table === 'sales') {
      for (const f of this.liveFollowUps((c) => c.contact_id === row.contact_id || c.id === row.conversation_id)) this.endFollowUp(f, 'won', 'Compró')
      return
    }
    if (table !== 'messages') return
    this.followUpOnMessage(row)
    const c = this.t.conversations.find((x) => x.id === row.conversation_id)
    if (!c) return
    if (c.last_message_at && Date.parse(c.last_message_at) > Date.parse(row.created_at)) return
    const old = { ...c }
    const inbound = row.direction === 'inbound'
    Object.assign(c, {
      last_message_at: row.created_at,
      last_message_preview: (row.body ?? '').slice(0, 240),
      last_message_dir: row.direction,
      last_message_type: row.type,
      last_message_status: row.status,
      unread_count: inbound ? c.unread_count + 1 : ['user', 'ai'].includes(row.sender) || (c.reads_lists && row.sender === 'automation') ? 0 : c.unread_count,
      last_inbound_at: inbound ? row.created_at : c.last_inbound_at,
      waiting_since:
        // Un aviso automático no es una respuesta (igual que en la base).
        inbound && c.kind === 'customer' ? c.waiting_since ?? row.created_at : !inbound && ['user', 'ai'].includes(row.sender) ? null : c.waiting_since,
      snoozed_until: inbound ? null : c.snoozed_until,
      status: inbound ? 'open' : c.status,
    })
    this.emit('conversations', 'UPDATE', c, old)
  }

  // Los seguimientos, igual que los disparadores de fonos_12_seguimientos.
  private liveFollowUps(match: (c: Row) => boolean): Row[] {
    return this.t.follow_ups.filter((f) => {
      const c = ['active', 'paused'].includes(f.status) && this.t.conversations.find((x) => x.id === f.conversation_id)
      return !!c && match(c)
    })
  }
  private endFollowUp(f: Row, status: string, reason: string) {
    Object.assign(f, { status, reason, ended_at: nowIso(), claimed_at: null })
    this.emit('follow_ups', 'UPDATE', f)
  }
  private followUpOnMessage(m: Row) {
    if (m.type === 'system' || m.sender === 'system' || Date.parse(m.created_at) < Date.now() - 86_400_000) return
    const f = this.liveFollowUps((c) => c.id === m.conversation_id)[0]
    if (m.direction === 'inbound') {
      if (f) this.endFollowUp(f, f.touches > 0 ? 'replied' : 'stopped', 'Contestó')
      return
    }
    if (f && f.claimed_at && Date.parse(f.claimed_at) > Date.now() - 300_000) {
      Object.assign(f, { touches: f.touches + 1, last_touch_at: m.created_at, last_touch_message_id: m.id, claimed_at: null, next_at: null })
      this.emit('follow_ups', 'UPDATE', f)
      return
    }
    if (!['user', 'ai'].includes(m.sender)) return
    if (f) {
      Object.assign(f, { anchor_message_id: m.id, anchor_at: m.created_at })
      this.emit('follow_ups', 'UPDATE', f)
      return
    }
    const c = this.t.conversations.find((x) => x.id === m.conversation_id)
    const org = this.t.organizations.find((o) => o.id === m.org_id)
    if (c?.kind === 'customer' && !c.archived && c.last_inbound_at && org?.settings?.followups?.enabled) {
      this.insert('follow_ups', { org_id: m.org_id, conversation_id: c.id, anchor_message_id: m.id, anchor_at: m.created_at })
    }
  }

  insert(table: string, payload: Row | Row[]): Row[] {
    const t = this.t as unknown as Record<string, Row[]>
    t[table] ??= []
    const out: Row[] = []
    for (const p of Array.isArray(payload) ? payload : [payload]) {
      const row: Row = { id: uid(), created_at: nowIso(), ...DEFAULTS[table], ...p }
      if ('updated_at' in (DEFAULTS[table] ?? {})) row.updated_at = row.created_at
      // Lo que en la base es «default now()».
      if (table === 'stock_items' && !row.received_at) row.received_at = row.created_at
      // Lo que pone el disparador quote_number.
      if (table === 'quotes') row.number = Math.max(0, ...t.quotes.filter((q) => q.org_id === row.org_id).map((q) => q.number)) + 1
      t[table].push(row)
      out.push(row)
      this.afterInsert(table, row)
      this.emit(table, 'INSERT', row)
    }
    return out
  }
}

const DEFAULTS: Record<string, Row> = {
  follow_ups: {
    status: 'active', step: 0, touches: 0, last_touch_at: null, last_touch_message_id: null, next_at: null, claimed_at: null, reason: null, ended_at: null, updated_at: null,
  },
  messages: { type: 'text', status: 'sent', sender: 'user', body: null, media_url: null, media_meta: null, error: null },
  conversations: {
    kind: 'customer', status: 'open', unread_count: 0, pinned: false, archived: false, muted: false, last_message_at: null,
    reads_lists: false,
    last_message_preview: null, last_inbound_at: null, waiting_since: null, snoozed_until: null, intent: null, summary: null,
    supplier_id: null, title: null, ai_mode: null,
  },
  contacts: { kind: 'customer', name: null, phone: null, wa_id: null, wa_user_id: null, wa_username: null, merged_into: null, ig_id: null, ig_username: null, avatar_url: null, notes: null },
  stock_items: {
    kind: 'device', category: 'iphone', condition: 'new', qty: 1, ownership: 'consignment', status: 'available', cost_usd: 0,
    price_usd: 0, imei: null, battery_health: null, supplier_id: null, notes: null, sale_id: null, sold_at: null, reserved_for: null,
    model: null, storage: null, color: null, variant_key: null,
    // La base lo completa sola con now(); acá lo pone insert() (ver abajo).
    received_at: null,
  },
  suppliers: { color: 'blue', default_ownership: 'consignment', is_active: true, notes: null, phone: null, contact_id: null },
  account_movements: { amount_usd: null, fx_rate: null, category: null, description: null, sale_id: null, settlement_id: null, transfer_id: null },
  accounts: { kind: 'cash', currency: 'ARS', color: 'blue', opening_balance: 0, is_active: true, sort: 9, holder: null, alias: null, cbu: null },
  purchase_orders: { status: 'draft', total_usd: 0, message_text: null, notes: null, sent_at: null, updated_at: null },
  purchase_order_items: { qty: 1, unit_price_usd: 0, note: null, color: null, offer_id: null, variant_key: null },
  supplier_sources: { auto_parse: true, is_active: true, last_sync_at: null, last_status: null, conversation_id: null, sheet_url: null, external_ref: null, label: null },
  tags: { color: 'blue', sort: 9, slug: null },
  quick_replies: { sort: 9, shortcut: null },
  promotions: { kind: 'percent', value: 0, applies_to: {}, is_active: true, starts_at: null, ends_at: null, description: null },
  payment_plans: { installments: 1, surcharge_pct: 0, is_active: true, sort: 9, account_id: null },
  automations: { trigger: {}, actions: [], is_active: true, runs_count: 0, last_run_at: null, description: null },
  channels: { graph_version: 'v24.0', status: 'disconnected', external_id: null, display_id: null, waba_id: null, last_event_at: null, last_error: null },
  conversation_tags: { source: 'user' },
  appointments: {
    service: 'visita', title: null, product: null, customer_name: null, customer_phone: null, status: 'confirmed', source: 'staff', hold_until: null,
    customer_confirmed_at: null, notified_at: null, reminded_day_at: null, reminded_hours_at: null, reminder_claimed_at: null, reminder_note: null,
    notes: null, assigned_to: null, cancel_reason: null, created_by: DEMO_USER_ID, contact_id: null, conversation_id: null, updated_at: null,
  },
  appraisals: { status: 'sent', answers: {}, storage: null, color: null, battery: null, grade: null, contact_id: null, conversation_id: null, created_by: DEMO_USER_ID },
  quotes: {
    status: 'sent', items: [], trade_in: null, discount_usd: 0, template: 'caja', options: {}, valid_until: null, message_id: null, customer_name: null,
    contact_id: null, conversation_id: null, fx_rate: null, total_ars: null, created_by: DEMO_USER_ID, updated_at: null,
  },
  calendar_feeds: { label: null, hint: null, last_used_at: null, revoked_at: null, user_id: DEMO_USER_ID, token_hash: 'demo' },
}

// ── El armador de consultas (lo mínimo de PostgREST) ─────────────────────────
class Query implements PromiseLike<{ data: any; error: any }> {
  private filters: ((r: Row) => boolean)[] = []
  private orders: [string, boolean, boolean][] = []
  private max: number | null = null
  private skip = 0
  private mode: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select'
  private payload: any = null
  private one: 'single' | 'maybe' | null = null
  private sel = '*'
  private returning = false

  constructor(private db: FakeDb, private table: string) {}

  select(s = '*') {
    this.sel = s
    if (this.mode !== 'select') this.returning = true
    return this
  }
  insert(p: any) { this.mode = 'insert'; this.payload = p; return this }
  upsert(p: any) { this.mode = 'upsert'; this.payload = p; return this }
  update(p: any) { this.mode = 'update'; this.payload = p; return this }
  delete() { this.mode = 'delete'; return this }
  eq(c: string, v: any) { this.filters.push((r) => r[c] === v); return this }
  neq(c: string, v: any) { this.filters.push((r) => r[c] !== v); return this }
  in(c: string, v: any[]) { this.filters.push((r) => v.includes(r[c])); return this }
  is(c: string, v: any) { this.filters.push((r) => (v === null ? r[c] === null || r[c] === undefined : r[c] === v)); return this }
  not(c: string, op: string, v: any) {
    this.filters.push((r) => (op === 'is' ? !(v === null ? r[c] === null || r[c] === undefined : r[c] === v) : op === 'in' ? !String(v).includes(String(r[c])) : r[c] !== v))
    return this
  }
  gt(c: string, v: any) { this.filters.push((r) => r[c] > v); return this }
  gte(c: string, v: any) { this.filters.push((r) => r[c] >= v); return this }
  lt(c: string, v: any) { this.filters.push((r) => r[c] < v); return this }
  lte(c: string, v: any) { this.filters.push((r) => r[c] <= v); return this }
  ilike(c: string, pattern: string) {
    const needle = pattern.replace(/%/g, '').toLowerCase()
    this.filters.push((r) => String(r[c] ?? '').toLowerCase().includes(needle))
    return this
  }
  order(c: string, o: { ascending?: boolean; nullsFirst?: boolean } = {}) {
    this.orders.push([c, o.ascending !== false, o.nullsFirst === true])
    return this
  }
  limit(n: number) { this.max = n; return this }
  /** Como en PostgREST: filas de `from` a `to`, las dos incluidas. */
  range(from: number, to: number) { this.skip = from; this.max = to - from + 1; return this }
  single() { this.one = 'single'; return this }
  maybeSingle() { this.one = 'maybe'; return this }

  private run(): { data: any; error: any } {
    const t = this.db.t as unknown as Record<string, Row[]>
    const match = (r: Row) => this.filters.every((f) => f(r))
    let rows: Row[]

    // Como PostgREST: escribir una columna que la tabla no tiene es un error, no se ignora.
    if (this.mode !== 'select' && this.mode !== 'delete') {
      const known = COLUMNS[this.table]
      for (const p of Array.isArray(this.payload) ? this.payload : [this.payload]) {
        const bad = known && Object.keys(p ?? {}).find((k) => !known.includes(k))
        if (bad) {
          console.error(`[demo] «${this.table}» no tiene la columna «${bad}»`)
          return fail(`Could not find the '${bad}' column of '${this.table}' in the schema cache`, 'PGRST204')
        }
      }
    }

    if (this.mode === 'insert') {
      rows = this.db.insert(this.table, this.payload)
    } else if (this.mode === 'upsert') {
      rows = []
      for (const p of Array.isArray(this.payload) ? this.payload : [this.payload]) {
        const pk = this.table === 'conversation_tags' ? ['conversation_id', 'tag_id'] : this.table === 'ai_drafts' ? ['conversation_id'] : ['id']
        const found = (t[this.table] ?? []).find((r) => pk.every((k) => r[k] === p[k]))
        if (found) {
          const old = { ...found }
          Object.assign(found, p)
          this.db.emit(this.table, 'UPDATE', found, old)
          rows.push(found)
        } else rows.push(...this.db.insert(this.table, p))
      }
    } else if (this.mode === 'update') {
      rows = (t[this.table] ?? []).filter(match)
      for (const r of rows) {
        const old = { ...r }
        Object.assign(r, this.payload)
        if ('updated_at' in r) r.updated_at = nowIso()
        this.db.emit(this.table, 'UPDATE', r, old)
      }
    } else if (this.mode === 'delete') {
      rows = (t[this.table] ?? []).filter(match)
      t[this.table] = (t[this.table] ?? []).filter((r) => !match(r))
      for (const r of rows) {
        this.db.emit(this.table, 'DELETE', {}, r)
        if (this.table === 'contacts') this.db.dropContact(r.id)
      }
    } else {
      rows = this.db.rows(this.table).filter(match)
      for (const [c, asc, nullsFirst] of this.orders.slice().reverse()) {
        rows = rows.slice().sort((a, b) => {
          const x = a[c]
          const y = b[c]
          if (x == null && y == null) return 0
          if (x == null) return nullsFirst ? -1 : 1
          if (y == null) return nullsFirst ? 1 : -1
          return (x < y ? -1 : x > y ? 1 : 0) * (asc ? 1 : -1)
        })
      }
      if (this.skip) rows = rows.slice(this.skip)
      if (this.max !== null) rows = rows.slice(0, this.max)
    }

    if (this.mode !== 'select' && !this.returning) return ok(null)
    const out = rows.map((r) => structuredClone(this.db.expand(this.table, r, this.sel)))
    if (this.one === 'single') return out.length === 1 ? ok(out[0]) : fail('No se encontró la fila', 'PGRST116')
    if (this.one === 'maybe') return ok(out[0] ?? null)
    return ok(out)
  }

  then<A = { data: any; error: any }, B = never>(
    resolve?: ((v: { data: any; error: any }) => A | PromiseLike<A>) | null,
    reject?: ((e: any) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return new Promise<{ data: any; error: any }>((res) => setTimeout(() => res(this.run()), 60 + Math.random() * 90)).then(resolve, reject)
  }
}

// ── Las RPC de negocio ───────────────────────────────────────────────────────
function fxCurrent(db: FakeDb, org: string): Row | null {
  const o = db.t.organizations.find((x) => x.id === org)
  if (!o) return null
  const cfg = o.settings?.fx ?? {}
  const kind = cfg.kind ?? 'blue'
  const region = cfg.region ?? 'cordoba'
  const rs = db.t.fx_readings.filter((r) => r.kind === kind && r.region === region).sort((a, b) => Date.parse(a.quoted_at) - Date.parse(b.quoted_at))
  if (rs.length === 0) return { rate: cfg.manual ?? null, base: cfg.manual ?? null, mode: cfg.mode ?? 'max_dia', kind, region, quote_day: null, day_max: null, day_min: null, last: null, last_at: null, prev_close: null, readings: 0 }
  const last = rs.at(-1)!
  const day = dayAR(last.quoted_at)
  const today = rs.filter((r) => dayAR(r.quoted_at) === day)
  const prev = rs.filter((r) => dayAR(r.quoted_at) < day)
  const prevDay = prev.length ? dayAR(prev.at(-1)!.quoted_at) : null
  const mx = Math.max(...today.map((r) => Number(r.sell)))
  const mode = cfg.mode ?? 'max_dia'
  const base = mode === 'manual' ? Number(cfg.manual ?? mx) : mode === 'ultimo' ? Number(last.sell) : mx
  return {
    rate: Math.round((base * (1 + Number(cfg.adjust_pct ?? 0) / 100) + Number(cfg.adjust_abs ?? 0)) * 100) / 100,
    base, mode, kind, region, quote_day: day, day_max: mx, day_min: Math.min(...today.map((r) => Number(r.sell))),
    last: Number(last.sell), last_at: last.quoted_at,
    prev_close: prevDay ? Math.max(...prev.filter((r) => dayAR(r.quoted_at) === prevDay).map((r) => Number(r.sell))) : null,
    readings: today.length,
  }
}

function dashboard(db: FakeDb, org: string): Row {
  const t = db.t
  const today = dayAR(nowIso())
  const sales = t.sales.filter((s) => s.org_id === org && s.status === 'completed')
  const agg = (rows: Row[]) => ({
    count: rows.length,
    total_usd: rows.reduce((a, s) => a + Number(s.total_usd), 0),
    profit_usd: rows.reduce((a, s) => a + Number(s.profit_usd), 0),
  })
  const dayOf = (offset: number) => dayAR(new Date(Date.now() - offset * 86_400_000).toISOString())
  const month = today.slice(0, 7)
  const prevMonth = new Date(Date.parse(`${month}-01T12:00:00Z`) - 86_400_000).toISOString().slice(0, 7)
  const series = Array.from({ length: 14 }, (_, i) => {
    const d = dayOf(13 - i)
    const rows = sales.filter((s) => dayAR(s.occurred_at) === d)
    return { d, total: agg(rows).total_usd, profit: agg(rows).profit_usd, n: rows.length }
  })
  const stock = t.stock_items.filter((s) => s.org_id === org && ['available', 'reserved'].includes(s.status))
  const monthSales = sales.filter((s) => dayAR(s.occurred_at).startsWith(month))
  const top = new Map<string, { title: string; units: number; total_usd: number }>()
  for (const i of t.sale_items.filter((x) => monthSales.some((s) => s.id === x.sale_id))) {
    const e = top.get(i.title) ?? { title: i.title, units: 0, total_usd: 0 }
    e.units += i.qty
    e.total_usd += Number(i.total_usd)
    top.set(i.title, e)
  }
  const cash = new Map<string, number>()
  for (const a of db.rows('account_balances').filter((x) => x.is_active)) cash.set(a.currency, (cash.get(a.currency) ?? 0) + a.balance)
  return {
    today: agg(sales.filter((s) => dayAR(s.occurred_at) === today)),
    yesterday: agg(sales.filter((s) => dayAR(s.occurred_at) === dayOf(1))),
    month: agg(monthSales),
    prev_month: agg(sales.filter((s) => dayAR(s.occurred_at).startsWith(prevMonth))),
    series,
    waiting: t.conversations.filter((c) => c.waiting_since && !c.archived && c.kind === 'customer').length,
    unread: t.conversations.filter((c) => !c.archived).reduce((a, c) => a + c.unread_count, 0),
    stock: {
      units: stock.filter((s) => s.kind === 'device').reduce((a, s) => a + s.qty, 0),
      cost_usd: stock.reduce((a, s) => a + s.qty * Number(s.cost_usd), 0),
      price_usd: stock.reduce((a, s) => a + s.qty * Number(s.price_usd), 0),
      consigned_units: stock.filter((s) => s.kind === 'device' && s.ownership === 'consignment').reduce((a, s) => a + s.qty, 0),
      own_units: stock.filter((s) => s.kind === 'device' && s.ownership !== 'consignment').reduce((a, s) => a + s.qty, 0),
      own_cost_usd: stock.filter((s) => s.ownership !== 'consignment').reduce((a, s) => a + s.qty * Number(s.cost_usd), 0),
    },
    supplier_debt_usd: t.supplier_ledger.reduce((a, l) => a + Number(l.amount_usd), 0),
    cash: [...cash.entries()].map(([currency, balance]) => ({ currency, balance })),
    top: [...top.values()].sort((a, b) => b.units - a.units || b.total_usd - a.total_usd).slice(0, 5),
    recent: sales.slice().sort((a, b) => Date.parse(b.occurred_at) - Date.parse(a.occurred_at)).slice(0, 6),
  }
}

function createSale(db: FakeDb, p: Row) {
  const t = db.t
  const org = p.org_id
  const items: Row[] = p.items ?? []
  if (items.length === 0) return fail('La venta no tiene productos')
  const fx = Number(p.fx_rate ?? 0)
  const number = Math.max(0, ...t.sales.map((s) => s.number)) + 1
  let subtotal = 0
  let cost = 0
  const resolved: Row[] = []
  for (const it of items) {
    const qty = Math.max(1, Number(it.qty ?? 1))
    const price = Number(it.unit_price_usd ?? 0)
    const disc = Number(it.discount_usd ?? 0)
    if (it.stock_item_id) {
      const st = t.stock_items.find((s) => s.id === it.stock_item_id)
      if (!st) return fail('Un producto ya no está en el stock')
      if (!['available', 'reserved'].includes(st.status) || st.qty < qty) return fail(`«${st.title}» ya no está disponible`)
      resolved.push({ st, qty, price, disc, cost: Number(st.cost_usd), title: it.title || st.title, supplier_id: st.supplier_id, ownership: st.ownership, imei: st.imei })
      cost += qty * Number(st.cost_usd)
    } else {
      const c = Number(it.unit_cost_usd ?? 0)
      resolved.push({ st: null, qty, price, disc, cost: c, title: it.title || 'Producto', supplier_id: it.supplier_id ?? null, ownership: it.supplier_id ? 'consignment' : 'own', imei: it.imei ?? null })
      cost += qty * c
    }
    subtotal += qty * price - disc
  }
  const total = Math.max(0, subtotal - Number(p.discount_usd ?? 0))
  let paid = 0
  for (const pay of p.payments ?? []) {
    if (pay.method === 'trade_in') { paid += Number(pay.amount_usd ?? pay.amount ?? 0); continue }
    const acc = t.accounts.find((a) => a.id === pay.account_id)
    if (!acc) return fail('Elegí a qué cuenta entra cada cobro')
    const sur = Number(pay.surcharge_pct ?? 0)
    const rate = Number(pay.fx_rate ?? fx)
    paid += pay.amount_usd != null ? Number(pay.amount_usd) : acc.currency === 'ARS' ? Number(pay.amount) / rate / (1 + sur / 100) : Number(pay.amount) / (1 + sur / 100)
  }
  if (paid < total - 1) return fail(`Faltan cobrar USD ${(total - paid).toFixed(2)}`)

  let contact = p.contact_id ?? null
  const name = (p.customer_name ?? '').trim() || (contact ? t.contacts.find((c) => c.id === contact)?.name : null) || null
  if (!contact && name) contact = db.insert('contacts', { org_id: org, name, phone: p.customer_phone ?? null })[0].id
  const at = nowIso()
  const sale = db.insert('sales', {
    org_id: org, number, contact_id: contact, customer_name: name, seller_id: DEMO_USER_ID, seller_name: 'Vos', status: 'completed',
    subtotal_usd: subtotal, discount_usd: Number(p.discount_usd ?? 0), discount_reason: p.discount_reason ?? null, promo_id: p.promo_id ?? null,
    total_usd: total, fx_rate: fx, total_ars: Math.round(total * fx), cost_usd: cost, profit_usd: total - cost,
    conversation_id: p.conversation_id ?? null, notes: p.notes ?? null, occurred_at: at, voided_at: null,
  })[0]
  for (const r of resolved) {
    const item = db.insert('sale_items', {
      org_id: org, sale_id: sale.id, stock_item_id: r.st?.id ?? null, supplier_id: r.supplier_id, ownership: r.ownership, title: r.title,
      imei: r.imei, qty: r.qty, unit_price_usd: r.price, unit_cost_usd: r.cost, discount_usd: r.disc, total_usd: r.qty * r.price - r.disc,
    })[0]
    if (r.st) {
      const old = { ...r.st }
      if (r.st.kind === 'accessory') r.st.qty -= r.qty
      else Object.assign(r.st, { status: 'sold', sold_at: at, sale_id: sale.id, qty: 0, reserved_for: null })
      db.emit('stock_items', 'UPDATE', r.st, old)
    }
    if (r.ownership === 'consignment' && r.supplier_id && r.cost > 0) {
      db.insert('supplier_ledger', { org_id: org, supplier_id: r.supplier_id, kind: 'consignment_sale', amount_usd: r.qty * r.cost, sale_id: sale.id, sale_item_id: item.id, settlement_id: null, description: `Venta #${number} · ${r.title}`, occurred_at: at })
    }
  }
  for (const pay of p.payments ?? []) {
    const rate = Number(pay.fx_rate ?? fx)
    if (pay.method === 'trade_in') {
      const ti = pay.trade_in ?? {}
      const usd = Number(pay.amount_usd ?? pay.amount ?? 0)
      const unit = db.insert('stock_items', {
        org_id: org, title: ti.title || 'Equipo en parte de pago', model: ti.model ?? null, storage: ti.storage ?? null, color: ti.color ?? null,
        condition: 'used', variant_key: ti.variant_key ?? null, imei: ti.imei ?? null, battery_health: ti.battery_health ?? null,
        ownership: 'trade_in', cost_usd: usd, price_usd: Number(ti.price_usd ?? usd), notes: `Tomado en parte de pago · Venta #${number}`, received_at: at,
      })[0]
      db.insert('sale_payments', { org_id: org, sale_id: sale.id, account_id: null, method: 'trade_in', currency: 'USD', amount: usd, fx_rate: rate, amount_usd: usd, surcharge_pct: 0, installments: 1, plan_id: null, reference: null, trade_in_item_id: unit.id })
      continue
    }
    const acc = t.accounts.find((a) => a.id === pay.account_id)!
    const sur = Number(pay.surcharge_pct ?? 0)
    const amount = Number(pay.amount ?? 0)
    if (amount <= 0) continue
    const usd = pay.amount_usd != null ? Number(pay.amount_usd) : acc.currency === 'ARS' ? amount / rate / (1 + sur / 100) : amount / (1 + sur / 100)
    db.insert('sale_payments', { org_id: org, sale_id: sale.id, account_id: acc.id, method: pay.method ?? 'cash', currency: acc.currency, amount, fx_rate: rate, amount_usd: Math.round(usd * 100) / 100, surcharge_pct: sur, installments: pay.installments ?? 1, plan_id: pay.plan_id ?? null, reference: pay.reference ?? null, trade_in_item_id: null })
    db.insert('account_movements', { org_id: org, account_id: acc.id, amount, amount_usd: acc.currency === 'ARS' ? Math.round((amount / rate) * 100) / 100 : amount, fx_rate: rate, kind: 'sale', description: `Venta #${number}${name ? ` · ${name}` : ''}`, sale_id: sale.id, occurred_at: at })
  }
  return ok({ id: sale.id, number, total_usd: total, total_ars: Math.round(total * fx), profit_usd: total - cost, contact_id: contact })
}

function rpc(db: FakeDb, name: string, a: Row): { data: any; error: any } {
  const t = db.t
  switch (name) {
    case 'fx_current': {
      const row = fxCurrent(db, a.p_org)
      return ok(row ? [row] : [])
    }
    case 'dashboard':
      return ok(dashboard(db, a.p_org))
    case 'create_sale':
      return createSale(db, a.p)
    case 'void_sale': {
      const s = t.sales.find((x) => x.id === a.p_sale)
      if (!s || s.status === 'voided') return fail('La venta ya estaba anulada')
      for (const i of t.sale_items.filter((x) => x.sale_id === s.id && x.stock_item_id)) {
        const st = t.stock_items.find((x) => x.id === i.stock_item_id)
        if (!st) continue
        if (st.kind === 'accessory') st.qty += i.qty
        else Object.assign(st, { status: 'available', sold_at: null, sale_id: null, qty: 1 })
        db.emit('stock_items', 'UPDATE', st)
      }
      for (const m of t.account_movements.filter((x) => x.sale_id === s.id && x.kind === 'sale')) {
        db.insert('account_movements', { ...m, id: uid(), amount: -m.amount, amount_usd: -m.amount_usd, description: `Anulación venta #${s.number}`, occurred_at: nowIso() })
      }
      for (const l of t.supplier_ledger.filter((x) => x.sale_id === s.id && x.kind === 'consignment_sale')) {
        db.insert('supplier_ledger', { ...l, id: uid(), kind: 'adjustment', amount_usd: -l.amount_usd, description: `Anulación venta #${s.number}`, occurred_at: nowIso() })
      }
      // Lo que se había tomado en parte de pago vuelve a su dueño.
      for (const pay of t.sale_payments.filter((x) => x.sale_id === s.id && x.trade_in_item_id)) {
        const st = t.stock_items.find((x) => x.id === pay.trade_in_item_id)
        if (!st || st.status !== 'available') continue
        Object.assign(st, { status: 'returned', notes: [st.notes, 'Devuelto: venta anulada'].filter(Boolean).join(' · ') })
        db.emit('stock_items', 'UPDATE', st)
      }
      const reason = String(a.p_reason ?? '').trim()
      Object.assign(s, { status: 'voided', voided_at: nowIso(), notes: [s.notes, `Anulada${reason ? `: ${reason}` : ''}`].filter(Boolean).join(' · ') })
      db.emit('sales', 'UPDATE', s)
      return ok(null)
    }
    case 'settle_supplier': {
      const acc = t.accounts.find((x) => x.id === a.p_account)
      const sup = t.suppliers.find((x) => x.id === a.p_supplier)
      if (!acc || !sup) return fail('Elegí de qué cuenta sale la plata')
      if (!(a.p_amount_usd > 0)) return fail('El monto a rendir tiene que ser mayor a cero')
      const at = nowIso()
      const s = db.insert('supplier_settlements', { org_id: a.p_org, supplier_id: sup.id, amount_usd: a.p_amount_usd, account_id: acc.id, currency: acc.currency, amount: a.p_amount ?? a.p_amount_usd, fx_rate: a.p_fx_rate ?? null, notes: a.p_notes ?? null, occurred_at: at })[0]
      db.insert('account_movements', { org_id: a.p_org, account_id: acc.id, amount: -(a.p_amount ?? a.p_amount_usd), amount_usd: -a.p_amount_usd, fx_rate: a.p_fx_rate ?? null, kind: 'settlement', category: 'Proveedores', description: `Rendición a ${sup.name}`, settlement_id: s.id, occurred_at: at })
      db.insert('supplier_ledger', { org_id: a.p_org, supplier_id: sup.id, kind: 'settlement', amount_usd: -a.p_amount_usd, sale_id: null, settlement_id: s.id, description: `Rendición${a.p_notes ? ` · ${a.p_notes}` : ''}`, occurred_at: at })
      return ok(s.id)
    }
    case 'transfer_between_accounts': {
      const f = t.accounts.find((x) => x.id === a.p_from)
      const to = t.accounts.find((x) => x.id === a.p_to)
      if (!f || !to || f.id === to.id) return fail('Elegí dos cuentas distintas')
      if (!(a.p_amount_from > 0) || !(a.p_amount_to > 0)) return fail('Los montos tienen que ser mayores a cero')
      const id = uid()
      const at = nowIso()
      const usd = f.currency !== 'ARS' ? a.p_amount_from : to.currency !== 'ARS' ? a.p_amount_to : a.p_amount_from / (fxCurrent(db, a.p_org)?.rate ?? 1)
      const rate = f.currency === 'ARS' && to.currency !== 'ARS' ? a.p_amount_from / a.p_amount_to : f.currency !== 'ARS' && to.currency === 'ARS' ? a.p_amount_to / a.p_amount_from : null
      db.insert('account_movements', { org_id: a.p_org, account_id: f.id, amount: -a.p_amount_from, amount_usd: -usd, fx_rate: rate, kind: 'transfer', description: a.p_note || `Pase a ${to.name}`, transfer_id: id, occurred_at: at })
      db.insert('account_movements', { org_id: a.p_org, account_id: to.id, amount: a.p_amount_to, amount_usd: usd, fx_rate: rate, kind: 'transfer', description: a.p_note || `Pase desde ${f.name}`, transfer_id: id, occurred_at: at })
      return ok(id)
    }
    case 'ingest_price_list': {
      const items: Row[] = (a.p_items ?? []).filter((i: Row) => i.variant_key && i.variant_label && (i.price_usd != null || i.price_ars != null))
      const list = db.insert('price_lists', { org_id: a.p_org, supplier_id: a.p_supplier, source_id: a.p_source ?? null, origin: a.p_origin ?? 'manual', raw_text: a.p_raw ?? null, status: items.length ? 'parsed' : 'failed', parser: a.p_parser ?? 'rules', items_count: items.length, error: null, received_at: a.p_received_at ?? nowIso() })[0]
      items.forEach((i, n) =>
        db.insert('price_list_items', { org_id: a.p_org, price_list_id: list.id, supplier_id: a.p_supplier, raw_line: i.raw_line ?? null, category: i.category || 'other', model: i.model ?? null, storage: i.storage ?? null, colors: i.colors ?? [], condition: i.condition ?? 'new', battery: i.battery ?? null, variant_key: i.variant_key, variant_label: i.variant_label, price_usd: i.price_usd ?? null, price_ars: i.price_ars ?? null, notes: i.notes ?? null, position: n + 1 }))
      // Una lista nueva que repite al menos la mitad de una anterior del mismo día la reemplaza.
      if (items.length) {
        const mine = new Set(items.map((i) => `${i.variant_key}|${i.condition ?? 'new'}`))
        for (const prev of t.price_lists) {
          if (prev.id === list.id || prev.supplier_id !== a.p_supplier || prev.status !== 'parsed') continue
          if (dayAR(prev.received_at) !== dayAR(list.received_at) || Date.parse(prev.received_at) > Date.parse(list.received_at)) continue
          const theirs = new Set(t.price_list_items.filter((i) => i.price_list_id === prev.id).map((i) => `${i.variant_key}|${i.condition}`))
          const keys = new Set([...theirs].map((k) => k.split('|')[0]))
          const repeated = new Set([...theirs].filter((k) => mine.has(k)).map((k) => k.split('|')[0]))
          if (keys.size && repeated.size / keys.size >= 0.5) {
            prev.status = 'ignored'
            prev.error = 'Reemplazada por una lista más nueva del mismo día'
          }
        }
      }
      return ok(list.id)
    }
    case 'pending_conversations':
      return ok(
        t.conversations
          .filter((c) => c.org_id === a.p_org && c.waiting_since && !c.archived && c.kind === 'customer')
          .sort((x, y) => Date.parse(x.waiting_since) - Date.parse(y.waiting_since))
          .map((c) => {
            const ct = t.contacts.find((x) => x.id === c.contact_id) ?? {}
            const sales = t.sales.filter((s) => s.contact_id === c.contact_id && s.status === 'completed')
            return {
              id: c.id, platform: c.platform, waiting_since: c.waiting_since, last_inbound_at: c.last_inbound_at, snoozed_until: c.snoozed_until,
              intent: c.intent, summary: c.summary, unread_count: c.unread_count,
              contact: { id: ct.id, name: ct.name, phone: ct.phone, ig_username: ct.ig_username, avatar_url: ct.avatar_url },
              tags: t.conversation_tags.filter((x) => x.conversation_id === c.id).map((x) => t.tags.find((g) => g.id === x.tag_id)).filter(Boolean),
              purchases: sales.length,
              spent_usd: sales.reduce((s, x) => s + Number(x.total_usd), 0),
              draft: t.ai_drafts.find((d) => d.conversation_id === c.id && d.based_on_message_at === c.last_inbound_at)?.body ?? null,
              thread: t.messages.filter((m) => m.conversation_id === c.id).sort((x, y) => Date.parse(x.created_at) - Date.parse(y.created_at)).slice(-14),
            }
          }),
      )
    case 'follow_ups_board':
      return ok(
        t.follow_ups
          .filter((f) => f.org_id === a.p_org && ['active', 'paused'].includes(f.status))
          .sort((x, y) => Date.parse(x.anchor_at) - Date.parse(y.anchor_at))
          .map((f) => {
            const c = t.conversations.find((x) => x.id === f.conversation_id)!
            const ct = t.contacts.find((x) => x.id === c.contact_id) ?? {}
            const sales = t.sales.filter((s) => s.contact_id === c.contact_id && s.status === 'completed')
            return {
              id: f.id, conversation_id: f.conversation_id, status: f.status, step: f.step, touches: f.touches, anchor_at: f.anchor_at,
              last_touch_at: f.last_touch_at, next_at: f.next_at, created_at: f.created_at,
              conversation: {
                id: c.id, platform: c.platform, kind: c.kind, archived: c.archived, waiting_since: null, last_inbound_at: c.last_inbound_at, snoozed_until: null,
                intent: c.intent, summary: c.summary, unread_count: c.unread_count, draft: null, channel_id: c.channel_id ?? null, ai_mode: c.ai_mode ?? null,
                contact: { id: ct.id, name: ct.name, phone: ct.phone, ig_username: ct.ig_username, avatar_url: ct.avatar_url },
                tags: t.conversation_tags.filter((x) => x.conversation_id === c.id).map((x) => t.tags.find((g) => g.id === x.tag_id)).filter(Boolean),
                purchases: sales.length, spent_usd: sales.reduce((s, x) => s + Number(x.total_usd), 0),
                thread: t.messages.filter((m) => m.conversation_id === c.id).sort((x, y) => Date.parse(x.created_at) - Date.parse(y.created_at)).slice(-14),
              },
            }
          }),
      )
    case 'follow_up_stats': {
      const since = Date.now() - Number(a.p_days ?? 30) * 86_400_000
      const rows = t.follow_ups.filter((f) => f.org_id === a.p_org && f.touches > 0 && f.last_touch_at && Date.parse(f.last_touch_at) > since)
      const won = rows.filter((f) => f.status === 'won')
      return ok({
        people: rows.length, touches: rows.reduce((s, f) => s + f.touches, 0), replied: rows.filter((f) => ['replied', 'won'].includes(f.status)).length,
        won: won.length, won_usd: won.reduce((s, f) => s + Number(f.usd ?? 0), 0),
      })
    }
    case 'claim_follow_up':
    case 'touch_by_hand': {
      const f = t.follow_ups.find((x) => x.id === a.p_id && x.step === a.p_step && x.status === 'active')
      if (!f) return ok(false)
      if (name === 'claim_follow_up') Object.assign(f, { step: f.step + 1, claimed_at: nowIso() })
      else Object.assign(f, { step: f.step + 1, touches: f.touches + 1, last_touch_at: nowIso(), next_at: null })
      db.emit('follow_ups', 'UPDATE', f)
      return ok(true)
    }
    case 'plan_follow_up': {
      const c = t.conversations.find((x) => x.id === a.p_conversation && x.kind === 'customer')
      if (!c) return fail('No encontramos ese chat')
      if (a.p_at && Date.parse(a.p_at) < Date.now() - 60_000) return fail('Elegí un momento que todavía no pasó')
      const live = t.follow_ups.find((f) => f.conversation_id === c.id && ['active', 'paused'].includes(f.status))
      if (live) {
        Object.assign(live, { status: 'active', next_at: a.p_at ?? null })
        db.emit('follow_ups', 'UPDATE', live)
        return ok(live.id)
      }
      const sent = t.messages.filter((m) => m.conversation_id === c.id && m.direction === 'outbound').at(-1)
      return ok(db.insert('follow_ups', { org_id: c.org_id, conversation_id: c.id, anchor_message_id: sent?.id ?? null, anchor_at: sent?.created_at ?? nowIso(), next_at: a.p_at ?? null })[0].id)
    }
    case 'add_member': {
      // En el demo no hay cuentas de verdad: se suma cualquier mail que parezca uno.
      const email = String(a.p_email ?? '').trim().toLowerCase()
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail('Revisá el mail: no parece válido')
      if (t.memberships.some((m) => m.org_id === a.p_org && m.email === email)) return fail('Esa persona ya es parte del equipo')
      const m = { org_id: a.p_org, user_id: uid(), role: a.p_role ?? 'seller', display_name: email.split('@')[0], email, created_at: nowIso() }
      t.memberships.push(m)
      db.emit('memberships', 'INSERT', m)
      return ok({ user_id: m.user_id, role: m.role, display_name: m.display_name, email })
    }
    case 'book_appointment': {
      const p = a.p ?? {}
      const starts = Date.parse(p.starts_at)
      if (!Number.isFinite(starts)) return fail('Faltan el día y la hora del turno')
      const minutes = Math.min(720, Math.max(5, Number(p.minutes ?? 30)))
      const ends = starts + minutes * 60_000
      if (!p.force && db.busy(p.org_id, starts, ends) >= db.capacity(p.org_id)) return fail('Ese horario ya está ocupado', 'P0001', 'ocupado')
      const row = db.insert('appointments', {
        org_id: p.org_id, contact_id: p.contact_id ?? null, conversation_id: p.conversation_id ?? null, service: p.service || 'visita',
        title: p.title ?? null, product: p.product?.trim() || null, customer_name: p.customer_name?.trim() || null, customer_phone: p.customer_phone?.trim() || null,
        starts_at: new Date(starts).toISOString(), ends_at: new Date(ends).toISOString(), status: p.status ?? 'confirmed', source: p.source ?? 'staff',
        hold_until: p.hold_minutes ? new Date(Date.now() + Number(p.hold_minutes) * 60_000).toISOString() : null,
        customer_confirmed_at: p.customer_confirmed ? nowIso() : null, notes: p.notes?.trim() || null,
      })[0]
      return ok(structuredClone(row))
    }
    case 'move_appointment': {
      const x = t.appointments.find((r) => r.id === a.p_id)
      if (!x) return fail('No encontramos ese turno')
      if (['cancelled', 'done', 'no_show'].includes(x.status)) return fail('Ese turno ya no se puede mover')
      const starts = Date.parse(a.p_starts)
      const span = a.p_minutes ? Number(a.p_minutes) * 60_000 : Date.parse(x.ends_at) - Date.parse(x.starts_at)
      if (!a.p_force && db.busy(x.org_id, starts, starts + span, x.id) >= db.capacity(x.org_id)) return fail('Ese horario ya está ocupado', 'P0001', 'ocupado')
      const old = { ...x }
      Object.assign(x, {
        starts_at: new Date(starts).toISOString(), ends_at: new Date(starts + span).toISOString(), hold_until: null, customer_confirmed_at: null,
        notified_at: null, reminded_day_at: null, reminded_hours_at: null, reminder_claimed_at: null, reminder_note: null, updated_at: nowIso(),
      })
      db.emit('appointments', 'UPDATE', x, old)
      return ok(structuredClone(x))
    }
    case 'create_calendar_feed':
      return ok(`cal_demo${uid().replace(/-/g, '').slice(0, 24)}`)
    case 'secrets_status':
      return ok([])
    case 'set_secret':
    case 'create_organization':
    case 'seed_demo':
    case 'clear_org_data':
      return fail('En el modo demo esto no se guarda. Creá tu cuenta para usarlo de verdad.')
    case 'create_api_key':
      return ok('fonos_demo_0000000000000000000000000000')
    default:
      return fail(`RPC «${name}» no disponible en el modo demo`)
  }
}

let singleton: FakeDb | null = null
/** La base en memoria del modo demo (una sola por pestaña). */
export function demoDb(): FakeDb {
  singleton ??= new FakeDb()
  return singleton
}
export type { FakeDb }

export function createFakeClient() {
  const db = demoDb()
  const session = {
    access_token: 'demo',
    user: { id: DEMO_USER_ID, email: 'demo@fonos.app', user_metadata: { full_name: 'Demo' } },
  }
  const client = {
    __demo: db,
    from: (table: string) => new Query(db, table),
    rpc: (name: string, args: Row = {}) =>
      new Promise<{ data: any; error: any }>((res) => setTimeout(() => res(rpc(db, name, args)), 80 + Math.random() * 120)),
    channel: () => {
      const mine: [string, Listener][] = []
      const ch = {
        on(_type: string, f: { table: string }, cb: Listener) {
          mine.push([f.table, cb])
          return ch
        },
        subscribe() {
          for (const [table, cb] of mine) {
            if (!db.listeners.has(table)) db.listeners.set(table, new Set())
            db.listeners.get(table)!.add(cb)
          }
          return ch
        },
        unsubscribe() {
          for (const [table, cb] of mine) db.listeners.get(table)?.delete(cb)
        },
      }
      return ch
    },
    removeChannel: async (ch: { unsubscribe: () => void }) => ch.unsubscribe(),
    auth: {
      getSession: async () => ({ data: { session }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      signOut: async () => {
        try {
          sessionStorage.removeItem('fonos-demo')
        } catch {
          // modo privado
        }
        // Salir del demo necesita recargar: el modo se decide al cargar la página.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.href = '/login'
        return { error: null }
      },
      signInWithPassword: async () => ({ data: null, error: { message: 'demo' } }),
    },
    // No hay depósito en el demo: «subir» siempre sale bien y los archivos se ven desde la memoria.
    storage: {
      from: () => ({
        createSignedUrl: async () => ({ data: null, error: { message: 'demo' } }),
        upload: async (path: string) => ({ data: { path }, error: null }),
        remove: async (paths: string[]) => ({ data: paths.map((name) => ({ name })), error: null }),
      }),
    },
  }
  return client
}

export { DEMO_ORG_ID }
