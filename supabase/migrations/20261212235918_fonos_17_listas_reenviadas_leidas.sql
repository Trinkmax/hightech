-- En el chat donde se reenvían listas contesta el bot («✅ Tecno Import · 24 productos cargados»):
-- con eso ya está atendido, no tiene que quedar como «no leído». En los demás chats un aviso
-- automático sigue sin contar como respuesta (fonos_15).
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
    unread_count         = case when new.direction = 'inbound' then c.unread_count + 1
                                when v_answer or (c.reads_lists and new.sender = 'automation') then 0
                                else c.unread_count end,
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

-- La prueba, en una subtransacción que siempre se deshace: si no da, no se aplica.
do $prueba$
declare
  o uuid := gen_random_uuid(); ct uuid; c1 uuid; c2 uuid; a int; b int; w timestamptz;
begin
  begin
    insert into fonos.organizations (id, name, slug) values (o, 'Prueba', 'prueba-' || o);
    insert into fonos.contacts (org_id, name, wa_id) values (o, 'Yo', '5493510000009') returning id into ct;
    insert into fonos.conversations (org_id, contact_id, platform, kind, reads_lists) values (o, ct, 'whatsapp', 'supplier', true) returning id into c1;
    insert into fonos.conversations (org_id, contact_id, platform) values (o, ct, 'instagram') returning id into c2;
    insert into fonos.messages (org_id, conversation_id, direction, body, sender, status, created_at) values
      (o, c1, 'inbound', 'lista', 'customer', 'received', now() - interval '2 minutes'), (o, c2, 'inbound', 'hola', 'customer', 'received', now() - interval '2 minutes');
    insert into fonos.messages (org_id, conversation_id, direction, body, sender, status, created_at) values
      (o, c1, 'outbound', '✅', 'automation', 'sent', now() - interval '1 minute'), (o, c2, 'outbound', 'Estamos cerrados', 'automation', 'sent', now() - interval '1 minute');
    select unread_count into a from fonos.conversations where id = c1;
    select unread_count, waiting_since into b, w from fonos.conversations where id = c2;
    assert a = 0, 'el chat de listas queda atendido';
    assert b = 1 and w is not null, 'el de un cliente sigue esperando';
    raise exception 'todo bien, se deshace';
  exception when others then
    if sqlerrm <> 'todo bien, se deshace' then raise; end if;
  end;
end $prueba$;
