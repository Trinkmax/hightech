-- =============================================================================
-- fonOS · 03 · Disparadores, vistas y funciones de negocio
-- Las RPC expuestas (esquema fonos) son SECURITY INVOKER: corren con los
-- permisos de quien llama y RLS las limita a su organización. Lo que necesita
-- más privilegio (crear la organización, secretos, claves) vive en
-- fonos_private como SECURITY DEFINER y se llama desde un envoltorio.
-- =============================================================================

-- ── updated_at ──────────────────────────────────────────────────────────────
create or replace function fonos_private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger organizations_touch before update on fonos.organizations for each row execute function fonos_private.touch_updated_at();
create trigger contacts_touch before update on fonos.contacts for each row execute function fonos_private.touch_updated_at();
create trigger stock_items_touch before update on fonos.stock_items for each row execute function fonos_private.touch_updated_at();
create trigger purchase_orders_touch before update on fonos.purchase_orders for each row execute function fonos_private.touch_updated_at();

-- ── Mensajes → estado de la conversación ────────────────────────────────────
create or replace function fonos_private.on_message_insert()
returns trigger language plpgsql set search_path = '' as $$
begin
  update fonos.conversations c set
    last_message_at      = new.created_at,
    last_message_preview = left(coalesce(new.body, ''), 240),
    last_message_dir     = new.direction,
    last_message_type    = new.type,
    last_message_status  = new.status,
    unread_count         = case when new.direction = 'inbound' then c.unread_count + 1 else 0 end,
    last_inbound_at      = case when new.direction = 'inbound' then new.created_at else c.last_inbound_at end,
    waiting_since        = case
                             when new.direction = 'inbound' and c.kind = 'customer' then coalesce(c.waiting_since, new.created_at)
                             when new.direction = 'outbound' and new.sender <> 'system' then null
                             else c.waiting_since end,
    snoozed_until        = case when new.direction = 'inbound' then null else c.snoozed_until end,
    status               = case when new.direction = 'inbound' then 'open' else c.status end,
    updated_at           = now()
  where c.id = new.conversation_id
    and (c.last_message_at is null or c.last_message_at <= new.created_at);
  return new;
end $$;
create trigger messages_after_insert after insert on fonos.messages for each row execute function fonos_private.on_message_insert();

create or replace function fonos_private.on_message_status()
returns trigger language plpgsql set search_path = '' as $$
begin
  update fonos.conversations c set last_message_status = new.status
  where c.id = new.conversation_id and c.last_message_at = new.created_at and c.last_message_dir = new.direction;
  return new;
end $$;
create trigger messages_after_status after update of status on fonos.messages for each row
  when (old.status is distinct from new.status) execute function fonos_private.on_message_status();

-- ── Vistas (security_invoker: respetan RLS) ─────────────────────────────────
create view fonos.fx_daily with (security_invoker = true) as
select source, kind, region,
       (quoted_at at time zone 'America/Argentina/Buenos_Aires')::date as day,
       max(sell) as max_sell, min(sell) as min_sell, max(buy) as max_buy,
       (array_agg(sell order by quoted_at desc))[1] as close_sell,
       count(*)::int as readings, max(quoted_at) as last_at
from fonos.fx_readings
group by 1, 2, 3, 4;

create view fonos.account_balances with (security_invoker = true) as
select a.*,
       a.opening_balance + coalesce(m.total, 0) as balance,
       coalesce(m.n, 0)::int as movements_count,
       m.last_at as last_movement_at
from fonos.accounts a
left join lateral (
  select sum(x.amount) as total, count(*) as n, max(x.occurred_at) as last_at
  from fonos.account_movements x where x.account_id = a.id
) m on true;

-- Las ofertas vigentes de cada proveedor: lo que mandó en su último día de listas.
create view fonos.supplier_offers with (security_invoker = true) as
with ultimo as (
  select pl.org_id, pl.supplier_id,
         max((pl.received_at at time zone 'America/Argentina/Buenos_Aires')::date) as dia
  from fonos.price_lists pl where pl.status = 'parsed' group by 1, 2
),
cand as (
  select i.id, i.org_id, i.price_list_id, i.supplier_id, i.raw_line, i.category, i.model, i.storage, i.colors,
         i.condition, i.battery, i.variant_key, i.variant_label, i.price_usd, i.price_ars, i.notes, i.position,
         pl.received_at, pl.origin,
         row_number() over (
           partition by i.org_id, i.supplier_id, i.variant_key, i.condition, i.colors, coalesce(i.battery, -1)
           order by pl.received_at desc, i.position
         ) as rn
  from fonos.price_list_items i
  join fonos.price_lists pl on pl.id = i.price_list_id and pl.status = 'parsed'
  join ultimo u on u.org_id = pl.org_id and u.supplier_id = pl.supplier_id
               and (pl.received_at at time zone 'America/Argentina/Buenos_Aires')::date = u.dia
)
select id, org_id, price_list_id, supplier_id, raw_line, category, model, storage, colors, condition, battery,
       variant_key, variant_label, price_usd, price_ars, notes, position, received_at, origin
from cand where rn = 1;

create view fonos.supplier_balances with (security_invoker = true) as
select s.*,
       coalesce(l.balance, 0) as balance_usd,
       l.last_at as last_ledger_at,
       coalesce(st.units, 0)::int as consigned_units,
       coalesce(st.value_usd, 0) as consigned_value_usd,
       pl.last_at as last_list_at,
       coalesce(pl.n, 0)::int as lists_count
from fonos.suppliers s
left join lateral (
  select sum(x.amount_usd) as balance, max(x.occurred_at) as last_at
  from fonos.supplier_ledger x where x.supplier_id = s.id
) l on true
left join lateral (
  select sum(x.qty) as units, sum(x.qty * x.cost_usd) as value_usd
  from fonos.stock_items x
  where x.supplier_id = s.id and x.ownership = 'consignment' and x.status in ('available','reserved','service')
) st on true
left join lateral (
  select max(x.received_at) as last_at, count(*) as n
  from fonos.price_lists x where x.supplier_id = s.id and x.status = 'parsed'
) pl on true;

grant select on fonos.fx_daily, fonos.account_balances, fonos.supplier_offers, fonos.supplier_balances to authenticated, service_role;

-- ── Dólar de la organización ────────────────────────────────────────────────
-- mode: max_dia (el más alto del último día con cotización) | ultimo | manual
create or replace function fonos.fx_current(p_org uuid)
returns table (rate numeric, base numeric, mode text, kind text, region text, quote_day date,
               day_max numeric, day_min numeric, last numeric, last_at timestamptz, prev_close numeric, readings int)
language sql stable security invoker set search_path = '' as $$
  with cfg as (
    select coalesce(o.settings->'fx'->>'mode', 'max_dia') as mode,
           coalesce(o.settings->'fx'->>'kind', 'blue') as kind,
           coalesce(o.settings->'fx'->>'region', 'cordoba') as region,
           coalesce(nullif(o.settings->'fx'->>'adjust_pct', '')::numeric, 0) as adj_pct,
           coalesce(nullif(o.settings->'fx'->>'adjust_abs', '')::numeric, 0) as adj_abs,
           nullif(o.settings->'fx'->>'manual', '')::numeric as manual
    from fonos.organizations o where o.id = p_org
  ),
  r as (
    select x.sell, x.quoted_at, (x.quoted_at at time zone 'America/Argentina/Buenos_Aires')::date as d
    from fonos.fx_readings x, cfg
    where x.kind = cfg.kind and x.region = cfg.region and x.sell is not null
      and x.quoted_at > now() - interval '20 days'
  ),
  dia as (select max(d) as d from r),
  hoy as (select max(r.sell) as mx, min(r.sell) as mn, count(*)::int as n from r, dia where r.d = dia.d),
  ult as (select r.sell, r.quoted_at from r order by r.quoted_at desc limit 1),
  ayer as (select max(r.sell) as mx from r, dia where r.d = (select max(r2.d) from r r2, dia d2 where r2.d < d2.d)),
  b as (
    select case cfg.mode
             when 'manual' then coalesce(cfg.manual, hoy.mx)
             when 'ultimo' then (select sell from ult)
             else hoy.mx end as base
    from cfg, hoy
  )
  select round(b.base * (1 + cfg.adj_pct / 100) + cfg.adj_abs, 2), b.base, cfg.mode, cfg.kind, cfg.region, dia.d,
         hoy.mx, hoy.mn, (select sell from ult), (select quoted_at from ult), (select mx from ayer), hoy.n
  from cfg, dia, hoy, b
$$;

-- ── Crear una venta (atómico) ───────────────────────────────────────────────
create or replace function fonos.create_sale(p jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_org      uuid := (p->>'org_id')::uuid;
  v_uid      uuid := (select auth.uid());
  v_sale     uuid := gen_random_uuid();
  v_number   int;
  v_fx       numeric := coalesce(nullif(p->>'fx_rate', '')::numeric, 0);
  v_discount numeric := greatest(coalesce(nullif(p->>'discount_usd', '')::numeric, 0), 0);
  v_contact  uuid := nullif(p->>'contact_id', '')::uuid;
  v_name     text := nullif(btrim(coalesce(p->>'customer_name', '')), '');
  v_phone    text := nullif(regexp_replace(coalesce(p->>'customer_phone', ''), '[^0-9]', '', 'g'), '');
  v_conv     uuid := nullif(p->>'conversation_id', '')::uuid;
  v_seller   text;
  v_subtotal numeric := 0;
  v_cost     numeric := 0;
  v_total    numeric;
  v_paid     numeric := 0;
  v_items    jsonb := '[]'::jsonb;
  it         jsonb;
  pay        jsonb;
  st         fonos.stock_items%rowtype;
  v_qty      int;
  v_price    numeric;
  v_disc     numeric;
  v_ucost    numeric;
  v_line     numeric;
  v_item_id  uuid;
  v_method   text;
  v_currency text;
  v_amount   numeric;
  v_rate     numeric;
  v_sur      numeric;
  v_usd      numeric;
  v_account  uuid;
  v_acc_cur  text;
  v_trade    uuid;
  ti         jsonb;
begin
  if v_uid is null then raise exception 'Tu sesión venció' using errcode = '28000'; end if;
  select m.display_name into v_seller from fonos.memberships m where m.org_id = v_org and m.user_id = v_uid;
  if not found then raise exception 'No sos parte de esta organización' using errcode = '42501'; end if;
  if jsonb_array_length(coalesce(p->'items', '[]'::jsonb)) = 0 then raise exception 'La venta no tiene productos'; end if;

  perform pg_advisory_xact_lock(hashtextextended('fonos.venta:' || v_org::text, 0));

  -- 1) Los productos: se validan, se bloquea el stock y se calculan los totales.
  for it in select * from jsonb_array_elements(p->'items') loop
    v_qty   := greatest(coalesce(nullif(it->>'qty', '')::int, 1), 1);
    v_price := greatest(coalesce(nullif(it->>'unit_price_usd', '')::numeric, 0), 0);
    v_disc  := greatest(coalesce(nullif(it->>'discount_usd', '')::numeric, 0), 0);
    if nullif(it->>'stock_item_id', '') is not null then
      select * into st from fonos.stock_items s
        where s.id = (it->>'stock_item_id')::uuid and s.org_id = v_org for update;
      if not found then raise exception 'Un producto ya no está en el stock'; end if;
      if st.status not in ('available', 'reserved') then raise exception '«%» ya no está disponible', st.title; end if;
      if st.qty < v_qty then raise exception 'No hay stock suficiente de «%»', st.title; end if;
      v_ucost := st.cost_usd;
      v_items := v_items || jsonb_build_object(
        'stock_item_id', st.id, 'kind', st.kind, 'supplier_id', st.supplier_id, 'ownership', st.ownership,
        'title', coalesce(nullif(it->>'title', ''), st.title), 'imei', st.imei,
        'qty', v_qty, 'price', v_price, 'cost', v_ucost, 'disc', v_disc);
    else
      -- «A pedido»: se vende lo que está en la lista de un proveedor y se le rinde después.
      v_ucost := greatest(coalesce(nullif(it->>'unit_cost_usd', '')::numeric, 0), 0);
      if nullif(it->>'supplier_id', '') is not null and not exists (
        select 1 from fonos.suppliers s where s.id = (it->>'supplier_id')::uuid and s.org_id = v_org
      ) then raise exception 'Proveedor inválido'; end if;
      v_items := v_items || jsonb_build_object(
        'stock_item_id', null, 'kind', 'device', 'supplier_id', nullif(it->>'supplier_id', ''),
        'ownership', case when nullif(it->>'supplier_id', '') is not null then 'consignment' else 'own' end,
        'title', coalesce(nullif(it->>'title', ''), 'Producto'), 'imei', nullif(it->>'imei', ''),
        'qty', v_qty, 'price', v_price, 'cost', v_ucost, 'disc', v_disc);
    end if;
    v_subtotal := v_subtotal + v_qty * v_price - v_disc;
    v_cost     := v_cost + v_qty * v_ucost;
  end loop;

  v_total := greatest(v_subtotal - v_discount, 0);

  -- 2) El cliente: el contacto elegido, o se busca/crea por teléfono.
  if v_contact is not null then
    if not exists (select 1 from fonos.contacts c where c.id = v_contact and c.org_id = v_org) then
      raise exception 'Cliente inválido';
    end if;
    if v_name is null then select c.name into v_name from fonos.contacts c where c.id = v_contact; end if;
  elsif v_phone is not null then
    select c.id into v_contact from fonos.contacts c
      where c.org_id = v_org and (c.wa_id = v_phone or regexp_replace(coalesce(c.phone, ''), '[^0-9]', '', 'g') = v_phone) limit 1;
    if v_contact is null then
      insert into fonos.contacts (org_id, name, phone) values (v_org, v_name, '+' || v_phone) returning id into v_contact;
    end if;
  elsif v_name is not null then
    insert into fonos.contacts (org_id, name) values (v_org, v_name) returning id into v_contact;
  end if;

  select coalesce(max(s.number), 0) + 1 into v_number from fonos.sales s where s.org_id = v_org;

  insert into fonos.sales (id, org_id, number, contact_id, customer_name, seller_id, seller_name, subtotal_usd,
                           discount_usd, discount_reason, promo_id, total_usd, fx_rate, total_ars, cost_usd, profit_usd,
                           conversation_id, notes)
  values (v_sale, v_org, v_number, v_contact, v_name, v_uid, v_seller, v_subtotal,
          v_discount, nullif(p->>'discount_reason', ''), nullif(p->>'promo_id', '')::uuid, v_total, v_fx,
          round(v_total * v_fx, 2), v_cost, v_total - v_cost, v_conv, nullif(p->>'notes', ''));

  -- 3) Renglones, stock y cuenta corriente del proveedor (consignación).
  for it in select * from jsonb_array_elements(v_items) loop
    v_qty := (it->>'qty')::int;
    v_line := v_qty * (it->>'price')::numeric - (it->>'disc')::numeric;
    insert into fonos.sale_items (org_id, sale_id, stock_item_id, supplier_id, ownership, title, imei, qty,
                                  unit_price_usd, unit_cost_usd, discount_usd, total_usd)
    values (v_org, v_sale, nullif(it->>'stock_item_id', '')::uuid, nullif(it->>'supplier_id', '')::uuid,
            it->>'ownership', it->>'title', nullif(it->>'imei', ''), v_qty,
            (it->>'price')::numeric, (it->>'cost')::numeric, (it->>'disc')::numeric, v_line)
    returning id into v_item_id;

    if nullif(it->>'stock_item_id', '') is not null then
      if it->>'kind' = 'accessory' then
        update fonos.stock_items s set qty = s.qty - v_qty where s.id = (it->>'stock_item_id')::uuid;
      else
        update fonos.stock_items s set status = 'sold', sold_at = now(), sale_id = v_sale, qty = 0, reserved_for = null
          where s.id = (it->>'stock_item_id')::uuid;
      end if;
    end if;

    if it->>'ownership' = 'consignment' and nullif(it->>'supplier_id', '') is not null and (it->>'cost')::numeric > 0 then
      insert into fonos.supplier_ledger (org_id, supplier_id, kind, amount_usd, sale_id, sale_item_id, stock_item_id, description, created_by)
      values (v_org, (it->>'supplier_id')::uuid, 'consignment_sale', v_qty * (it->>'cost')::numeric, v_sale, v_item_id,
              nullif(it->>'stock_item_id', '')::uuid, 'Venta #' || v_number || ' · ' || (it->>'title'), v_uid);
    end if;
  end loop;

  -- 4) Los cobros: cada uno entra a su cuenta; el equipo en parte de pago entra al stock.
  for pay in select * from jsonb_array_elements(coalesce(p->'payments', '[]'::jsonb)) loop
    v_method   := coalesce(nullif(pay->>'method', ''), 'cash');
    v_currency := coalesce(nullif(pay->>'currency', ''), 'USD');
    v_amount   := greatest(coalesce(nullif(pay->>'amount', '')::numeric, 0), 0);
    v_rate     := coalesce(nullif(pay->>'fx_rate', '')::numeric, v_fx);
    v_sur      := greatest(coalesce(nullif(pay->>'surcharge_pct', '')::numeric, 0), 0);
    v_account  := nullif(pay->>'account_id', '')::uuid;
    v_trade    := null;

    if v_method = 'trade_in' then
      ti := coalesce(pay->'trade_in', '{}'::jsonb);
      v_usd := greatest(coalesce(nullif(pay->>'amount_usd', '')::numeric, v_amount), 0);
      insert into fonos.stock_items (org_id, kind, category, title, model, storage, color, condition, variant_key, imei,
                                     battery_health, ownership, cost_usd, price_usd, notes, created_by)
      values (v_org, 'device', coalesce(nullif(ti->>'category', ''), 'iphone'),
              coalesce(nullif(ti->>'title', ''), 'Equipo en parte de pago'), nullif(ti->>'model', ''),
              nullif(ti->>'storage', ''), nullif(ti->>'color', ''), 'used', nullif(ti->>'variant_key', ''),
              nullif(ti->>'imei', ''), nullif(ti->>'battery_health', '')::int, 'trade_in', v_usd,
              coalesce(nullif(ti->>'price_usd', '')::numeric, v_usd),
              'Tomado en parte de pago · Venta #' || v_number, v_uid)
      returning id into v_trade;
      insert into fonos.sale_payments (org_id, sale_id, method, currency, amount, fx_rate, amount_usd, trade_in_item_id, reference)
      values (v_org, v_sale, 'trade_in', 'USD', v_usd, v_rate, v_usd, v_trade, nullif(pay->>'reference', ''));
    else
      if v_amount <= 0 then continue; end if;
      select a.currency into v_acc_cur from fonos.accounts a where a.id = v_account and a.org_id = v_org;
      if not found then raise exception 'Elegí a qué cuenta entra cada cobro'; end if;
      v_currency := v_acc_cur;
      v_usd := coalesce(nullif(pay->>'amount_usd', '')::numeric,
                        case when v_currency = 'ARS'
                             then round(v_amount / nullif(v_rate, 0) / (1 + v_sur / 100), 2)
                             else round(v_amount / (1 + v_sur / 100), 2) end);
      if v_usd is null then raise exception 'Falta la cotización del dólar para cobrar en pesos'; end if;
      insert into fonos.sale_payments (org_id, sale_id, account_id, method, currency, amount, fx_rate, amount_usd,
                                       surcharge_pct, installments, plan_id, reference)
      values (v_org, v_sale, v_account, v_method, v_currency, v_amount, v_rate, v_usd, v_sur,
              greatest(coalesce(nullif(pay->>'installments', '')::int, 1), 1), nullif(pay->>'plan_id', '')::uuid,
              nullif(pay->>'reference', ''));
      insert into fonos.account_movements (org_id, account_id, amount, amount_usd, fx_rate, kind, description, sale_id, created_by)
      values (v_org, v_account, v_amount,
              case when v_currency = 'ARS' then round(v_amount / nullif(v_rate, 0), 2) else v_amount end,
              v_rate, 'sale', 'Venta #' || v_number || coalesce(' · ' || v_name, ''), v_sale, v_uid);
    end if;
    v_paid := v_paid + v_usd;
  end loop;

  if v_paid < v_total - 1 then
    raise exception 'Faltan cobrar USD %', to_char(round(v_total - v_paid, 2), 'FM999G999G990D00');
  end if;

  return jsonb_build_object('id', v_sale, 'number', v_number, 'total_usd', v_total, 'total_ars', round(v_total * v_fx, 2),
                            'profit_usd', v_total - v_cost, 'contact_id', v_contact);
end $$;

-- ── Anular una venta (dueño/admin: RLS lo exige al editar la venta) ──────────
create or replace function fonos.void_sale(p_sale uuid, p_reason text default null)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  s fonos.sales%rowtype;
  v_uid uuid := (select auth.uid());
begin
  select * into s from fonos.sales x where x.id = p_sale for update;
  if not found then raise exception 'No encontramos la venta o no tenés permiso para anularla' using errcode = '42501'; end if;
  if s.status = 'voided' then raise exception 'La venta ya estaba anulada'; end if;

  update fonos.stock_items si set qty = si.qty + x.qty
    from (select i.stock_item_id, sum(i.qty)::int as qty from fonos.sale_items i
          where i.sale_id = p_sale and i.stock_item_id is not null group by 1) x
    where si.id = x.stock_item_id and si.kind = 'accessory';
  update fonos.stock_items si set status = 'available', sold_at = null, sale_id = null, qty = 1
    where si.sale_id = p_sale and si.kind = 'device';
  update fonos.stock_items si set status = 'returned', notes = concat_ws(' · ', si.notes, 'Devuelto: venta anulada')
    where si.id in (select sp.trade_in_item_id from fonos.sale_payments sp where sp.sale_id = p_sale and sp.trade_in_item_id is not null)
      and si.status = 'available';

  insert into fonos.account_movements (org_id, account_id, amount, amount_usd, fx_rate, kind, description, sale_id, created_by)
    select m.org_id, m.account_id, -m.amount, -m.amount_usd, m.fx_rate, 'sale', 'Anulación venta #' || s.number, m.sale_id, v_uid
    from fonos.account_movements m where m.sale_id = p_sale and m.kind = 'sale';
  insert into fonos.supplier_ledger (org_id, supplier_id, kind, amount_usd, sale_id, description, created_by)
    select l.org_id, l.supplier_id, 'adjustment', -l.amount_usd, l.sale_id, 'Anulación venta #' || s.number, v_uid
    from fonos.supplier_ledger l where l.sale_id = p_sale and l.kind = 'consignment_sale';

  update fonos.sales x set status = 'voided', voided_at = now(),
         notes = concat_ws(' · ', x.notes, 'Anulada' || coalesce(': ' || nullif(btrim(p_reason), ''), ''))
    where x.id = p_sale;
end $$;

-- ── Rendición a un proveedor ────────────────────────────────────────────────
create or replace function fonos.settle_supplier(
  p_org uuid, p_supplier uuid, p_amount_usd numeric, p_account uuid, p_amount numeric,
  p_fx_rate numeric default null, p_notes text default null)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid := gen_random_uuid();
  v_uid uuid := (select auth.uid());
  v_cur text;
  v_name text;
begin
  if p_amount_usd is null or p_amount_usd <= 0 then raise exception 'El monto a rendir tiene que ser mayor a cero'; end if;
  select a.currency into v_cur from fonos.accounts a where a.id = p_account and a.org_id = p_org;
  if not found then raise exception 'Elegí de qué cuenta sale la plata'; end if;
  select s.name into v_name from fonos.suppliers s where s.id = p_supplier and s.org_id = p_org;
  if not found then raise exception 'Proveedor inválido'; end if;

  insert into fonos.supplier_settlements (id, org_id, supplier_id, amount_usd, account_id, currency, amount, fx_rate, notes, created_by)
  values (v_id, p_org, p_supplier, p_amount_usd, p_account, v_cur, coalesce(p_amount, p_amount_usd), p_fx_rate, nullif(btrim(p_notes), ''), v_uid);
  insert into fonos.account_movements (org_id, account_id, amount, amount_usd, fx_rate, kind, category, description, settlement_id, created_by)
  values (p_org, p_account, -coalesce(p_amount, p_amount_usd), -p_amount_usd, p_fx_rate, 'settlement', 'Proveedores',
          'Rendición a ' || v_name, v_id, v_uid);
  insert into fonos.supplier_ledger (org_id, supplier_id, kind, amount_usd, settlement_id, description, created_by)
  values (p_org, p_supplier, 'settlement', -p_amount_usd, v_id, 'Rendición' || coalesce(' · ' || nullif(btrim(p_notes), ''), ''), v_uid);
  return v_id;
end $$;

-- ── Pasar plata entre cuentas (incluye cambiar pesos ↔ dólares) ──────────────
create or replace function fonos.transfer_between_accounts(
  p_org uuid, p_from uuid, p_to uuid, p_amount_from numeric, p_amount_to numeric, p_note text default null)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid := gen_random_uuid();
  v_uid uuid := (select auth.uid());
  f fonos.accounts%rowtype;
  t fonos.accounts%rowtype;
  v_rate numeric;
  v_usd numeric;
begin
  if p_from = p_to then raise exception 'Elegí dos cuentas distintas'; end if;
  if coalesce(p_amount_from, 0) <= 0 or coalesce(p_amount_to, 0) <= 0 then raise exception 'Los montos tienen que ser mayores a cero'; end if;
  select * into f from fonos.accounts a where a.id = p_from and a.org_id = p_org;
  if not found then raise exception 'Cuenta de origen inválida'; end if;
  select * into t from fonos.accounts a where a.id = p_to and a.org_id = p_org;
  if not found then raise exception 'Cuenta de destino inválida'; end if;

  if f.currency = 'ARS' and t.currency <> 'ARS' then v_rate := round(p_amount_from / p_amount_to, 2); v_usd := p_amount_to;
  elsif f.currency <> 'ARS' and t.currency = 'ARS' then v_rate := round(p_amount_to / p_amount_from, 2); v_usd := p_amount_from;
  elsif f.currency <> 'ARS' then v_usd := p_amount_from;
  else
    select x.rate into v_rate from fonos.fx_current(p_org) x;
    v_usd := round(p_amount_from / nullif(v_rate, 0), 2);
  end if;

  insert into fonos.account_movements (org_id, account_id, amount, amount_usd, fx_rate, kind, description, transfer_id, created_by)
  values (p_org, p_from, -p_amount_from, -v_usd, v_rate, 'transfer', coalesce(nullif(btrim(p_note), ''), 'Pase a ' || t.name), v_id, v_uid),
         (p_org, p_to, p_amount_to, v_usd, v_rate, 'transfer', coalesce(nullif(btrim(p_note), ''), 'Pase desde ' || f.name), v_id, v_uid);
  return v_id;
end $$;

-- ── Guardar una lista de precios ya interpretada ────────────────────────────
create or replace function fonos.ingest_price_list(
  p_org uuid, p_supplier uuid, p_items jsonb, p_raw text default null, p_origin text default 'manual',
  p_parser text default 'rules', p_source uuid default null, p_message uuid default null,
  p_received_at timestamptz default now())
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid := gen_random_uuid();
  v_n int;
begin
  if not exists (select 1 from fonos.suppliers s where s.id = p_supplier and s.org_id = p_org) then
    raise exception 'Proveedor inválido';
  end if;
  insert into fonos.price_lists (id, org_id, supplier_id, source_id, origin, raw_text, message_id, status, parser, received_at, parsed_at, created_by)
  values (v_id, p_org, p_supplier, p_source, coalesce(p_origin, 'manual'), p_raw, p_message, 'parsed', p_parser, coalesce(p_received_at, now()), now(), (select auth.uid()));

  insert into fonos.price_list_items (org_id, price_list_id, supplier_id, raw_line, category, model, storage, colors, condition,
                                      battery, variant_key, variant_label, price_usd, price_ars, notes, position)
  select p_org, v_id, p_supplier, x.raw_line, coalesce(nullif(x.category, ''), 'other'), nullif(x.model, ''), nullif(x.storage, ''),
         coalesce((select array_agg(c) from jsonb_array_elements_text(coalesce(x.colors, '[]'::jsonb)) c), '{}'),
         case when x.condition in ('new','used','cpo','openbox') then x.condition else 'new' end,
         x.battery, x.variant_key, x.variant_label, x.price_usd, x.price_ars, nullif(x.notes, ''),
         (row_number() over ())::int
  from jsonb_to_recordset(coalesce(p_items, '[]'::jsonb)) as x(
    raw_line text, category text, model text, storage text, colors jsonb, condition text, battery int,
    variant_key text, variant_label text, price_usd numeric, price_ars numeric, notes text)
  where nullif(x.variant_key, '') is not null and nullif(x.variant_label, '') is not null
    and (x.price_usd is not null or x.price_ars is not null);
  get diagnostics v_n = row_count;

  update fonos.price_lists set items_count = v_n, status = case when v_n = 0 then 'failed' else 'parsed' end,
         error = case when v_n = 0 then 'No se encontraron productos con precio' end
    where id = v_id;
  if p_source is not null then
    update fonos.supplier_sources set last_sync_at = now(), last_status = v_n || ' productos' where id = p_source and org_id = p_org;
  end if;
  return v_id;
end $$;

-- ── Por responder: quién espera, con su hilo corto ──────────────────────────
create or replace function fonos.pending_conversations(p_org uuid)
returns setof jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'id', c.id, 'platform', c.platform, 'waiting_since', c.waiting_since, 'last_inbound_at', c.last_inbound_at,
    'snoozed_until', c.snoozed_until, 'intent', c.intent, 'summary', c.summary, 'unread_count', c.unread_count,
    'contact', jsonb_build_object('id', ct.id, 'name', ct.name, 'phone', ct.phone, 'ig_username', ct.ig_username, 'avatar_url', ct.avatar_url),
    'tags', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'color', t.color, 'slug', t.slug) order by t.sort)
      from fonos.conversation_tags x join fonos.tags t on t.id = x.tag_id where x.conversation_id = c.id), '[]'::jsonb),
    'purchases', (select count(*) from fonos.sales s where s.contact_id = ct.id and s.status = 'completed'),
    'spent_usd', (select coalesce(sum(s.total_usd), 0) from fonos.sales s where s.contact_id = ct.id and s.status = 'completed'),
    'draft', (select d.body from fonos.ai_drafts d where d.conversation_id = c.id and d.based_on_message_at = c.last_inbound_at),
    'thread', coalesce((
      select jsonb_agg(to_jsonb(m) order by m.created_at)
      from (select mm.id, mm.direction, mm.type, mm.body, mm.media_url, mm.status, mm.sender, mm.created_at
            from fonos.messages mm where mm.conversation_id = c.id order by mm.created_at desc limit 14) m), '[]'::jsonb)
  )
  from fonos.conversations c
  join fonos.contacts ct on ct.id = c.contact_id
  where c.org_id = p_org and c.waiting_since is not null and c.archived = false and c.kind = 'customer'
  order by c.waiting_since asc
$$;

-- ── Tablero de Inicio ───────────────────────────────────────────────────────
create or replace function fonos.dashboard(p_org uuid)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with tz as (select coalesce((select o.timezone from fonos.organizations o where o.id = p_org), 'America/Argentina/Cordoba') as z),
  hoy as (select (now() at time zone tz.z)::date as d from tz),
  v as (
    select s.*, (s.occurred_at at time zone tz.z)::date as d
    from fonos.sales s, tz where s.org_id = p_org and s.status = 'completed'
      and s.occurred_at > now() - interval '62 days'
  ),
  serie as (
    select g.d::date as d, coalesce(sum(v.total_usd), 0) as total, coalesce(sum(v.profit_usd), 0) as profit, count(v.id)::int as n
    from hoy, generate_series(hoy.d - 13, hoy.d, interval '1 day') g(d)
    left join v on v.d = g.d::date group by 1 order by 1
  )
  select jsonb_build_object(
    'today', (select jsonb_build_object('count', count(*), 'total_usd', coalesce(sum(total_usd), 0), 'profit_usd', coalesce(sum(profit_usd), 0)) from v, hoy where v.d = hoy.d),
    'yesterday', (select jsonb_build_object('count', count(*), 'total_usd', coalesce(sum(total_usd), 0), 'profit_usd', coalesce(sum(profit_usd), 0)) from v, hoy where v.d = hoy.d - 1),
    'month', (select jsonb_build_object('count', count(*), 'total_usd', coalesce(sum(total_usd), 0), 'profit_usd', coalesce(sum(profit_usd), 0)) from v, hoy where date_trunc('month', v.d) = date_trunc('month', hoy.d)),
    'prev_month', (select jsonb_build_object('count', count(*), 'total_usd', coalesce(sum(total_usd), 0), 'profit_usd', coalesce(sum(profit_usd), 0)) from v, hoy where date_trunc('month', v.d) = date_trunc('month', hoy.d - interval '1 month')),
    'series', (select coalesce(jsonb_agg(jsonb_build_object('d', d, 'total', total, 'profit', profit, 'n', n) order by d), '[]'::jsonb) from serie),
    'waiting', (select count(*) from fonos.conversations c where c.org_id = p_org and c.waiting_since is not null and c.archived = false and c.kind = 'customer'),
    'unread', (select coalesce(sum(c.unread_count), 0) from fonos.conversations c where c.org_id = p_org and c.archived = false),
    'stock', (select jsonb_build_object(
        'units', coalesce(sum(qty) filter (where kind = 'device'), 0),
        'cost_usd', coalesce(sum(qty * cost_usd), 0),
        'price_usd', coalesce(sum(qty * price_usd), 0),
        'consigned_units', coalesce(sum(qty) filter (where kind = 'device' and ownership = 'consignment'), 0),
        'own_units', coalesce(sum(qty) filter (where kind = 'device' and ownership <> 'consignment'), 0),
        'own_cost_usd', coalesce(sum(qty * cost_usd) filter (where ownership <> 'consignment'), 0))
      from fonos.stock_items s where s.org_id = p_org and s.status in ('available', 'reserved')),
    'supplier_debt_usd', (select coalesce(sum(l.amount_usd), 0) from fonos.supplier_ledger l where l.org_id = p_org),
    'cash', (select coalesce(jsonb_agg(jsonb_build_object('currency', currency, 'balance', balance)), '[]'::jsonb)
             from (select b.currency, sum(b.balance) as balance from fonos.account_balances b where b.org_id = p_org and b.is_active group by 1) x),
    'top', (select coalesce(jsonb_agg(jsonb_build_object('title', title, 'units', units, 'total_usd', total) order by units desc, total desc), '[]'::jsonb)
            from (select i.title, sum(i.qty)::int as units, sum(i.total_usd) as total
                  from fonos.sale_items i join v on v.id = i.sale_id, hoy
                  where date_trunc('month', v.d) = date_trunc('month', hoy.d) group by 1 order by 2 desc, 3 desc limit 5) t),
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'number', number, 'customer_name', customer_name, 'total_usd', total_usd, 'profit_usd', profit_usd, 'occurred_at', occurred_at, 'seller_name', seller_name) order by occurred_at desc), '[]'::jsonb)
               from (select * from v order by occurred_at desc limit 6) r)
  )
$$;

-- ── Crear la organización (y su configuración de arranque) ──────────────────
create or replace function fonos_private.create_organization(p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_org uuid := gen_random_uuid();
  v_email text;
  v_display text;
begin
  if v_uid is null then raise exception 'Tu sesión venció' using errcode = '28000'; end if;
  if (select count(*) from fonos.memberships m where m.user_id = v_uid and m.role = 'owner') >= 5 then
    raise exception 'Llegaste al máximo de organizaciones por cuenta';
  end if;
  select u.email, coalesce(nullif(u.raw_user_meta_data->>'full_name', ''), split_part(u.email, '@', 1))
    into v_email, v_display from auth.users u where u.id = v_uid;

  insert into fonos.organizations (id, name, created_by, settings) values (v_org, btrim(p_name), v_uid, jsonb_build_object(
    'fx', jsonb_build_object('mode', 'max_dia', 'kind', 'blue', 'region', 'cordoba', 'adjust_pct', 0, 'adjust_abs', 0),
    'pricing', jsonb_build_object('markup_usd', 60, 'markup_pct', 0, 'used_markup_usd', 80, 'round_to', 5),
    'business', jsonb_build_object(
      'hours', 'Lunes a sábado de 10 a 20 h',
      'warranty', 'Sellados: garantía oficial Apple de 1 año. Usados: 3 meses de garantía nuestra.',
      'payment', 'Efectivo en dólares o pesos, transferencia y tarjeta en cuotas.',
      'shipping', 'Retiro en el local o envío a todo el país.'),
    'ai', jsonb_build_object('enabled', true, 'mode', 'suggest', 'tone', 'cercano', 'auto_tag', true)
  ));
  insert into fonos.memberships (org_id, user_id, role, display_name, email) values (v_org, v_uid, 'owner', v_display, v_email);

  insert into fonos.accounts (org_id, name, kind, currency, color, sort) values
    (v_org, 'Efectivo USD', 'cash', 'USD', 'green', 1),
    (v_org, 'Efectivo ARS', 'cash', 'ARS', 'mint', 2),
    (v_org, 'Mercado Pago', 'wallet', 'ARS', 'cyan', 3),
    (v_org, 'Banco', 'bank', 'ARS', 'indigo', 4),
    (v_org, 'USDT', 'crypto', 'USDT', 'teal', 5);

  insert into fonos.tags (org_id, name, color, slug, sort) values
    (v_org, 'Consulta de precio', 'blue', 'consulta_precio', 1),
    (v_org, 'Quiere comprar', 'green', 'compra', 2),
    (v_org, 'Plan canje', 'orange', 'canje', 3),
    (v_org, 'Cuotas', 'purple', 'cuotas', 4),
    (v_org, 'Servicio técnico', 'pink', 'soporte', 5),
    (v_org, 'Seguimiento', 'yellow', 'seguimiento', 6),
    (v_org, 'Venta cerrada', 'mint', 'venta', 7);

  insert into fonos.payment_plans (org_id, name, installments, surcharge_pct, sort) values
    (v_org, '1 pago', 1, 8, 1), (v_org, '3 cuotas', 3, 18, 2), (v_org, '6 cuotas', 6, 34, 3), (v_org, '12 cuotas', 12, 65, 4);

  insert into fonos.quick_replies (org_id, title, shortcut, body, sort) values
    (v_org, 'Saludo', 'hola', '¡Hola! 👋 Gracias por escribirnos. ¿Qué modelo estás buscando?', 1),
    (v_org, 'Formas de pago', 'pago', 'Podés pagar en efectivo (dólares o pesos al cambio del día), por transferencia o con tarjeta en cuotas.', 2),
    (v_org, 'Garantía', 'garantia', 'Los equipos sellados tienen 1 año de garantía oficial Apple. Los usados, 3 meses de garantía con nosotros.', 3),
    (v_org, 'Plan canje', 'canje', 'Sí, tomamos tu equipo en parte de pago. ¿Me pasás modelo, capacidad, estado de batería y si tiene algún detalle?', 4),
    (v_org, 'Horarios', 'horario', 'Estamos de lunes a sábado de 10 a 20 h.', 5);
  return v_org;
end $$;

-- ── Secretos por organización (Vault) ───────────────────────────────────────
create or replace function fonos_private.set_secret(p_org uuid, p_name text, p_value text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_vault uuid;
begin
  if not exists (select 1 from fonos.memberships m where m.org_id = p_org and m.user_id = v_uid and m.role in ('owner','admin')) then
    raise exception 'Sólo el dueño o un administrador puede cambiar las claves' using errcode = '42501';
  end if;
  select s.vault_id into v_vault from fonos_private.org_secrets s where s.org_id = p_org and s.name = p_name;
  if p_value is null or btrim(p_value) = '' then
    if v_vault is not null then
      delete from fonos_private.org_secrets s where s.org_id = p_org and s.name = p_name;
      delete from vault.secrets v where v.id = v_vault;
    end if;
    return;
  end if;
  if v_vault is null then
    v_vault := vault.create_secret(btrim(p_value), 'fonos:' || p_org::text || ':' || p_name, 'fonOS · secreto de organización');
    insert into fonos_private.org_secrets (org_id, name, vault_id, hint, updated_by)
    values (p_org, p_name, v_vault, '••••' || right(btrim(p_value), 4), v_uid);
  else
    perform vault.update_secret(v_vault, btrim(p_value));
    update fonos_private.org_secrets s set hint = '••••' || right(btrim(p_value), 4), updated_by = v_uid, updated_at = now()
      where s.org_id = p_org and s.name = p_name;
  end if;
end $$;

create or replace function fonos_private.secrets_status(p_org uuid)
returns table (name text, hint text, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.name, s.hint, s.updated_at from fonos_private.org_secrets s
  where s.org_id = p_org
    and exists (select 1 from fonos.memberships m where m.org_id = p_org and m.user_id = (select auth.uid()))
$$;

-- Sólo para el service role (Edge Functions): lee el secreto en claro.
create or replace function fonos_private.get_secret(p_org uuid, p_name text)
returns text language sql stable security definer set search_path = '' as $$
  select d.decrypted_secret from fonos_private.org_secrets s
  join vault.decrypted_secrets d on d.id = s.vault_id
  where s.org_id = p_org and s.name = p_name
$$;

create or replace function fonos_private.create_api_key(p_org uuid, p_name text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_key text := 'fonos_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if not exists (select 1 from fonos.memberships m where m.org_id = p_org and m.user_id = v_uid and m.role in ('owner','admin')) then
    raise exception 'Sólo el dueño o un administrador puede crear claves' using errcode = '42501';
  end if;
  insert into fonos.api_keys (org_id, name, prefix, key_hash, created_by)
  values (p_org, coalesce(nullif(btrim(p_name), ''), 'Clave'), left(v_key, 14), encode(sha256(convert_to(v_key, 'UTF8')), 'hex'), v_uid);
  return v_key;
end $$;

-- Envoltorios expuestos (SECURITY INVOKER).
create or replace function fonos.create_organization(p_name text)
returns uuid language sql security invoker set search_path = '' as $$ select fonos_private.create_organization(p_name) $$;

create or replace function fonos.set_secret(p_org uuid, p_name text, p_value text)
returns void language sql security invoker set search_path = '' as $$ select fonos_private.set_secret(p_org, p_name, p_value) $$;

create or replace function fonos.secrets_status(p_org uuid)
returns table (name text, hint text, updated_at timestamptz)
language sql stable security invoker set search_path = '' as $$ select * from fonos_private.secrets_status(p_org) $$;

create or replace function fonos.create_api_key(p_org uuid, p_name text)
returns text language sql security invoker set search_path = '' as $$ select fonos_private.create_api_key(p_org, p_name) $$;

create or replace function fonos.get_secret(p_org uuid, p_name text)
returns text language sql stable security invoker set search_path = '' as $$ select fonos_private.get_secret(p_org, p_name) $$;

create or replace function fonos.verify_api_key(p_key text)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare v_org uuid;
begin
  update fonos.api_keys k set last_used_at = now()
    where k.key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex') and k.revoked_at is null
    returning k.org_id into v_org;
  return v_org;
end $$;

-- ── Entrada de un mensaje desde el webhook de Meta (service role) ───────────
create or replace function fonos.ingest_message(
  p_platform text, p_channel_external text, p_from text, p_name text, p_type text, p_body text,
  p_external_id text, p_media_url text default null, p_media_mime text default null, p_meta jsonb default null,
  p_at timestamptz default now(), p_username text default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  ch fonos.channels%rowtype;
  v_contact uuid;
  v_conv uuid;
  v_kind text;
  v_supplier uuid;
  v_msg uuid;
begin
  select * into ch from fonos.channels c where c.platform = p_platform and c.external_id = p_channel_external;
  if not found then return jsonb_build_object('ok', false, 'reason', 'canal_desconocido'); end if;

  if p_platform = 'whatsapp' then
    insert into fonos.contacts (org_id, name, phone, wa_id)
    values (ch.org_id, nullif(btrim(coalesce(p_name, '')), ''), '+' || p_from, p_from)
    on conflict (org_id, wa_id) where wa_id is not null
      do update set name = coalesce(fonos.contacts.name, excluded.name), updated_at = now()
    returning id into v_contact;
  else
    insert into fonos.contacts (org_id, name, ig_id, ig_username)
    values (ch.org_id, nullif(btrim(coalesce(p_name, '')), ''), p_from, nullif(p_username, ''))
    on conflict (org_id, ig_id) where ig_id is not null
      do update set ig_username = coalesce(excluded.ig_username, fonos.contacts.ig_username),
                    name = coalesce(fonos.contacts.name, excluded.name), updated_at = now()
    returning id into v_contact;
  end if;

  insert into fonos.conversations (org_id, channel_id, contact_id, platform)
  values (ch.org_id, ch.id, v_contact, p_platform)
  on conflict (org_id, platform, contact_id) do update set channel_id = excluded.channel_id
  returning id, kind, supplier_id into v_conv, v_kind, v_supplier;

  insert into fonos.messages (org_id, conversation_id, direction, type, body, media_url, media_mime, media_meta, status, external_id, sender, created_at)
  values (ch.org_id, v_conv, 'inbound', coalesce(nullif(p_type, ''), 'text'), p_body, p_media_url, p_media_mime, p_meta,
          'received', p_external_id, 'customer', coalesce(p_at, now()))
  on conflict (org_id, external_id) where external_id is not null do nothing
  returning id into v_msg;

  update fonos.channels c set last_event_at = now(), status = 'connected', last_error = null where c.id = ch.id;

  return jsonb_build_object('ok', true, 'org_id', ch.org_id, 'channel_id', ch.id, 'conversation_id', v_conv, 'contact_id', v_contact,
                            'message_id', v_msg, 'duplicate', v_msg is null, 'kind', v_kind, 'supplier_id', v_supplier);
end $$;

-- ── Permisos de ejecución ───────────────────────────────────────────────────
revoke execute on all functions in schema fonos from public, anon;
revoke execute on all functions in schema fonos_private from public, anon;

grant execute on function
  fonos.fx_current(uuid), fonos.create_sale(jsonb), fonos.void_sale(uuid, text),
  fonos.settle_supplier(uuid, uuid, numeric, uuid, numeric, numeric, text),
  fonos.transfer_between_accounts(uuid, uuid, uuid, numeric, numeric, text),
  fonos.ingest_price_list(uuid, uuid, jsonb, text, text, text, uuid, uuid, timestamptz),
  fonos.pending_conversations(uuid), fonos.dashboard(uuid), fonos.create_organization(text),
  fonos.set_secret(uuid, text, text), fonos.secrets_status(uuid), fonos.create_api_key(uuid, text)
to authenticated, service_role;

grant execute on function
  fonos_private.my_orgs(), fonos_private.my_admin_orgs(), fonos_private.create_organization(text),
  fonos_private.set_secret(uuid, text, text), fonos_private.secrets_status(uuid), fonos_private.create_api_key(uuid, text)
to authenticated, service_role;

-- Sólo el service role (Edge Functions).
grant execute on function fonos.get_secret(uuid, text), fonos.verify_api_key(text),
  fonos.ingest_message(text, text, text, text, text, text, text, text, text, jsonb, timestamptz, text),
  fonos_private.get_secret(uuid, text)
to service_role;
