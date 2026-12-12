-- =============================================================================
-- fonOS · 01 · Esquema (12/dic/2026)
-- CRM + gestión para casas de iPhone. Multi-organización: todo cuelga de org_id.
-- La moneda base es el dólar (el negocio está dolarizado); cada venta guarda la
-- cotización con la que se cobró en pesos.
-- =============================================================================

create schema if not exists fonos_private;
revoke all on schema fonos_private from public;

-- ── Organizaciones y equipo ─────────────────────────────────────────────────
create table fonos.organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 2 and 80),
  slug        text unique,
  logo_url    text,
  timezone    text not null default 'America/Argentina/Cordoba',
  -- { fx:{mode,kind,region,adjust_pct,adjust_abs,manual}, pricing:{markup_usd,markup_pct,round_to,rules[]},
  --   business:{address,hours,shipping,warranty,payment,notes}, ai:{enabled,mode,tone,model,instructions,auto_tag} }
  settings    jsonb not null default '{}'::jsonb,
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on table fonos.organizations is 'Cada casa de iPhone. settings guarda dólar, márgenes, datos del negocio e IA.';

create table fonos.memberships (
  org_id       uuid not null references fonos.organizations(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  role         text not null default 'seller' check (role in ('owner','admin','seller')),
  display_name text,
  email        text,
  created_at   timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index memberships_user_idx on fonos.memberships (user_id);

-- ── Dólar (global, lo llena la Edge Function fonos-fx desde InfoDolar) ───────
create table fonos.fx_readings (
  id          bigint generated always as identity primary key,
  source      text not null default 'infodolar',
  kind        text not null,                       -- blue | mep | ccl | oficial | mayorista | tarjeta | promedio
  region      text not null default 'nacional',    -- nacional | cordoba | buenos-aires | ...
  buy         numeric(12,2),
  sell        numeric(12,2),
  quoted_at   timestamptz not null,                -- la hora que informa la fuente
  captured_at timestamptz not null default now(),
  constraint fx_readings_unicas unique nulls not distinct (source, kind, region, quoted_at, buy, sell)
);
create index fx_readings_busqueda_idx on fonos.fx_readings (kind, region, quoted_at desc);
comment on table fonos.fx_readings is 'Lecturas de InfoDolar. El dólar de cada organización sale de acá (el más alto del día, por defecto).';

-- ── Cuentas y movimientos (la trazabilidad de la plata) ─────────────────────
create table fonos.accounts (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references fonos.organizations(id) on delete cascade,
  name            text not null,
  kind            text not null default 'cash' check (kind in ('cash','bank','wallet','crypto')),
  currency        text not null default 'ARS' check (currency in ('ARS','USD','USDT')),
  holder          text,
  alias           text,
  cbu             text,
  color           text not null default 'blue',
  opening_balance numeric(16,2) not null default 0,
  is_active       boolean not null default true,
  sort            int not null default 0,
  created_at      timestamptz not null default now()
);
create index accounts_org_idx on fonos.accounts (org_id, sort);

-- ── Contactos (clientes del CRM y del punto de venta) ───────────────────────
create table fonos.contacts (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references fonos.organizations(id) on delete cascade,
  name        text,
  phone       text,
  wa_id       text,
  ig_id       text,
  ig_username text,
  email       text,
  avatar_url  text,
  notes       text,
  kind        text not null default 'customer' check (kind in ('customer','supplier','other')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index contacts_wa_idx on fonos.contacts (org_id, wa_id) where wa_id is not null;
create unique index contacts_ig_idx on fonos.contacts (org_id, ig_id) where ig_id is not null;
create index contacts_org_idx on fonos.contacts (org_id, created_at desc);

-- ── Proveedores, sus fuentes y sus listas de precios ────────────────────────
create table fonos.suppliers (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references fonos.organizations(id) on delete cascade,
  name              text not null,
  phone             text,
  contact_id        uuid references fonos.contacts(id) on delete set null,
  color             text not null default 'blue',
  default_ownership text not null default 'consignment' check (default_ownership in ('consignment','own')),
  notes             text,
  is_active         boolean not null default true,
  created_at        timestamptz not null default now()
);
create index suppliers_org_idx on fonos.suppliers (org_id, name);

create table fonos.supplier_sources (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references fonos.organizations(id) on delete cascade,
  supplier_id     uuid not null references fonos.suppliers(id) on delete cascade,
  kind            text not null check (kind in ('whatsapp','sheet','manual','api')),
  conversation_id uuid,                -- el chat o grupo de WhatsApp marcado como del proveedor
  sheet_url       text,                -- Google Sheets (link para compartir o publicado como CSV)
  external_ref    text,                -- id del grupo / difusión en un gateway externo
  label           text,
  auto_parse      boolean not null default true,
  is_active       boolean not null default true,
  last_sync_at    timestamptz,
  last_status     text,
  created_at      timestamptz not null default now()
);
create index supplier_sources_org_idx on fonos.supplier_sources (org_id, supplier_id);

create table fonos.price_lists (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references fonos.organizations(id) on delete cascade,
  supplier_id uuid not null references fonos.suppliers(id) on delete cascade,
  source_id   uuid references fonos.supplier_sources(id) on delete set null,
  origin      text not null default 'manual' check (origin in ('whatsapp','sheet','manual','api')),
  raw_text    text,
  message_id  uuid,
  status      text not null default 'parsed' check (status in ('pending','parsed','failed','ignored')),
  parser      text check (parser in ('rules','ai','mixed')),
  items_count int not null default 0,
  error       text,
  received_at timestamptz not null default now(),
  parsed_at   timestamptz,
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index price_lists_org_idx on fonos.price_lists (org_id, supplier_id, received_at desc);

create table fonos.price_list_items (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references fonos.organizations(id) on delete cascade,
  price_list_id uuid not null references fonos.price_lists(id) on delete cascade,
  supplier_id   uuid not null references fonos.suppliers(id) on delete cascade,
  raw_line      text,
  category      text not null default 'other',   -- iphone | ipad | mac | watch | airpods | accessory | console | other
  model         text,                             -- «iPhone 16 Pro Max»
  storage       text,                             -- «256GB»
  colors        text[] not null default '{}',
  condition     text not null default 'new' check (condition in ('new','used','cpo','openbox')),
  battery       int,
  variant_key   text not null,                    -- «iphone-16-pro-max-256»: alinea proveedores
  variant_label text not null,                    -- «iPhone 16 Pro Max 256GB»
  price_usd     numeric(14,2),
  price_ars     numeric(16,2),
  notes         text,
  position      int not null default 0,
  created_at    timestamptz not null default now()
);
create index price_list_items_lista_idx on fonos.price_list_items (price_list_id, position);
create index price_list_items_variante_idx on fonos.price_list_items (org_id, variant_key, condition);
create index price_list_items_proveedor_idx on fonos.price_list_items (org_id, supplier_id, created_at desc);

-- ── Stock: equipos con IMEI (qty 1) y accesorios (qty n) ─────────────────────
create table fonos.stock_items (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references fonos.organizations(id) on delete cascade,
  kind           text not null default 'device' check (kind in ('device','accessory')),
  category       text not null default 'iphone',
  title          text not null,                   -- «iPhone 15 Pro 256GB Natural»
  model          text,
  storage        text,
  color          text,
  condition      text not null default 'new' check (condition in ('new','used','cpo','openbox')),
  variant_key    text,
  imei           text,
  serial         text,
  battery_health int check (battery_health between 0 and 100),
  qty            int not null default 1 check (qty >= 0),
  supplier_id    uuid references fonos.suppliers(id) on delete set null,
  ownership      text not null default 'consignment' check (ownership in ('consignment','own','trade_in')),
  cost_usd       numeric(14,2) not null default 0,
  price_usd      numeric(14,2) not null default 0,
  status         text not null default 'available' check (status in ('available','reserved','sold','returned','service')),
  notes          text,
  reserved_for   uuid references fonos.contacts(id) on delete set null,
  sale_id        uuid,
  received_at    timestamptz not null default now(),
  sold_at        timestamptz,
  created_by     uuid references auth.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index stock_items_org_idx on fonos.stock_items (org_id, status, category);
create index stock_items_variante_idx on fonos.stock_items (org_id, variant_key) where status = 'available';
create unique index stock_items_imei_idx on fonos.stock_items (org_id, imei) where imei is not null and status in ('available','reserved','service');

-- ── Ventas ──────────────────────────────────────────────────────────────────
create table fonos.payment_plans (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references fonos.organizations(id) on delete cascade,
  name          text not null,                    -- «3 cuotas sin interés», «6 cuotas»
  installments  int not null default 1 check (installments between 1 and 36),
  surcharge_pct numeric(6,2) not null default 0,  -- recargo sobre el precio de contado
  account_id    uuid references fonos.accounts(id) on delete set null,
  is_active     boolean not null default true,
  sort          int not null default 0,
  created_at    timestamptz not null default now()
);
create index payment_plans_org_idx on fonos.payment_plans (org_id, sort);

create table fonos.promotions (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references fonos.organizations(id) on delete cascade,
  name        text not null,
  description text,
  kind        text not null default 'percent' check (kind in ('percent','amount_usd')),
  value       numeric(12,2) not null default 0,
  -- { category?, model_like?, condition?, method? ('cash'|'transfer'|…), currency?, min_items? }
  applies_to  jsonb not null default '{}'::jsonb,
  starts_at   timestamptz,
  ends_at     timestamptz,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
create index promotions_org_idx on fonos.promotions (org_id, is_active);

create table fonos.sales (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references fonos.organizations(id) on delete cascade,
  number          int not null,
  contact_id      uuid references fonos.contacts(id) on delete set null,
  customer_name   text,
  seller_id       uuid references auth.users(id) on delete set null,
  seller_name     text,
  status          text not null default 'completed' check (status in ('completed','voided')),
  subtotal_usd    numeric(14,2) not null default 0,
  discount_usd    numeric(14,2) not null default 0,
  discount_reason text,
  promo_id        uuid references fonos.promotions(id) on delete set null,
  total_usd       numeric(14,2) not null default 0,
  fx_rate         numeric(12,2) not null default 0,
  total_ars       numeric(16,2) not null default 0,
  cost_usd        numeric(14,2) not null default 0,
  profit_usd      numeric(14,2) not null default 0,
  conversation_id uuid,
  notes           text,
  occurred_at     timestamptz not null default now(),
  voided_at       timestamptz,
  created_at      timestamptz not null default now(),
  unique (org_id, number)
);
create index sales_org_idx on fonos.sales (org_id, occurred_at desc);
create index sales_contact_idx on fonos.sales (contact_id) where contact_id is not null;

create table fonos.sale_items (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references fonos.organizations(id) on delete cascade,
  sale_id        uuid not null references fonos.sales(id) on delete cascade,
  stock_item_id  uuid references fonos.stock_items(id) on delete set null,
  supplier_id    uuid references fonos.suppliers(id) on delete set null,
  ownership      text check (ownership in ('consignment','own','trade_in')),
  title          text not null,
  imei           text,
  qty            int not null default 1 check (qty > 0),
  unit_price_usd numeric(14,2) not null default 0,
  unit_cost_usd  numeric(14,2) not null default 0,
  discount_usd   numeric(14,2) not null default 0,
  total_usd      numeric(14,2) not null default 0,
  created_at     timestamptz not null default now()
);
create index sale_items_sale_idx on fonos.sale_items (sale_id);
create index sale_items_org_idx on fonos.sale_items (org_id, created_at desc);

create table fonos.sale_payments (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references fonos.organizations(id) on delete cascade,
  sale_id          uuid not null references fonos.sales(id) on delete cascade,
  account_id       uuid references fonos.accounts(id) on delete set null,
  method           text not null default 'cash' check (method in ('cash','transfer','card','crypto','trade_in','other')),
  currency         text not null default 'USD' check (currency in ('ARS','USD','USDT')),
  amount           numeric(16,2) not null default 0,   -- lo que entra a la cuenta, en su moneda (con recargo incluido)
  fx_rate          numeric(12,2),
  amount_usd       numeric(14,2) not null default 0,   -- lo que cancela de la venta, en dólares (sin recargo)
  surcharge_pct    numeric(6,2) not null default 0,
  installments     int not null default 1,
  plan_id          uuid references fonos.payment_plans(id) on delete set null,
  reference        text,
  trade_in_item_id uuid references fonos.stock_items(id) on delete set null,
  created_at       timestamptz not null default now()
);
create index sale_payments_sale_idx on fonos.sale_payments (sale_id);

-- ── Cuenta corriente con proveedores (consignación) y rendiciones ───────────
create table fonos.supplier_settlements (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references fonos.organizations(id) on delete cascade,
  supplier_id uuid not null references fonos.suppliers(id) on delete cascade,
  amount_usd  numeric(14,2) not null check (amount_usd > 0),
  account_id  uuid references fonos.accounts(id) on delete set null,
  currency    text not null default 'USD' check (currency in ('ARS','USD','USDT')),
  amount      numeric(16,2) not null default 0,
  fx_rate     numeric(12,2),
  notes       text,
  occurred_at timestamptz not null default now(),
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index supplier_settlements_idx on fonos.supplier_settlements (org_id, supplier_id, occurred_at desc);

create table fonos.supplier_ledger (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references fonos.organizations(id) on delete cascade,
  supplier_id   uuid not null references fonos.suppliers(id) on delete cascade,
  kind          text not null check (kind in ('consignment_sale','purchase','settlement','return','adjustment')),
  amount_usd    numeric(14,2) not null,            -- + le debemos más · − le pagamos
  sale_id       uuid references fonos.sales(id) on delete set null,
  sale_item_id  uuid references fonos.sale_items(id) on delete set null,
  stock_item_id uuid references fonos.stock_items(id) on delete set null,
  settlement_id uuid references fonos.supplier_settlements(id) on delete cascade,
  description   text,
  occurred_at   timestamptz not null default now(),
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index supplier_ledger_idx on fonos.supplier_ledger (org_id, supplier_id, occurred_at desc);

create table fonos.account_movements (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references fonos.organizations(id) on delete cascade,
  account_id    uuid not null references fonos.accounts(id) on delete cascade,
  amount        numeric(16,2) not null,            -- con signo, en la moneda de la cuenta
  amount_usd    numeric(14,2),                     -- equivalente en dólares al momento
  fx_rate       numeric(12,2),
  kind          text not null check (kind in ('sale','settlement','expense','income','transfer','adjustment')),
  category      text,
  description   text,
  sale_id       uuid references fonos.sales(id) on delete set null,
  settlement_id uuid references fonos.supplier_settlements(id) on delete set null,
  transfer_id   uuid,
  occurred_at   timestamptz not null default now(),
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index account_movements_cuenta_idx on fonos.account_movements (account_id, occurred_at desc);
create index account_movements_org_idx on fonos.account_movements (org_id, occurred_at desc);

-- ── Pedidos a proveedores ───────────────────────────────────────────────────
create table fonos.purchase_orders (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references fonos.organizations(id) on delete cascade,
  supplier_id  uuid not null references fonos.suppliers(id) on delete cascade,
  status       text not null default 'draft' check (status in ('draft','sent','confirmed','received','cancelled')),
  message_text text,
  total_usd    numeric(14,2) not null default 0,
  notes        text,
  sent_at      timestamptz,
  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index purchase_orders_idx on fonos.purchase_orders (org_id, status, created_at desc);

create table fonos.purchase_order_items (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references fonos.organizations(id) on delete cascade,
  order_id       uuid not null references fonos.purchase_orders(id) on delete cascade,
  offer_id       uuid references fonos.price_list_items(id) on delete set null,
  title          text not null,
  variant_key    text,
  color          text,
  qty            int not null default 1 check (qty > 0),
  unit_price_usd numeric(14,2) not null default 0,
  note           text,
  created_at     timestamptz not null default now()
);
create index purchase_order_items_idx on fonos.purchase_order_items (order_id);

-- ── CRM: canales de Meta, conversaciones y mensajes ─────────────────────────
create table fonos.channels (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references fonos.organizations(id) on delete cascade,
  platform      text not null check (platform in ('whatsapp','instagram')),
  name          text not null,
  external_id   text,                 -- phone_number_id (WhatsApp) o id de la cuenta de Instagram
  display_id    text,                 -- el número o el @usuario
  waba_id       text,
  graph_version text not null default 'v24.0',
  status        text not null default 'disconnected' check (status in ('disconnected','connected','error')),
  last_event_at timestamptz,
  last_error    text,
  created_at    timestamptz not null default now()
);
create unique index channels_external_idx on fonos.channels (platform, external_id) where external_id is not null;
create index channels_org_idx on fonos.channels (org_id);

create table fonos.conversations (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references fonos.organizations(id) on delete cascade,
  channel_id           uuid references fonos.channels(id) on delete set null,
  contact_id           uuid not null references fonos.contacts(id) on delete cascade,
  platform             text not null default 'whatsapp' check (platform in ('whatsapp','instagram')),
  kind                 text not null default 'customer' check (kind in ('customer','supplier','group')),
  supplier_id          uuid references fonos.suppliers(id) on delete set null,
  title                text,                -- nombre del grupo o difusión, si no es un chat 1 a 1
  status               text not null default 'open' check (status in ('open','done')),
  unread_count         int not null default 0,
  pinned               boolean not null default false,
  archived             boolean not null default false,
  muted                boolean not null default false,
  last_message_at      timestamptz,
  last_message_preview text,
  last_message_dir     text,
  last_message_type    text,
  last_message_status  text,
  last_inbound_at      timestamptz,         -- abre la ventana de 24 h de Meta
  waiting_since        timestamptz,         -- desde cuándo espera respuesta (null = nadie espera)
  snoozed_until        timestamptz,         -- «Después» en Por responder
  assigned_to          uuid references auth.users(id) on delete set null,
  ai_mode              text check (ai_mode in ('off','suggest','auto')),
  intent               text,                -- lo que entendió la IA: consulta_precio, compra, canje, soporte…
  summary              text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (org_id, platform, contact_id)
);
create index conversations_lista_idx on fonos.conversations (org_id, archived, last_message_at desc nulls last);
create index conversations_espera_idx on fonos.conversations (org_id, waiting_since) where waiting_since is not null;

create table fonos.messages (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references fonos.organizations(id) on delete cascade,
  conversation_id uuid not null references fonos.conversations(id) on delete cascade,
  direction       text not null check (direction in ('inbound','outbound')),
  type            text not null default 'text',   -- text | image | audio | video | document | sticker | location | template | interactive | system
  body            text,
  media_url       text,
  media_mime      text,
  media_meta      jsonb,
  status          text not null default 'sent' check (status in ('pending','sent','delivered','read','failed','received')),
  external_id     text,                            -- wamid / mid de Meta
  reply_to_id     uuid,
  sender          text not null default 'user' check (sender in ('customer','user','ai','automation','system')),
  sent_by         uuid references auth.users(id) on delete set null,
  error           text,
  created_at      timestamptz not null default now()
);
create index messages_hilo_idx on fonos.messages (conversation_id, created_at desc);
create unique index messages_external_idx on fonos.messages (org_id, external_id) where external_id is not null;

alter table fonos.supplier_sources add constraint supplier_sources_conversation_fk
  foreign key (conversation_id) references fonos.conversations(id) on delete set null;
alter table fonos.price_lists add constraint price_lists_message_fk
  foreign key (message_id) references fonos.messages(id) on delete set null;
alter table fonos.sales add constraint sales_conversation_fk
  foreign key (conversation_id) references fonos.conversations(id) on delete set null;
alter table fonos.stock_items add constraint stock_items_sale_fk
  foreign key (sale_id) references fonos.sales(id) on delete set null;

create table fonos.tags (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references fonos.organizations(id) on delete cascade,
  name       text not null,
  color      text not null default 'blue',
  slug       text,                 -- las de sistema, para que la IA las reconozca: consulta_precio, canje, …
  sort       int not null default 0,
  created_at timestamptz not null default now(),
  unique (org_id, name)
);

create table fonos.conversation_tags (
  conversation_id uuid not null references fonos.conversations(id) on delete cascade,
  tag_id          uuid not null references fonos.tags(id) on delete cascade,
  org_id          uuid not null references fonos.organizations(id) on delete cascade,
  source          text not null default 'user' check (source in ('user','ai','automation')),
  created_at      timestamptz not null default now(),
  primary key (conversation_id, tag_id)
);
create index conversation_tags_org_idx on fonos.conversation_tags (org_id, tag_id);

create table fonos.quick_replies (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references fonos.organizations(id) on delete cascade,
  title      text not null,
  shortcut   text,
  body       text not null,
  sort       int not null default 0,
  created_at timestamptz not null default now()
);
create index quick_replies_org_idx on fonos.quick_replies (org_id, sort);

create table fonos.automations (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references fonos.organizations(id) on delete cascade,
  name        text not null,
  description text,
  -- { event:'message_received'|'conversation_created'|'no_reply'|'sale_completed', platform?, keywords?[], only_first?, outside_hours?, minutes? }
  trigger     jsonb not null default '{}'::jsonb,
  -- [{ type:'reply', body } | { type:'ai_reply' } | { type:'tag', tag_id } | { type:'assign', user_id } | { type:'notify' }]
  actions     jsonb not null default '[]'::jsonb,
  is_active   boolean not null default true,
  runs_count  int not null default 0,
  last_run_at timestamptz,
  created_at  timestamptz not null default now()
);
create index automations_org_idx on fonos.automations (org_id, is_active);

create table fonos.ai_drafts (
  conversation_id     uuid primary key references fonos.conversations(id) on delete cascade,
  org_id              uuid not null references fonos.organizations(id) on delete cascade,
  body                text not null,
  model               text,
  based_on_message_at timestamptz,
  created_at          timestamptz not null default now()
);

-- ── Claves de API por organización (para gateways externos y planillas) ─────
create table fonos.api_keys (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references fonos.organizations(id) on delete cascade,
  name         text not null,
  prefix       text not null,
  key_hash     text not null unique,
  last_used_at timestamptz,
  revoked_at   timestamptz,
  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now()
);
create index api_keys_org_idx on fonos.api_keys (org_id);

-- ── Secretos por organización (tokens de Meta, clave de IA): cifrados en Vault ─
create table fonos_private.org_secrets (
  org_id     uuid not null references fonos.organizations(id) on delete cascade,
  name       text not null check (name ~ '^[a-z0-9_:-]{3,90}$'),
  vault_id   uuid not null,
  hint       text,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  primary key (org_id, name)
);
alter table fonos_private.org_secrets enable row level security;
