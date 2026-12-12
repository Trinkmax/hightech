-- =============================================================================
-- fonOS · 04 · Datos de ejemplo, alta de cuentas y archivos del chat
-- =============================================================================

-- ── Freno de altas (lo usa la Edge Function fonos-signup) ───────────────────
create table fonos_private.signup_attempts (
  id bigint generated always as identity primary key,
  ip text not null,
  at timestamptz not null default now()
);
create index signup_attempts_idx on fonos_private.signup_attempts (ip, at desc);
alter table fonos_private.signup_attempts enable row level security;
grant all on fonos_private.signup_attempts to service_role;

-- Hasta 6 altas por hora desde una misma IP y 80 en total.
create or replace function fonos.signup_allowed(p_ip text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare v_ip int; v_all int;
begin
  delete from fonos_private.signup_attempts where at < now() - interval '1 day';
  select count(*) filter (where ip = coalesce(p_ip, '?')), count(*) into v_ip, v_all
    from fonos_private.signup_attempts where at > now() - interval '1 hour';
  if v_ip >= 6 or v_all >= 80 then return false; end if;
  insert into fonos_private.signup_attempts (ip) values (coalesce(p_ip, '?'));
  return true;
end $$;
revoke execute on function fonos.signup_allowed(text) from public, anon, authenticated;
grant execute on function fonos.signup_allowed(text) to service_role;

-- ── Archivos del chat (fotos, audios): un bucket privado, una carpeta por organización ──
insert into storage.buckets (id, name, public, file_size_limit)
values ('fonos-media', 'fonos-media', false, 26214400)
on conflict (id) do nothing;

create policy "fonos media: miembros leen" on storage.objects for select to authenticated
  using (bucket_id = 'fonos-media' and (storage.foldername(name))[1] in (select o::text from fonos_private.my_orgs() o));
create policy "fonos media: miembros suben" on storage.objects for insert to authenticated
  with check (bucket_id = 'fonos-media' and (storage.foldername(name))[1] in (select o::text from fonos_private.my_orgs() o));

-- ── Datos de ejemplo de una organización recién creada ──────────────────────
create or replace function fonos.seed_demo(p_org uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $fn$
declare
  v_uid uuid := (select auth.uid());
  v_seller text;
  v_now timestamptz := now();
  v_hoy timestamptz := date_trunc('day', now() at time zone 'America/Argentina/Cordoba') at time zone 'America/Argentina/Cordoba';
  v_fx numeric;
  s uuid[] := array[null, null, null, null]::uuid[];
  sc uuid[] := array[null, null, null, null]::uuid[];
  a_usd uuid; a_ars uuid; a_mp uuid; a_bank uuid;
  ch_wa uuid; ch_ig uuid;
  t_precio uuid; t_compra uuid; t_canje uuid; t_cuotas uuid; t_soporte uuid; t_venta uuid;
  c uuid; cv uuid; c_sofia uuid; c_nico uuid;
  titles text[] := array['iPhone 16 128GB Negro','AirPods Pro 2','iPhone 15 Pro 256GB Natural','iPhone 17 Pro 256GB Negro',
    'iPhone 13 128GB Medianoche','iPhone 16e 128GB Blanco','Apple Watch Series 10 46mm','iPhone 17 256GB Azul',
    'iPhone 14 Pro 128GB Violeta','iPhone 16 Pro Max 256GB Desierto','Funda MagSafe + vidrio templado','iPhone 15 128GB Rosa'];
  prices numeric[] := array[855, 275, 930, 1310, 470, 650, 480, 985, 695, 1260, 30, 770];
  costs  numeric[] := array[790, 215, 850, 1240, 390, 590, 420, 920, 610, 1190, 11, 700];
  sups   int[]     := array[1, 2, 3, 1, 3, 2, 2, 1, 3, 4, 0, 1];
  names  text[] := array['Sofía Bustos','Marcos Paz','Julieta Sosa','Ramiro Quiroga','Florencia Díaz','Bruno Castillo',
    'Micaela Ríos','Ignacio Vera','Carla Benítez','Emiliano Torres','Paula Acosta','Gonzalo Herrera'];
  i int; k int; v_day int; v_when timestamptz; v_sale uuid; v_item uuid; v_acc uuid; v_cur text; v_amount numeric; v_rate numeric;
  v_set uuid;
begin
  if not exists (select 1 from fonos.memberships m where m.org_id = p_org and m.user_id = v_uid and m.role in ('owner','admin')) then
    raise exception 'Sólo el dueño puede cargar los datos de ejemplo' using errcode = '42501';
  end if;
  if exists (select 1 from fonos.suppliers x where x.org_id = p_org) or exists (select 1 from fonos.conversations x where x.org_id = p_org) then
    raise exception 'Esta organización ya tiene datos cargados';
  end if;
  select m.display_name into v_seller from fonos.memberships m where m.org_id = p_org and m.user_id = v_uid;
  select coalesce((select x.rate from fonos.fx_current(p_org) x), 1697) into v_fx;

  -- Cuentas (las creó create_organization): saldo inicial y datos para transferir.
  select id into a_usd from fonos.accounts where org_id = p_org and name = 'Efectivo USD';
  select id into a_ars from fonos.accounts where org_id = p_org and name = 'Efectivo ARS';
  select id into a_mp from fonos.accounts where org_id = p_org and name = 'Mercado Pago';
  select id into a_bank from fonos.accounts where org_id = p_org and name = 'Banco';
  update fonos.accounts set opening_balance = 2400 where id = a_usd;
  update fonos.accounts set opening_balance = 380000 where id = a_ars;
  update fonos.accounts set opening_balance = 640000, alias = 'local.iphone.mp', holder = 'Titular de la cuenta' where id = a_mp;
  update fonos.accounts set opening_balance = 1850000, alias = 'local.iphone.banco', cbu = '0000003100012345678901', holder = 'Titular de la cuenta' where id = a_bank;
  update fonos.accounts set opening_balance = 450 where org_id = p_org and name = 'USDT';

  select id into t_precio from fonos.tags where org_id = p_org and slug = 'consulta_precio';
  select id into t_compra from fonos.tags where org_id = p_org and slug = 'compra';
  select id into t_canje from fonos.tags where org_id = p_org and slug = 'canje';
  select id into t_cuotas from fonos.tags where org_id = p_org and slug = 'cuotas';
  select id into t_soporte from fonos.tags where org_id = p_org and slug = 'soporte';
  select id into t_venta from fonos.tags where org_id = p_org and slug = 'venta';

  -- Canales (sin conectar: se conectan en Ajustes con los datos de Meta).
  insert into fonos.channels (org_id, platform, name, display_id) values (p_org, 'whatsapp', 'WhatsApp del local', '+54 9 351 555-0100') returning id into ch_wa;
  insert into fonos.channels (org_id, platform, name, display_id) values (p_org, 'instagram', 'Instagram', '@tulocal') returning id into ch_ig;

  -- Proveedores.
  insert into fonos.suppliers (org_id, name, phone, color, notes) values
    (p_org, 'Tecno Import', '+5493515550111', 'blue', 'Sellados. Manda la lista por difusión todos los días a las 10.') returning id into s[1];
  insert into fonos.suppliers (org_id, name, phone, color, notes) values
    (p_org, 'iPoint Mayorista', '+5493515550122', 'purple', 'Ecosistema Apple completo. Comparte una planilla de Google.') returning id into s[2];
  insert into fonos.suppliers (org_id, name, phone, color, notes) values
    (p_org, 'CBA Cell', '+5493515550133', 'orange', 'Usados seleccionados, con batería informada.') returning id into s[3];
  insert into fonos.suppliers (org_id, name, phone, color, notes) values
    (p_org, 'Apple Zone', '+5493515550144', 'green', 'Sellados y accesorios. Lista por grupo de WhatsApp.') returning id into s[4];

  -- El chat de cada proveedor (marcado como proveedor: la IA lee sus listas).
  for i in 1..4 loop
    insert into fonos.contacts (org_id, name, phone, wa_id, kind)
      select p_org, x.name, x.phone, regexp_replace(x.phone, '[^0-9]', '', 'g'), 'supplier' from fonos.suppliers x where x.id = s[i]
      returning id into c;
    update fonos.suppliers set contact_id = c where id = s[i];
    insert into fonos.conversations (org_id, channel_id, contact_id, platform, kind, supplier_id, pinned)
      values (p_org, ch_wa, c, 'whatsapp', 'supplier', s[i], i = 1) returning id into cv;
    sc[i] := cv;
    insert into fonos.supplier_sources (org_id, supplier_id, kind, conversation_id, label)
      values (p_org, s[i], 'whatsapp', cv, case when i = 4 then 'Grupo «Apple Zone mayoristas»' else 'Difusión de WhatsApp' end);
  end loop;
  insert into fonos.supplier_sources (org_id, supplier_id, kind, label, is_active, last_status)
    values (p_org, s[2], 'sheet', 'Planilla de precios (Google Sheets)', false, 'Pegá el link de la planilla para activarla');

  -- Stock disponible.
  insert into fonos.stock_items (org_id, kind, category, title, model, storage, color, condition, variant_key, imei, battery_health, qty, supplier_id, ownership, cost_usd, price_usd, received_at) values
    (p_org, 'device', 'iphone', 'iPhone 17 Pro Max 256GB Natural', 'iPhone 17 Pro Max', '256GB', 'Natural', 'new', 'iphone-17-pro-max-256', '356789104512873', null, 1, s[1], 'consignment', 1340, 1420, v_now - interval '2 days'),
    (p_org, 'device', 'iphone', 'iPhone 17 Pro Max 256GB Naranja', 'iPhone 17 Pro Max', '256GB', 'Naranja', 'new', 'iphone-17-pro-max-256', '356789104518266', null, 1, s[1], 'consignment', 1340, 1420, v_now - interval '2 days'),
    (p_org, 'device', 'iphone', 'iPhone 17 Pro 256GB Negro', 'iPhone 17 Pro', '256GB', 'Negro', 'new', 'iphone-17-pro-256', '356789104521874', null, 1, s[1], 'consignment', 1240, 1310, v_now - interval '4 days'),
    (p_org, 'device', 'iphone', 'iPhone 17 256GB Azul', 'iPhone 17', '256GB', 'Azul', 'new', 'iphone-17-256', '356789104533061', null, 1, s[1], 'consignment', 920, 985, v_now - interval '1 day'),
    (p_org, 'device', 'iphone', 'iPhone Air 256GB Celeste', 'iPhone Air', '256GB', 'Celeste', 'new', 'iphone-air-256', '356789104540017', null, 1, s[4], 'consignment', 1050, 1115, v_now - interval '6 days'),
    (p_org, 'device', 'iphone', 'iPhone 16 Pro 256GB Desierto', 'iPhone 16 Pro', '256GB', 'Desierto', 'new', 'iphone-16-pro-256', '353901117620453', null, 1, s[4], 'consignment', 1090, 1160, v_now - interval '3 days'),
    (p_org, 'device', 'iphone', 'iPhone 16 128GB Blanco', 'iPhone 16', '128GB', 'Blanco', 'new', 'iphone-16-128', '353901117635110', null, 1, s[1], 'consignment', 790, 855, v_now - interval '5 days'),
    (p_org, 'device', 'iphone', 'iPhone 16e 128GB Negro', 'iPhone 16e', '128GB', 'Negro', 'new', 'iphone-16e-128', '353901117641902', null, 1, s[2], 'consignment', 590, 650, v_now - interval '8 days'),
    (p_org, 'device', 'iphone', 'iPhone 15 128GB Rosa', 'iPhone 15', '128GB', 'Rosa', 'new', 'iphone-15-128', '352846110093274', null, 1, s[1], 'own', 700, 770, v_now - interval '12 days'),
    (p_org, 'device', 'iphone', 'iPhone 15 Pro Max 256GB Natural', 'iPhone 15 Pro Max', '256GB', 'Natural', 'used', 'iphone-15-pro-max-256', '352846110120988', 91, 1, s[3], 'consignment', 940, 1030, v_now - interval '3 days'),
    (p_org, 'device', 'iphone', 'iPhone 14 Pro 128GB Violeta', 'iPhone 14 Pro', '128GB', 'Violeta', 'used', 'iphone-14-pro-128', '350291880447215', 90, 1, s[3], 'consignment', 610, 695, v_now - interval '7 days'),
    (p_org, 'device', 'iphone', 'iPhone 13 128GB Medianoche', 'iPhone 13', '128GB', 'Medianoche', 'used', 'iphone-13-128', '350291880451672', 89, 1, s[3], 'consignment', 390, 470, v_now - interval '9 days'),
    (p_org, 'device', 'iphone', 'iPhone 12 128GB Negro', 'iPhone 12', '128GB', 'Negro', 'used', 'iphone-12-128', '356420105518830', 86, 1, null, 'trade_in', 300, 380, v_now - interval '6 days'),
    (p_org, 'device', 'iphone', 'iPhone 11 64GB Blanco', 'iPhone 11', '64GB', 'Blanco', 'used', 'iphone-11-64', '356420105523391', 84, 1, null, 'trade_in', 215, 290, v_now - interval '15 days'),
    (p_org, 'device', 'watch', 'Apple Watch Series 10 46mm Negro', 'Apple Watch Series 10 46mm', null, 'Negro', 'new', 'apple-watch-series-10-46mm', null, null, 1, s[2], 'consignment', 420, 480, v_now - interval '10 days'),
    (p_org, 'device', 'ipad', 'iPad 11" A16 128GB Plata', 'iPad 11" A16', '128GB', 'Plata', 'new', 'ipad-11-a16-128', null, null, 1, s[2], 'consignment', 390, 450, v_now - interval '4 days'),
    (p_org, 'accessory', 'airpods', 'AirPods Pro 2', 'AirPods Pro 2', null, null, 'new', 'airpods-pro-2', null, null, 4, s[2], 'consignment', 215, 275, v_now - interval '4 days'),
    (p_org, 'accessory', 'airpods', 'AirPods 4', 'AirPods 4', null, null, 'new', 'airpods-4', null, null, 3, s[2], 'consignment', 140, 185, v_now - interval '4 days'),
    (p_org, 'accessory', 'accessory', 'Cargador 20W original', null, null, null, 'new', 'cargador-20w', null, null, 12, null, 'own', 22, 35, v_now - interval '20 days'),
    (p_org, 'accessory', 'accessory', 'Funda MagSafe transparente', null, null, null, 'new', 'funda-magsafe', null, null, 20, null, 'own', 8, 20, v_now - interval '20 days'),
    (p_org, 'accessory', 'accessory', 'Vidrio templado', null, null, null, 'new', 'vidrio-templado', null, null, 35, null, 'own', 3, 10, v_now - interval '20 days'),
    (p_org, 'accessory', 'accessory', 'Cable USB-C 1 m', null, null, null, 'new', 'cable-usb-c', null, null, 15, null, 'own', 9, 18, v_now - interval '20 days');

  -- Ventas de las últimas dos semanas (alimentan el tablero, las cuentas y la cuenta corriente).
  for i in 0..23 loop
    k := (i * 5 + 3) % 12 + 1;
    v_day := 13 - (i * 13) / 23;
    v_when := v_hoy - make_interval(days => v_day) + make_interval(hours => 10 + (i * 7) % 9, mins => (i * 11) % 50);
    if v_when > v_now - interval '20 minutes' then v_when := v_now - make_interval(mins => 35 + (23 - i) * 50); end if;
    v_rate := v_fx - v_day * 3;
    v_sale := gen_random_uuid();
    insert into fonos.sales (id, org_id, number, customer_name, seller_id, seller_name, subtotal_usd, total_usd, fx_rate, total_ars, cost_usd, profit_usd, occurred_at, created_at)
    values (v_sale, p_org, i + 1, names[k], v_uid, v_seller, prices[k], prices[k], v_rate, round(prices[k] * v_rate, 2), costs[k], prices[k] - costs[k], v_when, v_when);
    insert into fonos.sale_items (org_id, sale_id, supplier_id, ownership, title, qty, unit_price_usd, unit_cost_usd, total_usd, created_at)
    values (p_org, v_sale, case when sups[k] > 0 then s[sups[k]] end, case when sups[k] > 0 then 'consignment' else 'own' end,
            titles[k], 1, prices[k], costs[k], prices[k], v_when)
    returning id into v_item;
    if sups[k] > 0 then
      insert into fonos.supplier_ledger (org_id, supplier_id, kind, amount_usd, sale_id, sale_item_id, description, occurred_at, created_by)
      values (p_org, s[sups[k]], 'consignment_sale', costs[k], v_sale, v_item, 'Venta #' || (i + 1) || ' · ' || titles[k], v_when, v_uid);
    end if;
    if i % 4 = 0 or i % 4 = 3 then v_acc := a_usd; v_cur := 'USD'; v_amount := prices[k];
    elsif i % 4 = 1 then v_acc := a_bank; v_cur := 'ARS'; v_amount := round(prices[k] * v_rate, -2);
    else v_acc := a_mp; v_cur := 'ARS'; v_amount := round(prices[k] * v_rate, -2);
    end if;
    insert into fonos.sale_payments (org_id, sale_id, account_id, method, currency, amount, fx_rate, amount_usd, created_at)
    values (p_org, v_sale, v_acc, case when v_cur = 'USD' then 'cash' else 'transfer' end, v_cur, v_amount, v_rate, prices[k], v_when);
    insert into fonos.account_movements (org_id, account_id, amount, amount_usd, fx_rate, kind, description, sale_id, occurred_at, created_by)
    values (p_org, v_acc, v_amount, prices[k], v_rate, 'sale', 'Venta #' || (i + 1) || ' · ' || names[k], v_sale, v_when, v_uid);
  end loop;

  -- Rendiciones a proveedores y gastos.
  v_set := gen_random_uuid();
  insert into fonos.supplier_settlements (id, org_id, supplier_id, amount_usd, account_id, currency, amount, notes, occurred_at, created_by)
    values (v_set, p_org, s[1], 2400, a_usd, 'USD', 2400, 'Rendición semanal', v_now - interval '5 days', v_uid);
  insert into fonos.account_movements (org_id, account_id, amount, amount_usd, kind, category, description, settlement_id, occurred_at, created_by)
    values (p_org, a_usd, -2400, -2400, 'settlement', 'Proveedores', 'Rendición a Tecno Import', v_set, v_now - interval '5 days', v_uid);
  insert into fonos.supplier_ledger (org_id, supplier_id, kind, amount_usd, settlement_id, description, occurred_at, created_by)
    values (p_org, s[1], 'settlement', -2400, v_set, 'Rendición · semanal', v_now - interval '5 days', v_uid);
  v_set := gen_random_uuid();
  insert into fonos.supplier_settlements (id, org_id, supplier_id, amount_usd, account_id, currency, amount, fx_rate, notes, occurred_at, created_by)
    values (v_set, p_org, s[3], 1000, a_bank, 'ARS', round(1000 * (v_fx - 24), -2), v_fx - 24, 'Transferencia', v_now - interval '8 days', v_uid);
  insert into fonos.account_movements (org_id, account_id, amount, amount_usd, fx_rate, kind, category, description, settlement_id, occurred_at, created_by)
    values (p_org, a_bank, -round(1000 * (v_fx - 24), -2), -1000, v_fx - 24, 'settlement', 'Proveedores', 'Rendición a CBA Cell', v_set, v_now - interval '8 days', v_uid);
  insert into fonos.supplier_ledger (org_id, supplier_id, kind, amount_usd, settlement_id, description, occurred_at, created_by)
    values (p_org, s[3], 'settlement', -1000, v_set, 'Rendición · transferencia', v_now - interval '8 days', v_uid);

  insert into fonos.account_movements (org_id, account_id, amount, amount_usd, fx_rate, kind, category, description, occurred_at, created_by) values
    (p_org, a_bank, -650000, -round(650000 / v_fx, 2), v_fx, 'expense', 'Alquiler', 'Alquiler del local', v_now - interval '10 days', v_uid),
    (p_org, a_mp, -120000, -round(120000 / v_fx, 2), v_fx, 'expense', 'Publicidad', 'Publicidad en Instagram', v_now - interval '6 days', v_uid),
    (p_org, a_ars, -48000, -round(48000 / v_fx, 2), v_fx, 'expense', 'Varios', 'Bolsas y packaging', v_now - interval '3 days', v_uid),
    (p_org, a_bank, -900000, -round(900000 / v_fx, 2), v_fx, 'expense', 'Sueldos', 'Sueldo vendedor', v_now - interval '11 days', v_uid);

  -- Promos y automatizaciones.
  insert into fonos.promotions (org_id, name, description, kind, value, applies_to) values
    (p_org, 'Efectivo en dólares', '5% de descuento pagando todo en dólares billete', 'percent', 5, '{"method":"cash","currency":"USD"}'::jsonb),
    (p_org, 'Combo protección', 'Funda + vidrio de regalo con tu iPhone sellado', 'amount_usd', 30, '{"category":"iphone","condition":"new"}'::jsonb);
  insert into fonos.automations (org_id, name, description, trigger, actions, is_active) values
    (p_org, 'Bienvenida fuera de horario', 'Avisa cuándo abrimos si escriben con el local cerrado',
     '{"event":"message_received","outside_hours":true,"only_first":true}'::jsonb,
     '[{"type":"reply","body":"¡Hola! 👋 Ahora estamos cerrados, pero mañana a las 10 te respondemos. Si querés, dejanos qué modelo buscás."}]'::jsonb, true),
    (p_org, 'Detectar plan canje', 'Etiqueta la conversación cuando preguntan por entregar su equipo',
     jsonb_build_object('event', 'message_received', 'keywords', jsonb_build_array('canje', 'parte de pago', 'entrego mi', 'toman mi')),
     jsonb_build_array(jsonb_build_object('type', 'tag', 'tag_id', t_canje)), true),
    (p_org, 'Responder precios con IA', 'La IA contesta sola las consultas de precio con la lista del día',
     '{"event":"message_received","keywords":["precio","cuanto sale","cuánto sale","cuanto está"]}'::jsonb,
     '[{"type":"ai_reply"}]'::jsonb, false);

  -- ── Chats de clientes ─────────────────────────────────────────────────────
  insert into fonos.contacts (org_id, name, phone, wa_id) values (p_org, 'Agustina Denhoff', '+5493515551201', '5493515551201') returning id into c;
  insert into fonos.conversations (org_id, channel_id, contact_id, platform, intent, summary) values (p_org, ch_wa, c, 'whatsapp', 'consulta_precio', 'Pregunta por iPhone 16 Pro 256 y colores') returning id into cv;
  insert into fonos.messages (org_id, conversation_id, direction, type, body, status, sender, created_at) values
    (p_org, cv, 'inbound', 'text', 'Hola! Buen día 🙌', 'received', 'customer', v_now - interval '5 minutes'),
    (p_org, cv, 'inbound', 'text', 'Tienen el iPhone 16 Pro de 256? En qué colores?', 'received', 'customer', v_now - interval '4 minutes');
  insert into fonos.conversation_tags (conversation_id, tag_id, org_id, source) values (cv, t_precio, p_org, 'ai');

  insert into fonos.contacts (org_id, name, phone, wa_id) values (p_org, 'Leonel Machado', '+5493515551202', '5493515551202') returning id into c;
  insert into fonos.conversations (org_id, channel_id, contact_id, platform, intent, summary) values (p_org, ch_wa, c, 'whatsapp', 'cuotas', 'Quiere el iPhone 15 de 128 en cuotas') returning id into cv;
  insert into fonos.messages (org_id, conversation_id, direction, type, body, status, sender, created_at) values
    (p_org, cv, 'inbound', 'text', 'Buenas! Cuánto está el 15 de 128gb?', 'received', 'customer', v_now - interval '27 minutes'),
    (p_org, cv, 'inbound', 'text', 'Y en cuotas se puede?', 'received', 'customer', v_now - interval '26 minutes');
  insert into fonos.conversation_tags (conversation_id, tag_id, org_id, source) values (cv, t_precio, p_org, 'ai'), (cv, t_cuotas, p_org, 'ai');

  insert into fonos.contacts (org_id, name, ig_id, ig_username) values (p_org, 'Martina Roldán', '17841400000000001', 'marti.roldan') returning id into c;
  insert into fonos.conversations (org_id, channel_id, contact_id, platform, intent, summary) values (p_org, ch_ig, c, 'instagram', 'canje', 'Quiere el 17 Pro entregando un iPhone 13') returning id into cv;
  insert into fonos.messages (org_id, conversation_id, direction, type, body, status, sender, created_at) values
    (p_org, cv, 'inbound', 'text', 'Holaa vi la publi del 17 pro 😍', 'received', 'customer', v_now - interval '72 minutes'),
    (p_org, cv, 'inbound', 'text', 'Toman mi 13 en parte de pago? Es de 128, batería 87%', 'received', 'customer', v_now - interval '70 minutes');
  insert into fonos.conversation_tags (conversation_id, tag_id, org_id, source) values (cv, t_canje, p_org, 'automation');

  insert into fonos.contacts (org_id, name, ig_id, ig_username) values (p_org, 'Camila Ferreyra', '17841400000000002', 'cami.ferreyra') returning id into c;
  insert into fonos.conversations (org_id, channel_id, contact_id, platform, intent, summary) values (p_org, ch_ig, c, 'instagram', 'consulta_precio', 'Pregunta por AirPods Pro 2 y descuento en efectivo') returning id into cv;
  insert into fonos.messages (org_id, conversation_id, direction, type, body, status, sender, created_at) values
    (p_org, cv, 'inbound', 'text', 'Precio de los airpods pro 2?', 'received', 'customer', v_now - interval '95 minutes'),
    (p_org, cv, 'outbound', 'text', '¡Hola Cami! Los AirPods Pro 2 están USD 275. Los tenemos en stock para retirar hoy 🙌', 'read', 'user', v_now - interval '88 minutes'),
    (p_org, cv, 'inbound', 'text', 'Y si pago en efectivo hay descuento?', 'received', 'customer', v_now - interval '13 minutes');
  insert into fonos.conversation_tags (conversation_id, tag_id, org_id, source) values (cv, t_precio, p_org, 'ai');

  insert into fonos.contacts (org_id, name, phone, wa_id) values (p_org, 'Tomás Villalba', '+5493515551203', '5493515551203') returning id into c;
  insert into fonos.conversations (org_id, channel_id, contact_id, platform, intent, summary) values (p_org, ch_wa, c, 'whatsapp', 'soporte', 'El iPhone que compró no carga con el cable') returning id into cv;
  insert into fonos.messages (org_id, conversation_id, direction, type, body, status, sender, created_at) values
    (p_org, cv, 'inbound', 'text', 'Hola, el iPhone que les compré la semana pasada no me carga con el cable que vino en la caja', 'received', 'customer', v_now - interval '3 hours 10 minutes'),
    (p_org, cv, 'inbound', 'image', null, 'received', 'customer', v_now - interval '3 hours 9 minutes');
  insert into fonos.conversation_tags (conversation_id, tag_id, org_id, source) values (cv, t_soporte, p_org, 'ai');

  insert into fonos.contacts (org_id, name, phone, wa_id) values (p_org, 'Nicolás Ávila', '+5493515551204', '5493515551204') returning id into c_nico;
  insert into fonos.conversations (org_id, channel_id, contact_id, platform, intent, summary, pinned) values (p_org, ch_wa, c_nico, 'whatsapp', 'compra', 'Reservó el 17 Pro Max natural con seña', true) returning id into cv;
  insert into fonos.messages (org_id, conversation_id, direction, type, body, status, sender, created_at) values
    (p_org, cv, 'inbound', 'text', 'Me guardás el 17 Pro Max natural hasta el sábado?', 'received', 'customer', v_now - interval '21 hours'),
    (p_org, cv, 'outbound', 'text', 'Dale Nico, te lo reservo con una seña de USD 100. Te paso el alias: local.iphone.mp', 'read', 'user', v_now - interval '20 hours 50 minutes'),
    (p_org, cv, 'inbound', 'text', 'Listo, ahí te transferí', 'received', 'customer', v_now - interval '20 hours 30 minutes'),
    (p_org, cv, 'inbound', 'image', null, 'received', 'customer', v_now - interval '20 hours 29 minutes'),
    (p_org, cv, 'outbound', 'text', 'Recibido 🙌 Queda reservado a tu nombre. Te esperamos el sábado.', 'read', 'user', v_now - interval '20 hours 10 minutes'),
    (p_org, cv, 'inbound', 'audio', null, 'received', 'customer', v_now - interval '48 minutes');
  update fonos.messages set media_meta = '{"voice":true,"duration":16}'::jsonb where conversation_id = cv and type = 'audio';
  insert into fonos.conversation_tags (conversation_id, tag_id, org_id, source) values (cv, t_compra, p_org, 'user');
  update fonos.stock_items set status = 'reserved', reserved_for = c_nico where org_id = p_org and imei = '356789104512873';

  insert into fonos.contacts (org_id, name, phone, wa_id) values (p_org, 'Sofía Bustos', '+5493515551205', '5493515551205') returning id into c_sofia;
  insert into fonos.conversations (org_id, channel_id, contact_id, platform, intent, summary) values (p_org, ch_wa, c_sofia, 'whatsapp', 'compra', 'Compró un iPhone 16 de 128') returning id into cv;
  insert into fonos.messages (org_id, conversation_id, direction, type, body, status, sender, created_at) values
    (p_org, cv, 'inbound', 'text', 'Hola! Sigue disponible el 16 negro?', 'received', 'customer', v_now - interval '5 hours'),
    (p_org, cv, 'outbound', 'text', '¡Hola Sofi! Sí, lo tenemos. USD 855 de contado o $ ' || to_char(round(855 * v_fx, -3), 'FM9G999G999') || ' por transferencia.', 'read', 'user', v_now - interval '4 hours 55 minutes'),
    (p_org, cv, 'inbound', 'text', 'Genial, paso en un rato', 'received', 'customer', v_now - interval '4 hours 50 minutes'),
    (p_org, cv, 'outbound', 'text', '¡Gracias por tu compra, Sofi! Cualquier cosa nos escribís 🙌', 'delivered', 'user', v_now - interval '2 hours 20 minutes');
  insert into fonos.conversation_tags (conversation_id, tag_id, org_id, source) values (cv, t_venta, p_org, 'user');
  update fonos.sales set contact_id = c_sofia, conversation_id = cv where org_id = p_org and customer_name = 'Sofía Bustos';

  insert into fonos.contacts (org_id, name, phone, wa_id) values (p_org, 'Juan Cruz Pereyra', '+5493515551206', '5493515551206') returning id into c;
  insert into fonos.conversations (org_id, channel_id, contact_id, platform) values (p_org, ch_wa, c, 'whatsapp') returning id into cv;
  insert into fonos.messages (org_id, conversation_id, direction, type, body, status, sender, created_at) values
    (p_org, cv, 'inbound', 'text', 'Me pasás la ubicación?', 'received', 'customer', v_now - interval '2 hours 5 minutes'),
    (p_org, cv, 'outbound', 'text', 'Estamos en Av. Colón 1234, local 5. De lunes a sábado de 10 a 20 h 📍', 'read', 'user', v_now - interval '2 hours'),
    (p_org, cv, 'inbound', 'text', 'Genial, gracias!', 'received', 'customer', v_now - interval '1 hour 58 minutes');

  insert into fonos.contacts (org_id, name, phone, wa_id) values (p_org, 'Valentina Gómez', '+5493515551207', '5493515551207') returning id into c;
  insert into fonos.conversations (org_id, channel_id, contact_id, platform, intent) values (p_org, ch_wa, c, 'whatsapp', 'consulta_precio') returning id into cv;
  insert into fonos.messages (org_id, conversation_id, direction, type, body, status, sender, created_at) values
    (p_org, cv, 'inbound', 'text', 'Hola, tienen iPad?', 'received', 'customer', v_now - interval '2 days 3 hours'),
    (p_org, cv, 'outbound', 'text', '¡Hola Valen! Sí, tenemos el iPad 11" de 128 GB a USD 450. ¿Lo querés para estudiar o para trabajar?', 'read', 'user', v_now - interval '2 days 2 hours 50 minutes');

  insert into fonos.contacts (org_id, name, phone, wa_id) values (p_org, 'Franco Luna', '+5493515551208', '5493515551208') returning id into c;
  insert into fonos.conversations (org_id, channel_id, contact_id, platform, intent) values (p_org, ch_wa, c, 'whatsapp', 'consulta_precio') returning id into cv;
  insert into fonos.messages (org_id, conversation_id, direction, type, body, status, sender, created_at) values
    (p_org, cv, 'inbound', 'text', 'Buenas, tenés usados? Busco algo hasta 500 dólares', 'received', 'customer', v_now - interval '2 days 1 hour');
  insert into fonos.conversation_tags (conversation_id, tag_id, org_id, source) values (cv, t_precio, p_org, 'ai');

  insert into fonos.contacts (org_id, name, ig_id, ig_username) values (p_org, 'Lucía Moyano', '17841400000000003', 'lu.moyano') returning id into c;
  insert into fonos.conversations (org_id, channel_id, contact_id, platform) values (p_org, ch_ig, c, 'instagram') returning id into cv;
  insert into fonos.messages (org_id, conversation_id, direction, type, body, status, sender, created_at) values
    (p_org, cv, 'inbound', 'text', 'Hacen envíos a Río Cuarto?', 'received', 'customer', v_now - interval '1 day 4 hours'),
    (p_org, cv, 'outbound', 'text', '¡Hola Lu! Sí, enviamos a todo el país por correo con seguro. A Río Cuarto llega en 24 a 48 h.', 'read', 'user', v_now - interval '1 day 3 hours 40 minutes'),
    (p_org, cv, 'inbound', 'text', 'Buenísimo, gracias!! 🙏', 'received', 'customer', v_now - interval '1 day 3 hours 30 minutes');

  -- Lo ya leído no cuenta como sin leer.
  update fonos.conversations set unread_count = 0
    where org_id = p_org and kind = 'customer' and last_message_at < v_now - interval '1 hour 30 minutes';

  return jsonb_build_object(
    'suppliers', jsonb_build_array(
      jsonb_build_object('key', 'tecno', 'id', s[1], 'conversation_id', sc[1]),
      jsonb_build_object('key', 'ipoint', 'id', s[2], 'conversation_id', sc[2]),
      jsonb_build_object('key', 'cba', 'id', s[3], 'conversation_id', sc[3]),
      jsonb_build_object('key', 'zone', 'id', s[4], 'conversation_id', sc[4])));
end $fn$;

revoke execute on function fonos.seed_demo(uuid) from public, anon;
grant execute on function fonos.seed_demo(uuid) to authenticated, service_role;

-- Vaciar los datos operativos de una organización (para arrancar en serio después de probar).
create or replace function fonos.clear_org_data(p_org uuid)
returns void language plpgsql security invoker set search_path = '' as $fn$
begin
  if not exists (select 1 from fonos.memberships m where m.org_id = p_org and m.user_id = (select auth.uid()) and m.role = 'owner') then
    raise exception 'Sólo el dueño puede vaciar los datos' using errcode = '42501';
  end if;
  delete from fonos.ai_drafts where org_id = p_org;
  delete from fonos.conversation_tags where org_id = p_org;
  delete from fonos.purchase_orders where org_id = p_org;
  delete from fonos.account_movements where org_id = p_org;
  delete from fonos.supplier_ledger where org_id = p_org;
  delete from fonos.supplier_settlements where org_id = p_org;
  delete from fonos.sales where org_id = p_org;
  delete from fonos.stock_items where org_id = p_org;
  delete from fonos.price_lists where org_id = p_org;
  delete from fonos.supplier_sources where org_id = p_org;
  delete from fonos.conversations where org_id = p_org;
  delete from fonos.suppliers where org_id = p_org;
  delete from fonos.contacts where org_id = p_org;
  delete from fonos.promotions where org_id = p_org;
  delete from fonos.automations where org_id = p_org;
  delete from fonos.channels where org_id = p_org;
  update fonos.accounts set opening_balance = 0, alias = null, cbu = null, holder = null where org_id = p_org;
end $fn$;
revoke execute on function fonos.clear_org_data(uuid) from public, anon;
grant execute on function fonos.clear_org_data(uuid) to authenticated, service_role;
