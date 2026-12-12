-- =============================================================================
-- fonOS · 02 · Seguridad: RLS por organización, permisos y tiempo real
-- Regla general: quien es miembro de una organización ve y opera sus datos.
-- Lo contable (ventas, movimientos, cuenta corriente) no se edita ni se borra
-- salvo dueño/admin. La configuración la tocan dueño/admin.
-- =============================================================================

-- Los helpers viven en el esquema privado (no expuesto por la API).
create or replace function fonos_private.my_orgs()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.org_id from fonos.memberships m where m.user_id = (select auth.uid())
$$;

create or replace function fonos_private.my_admin_orgs()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.org_id from fonos.memberships m
  where m.user_id = (select auth.uid()) and m.role in ('owner','admin')
$$;

revoke execute on all functions in schema fonos_private from public;
grant usage on schema fonos to authenticated, service_role;
grant usage on schema fonos_private to authenticated, service_role;
grant execute on function fonos_private.my_orgs() to authenticated, service_role;
grant execute on function fonos_private.my_admin_orgs() to authenticated, service_role;

alter default privileges in schema fonos revoke execute on functions from public;
alter default privileges in schema fonos_private revoke execute on functions from public;

-- Permisos de tabla: sólo usuarios con sesión (nunca anon).
grant select, insert, update, delete on all tables in schema fonos to authenticated;
grant all on all tables in schema fonos to service_role;
grant usage, select on all sequences in schema fonos to authenticated, service_role;
grant all on all tables in schema fonos_private to service_role;
alter default privileges in schema fonos grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema fonos grant all on tables to service_role;

do $$
declare
  t text;
  -- escribe cualquier miembro; borra cualquier miembro
  operativas text[] := array['conversation_tags','purchase_order_items','purchase_orders','price_lists','price_list_items','ai_drafts','supplier_sources'];
  -- escribe cualquier miembro; borra dueño/admin
  de_trabajo text[] := array['contacts','suppliers','stock_items','conversations','messages','tags','quick_replies'];
  -- inserta cualquier miembro; edita/borra dueño/admin (lo contable)
  contables  text[] := array['sales','sale_items','sale_payments','account_movements','supplier_ledger','supplier_settlements'];
  -- lee cualquier miembro; escribe dueño/admin (configuración)
  de_config  text[] := array['accounts','payment_plans','promotions','channels','automations'];
begin
  for t in select tablename from pg_tables where schemaname = 'fonos' loop
    execute format('alter table fonos.%I enable row level security', t);
  end loop;

  foreach t in array operativas || de_trabajo || contables || de_config loop
    execute format('create policy "miembros leen" on fonos.%I for select to authenticated using (org_id in (select fonos_private.my_orgs()))', t);
  end loop;

  foreach t in array operativas || de_trabajo || contables loop
    execute format('create policy "miembros crean" on fonos.%I for insert to authenticated with check (org_id in (select fonos_private.my_orgs()))', t);
  end loop;

  foreach t in array operativas || de_trabajo loop
    execute format('create policy "miembros editan" on fonos.%I for update to authenticated using (org_id in (select fonos_private.my_orgs())) with check (org_id in (select fonos_private.my_orgs()))', t);
  end loop;

  foreach t in array operativas loop
    execute format('create policy "miembros borran" on fonos.%I for delete to authenticated using (org_id in (select fonos_private.my_orgs()))', t);
  end loop;

  foreach t in array de_trabajo || contables || de_config loop
    execute format('create policy "admins borran" on fonos.%I for delete to authenticated using (org_id in (select fonos_private.my_admin_orgs()))', t);
  end loop;

  foreach t in array contables || de_config loop
    execute format('create policy "admins editan" on fonos.%I for update to authenticated using (org_id in (select fonos_private.my_admin_orgs())) with check (org_id in (select fonos_private.my_admin_orgs()))', t);
  end loop;

  foreach t in array de_config loop
    execute format('create policy "admins crean" on fonos.%I for insert to authenticated with check (org_id in (select fonos_private.my_admin_orgs()))', t);
  end loop;
end $$;

-- Organizaciones: se crean por RPC (create_organization); las edita dueño/admin.
create policy "miembros leen" on fonos.organizations for select to authenticated
  using (id in (select fonos_private.my_orgs()));
create policy "admins editan" on fonos.organizations for update to authenticated
  using (id in (select fonos_private.my_admin_orgs())) with check (id in (select fonos_private.my_admin_orgs()));

-- Equipo: lo ven los miembros; lo administra dueño/admin.
create policy "miembros leen" on fonos.memberships for select to authenticated
  using (org_id in (select fonos_private.my_orgs()));
create policy "admins crean" on fonos.memberships for insert to authenticated
  with check (org_id in (select fonos_private.my_admin_orgs()));
create policy "admins editan" on fonos.memberships for update to authenticated
  using (org_id in (select fonos_private.my_admin_orgs())) with check (org_id in (select fonos_private.my_admin_orgs()));
create policy "admins borran" on fonos.memberships for delete to authenticated
  using (org_id in (select fonos_private.my_admin_orgs()));

-- Dólar: lectura para cualquier usuario con sesión; escribe sólo el service role.
create policy "sesion lee" on fonos.fx_readings for select to authenticated using (true);

-- Claves de API: sólo dueño/admin.
create policy "admins leen" on fonos.api_keys for select to authenticated
  using (org_id in (select fonos_private.my_admin_orgs()));
create policy "admins editan" on fonos.api_keys for update to authenticated
  using (org_id in (select fonos_private.my_admin_orgs())) with check (org_id in (select fonos_private.my_admin_orgs()));
create policy "admins borran" on fonos.api_keys for delete to authenticated
  using (org_id in (select fonos_private.my_admin_orgs()));

-- Tiempo real: el chat, el stock y las ventas se actualizan solos en pantalla.
alter table fonos.messages replica identity full;
alter publication supabase_realtime add table
  fonos.messages, fonos.conversations, fonos.conversation_tags,
  fonos.stock_items, fonos.sales, fonos.fx_readings, fonos.price_lists;
