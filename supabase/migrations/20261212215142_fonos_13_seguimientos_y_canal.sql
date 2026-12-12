-- Seguimientos, dos ajustes:
--  · Un mensaje que se guarda directamente como fallido (el canal se desconectó) no cuenta
--    como toque ni corre el reloj. Si era un toque, se corta y queda dicho por qué.
--  · El tablero dice por qué canal es el chat y si ahí la IA está apagada: esos toques no
--    salen solos, le quedan a una persona, y la pantalla tiene que saberlo.
-- Y uno de los chats: el que se crea a mano toma solo su canal.

create or replace function fonos_private.follow_up_on_message() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  f fonos.follow_ups%rowtype;
  v_ok boolean;
begin
  -- Los avisos del sistema y lo viejo (importado, de ejemplo) no mueven nada.
  if new.type = 'system' or new.sender = 'system' or new.created_at < now() - interval '1 day' then return null; end if;

  if new.direction = 'inbound' then
    update fonos.follow_ups
       set status = case when touches > 0 then 'replied' else 'stopped' end, reason = 'Contestó', ended_at = now(), claimed_at = null
     where conversation_id = new.conversation_id and status in ('active', 'paused');
    return null;
  end if;

  select * into f from fonos.follow_ups x
   where x.conversation_id = new.conversation_id and x.status in ('active', 'paused') for update;

  -- No llegó a salir: ni es un toque ni es un mensaje para seguir.
  if new.status = 'failed' then
    if f.id is not null and f.claimed_at > now() - interval '5 minutes' then
      update fonos.follow_ups set status = 'stopped', reason = 'El toque no salió', ended_at = now(), claimed_at = null where id = f.id;
    end if;
    return null;
  end if;

  -- Es un toque: quien lo manda lo reservó justo antes con claim_follow_up.
  if f.id is not null and f.claimed_at > now() - interval '5 minutes' then
    update fonos.follow_ups
       set touches = touches + 1, last_touch_at = new.created_at, last_touch_message_id = new.id, claimed_at = null, next_at = null
     where id = f.id;
    return null;
  end if;

  -- Las respuestas automáticas («estamos cerrados») no abren un seguimiento.
  if new.sender not in ('user', 'ai') then return null; end if;

  -- Seguimos escribiendo: el reloj arranca de nuevo, pero los toques que ya se hicieron cuentan.
  if f.id is not null then
    update fonos.follow_ups set anchor_message_id = new.id, anchor_at = new.created_at where id = f.id;
    return null;
  end if;

  select c.kind = 'customer' and not c.archived and c.last_inbound_at is not null
         and coalesce((o.settings->'followups'->>'enabled')::boolean, false)
    into v_ok
    from fonos.conversations c join fonos.organizations o on o.id = c.org_id
   where c.id = new.conversation_id;
  if v_ok then
    insert into fonos.follow_ups (org_id, conversation_id, anchor_message_id, anchor_at)
    values (new.org_id, new.conversation_id, new.id, new.created_at)
    on conflict do nothing;
  end if;
  return null;
exception when others then
  -- Un seguimiento nunca puede impedir que se guarde un mensaje.
  raise warning 'follow_up_on_message: %', sqlerrm;
  return null;
end $$;

create or replace function fonos.follow_ups_board(p_org uuid)
returns setof jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'id', f.id, 'conversation_id', f.conversation_id, 'status', f.status, 'step', f.step, 'touches', f.touches,
    'anchor_at', f.anchor_at, 'last_touch_at', f.last_touch_at, 'next_at', f.next_at, 'created_at', f.created_at,
    'conversation', jsonb_build_object(
      'id', c.id, 'platform', c.platform, 'kind', c.kind, 'archived', c.archived, 'waiting_since', null, 'last_inbound_at', c.last_inbound_at,
      'snoozed_until', null, 'intent', c.intent, 'summary', c.summary, 'unread_count', c.unread_count,
      'channel_id', c.channel_id, 'ai_mode', c.ai_mode,
      'contact', jsonb_build_object('id', ct.id, 'name', ct.name, 'phone', ct.phone, 'ig_username', ct.ig_username, 'avatar_url', ct.avatar_url),
      'tags', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'color', t.color, 'slug', t.slug) order by t.sort)
                          from fonos.conversation_tags x join fonos.tags t on t.id = x.tag_id where x.conversation_id = c.id), '[]'::jsonb),
      'purchases', (select count(*) from fonos.sales s where s.contact_id = ct.id and s.status = 'completed'),
      'spent_usd', (select coalesce(sum(s.total_usd), 0) from fonos.sales s where s.contact_id = ct.id and s.status = 'completed'),
      'draft', null,
      'thread', coalesce((
        select jsonb_agg(to_jsonb(m) order by m.created_at)
          from (select mm.id, mm.direction, mm.type, mm.body, mm.media_url, mm.status, mm.sender, mm.created_at
                  from fonos.messages mm where mm.conversation_id = c.id order by mm.created_at desc limit 14) m), '[]'::jsonb)))
  from fonos.follow_ups f
  join fonos.conversations c on c.id = f.conversation_id
  join fonos.contacts ct on ct.id = c.contact_id
  where f.org_id = p_org and f.status in ('active', 'paused')
  order by f.anchor_at
  limit 200
$$;

-- ── Por qué canal sale un chat creado a mano ─────────────────────────────────
-- Sin canal, el envío lo tomaba por un local de práctica: el mensaje quedaba con su tilde y
-- no le llegaba a nadie. Ahora el chat toma el canal conectado de su plataforma al crearse o,
-- si todavía no había, cuando se conecta.
create or replace function fonos_private.conversation_channel() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select c.id into new.channel_id from fonos.channels c
   where c.org_id = new.org_id and c.platform = new.platform and c.status <> 'disconnected'
   order by c.status = 'connected' desc, c.created_at limit 1;
  return new;
end $$;
create trigger conversations_channel before insert on fonos.conversations
  for each row when (new.channel_id is null) execute function fonos_private.conversation_channel();

create or replace function fonos_private.channel_adopts_chats() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update fonos.conversations set channel_id = new.id
   where org_id = new.org_id and platform = new.platform and channel_id is null;
  return null;
end $$;
create trigger channels_adopt_chats after insert or update of status on fonos.channels
  for each row when (new.status = 'connected') execute function fonos_private.channel_adopts_chats();

revoke all on function fonos_private.conversation_channel(), fonos_private.channel_adopts_chats() from public, anon, authenticated;
