// Los tipos de las filas de `fonos` que usa la app (ver supabase/migrations).

import type { FollowUpSettings } from '@/lib/chats/followups'
import type { AgendaSettings } from '@/lib/domain/agenda'
import type { PricingSettings } from '@/lib/domain/pricing'
import type { QuoteDraft, QuoteSettings } from '@/lib/domain/presupuesto'
import type { TradeAnswers, TradeInSettings } from '@/lib/domain/tasacion'

export type Role = 'owner' | 'admin' | 'seller'
export type Currency = 'ARS' | 'USD' | 'USDT'
export type Condition = 'new' | 'used' | 'cpo' | 'openbox'
export type Ownership = 'consignment' | 'own' | 'trade_in'
export type Platform = 'whatsapp' | 'instagram'
export type SysColor =
  | 'blue' | 'green' | 'red' | 'orange' | 'yellow' | 'mint' | 'teal' | 'cyan' | 'indigo' | 'purple' | 'pink' | 'brown' | 'gray'

export interface FxSettings {
  mode?: 'max_dia' | 'ultimo' | 'manual'
  kind?: string
  region?: string
  adjust_pct?: number
  adjust_abs?: number
  manual?: number | null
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

export interface AiSettings {
  enabled?: boolean
  mode?: 'suggest' | 'auto'
  tone?: string
  model?: string
  model_parse?: string
  instructions?: string
  auto_tag?: boolean
}

export interface OrgSettings {
  fx?: FxSettings
  pricing?: PricingSettings
  business?: BusinessSettings
  ai?: AiSettings
  followups?: FollowUpSettings
  agenda?: AgendaSettings
  tradein?: TradeInSettings
  quotes?: QuoteSettings
}

export interface Org {
  id: string
  name: string
  slug: string | null
  logo_url: string | null
  timezone: string
  settings: OrgSettings
  created_at: string
}

export interface Membership {
  org_id: string
  user_id: string
  role: Role
  display_name: string | null
  email: string | null
  created_at: string
}

export interface FxCurrent {
  rate: number | null
  base: number | null
  mode: 'max_dia' | 'ultimo' | 'manual'
  kind: string
  region: string
  quote_day: string | null
  day_max: number | null
  day_min: number | null
  last: number | null
  last_at: string | null
  prev_close: number | null
  readings: number | null
}

export interface FxDaily {
  kind: string
  region: string
  day: string
  max_sell: number | null
  min_sell: number | null
  max_buy: number | null
  close_sell: number | null
  readings: number
  last_at: string
}

export interface Account {
  id: string
  org_id: string
  name: string
  kind: 'cash' | 'bank' | 'wallet' | 'crypto'
  currency: Currency
  holder: string | null
  alias: string | null
  cbu: string | null
  color: SysColor
  opening_balance: number
  is_active: boolean
  sort: number
  created_at: string
}

export interface AccountBalance extends Account {
  balance: number
  movements_count: number
  last_movement_at: string | null
}

export interface Movement {
  id: string
  org_id: string
  account_id: string
  amount: number
  amount_usd: number | null
  fx_rate: number | null
  kind: 'sale' | 'settlement' | 'expense' | 'income' | 'transfer' | 'adjustment'
  category: string | null
  description: string | null
  sale_id: string | null
  settlement_id: string | null
  transfer_id: string | null
  occurred_at: string
  created_at: string
}

export interface Contact {
  id: string
  org_id: string
  name: string | null
  phone: string | null
  wa_id: string | null
  /** Su id de usuario de WhatsApp y su @: quien usa nombre de usuario puede no mostrar el número. */
  wa_user_id: string | null
  wa_username: string | null
  ig_id: string | null
  ig_username: string | null
  email: string | null
  avatar_url: string | null
  notes: string | null
  kind: 'customer' | 'supplier' | 'other'
  /** Era la misma persona que otra ficha: todo lo suyo pasó ahí. Esta no se muestra. */
  merged_into: string | null
  created_at: string
}

/** Una lista que llegó sin saberse de qué proveedor es (reenviada, o por un puente). */
export interface LooseList {
  id: string
  org_id: string
  raw_text: string
  items_count: number
  message_id: string | null
  conversation_id: string | null
  external_ref: string | null
  chat_name: string | null
  status: 'pending' | 'done' | 'dismissed'
  supplier_id: string | null
  received_at: string
  created_at: string
}

export interface Supplier {
  id: string
  org_id: string
  name: string
  phone: string | null
  contact_id: string | null
  color: SysColor
  default_ownership: 'consignment' | 'own'
  notes: string | null
  is_active: boolean
  created_at: string
}

export interface SupplierBalance extends Supplier {
  balance_usd: number
  last_ledger_at: string | null
  consigned_units: number
  consigned_value_usd: number
  last_list_at: string | null
  lists_count: number
}

export interface SupplierSource {
  id: string
  org_id: string
  supplier_id: string
  kind: 'whatsapp' | 'sheet' | 'manual' | 'api'
  conversation_id: string | null
  sheet_url: string | null
  external_ref: string | null
  label: string | null
  auto_parse: boolean
  is_active: boolean
  last_sync_at: string | null
  last_status: string | null
  created_at: string
}

export interface PriceList {
  id: string
  org_id: string
  supplier_id: string
  source_id: string | null
  origin: 'whatsapp' | 'sheet' | 'manual' | 'api'
  raw_text: string | null
  status: 'pending' | 'parsed' | 'failed' | 'ignored'
  parser: 'rules' | 'ai' | 'mixed' | null
  items_count: number
  error: string | null
  received_at: string
  created_at: string
}

/** Una fila de la vista supplier_offers: lo que cada proveedor ofrece hoy. */
export interface Offer {
  id: string
  org_id: string
  price_list_id: string
  supplier_id: string
  raw_line: string | null
  category: string
  model: string | null
  storage: string | null
  colors: string[]
  condition: Condition
  battery: number | null
  variant_key: string
  variant_label: string
  price_usd: number | null
  price_ars: number | null
  notes: string | null
  position: number
  received_at: string
  origin: string
}

export interface StockItem {
  id: string
  org_id: string
  kind: 'device' | 'accessory'
  category: string
  title: string
  model: string | null
  storage: string | null
  color: string | null
  condition: Condition
  variant_key: string | null
  imei: string | null
  serial: string | null
  battery_health: number | null
  qty: number
  supplier_id: string | null
  ownership: Ownership
  cost_usd: number
  price_usd: number
  status: 'available' | 'reserved' | 'sold' | 'returned' | 'service'
  notes: string | null
  reserved_for: string | null
  sale_id: string | null
  received_at: string
  sold_at: string | null
  created_at: string
}

export interface PaymentPlan {
  id: string
  org_id: string
  name: string
  installments: number
  surcharge_pct: number
  account_id: string | null
  is_active: boolean
  sort: number
}

export interface Promotion {
  id: string
  org_id: string
  name: string
  description: string | null
  kind: 'percent' | 'amount_usd'
  value: number
  applies_to: {
    category?: string
    model_like?: string
    condition?: Condition
    method?: string
    currency?: Currency
    min_items?: number
  }
  starts_at: string | null
  ends_at: string | null
  is_active: boolean
  created_at: string
}

export interface Sale {
  id: string
  org_id: string
  number: number
  contact_id: string | null
  customer_name: string | null
  seller_id: string | null
  seller_name: string | null
  status: 'completed' | 'voided'
  subtotal_usd: number
  discount_usd: number
  discount_reason: string | null
  promo_id: string | null
  total_usd: number
  fx_rate: number
  total_ars: number
  cost_usd: number
  profit_usd: number
  conversation_id: string | null
  notes: string | null
  occurred_at: string
  voided_at: string | null
}

export interface SaleItem {
  id: string
  sale_id: string
  stock_item_id: string | null
  supplier_id: string | null
  ownership: Ownership | null
  title: string
  imei: string | null
  qty: number
  unit_price_usd: number
  unit_cost_usd: number
  discount_usd: number
  total_usd: number
}

export interface SalePayment {
  id: string
  sale_id: string
  account_id: string | null
  method: 'cash' | 'transfer' | 'card' | 'crypto' | 'trade_in' | 'other'
  currency: Currency
  amount: number
  fx_rate: number | null
  amount_usd: number
  surcharge_pct: number
  installments: number
  plan_id: string | null
  reference: string | null
  trade_in_item_id: string | null
}

export interface SupplierLedgerRow {
  id: string
  org_id: string
  supplier_id: string
  kind: 'consignment_sale' | 'purchase' | 'settlement' | 'return' | 'adjustment'
  amount_usd: number
  sale_id: string | null
  settlement_id: string | null
  description: string | null
  occurred_at: string
}

export interface PurchaseOrder {
  id: string
  org_id: string
  supplier_id: string
  status: 'draft' | 'sent' | 'confirmed' | 'received' | 'cancelled'
  message_text: string | null
  total_usd: number
  notes: string | null
  sent_at: string | null
  created_at: string
  updated_at: string
}

export interface PurchaseOrderItem {
  id: string
  org_id: string
  order_id: string
  offer_id: string | null
  title: string
  variant_key: string | null
  color: string | null
  qty: number
  unit_price_usd: number
  note: string | null
}

export interface Channel {
  id: string
  org_id: string
  platform: Platform
  name: string
  external_id: string | null
  display_id: string | null
  waba_id: string | null
  graph_version: string
  status: 'disconnected' | 'connected' | 'error'
  last_event_at: string | null
  last_error: string | null
  /** El número sigue andando también en la app de WhatsApp Business. */
  on_phone: boolean
  /** Los chats que ya estaban en el celular: null si no se pidieron. */
  history_status: 'running' | 'done' | 'declined' | null
  history_progress: number
  history_at: string | null
}

export interface Tag {
  id: string
  org_id: string
  name: string
  color: SysColor
  slug: string | null
  sort: number
}

export interface Conversation {
  id: string
  org_id: string
  channel_id: string | null
  contact_id: string
  platform: Platform
  kind: 'customer' | 'supplier' | 'group'
  supplier_id: string | null
  title: string | null
  status: 'open' | 'done'
  unread_count: number
  pinned: boolean
  archived: boolean
  muted: boolean
  last_message_at: string | null
  last_message_preview: string | null
  last_message_dir: 'inbound' | 'outbound' | null
  last_message_type: string | null
  last_message_status: string | null
  last_inbound_at: string | null
  waiting_since: string | null
  snoozed_until: string | null
  ai_mode: 'off' | 'suggest' | 'auto' | null
  intent: string | null
  summary: string | null
  /** En este chat se reenvían listas de varios proveedores. */
  reads_lists: boolean
  created_at: string
  contact?: Contact
  tags?: { tag: Tag; source: 'user' | 'ai' | 'automation' }[]
}

export interface Message {
  id: string
  org_id: string
  conversation_id: string
  direction: 'inbound' | 'outbound'
  type: string
  body: string | null
  media_url: string | null
  media_mime: string | null
  media_meta: Record<string, unknown> | null
  status: 'pending' | 'sent' | 'delivered' | 'read' | 'failed' | 'received'
  external_id: string | null
  reply_to_id: string | null
  sender: 'customer' | 'user' | 'ai' | 'automation' | 'system'
  error: string | null
  created_at: string
}

export interface QuickReply {
  id: string
  org_id: string
  title: string
  shortcut: string | null
  body: string
  sort: number
}

export interface Automation {
  id: string
  org_id: string
  name: string
  description: string | null
  trigger: {
    event?: 'message_received' | 'conversation_created' | 'no_reply' | 'sale_completed'
    platform?: Platform
    keywords?: string[]
    only_first?: boolean
    outside_hours?: boolean
    minutes?: number
  }
  actions: ({ type: 'reply'; body: string } | { type: 'ai_reply' } | { type: 'tag'; tag_id: string } | { type: 'notify' })[]
  is_active: boolean
  runs_count: number
  last_run_at: string | null
}

export interface ApiKey {
  id: string
  org_id: string
  name: string
  prefix: string
  last_used_at: string | null
  revoked_at: string | null
  created_at: string
}

export interface Dashboard {
  today: { count: number; total_usd: number; profit_usd: number }
  yesterday: { count: number; total_usd: number; profit_usd: number }
  month: { count: number; total_usd: number; profit_usd: number }
  prev_month: { count: number; total_usd: number; profit_usd: number }
  series: { d: string; total: number; profit: number; n: number }[]
  waiting: number
  unread: number
  stock: {
    units: number
    cost_usd: number
    price_usd: number
    consigned_units: number
    own_units: number
    own_cost_usd: number
  }
  supplier_debt_usd: number
  cash: { currency: Currency; balance: number }[]
  top: { title: string; units: number; total_usd: number }[]
  recent: {
    id: string
    number: number
    customer_name: string | null
    total_usd: number
    profit_usd: number
    occurred_at: string
    seller_name: string | null
  }[]
}

/** Un turno para pasar por el local (ver migración 21 y src/lib/domain/agenda.ts). */
export interface Appointment {
  id: string
  org_id: string
  contact_id: string | null
  conversation_id: string | null
  service: string
  title: string | null
  product: string | null
  customer_name: string | null
  customer_phone: string | null
  starts_at: string
  ends_at: string
  status: 'pending' | 'confirmed' | 'done' | 'no_show' | 'cancelled'
  source: 'staff' | 'customer' | 'ai'
  hold_until: string | null
  customer_confirmed_at: string | null
  notified_at: string | null
  reminded_day_at: string | null
  reminded_hours_at: string | null
  reminder_note: string | null
  notes: string | null
  assigned_to: string | null
  cancel_reason: string | null
  created_by: string | null
  created_at: string
  updated_at: string
  contact?: Contact | null
}

/** Un enlace para suscribir el calendario de Apple. El enlace en sí no se guarda. */
export interface CalendarFeed {
  id: string
  org_id: string
  user_id: string | null
  label: string | null
  hint: string | null
  last_used_at: string | null
  revoked_at: string | null
  created_at: string
}

/** Lo que se tasó de un usado. */
export interface AppraisalRow {
  id: string
  org_id: string
  contact_id: string | null
  conversation_id: string | null
  category: string
  model: string
  storage: string | null
  color: string | null
  battery: number | null
  answers: TradeAnswers & { grade?: string; steps?: { label: string; usd: number }[] }
  base_usd: number
  offer_usd: number
  grade: string | null
  status: 'draft' | 'sent' | 'accepted' | 'declined'
  created_by: string | null
  created_at: string
}

/** Un presupuesto que salió como imagen. */
export interface QuoteRow {
  id: string
  org_id: string
  number: number
  contact_id: string | null
  conversation_id: string | null
  message_id: string | null
  customer_name: string | null
  items: QuoteDraft['items']
  trade_in: QuoteDraft['tradeIn']
  discount_usd: number
  total_usd: number
  fx_rate: number | null
  total_ars: number | null
  template: string
  options: Record<string, unknown>
  valid_until: string | null
  status: 'draft' | 'sent' | 'accepted' | 'cancelled'
  created_by: string | null
  created_at: string
  updated_at: string
}
