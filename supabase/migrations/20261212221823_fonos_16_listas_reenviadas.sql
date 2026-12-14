-- Listas que llegan sin remitente claro. Los proveedores las pasan por comunidades y grupos,
-- que la conexión oficial de WhatsApp no deja leer: alguien del local las reenvía al número
-- del negocio, y llegan todas del mismo celular.
--  · conversations.reads_lists: en ese chat se reenvían listas de varios proveedores.
--  · loose_lists: las que no se pudo reconocer de quién son. Una persona lo dice una vez y la
--    próxima se reconoce sola (por el formato, o por el chat si entra por un puente).
-- Al final está su prueba: si un caso no da, la migración no se aplica.

alter table fonos.conversations add column reads_lists boolean not null default false;
comment on column fonos.conversations.reads_lists is 'En este chat se reenvían listas de precios de varios proveedores.';

create table fonos.loose_lists (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references fonos.organizations (id) on delete cascade,
  raw_text        text not null,
  items_count     int not null default 0,
  -- De dónde llegó: el mensaje reenviado, o el chat de un puente (grupo, comunidad).
  message_id      uuid references fonos.messages (id) on delete set null,
  conversation_id uuid references fonos.conversations (id) on delete set null,
  external_ref    text,
  chat_name       text,
  -- pending: espera que digan de quién es · done: ya se cargó · dismissed: no servía
  status          text not null default 'pending' check (status in ('pending', 'done', 'dismissed')),
  -- Pendiente: el proveedor que parece ser (si hay uno). Cargada: de quién era.
  supplier_id     uuid references fonos.suppliers (id) on delete set null,
  received_at     timestamptz not null default now(),
  created_at      timestamptz not null default now()
);
create unique index loose_lists_message_idx on fonos.loose_lists (message_id) where message_id is not null;
-- De un mismo chat de un puente espera una sola: la última.
create unique index loose_lists_chat_idx on fonos.loose_lists (org_id, external_ref) where external_ref is not null and status = 'pending';
create index loose_lists_org_idx on fonos.loose_lists (org_id, status, received_at desc);
create index loose_lists_conversation_idx on fonos.loose_lists (conversation_id) where conversation_id is not null;
create index loose_lists_supplier_idx on fonos.loose_lists (supplier_id) where supplier_id is not null;

alter table fonos.loose_lists enable row level security;
create policy "miembros leen" on fonos.loose_lists for select to authenticated
  using (org_id in (select fonos_private.my_orgs()));
create policy "miembros resuelven" on fonos.loose_lists for update to authenticated
  using (org_id in (select fonos_private.my_orgs())) with check (org_id in (select fonos_private.my_orgs()));
grant select, update on fonos.loose_lists to authenticated;
grant all on fonos.loose_lists to service_role;
alter publication supabase_realtime add table fonos.loose_lists;

-- Guardar una para preguntar. Si el mismo chat de un puente ya tenía una esperando, vale la nueva.
create function fonos.hold_list(
  p_org uuid, p_text text, p_items int, p_message uuid default null, p_conversation uuid default null,
  p_external_ref text default null, p_chat_name text default null, p_supplier uuid default null, p_received_at timestamptz default null)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
begin
  if p_external_ref is not null then
    insert into fonos.loose_lists (org_id, raw_text, items_count, external_ref, chat_name, supplier_id, received_at)
    values (p_org, p_text, p_items, p_external_ref, p_chat_name, p_supplier, coalesce(p_received_at, now()))
    on conflict (org_id, external_ref) where external_ref is not null and status = 'pending'
      do update set raw_text = excluded.raw_text, items_count = excluded.items_count, chat_name = coalesce(excluded.chat_name, fonos.loose_lists.chat_name),
                    supplier_id = coalesce(excluded.supplier_id, fonos.loose_lists.supplier_id), received_at = excluded.received_at
    returning id into v_id;
  else
    insert into fonos.loose_lists (org_id, raw_text, items_count, message_id, conversation_id, supplier_id, received_at)
    values (p_org, p_text, p_items, p_message, p_conversation, p_supplier, coalesce(p_received_at, now()))
    on conflict (message_id) where message_id is not null do nothing
    returning id into v_id;
  end if;
  return v_id;
end $$;
revoke all on function fonos.hold_list(uuid, text, int, uuid, uuid, text, text, uuid, timestamptz) from public, anon, authenticated;
grant execute on function fonos.hold_list(uuid, text, int, uuid, uuid, text, text, uuid, timestamptz) to service_role;

-- ── La prueba ────────────────────────────────────────────────────────────────
do $prueba$
declare
  o uuid := gen_random_uuid(); ct uuid; c uuid; m uuid; a uuid; b uuid; l fonos.loose_lists%rowtype; n int;
begin
  begin
    insert into fonos.organizations (id, name, slug) values (o, 'Prueba', 'prueba-' || o);
    insert into fonos.contacts (org_id, name, wa_id) values (o, 'Yo', '5493510000009') returning id into ct;
    insert into fonos.conversations (org_id, contact_id, platform, kind, reads_lists) values (o, ct, 'whatsapp', 'supplier', true) returning id into c;
    insert into fonos.messages (org_id, conversation_id, direction, body, sender, status) values (o, c, 'inbound', 'lista', 'customer', 'received') returning id into m;
    a := fonos.hold_list(o, 'lista 1', 12, p_message := m, p_conversation := c);
    b := fonos.hold_list(o, 'lista 1', 12, p_message := m, p_conversation := c);
    assert a is not null and b is null, 'el mismo mensaje no entra dos veces';
    a := fonos.hold_list(o, 'ayer', 10, p_external_ref := '120@g.us', p_chat_name := 'Comunidad');
    b := fonos.hold_list(o, 'hoy', 11, p_external_ref := '120@g.us');
    select * into l from fonos.loose_lists where id = a;
    assert a = b and l.raw_text = 'hoy' and l.chat_name = 'Comunidad', 'de un mismo chat espera sólo la última';
    update fonos.loose_lists set status = 'done' where id = a;
    b := fonos.hold_list(o, 'mañana', 9, p_external_ref := '120@g.us');
    select count(*) into n from fonos.loose_lists where org_id = o;
    assert b <> a and n = 3, 'resuelta la anterior, la siguiente es otra';
    -- Otra persona, de ninguna organización, no ve nada.
    perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from fonos.loose_lists;
    assert n = 0, 'nadie ve las listas de otra organización';
    reset role;
    assert not has_function_privilege('authenticated', 'fonos.hold_list(uuid,text,int,uuid,uuid,text,text,uuid,timestamptz)', 'execute'), 'permisos';
    raise exception 'todo bien, se deshace';
  exception when others then
    reset role;
    if sqlerrm <> 'todo bien, se deshace' then raise; end if;
  end;
end $prueba$;
