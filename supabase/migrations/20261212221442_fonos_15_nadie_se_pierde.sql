-- Que nadie se pierda. Cuatro casos en que un cliente podía quedar sin respuesta:
--  1. Recibía un «estamos cerrados» automático y dejaba de figurar como «espera respuesta».
--  2. La respuesta fallaba (Meta la rechazó) y el chat igual quedaba como contestado.
--  3. WhatsApp ya no siempre manda el número: quien usa nombre de usuario llega sólo con su id
--     de usuario (BSUID, desde abril de 2026). Esos mensajes se descartaban.
--  4. Lo que se contesta desde el teléfono (app de Instagram o WhatsApp Business) no quedaba
--     registrado: el chat seguía esperando y el bot podía insistir de más.
-- Al final está su prueba: si un caso no da, la migración no se aplica.

-- ── 1 y 2. Qué cuenta como respuesta ─────────────────────────────────────────
create or replace function fonos_private.on_message_insert()
returns trigger language plpgsql set search_path = '' as $$
declare
  -- Contestó una persona o la IA, y salió. Un aviso automático no es una respuesta.
  v_answer boolean := new.direction = 'outbound' and new.sender in ('user', 'ai') and new.status <> 'failed';
begin
  update fonos.conversations c set
    last_message_at      = new.created_at,
    last_message_preview = left(coalesce(new.body, ''), 240),
    last_message_dir     = new.direction,
    last_message_type    = new.type,
    last_message_status  = new.status,
    unread_count         = case when new.direction = 'inbound' then c.unread_count + 1 when v_answer then 0 else c.unread_count end,
    last_inbound_at      = case when new.direction = 'inbound' then new.created_at else c.last_inbound_at end,
    waiting_since        = case
                             when new.direction = 'inbound' and c.kind = 'customer' then coalesce(c.waiting_since, new.created_at)
                             when v_answer then null
                             else c.waiting_since end,
    snoozed_until        = case when new.direction = 'inbound' then null else c.snoozed_until end,
    status               = case when new.direction = 'inbound' then 'open' else c.status end,
    updated_at           = now()
  where c.id = new.conversation_id
    and (c.last_message_at is null or c.last_message_at <= new.created_at);
  return new;
end $$;

create or replace function fonos_private.on_message_status()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_since timestamptz;
begin
  update fonos.conversations c set last_message_status = new.status
  where c.id = new.conversation_id and c.last_message_at = new.created_at and c.last_message_dir = new.direction;

  -- La respuesta falló, o salió al reintentar: ¿desde cuándo espera quien escribió después de
  -- nuestra última respuesta buena?
  if new.direction = 'outbound' and new.sender in ('user', 'ai') and (new.status = 'failed') <> (old.status = 'failed') then
    select min(i.created_at) into v_since from fonos.messages i
     where i.conversation_id = new.conversation_id and i.direction = 'inbound' and i.type <> 'system'
       and i.created_at > coalesce((select max(o.created_at) from fonos.messages o
                                     where o.conversation_id = new.conversation_id and o.direction = 'outbound'
                                       and o.sender in ('user', 'ai') and o.status <> 'failed'), '-infinity');
    if new.status = 'failed' then
      update fonos.conversations c set waiting_since = v_since
       where c.id = new.conversation_id and c.kind = 'customer' and c.waiting_since is null and v_since is not null;
    elsif v_since is null then
      update fonos.conversations c set waiting_since = null where c.id = new.conversation_id and c.waiting_since is not null;
    end if;
  end if;
  return new;
end $$;

-- ── 3. WhatsApp sin número ───────────────────────────────────────────────────
alter table fonos.contacts
  add column wa_user_id text,
  add column wa_username text,
  add column merged_into uuid references fonos.contacts (id) on delete set null;
create unique index contacts_wa_user_idx on fonos.contacts (org_id, wa_user_id) where wa_user_id is not null;
create index contacts_merged_idx on fonos.contacts (merged_into) where merged_into is not null;
comment on column fonos.contacts.wa_user_id is 'Id de usuario de WhatsApp (BSUID). Siempre viene; el número, no.';
comment on column fonos.contacts.merged_into is 'Era la misma persona que otra ficha: todo lo suyo pasó ahí y esta no se muestra más.';

-- Dos fichas de la misma persona (primero llegó sin número, después con él): todo pasa a p_keep.
-- No se borra nada: la otra ficha queda marcada y su charla, vacía y archivada.
create function fonos_private.merge_contacts(p_keep uuid, p_other uuid)
returns void language plpgsql security invoker set search_path = '' as $$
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

-- La ficha de quien escribe (o a quien le escribimos). En WhatsApp se la reconoce por el
-- número, por su id de usuario o por los dos; en Instagram, por su id.
create function fonos_private.contact_for(p_org uuid, p_platform text, p_id text, p_user_id text, p_name text, p_username text)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_name text := nullif(btrim(coalesce(p_name, '')), '');
  v_user text := nullif(ltrim(btrim(coalesce(p_username, '')), '@'), '');
  v_phone text := nullif(btrim(coalesce(p_id, '')), '');
  v_bsuid text := nullif(btrim(coalesce(p_user_id, '')), '');
  o fonos.contacts%rowtype;
  v uuid;
begin
  if p_platform = 'instagram' then
    insert into fonos.contacts (org_id, name, ig_id, ig_username) values (p_org, v_name, v_phone, v_user)
    on conflict (org_id, ig_id) where ig_id is not null
      do update set ig_username = coalesce(excluded.ig_username, fonos.contacts.ig_username),
                    name = coalesce(fonos.contacts.name, excluded.name), updated_at = now()
    returning id into v;
    return v;
  end if;

  -- Sólo con su usuario.
  if v_phone is null then
    insert into fonos.contacts (org_id, name, wa_user_id, wa_username) values (p_org, v_name, v_bsuid, v_user)
    on conflict (org_id, wa_user_id) where wa_user_id is not null
      do update set name = coalesce(fonos.contacts.name, excluded.name),
                    wa_username = coalesce(excluded.wa_username, fonos.contacts.wa_username), updated_at = now()
    returning id into v;
    return v;
  end if;

  if v_bsuid is not null then
    select * into o from fonos.contacts x where x.org_id = p_org and x.wa_user_id = v_bsuid;
  end if;
  select x.id into v from fonos.contacts x where x.org_id = p_org and x.wa_id = v_phone;

  -- La conocíamos por su usuario y ahora sabemos su número: es la misma ficha.
  if v is null and o.id is not null then
    update fonos.contacts set wa_id = v_phone, phone = '+' || v_phone, name = coalesce(name, v_name), wa_username = coalesce(v_user, wa_username)
     where id = o.id;
    return o.id;
  end if;

  insert into fonos.contacts (org_id, name, phone, wa_id) values (p_org, v_name, '+' || v_phone, v_phone)
  on conflict (org_id, wa_id) where wa_id is not null
    do update set name = coalesce(fonos.contacts.name, excluded.name), updated_at = now()
  returning id into v;

  if v_bsuid is not null then
    if o.id is not null and o.id <> v then
      update fonos.contacts set wa_user_id = null where id = o.id;
      if o.ig_id is null and o.wa_id is null then perform fonos_private.merge_contacts(v, o.id); end if;
    end if;
    update fonos.contacts set wa_user_id = v_bsuid, wa_username = coalesce(v_user, wa_username)
     where id = v and (wa_user_id is distinct from v_bsuid or (v_user is not null and wa_username is distinct from v_user));
  end if;
  return v;
end $$;

-- Entrada de un mensaje desde el webhook de Meta. Reemplaza a ingest_message, que queda como
-- puente para el webhook que todavía no manda el id de usuario.
create function fonos.receive_message(
  p_platform text, p_channel_external text, p_from text, p_user_id text, p_name text, p_username text, p_type text, p_body text,
  p_external_id text, p_media_url text default null, p_media_mime text default null, p_meta jsonb default null, p_at timestamptz default null)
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
  if coalesce(btrim(p_from), '') = '' and (p_platform <> 'whatsapp' or coalesce(btrim(p_user_id), '') = '') then
    return jsonb_build_object('ok', false, 'reason', 'sin_remitente');
  end if;

  v_contact := fonos_private.contact_for(ch.org_id, p_platform, p_from, p_user_id, p_name, p_username);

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

create or replace function fonos.ingest_message(
  p_platform text, p_channel_external text, p_from text, p_name text, p_type text, p_body text,
  p_external_id text, p_media_url text default null, p_media_mime text default null, p_meta jsonb default null,
  p_at timestamptz default now(), p_username text default null)
returns jsonb language sql security invoker set search_path = '' as $$
  select fonos.receive_message(p_platform, p_channel_external, p_from, null, p_name, p_username, p_type, p_body, p_external_id,
                               p_media_url, p_media_mime, p_meta, p_at)
$$;

-- ── 4. Lo que se contestó desde el teléfono ──────────────────────────────────
-- Meta avisa también de los mensajes del propio negocio («eco»). Los que salieron por fonOS ya
-- están guardados y se reconocen por su id; si todavía no lo tienen (Meta no terminó de responder,
-- o se cortó y lo dimos por fallido), por el texto: se completa esa misma fila.
create function fonos.record_echo(
  p_platform text, p_channel_external text, p_to text, p_user_id text, p_type text, p_body text, p_external_id text,
  p_media_url text default null, p_media_mime text default null, p_meta jsonb default null, p_at timestamptz default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  ch fonos.channels%rowtype;
  v_conv uuid;
  v_inbound timestamptz;
  v_at timestamptz := coalesce(p_at, now());
  v_msg uuid;
begin
  select * into ch from fonos.channels c where c.platform = p_platform and c.external_id = p_channel_external;
  if not found then return jsonb_build_object('ok', false, 'reason', 'canal_desconocido'); end if;
  if coalesce(p_external_id, '') = '' or (coalesce(btrim(p_to), '') = '' and (p_platform <> 'whatsapp' or coalesce(btrim(p_user_id), '') = '')) then
    return jsonb_build_object('ok', false, 'reason', 'sin_destinatario');
  end if;
  if exists (select 1 from fonos.messages m where m.org_id = ch.org_id and m.external_id = p_external_id) then
    return jsonb_build_object('ok', true, 'org_id', ch.org_id, 'duplicate', true);
  end if;

  insert into fonos.conversations (org_id, channel_id, contact_id, platform)
  values (ch.org_id, ch.id, fonos_private.contact_for(ch.org_id, p_platform, p_to, p_user_id, null, null), p_platform)
  on conflict (org_id, platform, contact_id) do update set channel_id = excluded.channel_id
  returning id, last_inbound_at into v_conv, v_inbound;

  update fonos.messages m
     set external_id = p_external_id, error = null, status = case when m.status in ('pending', 'failed') then 'sent' else m.status end
   where m.id = (select x.id from fonos.messages x
                  where x.conversation_id = v_conv and x.direction = 'outbound' and (x.external_id is null or x.external_id like 'retry:%')
                    and x.status in ('pending', 'sent', 'failed') and x.created_at > now() - interval '3 minutes'
                    and btrim(coalesce(x.body, '')) = btrim(coalesce(p_body, ''))
                  order by x.created_at limit 1)
  returning m.id into v_msg;
  if v_msg is not null then
    return jsonb_build_object('ok', true, 'org_id', ch.org_id, 'conversation_id', v_conv, 'duplicate', true);
  end if;

  insert into fonos.messages (org_id, conversation_id, direction, type, body, media_url, media_mime, media_meta, status, external_id, sender, created_at)
  values (ch.org_id, v_conv, 'outbound', coalesce(nullif(p_type, ''), 'text'), p_body, p_media_url, p_media_mime, p_meta, 'sent', p_external_id,
          -- Nadie contesta en 8 segundos: es la respuesta instantánea de Meta, no una persona.
          case when v_at between v_inbound - interval '8 seconds' and v_inbound + interval '8 seconds' then 'automation' else 'user' end, v_at)
  on conflict (org_id, external_id) where external_id is not null do nothing
  returning id into v_msg;
  return jsonb_build_object('ok', true, 'org_id', ch.org_id, 'conversation_id', v_conv, 'message_id', v_msg, 'duplicate', v_msg is null);
end $$;

revoke all on function fonos_private.merge_contacts(uuid, uuid), fonos_private.contact_for(uuid, text, text, text, text, text),
  fonos.receive_message(text, text, text, text, text, text, text, text, text, text, text, jsonb, timestamptz),
  fonos.record_echo(text, text, text, text, text, text, text, text, text, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function fonos_private.merge_contacts(uuid, uuid), fonos_private.contact_for(uuid, text, text, text, text, text),
  fonos.receive_message(text, text, text, text, text, text, text, text, text, text, text, jsonb, timestamptz),
  fonos.record_echo(text, text, text, text, text, text, text, text, text, jsonb, timestamptz) to service_role;

-- ── La prueba ────────────────────────────────────────────────────────────────
-- Con una organización inventada, en una subtransacción que siempre se deshace.
do $prueba$
declare
  o uuid := gen_random_uuid(); r jsonb; k uuid; c uuid; c2 uuid; m uuid; n int;
  cv fonos.conversations%rowtype; ct fonos.contacts%rowtype; ms fonos.messages%rowtype;
  wa text := 'prueba-wa-' || gen_random_uuid(); ig text := 'prueba-ig-' || gen_random_uuid();
begin
  begin
    insert into fonos.organizations (id, name, slug, settings) values (o, 'Prueba', 'prueba-' || o, '{"followups":{"enabled":true}}');
    insert into fonos.channels (org_id, platform, name, external_id, status) values (o, 'whatsapp', 'wa', wa, 'connected'), (o, 'instagram', 'ig', ig, 'connected');

    -- La llamada del webhook de hoy sigue andando.
    r := fonos.ingest_message(p_platform := 'whatsapp', p_channel_external := wa, p_from := '5493510000001', p_name := 'Ana', p_type := 'text', p_body := 'precio?',
                              p_external_id := 'in-1', p_at := now() - interval '20 minutes', p_username := null);
    c := (r->>'conversation_id')::uuid;
    assert (r->>'ok')::boolean, '0: entra como siempre';
    -- 1. El aviso automático no es una respuesta.
    insert into fonos.messages (org_id, conversation_id, direction, body, sender, status, created_at) values (o, c, 'outbound', 'Estamos cerrados', 'automation', 'sent', now() - interval '19 minutes');
    select * into cv from fonos.conversations where id = c;
    assert cv.waiting_since is not null and cv.unread_count = 1, '1: tras el aviso automático sigue esperando';
    -- 2. Contesta una persona, falla, reintenta y sale.
    insert into fonos.messages (org_id, conversation_id, direction, body, sender, status, created_at) values (o, c, 'outbound', 'USD 985', 'user', 'pending', now() - interval '10 minutes') returning id into m;
    select * into cv from fonos.conversations where id = c;
    assert cv.waiting_since is null and cv.unread_count = 0, '2a: contestado';
    update fonos.messages set status = 'failed' where id = m;
    select * into cv from fonos.conversations where id = c;
    assert cv.waiting_since = now() - interval '20 minutes', '2b: falló y vuelve a esperar';
    update fonos.messages set status = 'pending' where id = m;
    update fonos.messages set status = 'sent', external_id = 'out-1' where id = m;
    select * into cv from fonos.conversations where id = c;
    assert cv.waiting_since is null, '2c: salió al reintentar';
    insert into fonos.messages (org_id, conversation_id, direction, body, sender, status, created_at) values (o, c, 'outbound', '¿pudiste ver?', 'ai', 'pending', now() - interval '5 minutes') returning id into m;
    update fonos.messages set status = 'failed' where id = m;
    select * into cv from fonos.conversations where id = c;
    assert cv.waiting_since is null, '2d: un toque fallido no pone a nadie a esperar';

    -- 3. Alguien sin número; después aparece el número.
    r := fonos.receive_message(wa_platform.p, wa, null, 'AR.111', 'Beto', '@beto.ok', 'text', 'hola', 'in-2') from (select 'whatsapp' as p) wa_platform;
    c2 := (r->>'conversation_id')::uuid;
    select * into ct from fonos.contacts where id = (r->>'contact_id')::uuid;
    assert ct.wa_user_id = 'AR.111' and ct.wa_username = 'beto.ok' and ct.phone is null, '3a: entra sin número';
    r := fonos.receive_message('whatsapp', wa, '5493510000002', 'AR.111', 'Beto', null, 'text', '¿estás?', 'in-3');
    select * into ct from fonos.contacts where id = ct.id;
    assert (r->>'conversation_id')::uuid = c2 and (r->>'contact_id')::uuid = ct.id and ct.wa_id = '5493510000002', '3b: misma ficha y mismo chat';
    -- Ana, que ya tenía charla y compra, escribe sólo con su usuario y después con el número.
    select contact_id into k from fonos.conversations where id = c;
    insert into fonos.sales (org_id, contact_id, number, total_usd) values (o, k, 1, 985);
    r := fonos.receive_message('whatsapp', wa, null, 'AR.222', 'Ana', 'ana', 'text', 'volví', 'in-4');
    assert (r->>'conversation_id')::uuid <> c, '3c: sin número todavía no se sabe quién es';
    r := fonos.receive_message('whatsapp', wa, '5493510000001', 'AR.222', 'Ana', 'ana', 'text', '¿tenés el 17?', 'in-5');
    select * into cv from fonos.conversations where id = c;
    select * into ct from fonos.contacts where id = k;
    select count(*) into n from fonos.messages where conversation_id = c and external_id in ('in-4', 'in-5');
    assert (r->>'conversation_id')::uuid = c and n = 2 and cv.unread_count = 2 and cv.waiting_since is not null and ct.wa_user_id = 'AR.222', '3d: se unen en el chat de siempre';
    select count(*) into n from fonos.contacts where org_id = o and name = 'Ana' and merged_into is null;
    assert n = 1, '3e: una sola ficha a la vista';
    select count(*) into n from fonos.conversations x where x.org_id = o and x.archived and x.last_message_at is null;
    assert n = 1, '3f: la charla repetida queda vacía y archivada';
    r := fonos.receive_message('whatsapp', wa, null, 'AR.222', 'Ana', 'ana', 'text', 'dale', 'in-6');
    assert (r->>'conversation_id')::uuid = c, '3g: otra vez sin número, el mismo chat';
    r := fonos.receive_message('whatsapp', wa, null, null, 'X', null, 'text', 'x', 'in-7');
    assert not (r->>'ok')::boolean, '3h: sin ningún dato se rechaza';

    -- 4. Contesta desde el teléfono.
    r := fonos.receive_message('instagram', ig, '9001', null, 'Caro', 'caro', 'text', '¿precio del 16?', 'ig-1', p_at := now() - interval '30 minutes');
    c2 := (r->>'conversation_id')::uuid;
    r := fonos.record_echo('instagram', ig, '9001', null, 'text', 'USD 985, ¿te sirve?', 'eco-1', p_at := now() - interval '10 minutes');
    select * into cv from fonos.conversations where id = c2;
    select count(*) into n from fonos.follow_ups where conversation_id = c2 and status = 'active';
    assert (r->>'message_id') is not null and cv.waiting_since is null and n = 1, '4a: queda contestado y en seguimiento';
    r := fonos.record_echo('instagram', ig, '9001', null, 'text', 'USD 985, ¿te sirve?', 'eco-1');
    assert (r->>'duplicate')::boolean, '4b: el mismo eco no se repite';
    insert into fonos.messages (org_id, conversation_id, direction, body, sender, status) values (o, c2, 'outbound', 'Lo tengo en azul', 'user', 'failed') returning id into m;
    r := fonos.record_echo('instagram', ig, '9001', null, 'text', 'Lo tengo en azul ', 'eco-2');
    select * into ms from fonos.messages where id = m;
    select count(*) into n from fonos.messages where conversation_id = c2;
    assert ms.status = 'sent' and ms.external_id = 'eco-2' and n = 3, '4c: completa nuestra burbuja en vez de repetirla';
    r := fonos.receive_message('instagram', ig, '9002', null, 'Dani', null, 'text', 'hola', 'ig-2');
    c2 := (r->>'conversation_id')::uuid;
    r := fonos.record_echo('instagram', ig, '9002', null, 'text', 'Gracias por escribirnos', 'eco-3', p_at := now() + interval '2 seconds');
    select * into cv from fonos.conversations where id = c2;
    select * into ms from fonos.messages where org_id = o and external_id = 'eco-3';
    assert ms.sender = 'automation' and cv.waiting_since is not null, '4d: la respuesta instantánea de Meta no cuenta';

    assert has_schema_privilege('service_role', 'fonos_private', 'usage')
       and not has_function_privilege('authenticated', 'fonos.record_echo(text,text,text,text,text,text,text,text,text,jsonb,timestamptz)', 'execute')
       and not has_function_privilege('anon', 'fonos.receive_message(text,text,text,text,text,text,text,text,text,text,text,jsonb,timestamptz)', 'execute'), '5: permisos';
    raise exception 'todo bien, se deshace';
  exception when others then
    if sqlerrm <> 'todo bien, se deshace' then raise; end if;
  end;
end $prueba$;
