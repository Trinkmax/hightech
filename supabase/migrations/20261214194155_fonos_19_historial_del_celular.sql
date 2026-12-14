-- fonOS 19 — Traer los chats que ya estaban en el celular
--
-- Un número puede estar a la vez en la app de WhatsApp Business y en la API. Al
-- conectarlo, Meta deja traer UNA sola vez los contactos agendados y los chats
-- de los últimos seis meses. Son miles de mensajes viejos: van a su propia tabla,
-- que no está en el tiempo real y no tiene disparadores, para que no cuenten
-- como «sin leer», no pidan respuesta ni muevan seguimientos, automatizaciones o IA.

-- 1. Lo que se habló antes de conectar el número ------------------------------
create table fonos.past_messages (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references fonos.organizations (id) on delete cascade,
  conversation_id uuid not null references fonos.conversations (id) on delete cascade,
  direction       text not null check (direction in ('inbound', 'outbound')),
  type            text not null,
  body            text,
  media_meta      jsonb,
  status          text not null check (status in ('sent', 'delivered', 'read', 'failed', 'received')),
  external_id     text not null,
  created_at      timestamptz not null,
  unique (org_id, external_id)
);
comment on table fonos.past_messages is 'Mensajes anteriores a conectar el número, traídos del celular. type = media: había un adjunto que quedó en el celular.';
create index past_messages_thread on fonos.past_messages (conversation_id, created_at desc);
alter table fonos.past_messages enable row level security;
create policy "miembros leen" on fonos.past_messages for select to authenticated using (org_id in (select fonos_private.my_orgs()));
revoke all on fonos.past_messages from anon, authenticated;
grant select on fonos.past_messages to authenticated;
grant all on fonos.past_messages to service_role;

-- El hilo completo, lo viejo y lo nuevo, para leerlo de una vez.
create view fonos.thread_messages with (security_invoker = true) as
  select id, org_id, conversation_id, direction, type, body, media_url, media_mime, media_meta, status, external_id,
         reply_to_id, sender, sent_by, error, created_at
    from fonos.messages
  union all
  select id, org_id, conversation_id, direction, type, body, null::text, null::text, media_meta, status, external_id,
         null::uuid, case when direction = 'inbound' then 'customer' else 'user' end, null::uuid, null::text, created_at
    from fonos.past_messages;
revoke all on fonos.thread_messages from anon, authenticated;
grant select on fonos.thread_messages to authenticated, service_role;

-- 2. Cómo está agendada cada persona en el celular ----------------------------
-- Es el nombre que el local le puso: manda sobre el del perfil de WhatsApp.
create table fonos_private.phone_names (
  org_id     uuid not null references fonos.organizations (id) on delete cascade,
  key        text not null,
  name       text, -- null: la sacaron de la agenda
  updated_at timestamptz not null default now(),
  primary key (org_id, key)
);
alter table fonos_private.phone_names enable row level security;
grant select, insert, update, delete on fonos_private.phone_names to service_role;

-- El mismo celular argentino puede venir con el 9 o sin él (en México, con el 1).
create function fonos_private.phone_key(p text) returns text
language sql immutable set search_path to '' as $$
  select case when d ~ '^549\d{10}$' then '54' || substr(d, 4)
              when d ~ '^521\d{10}$' then '52' || substr(d, 4)
              else nullif(d, '') end
    from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) x
$$;

create function fonos_private.name_from_phone() returns trigger
language plpgsql security definer set search_path to '' as $$
declare v text;
begin
  -- Si la está cargando una persona con un nombre escrito a mano, vale ese.
  if new.name is not null and auth.uid() is not null then return new; end if;
  select n.name into v from fonos_private.phone_names n
   where n.org_id = new.org_id and n.name is not null and n.key in (fonos_private.phone_key(new.wa_id), new.wa_user_id) limit 1;
  new.name := coalesce(v, new.name);
  return new;
end $$;
create trigger contacts_phone_name before insert on fonos.contacts
  for each row when (new.wa_id is not null or new.wa_user_id is not null) execute function fonos_private.name_from_phone();

-- p_rows: [{ phone, user_id, name, remove }], en el orden en que pasaron.
create function fonos.sync_phone_names(p_org uuid, p_rows jsonb) returns integer
language plpgsql set search_path to '' as $$
declare v_n integer;
begin
  with x as (
    select fonos_private.phone_key(r.v ->> 'phone') as phone, nullif(btrim(r.v ->> 'user_id'), '') as uid,
           left(nullif(btrim(r.v ->> 'name'), ''), 120) as name, coalesce((r.v ->> 'remove')::boolean, false) as remove, r.n
      from jsonb_array_elements(p_rows) with ordinality as r(v, n)
  ), k as (
    -- De cada persona vale lo último que pasó.
    select distinct on (y.key) y.key, y.name, y.remove
      from (select phone as key, name, remove, n from x where phone is not null
            union all select uid, name, remove, n from x where uid is not null) y
     order by y.key, y.n desc
  ), kept as (
    insert into fonos_private.phone_names (org_id, key, name)
    select p_org, k.key, case when k.remove then null else k.name end from k
    on conflict (org_id, key) do update set name = excluded.name, updated_at = now()
  ), people as materialized (
    select c.id, fonos_private.phone_key(c.wa_id) as phone, c.wa_user_id as uid from fonos.contacts c where c.org_id = p_org
  ), match as (
    select distinct on (m.id) m.id, m.name
      from (select p.id, k.name from people p join k on k.key = p.phone where not k.remove and k.name is not null
            union all select p.id, k.name from people p join k on k.key = p.uid where not k.remove and k.name is not null) m
     order by m.id
  ), named as (
    update fonos.contacts c set name = m.name from match m where c.id = m.id and c.name is distinct from m.name
    returning 1
  )
  select count(*) into v_n from named;
  return v_n;
end $$;

-- 3. Guardar los chats viejos -------------------------------------------------
-- p_threads: [{ who, user_id, username, rows: [{ id, dir, type, body, meta, status, at }] }]
create function fonos.import_past(p_org uuid, p_channel uuid, p_threads jsonb) returns integer
language plpgsql set search_path to '' as $$
declare
  t jsonb;
  v_conv uuid;
  v_new integer;
  v_total integer := 0;
begin
  if not exists (select 1 from fonos.channels c where c.id = p_channel and c.org_id = p_org and c.platform = 'whatsapp') then
    raise exception 'Ese canal no es de la organización';
  end if;
  for t in select v from jsonb_array_elements(p_threads) as e(v) loop
    if coalesce(btrim(t ->> 'who'), '') = '' and coalesce(btrim(t ->> 'user_id'), '') = '' then continue; end if;

    insert into fonos.conversations (org_id, channel_id, contact_id, platform)
    values (p_org, p_channel, fonos_private.contact_for(p_org, 'whatsapp', t ->> 'who', t ->> 'user_id', null, t ->> 'username'), 'whatsapp')
    on conflict (org_id, platform, contact_id) do update set channel_id = excluded.channel_id
    returning id into v_conv;

    insert into fonos.past_messages as p (org_id, conversation_id, direction, type, body, media_meta, status, external_id, created_at)
    select distinct on (x.id) p_org, v_conv, x.dir, coalesce(nullif(x.type, ''), 'text'), x.body, x.meta, x.status, x.id, to_timestamp(x.at)
      from jsonb_to_recordset(t -> 'rows') as x (id text, dir text, type text, body text, meta jsonb, status text, at double precision)
     where coalesce(x.id, '') <> '' and x.at is not null
       -- Lo que ya entró en vivo, o salió por fonOS, no se repite.
       and not exists (select 1 from fonos.messages m where m.org_id = p_org and m.external_id = x.id)
     order by x.id
    on conflict (org_id, external_id) do update
      -- Primero llega «había un adjunto» y aparte, si es reciente, qué era.
      set type = excluded.type, body = coalesce(excluded.body, p.body), media_meta = coalesce(excluded.media_meta, p.media_meta)
      where p.type = 'media' and excluded.type <> 'media';
    get diagnostics v_new = row_count;
    v_total := v_total + v_new;

    -- La lista de chats muestra el último, sin marcar nada como pendiente ni sin leer.
    update fonos.conversations c
       set last_message_at      = l.created_at,
           last_message_preview = left(coalesce(l.body, ''), 240),
           last_message_dir     = l.direction,
           last_message_type    = l.type,
           last_message_status  = l.status
      from (select * from fonos.past_messages p where p.conversation_id = v_conv order by p.created_at desc, p.id limit 1) l
     where c.id = v_conv and (c.last_message_at is null or c.last_message_at <= l.created_at);
    update fonos.conversations c set last_inbound_at = i.at
      from (select max(p.created_at) as at from fonos.past_messages p where p.conversation_id = v_conv and p.direction = 'inbound') i
     where c.id = v_conv and i.at is not null and (c.last_inbound_at is null or c.last_inbound_at < i.at);
  end loop;
  return v_total;
end $$;

-- 4. El estado de la importación, por canal -----------------------------------
alter table fonos.channels
  add column on_phone         boolean not null default false,
  add column history_status   text check (history_status in ('running', 'done', 'declined')),
  add column history_progress smallint not null default 0,
  add column history_at       timestamptz;
comment on column fonos.channels.on_phone is 'El número sigue andando también en la app de WhatsApp Business.';

-- 5. Lo que manda Meta, tal como llegó ----------------------------------------
-- Lo manda una sola vez: primero se guarda entero y después se procesa. Si algo
-- falla a mitad de camino se puede retomar. Al terminar cada parte, se vacía.
create table fonos_private.whatsapp_sync (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references fonos.organizations (id) on delete cascade,
  channel_id  uuid not null references fonos.channels (id) on delete cascade,
  field       text not null,
  payload     jsonb not null,
  received_at timestamptz not null default now(),
  taken_at    timestamptz,
  done_at     timestamptz,
  tries       smallint not null default 0,
  error       text
);
create index whatsapp_sync_pending on fonos_private.whatsapp_sync (org_id, id) where done_at is null;
alter table fonos_private.whatsapp_sync enable row level security;
grant select, insert, update, delete on fonos_private.whatsapp_sync to service_role;

create function fonos.keep_sync(p_org uuid, p_channel uuid, p_field text, p_payload jsonb) returns bigint
language sql set search_path to '' as $$
  insert into fonos_private.whatsapp_sync (org_id, channel_id, field, payload) values (p_org, p_channel, p_field, p_payload) returning id
$$;

-- La próxima parte sin procesar. Se reserva por tres minutos, para que dos avisos juntos no hagan la misma.
create function fonos.take_sync(p_org uuid) returns table (id bigint, channel_id uuid, field text, payload jsonb)
language sql set search_path to '' as $$
  update fonos_private.whatsapp_sync s set taken_at = now(), tries = s.tries + 1
   where s.id = (select n.id from fonos_private.whatsapp_sync n
                  where n.org_id = p_org and n.done_at is null and n.tries < 6 and (n.taken_at is null or n.taken_at < now() - interval '3 minutes')
                  order by n.id limit 1 for update skip locked)
  returning s.id, s.channel_id, s.field, s.payload
$$;

create function fonos.finish_sync(p_id bigint, p_error text default null) returns void
language sql set search_path to '' as $$
  update fonos_private.whatsapp_sync
     set done_at = case when p_error is null then now() end,
         payload = case when p_error is null then '{}'::jsonb else payload end,
         error   = left(p_error, 500)
   where id = p_id
$$;

-- 6. Unir dos fichas de la misma persona también mueve lo viejo ----------------
create or replace function fonos_private.merge_contacts(p_keep uuid, p_other uuid) returns void
language plpgsql set search_path to '' as $$
declare
  c fonos.conversations%rowtype;
  v_into uuid;
begin
  for c in select * from fonos.conversations x where x.contact_id = p_other loop
    select x.id into v_into from fonos.conversations x where x.contact_id = p_keep and x.platform = c.platform;
    if v_into is null then
      update fonos.conversations set contact_id = p_keep where id = c.id;
      continue;
    end if;
    update fonos.messages set conversation_id = v_into where conversation_id = c.id;
    update fonos.past_messages set conversation_id = v_into where conversation_id = c.id;
    update fonos.sales set conversation_id = v_into where conversation_id = c.id;
    update fonos.supplier_sources set conversation_id = v_into where conversation_id = c.id;
    insert into fonos.conversation_tags (conversation_id, tag_id, org_id, source)
      select v_into, t.tag_id, t.org_id, t.source from fonos.conversation_tags t where t.conversation_id = c.id
      on conflict do nothing;
    update fonos.follow_ups set status = case when touches > 0 then 'replied' else 'stopped' end, reason = 'Contestó', ended_at = now(), claimed_at = null
     where conversation_id = c.id and status in ('active', 'paused');
    update fonos.follow_ups set conversation_id = v_into where conversation_id = c.id;
    update fonos.conversations k set
      last_message_at = c.last_message_at, last_message_preview = c.last_message_preview, last_message_dir = c.last_message_dir,
      last_message_type = c.last_message_type, last_message_status = c.last_message_status
     where k.id = v_into and (k.last_message_at is null or c.last_message_at > k.last_message_at);
    update fonos.conversations k set
      unread_count = k.unread_count + c.unread_count,
      last_inbound_at = greatest(k.last_inbound_at, c.last_inbound_at),
      waiting_since = least(k.waiting_since, c.waiting_since),
      channel_id = coalesce(c.channel_id, k.channel_id),
      archived = k.archived and c.archived
     where k.id = v_into;
    update fonos.conversations set
      archived = true, unread_count = 0, waiting_since = null, snoozed_until = null, last_inbound_at = null, last_message_at = null,
      last_message_preview = null, last_message_dir = null, last_message_type = null, last_message_status = null
     where id = c.id;
  end loop;
  update fonos.sales set contact_id = p_keep where contact_id = p_other;
  update fonos.stock_items set reserved_for = p_keep where reserved_for = p_other;
  update fonos.suppliers set contact_id = p_keep where contact_id = p_other;
  update fonos.contacts k set
    name = coalesce(k.name, d.name), email = coalesce(k.email, d.email), avatar_url = coalesce(k.avatar_url, d.avatar_url),
    notes = nullif(concat_ws(E'\n', k.notes, d.notes), '')
    from fonos.contacts d where k.id = p_keep and d.id = p_other;
  update fonos.contacts set merged_into = p_keep where id = p_other;
end $$;

revoke all on function fonos.sync_phone_names(uuid, jsonb), fonos.import_past(uuid, uuid, jsonb), fonos.keep_sync(uuid, uuid, text, jsonb),
  fonos.take_sync(uuid), fonos.finish_sync(bigint, text) from public, anon, authenticated;
grant execute on function fonos.sync_phone_names(uuid, jsonb), fonos.import_past(uuid, uuid, jsonb), fonos.keep_sync(uuid, uuid, text, jsonb),
  fonos.take_sync(uuid), fonos.finish_sync(bigint, text) to service_role;
revoke all on function fonos_private.phone_key(text), fonos_private.name_from_phone() from public, anon, authenticated;
grant execute on function fonos_private.phone_key(text) to service_role;

-- Prueba: se corre entera y se deshace sola.
do $$
declare
  v_org uuid; v_ch uuid; v_conv uuid; c fonos.conversations%rowtype; r record; v_n int;
begin
  begin
    insert into fonos.organizations (name, slug) values ('Prueba 19', 'prueba-19-' || substr(gen_random_uuid()::text, 1, 8)) returning id into v_org;
    insert into fonos.channels (org_id, platform, name, external_id) values (v_org, 'whatsapp', 'Prueba', 'prueba-19') returning id into v_ch;

    -- La agenda llega antes que los chats; el mismo número con 9 y sin 9.
    perform fonos.sync_phone_names(v_org, '[{"phone":"+54 351 555-0001","name":"Juan Viejo"},{"phone":"5493515550001","name":"Juan Cliente"},{"phone":"5493515550002","name":"Otro"},{"phone":"5493515550002","remove":true}]');
    v_n := fonos.import_past(v_org, v_ch, '[
      {"who":"5493515550001","rows":[
        {"id":"w1","dir":"inbound","type":"text","body":"Hola, tenés el 13?","status":"received","at":1790000000},
        {"id":"w2","dir":"outbound","type":"text","body":"Sí, USD 500","status":"read","at":1790000100},
        {"id":"w3","dir":"inbound","type":"media","status":"received","at":1790000200},
        {"id":"w3","dir":"inbound","type":"media","status":"received","at":1790000200}]},
      {"who":"5493515550002","rows":[{"id":"w9","dir":"outbound","type":"text","body":"Dale","status":"delivered","at":1790000300}]},
      {"rows":[{"id":"w10","dir":"inbound","type":"text","body":"sin dueño","status":"received","at":1}]}]');
    if v_n <> 4 then raise exception 'importó %, esperaba 4', v_n; end if;
    select k.name, x.id into r from fonos.contacts k join fonos.conversations x on x.contact_id = k.id where k.org_id = v_org and k.wa_id = '5493515550001';
    v_conv := r.id;
    if r.name is distinct from 'Juan Cliente' then raise exception 'nombre: %', r.name; end if;
    if (select name from fonos.contacts where org_id = v_org and wa_id = '5493515550002') is not null then raise exception 'usó un nombre borrado de la agenda'; end if;
    select * into c from fonos.conversations where id = v_conv;
    if c.unread_count <> 0 or c.waiting_since is not null then raise exception 'lo viejo quedó como pendiente'; end if;
    if c.last_message_type <> 'media' or c.last_message_at <> to_timestamp(1790000200) or c.last_inbound_at <> to_timestamp(1790000200) then raise exception 'resumen del chat'; end if;

    -- Repetido: nada nuevo. Y aparte llega qué era el adjunto.
    v_n := fonos.import_past(v_org, v_ch, '[{"who":"5493515550001","rows":[{"id":"w1","dir":"inbound","type":"text","body":"Hola, tenés el 13?","status":"received","at":1790000000},{"id":"w3","dir":"inbound","type":"image","body":"este","meta":{"on_phone":true},"status":"received","at":1790000200}]}]');
    if v_n <> 1 then raise exception 'al repetir cambió %, esperaba 1', v_n; end if;
    if (select type || body from fonos.past_messages where org_id = v_org and external_id = 'w3') <> 'imageeste' then raise exception 'adjunto'; end if;

    -- Un mensaje de verdad: cuenta como siempre, y el hilo los muestra juntos.
    perform fonos.receive_message('whatsapp', 'prueba-19', '5493515550001', null, 'juancito', null, 'text', 'Sigue en pie?', 'w20');
    select * into c from fonos.conversations where id = v_conv;
    if c.unread_count <> 1 or c.waiting_since is null or c.last_message_preview <> 'Sigue en pie?' then raise exception 'mensaje nuevo'; end if;
    if (select name from fonos.contacts where org_id = v_org and wa_id = '5493515550001') <> 'Juan Cliente' then raise exception 'el perfil pisó la agenda'; end if;
    select count(*) into v_n from fonos.thread_messages where conversation_id = v_conv;
    if v_n <> 4 then raise exception 'hilo: %', v_n; end if;
    -- Si el historial trae algo que ya entró en vivo, no se repite ni pisa el resumen.
    if fonos.import_past(v_org, v_ch, '[{"who":"5493515550001","rows":[{"id":"w20","dir":"inbound","type":"text","body":"Sigue en pie?","status":"received","at":1790000400}]}]') <> 0 then raise exception 'repitió uno en vivo'; end if;
    -- Cambiar el nombre en la agenda lo cambia acá.
    if fonos.sync_phone_names(v_org, '[{"phone":"5493515550001","name":"Juan Pérez"}]') <> 1 then raise exception 'agenda'; end if;

    -- La cola: se toma una vez, se termina y no vuelve.
    perform fonos.keep_sync(v_org, v_ch, 'history', '{"a":1}');
    select * into r from fonos.take_sync(v_org);
    if r.field is distinct from 'history' then raise exception 'cola'; end if;
    if exists (select 1 from fonos.take_sync(v_org)) then raise exception 'la tomó dos veces'; end if;
    perform fonos.finish_sync(r.id);
    if (select payload from fonos_private.whatsapp_sync where id = r.id) <> '{}'::jsonb then raise exception 'no se vació'; end if;
    raise exception using errcode = 'P0999', message = 'deshacer';
  exception when sqlstate 'P0999' then null;
  end;
end $$;

notify pgrst, 'reload schema';
