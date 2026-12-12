-- Seguimientos: los «toques» a quien preguntó, le contestamos y no escribió más.
--
-- Una fila por seguimiento. La base lo abre cuando le escribimos a un cliente (sólo si el
-- local los prendió) y lo corta sola si la persona contesta o compra. CUÁNDO sale cada toque
-- no se guarda: lo calculan igual la app y fonos-followup con src/lib/chats/followups.ts.
-- Prenderlo no alcanza a los chats viejos: sólo cuenta lo que se escribe desde ese momento.

create table fonos.follow_ups (
  id                    uuid primary key default gen_random_uuid(),
  org_id                uuid not null references fonos.organizations (id) on delete cascade,
  conversation_id       uuid not null references fonos.conversations (id) on delete cascade,
  -- active: en curso · paused: frenado a mano · replied: contestó después de un toque · won: compró
  -- done: se terminaron los toques · stopped: se cortó (ver reason)
  status                text not null default 'active' check (status in ('active', 'paused', 'replied', 'won', 'done', 'stopped')),
  anchor_message_id     uuid references fonos.messages (id) on delete set null,
  anchor_at             timestamptz not null,
  step                  int not null default 0 check (step >= 0),
  touches               int not null default 0 check (touches >= 0),
  last_touch_at         timestamptz,
  last_touch_message_id uuid references fonos.messages (id) on delete set null,
  next_at               timestamptz,
  claimed_at            timestamptz,
  reason                text,
  ended_at              timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create unique index follow_ups_vivo_idx on fonos.follow_ups (conversation_id) where status in ('active', 'paused');
create index follow_ups_org_idx on fonos.follow_ups (org_id, status, anchor_at);
create index follow_ups_conversation_idx on fonos.follow_ups (conversation_id, created_at desc);
create index follow_ups_anchor_idx on fonos.follow_ups (anchor_message_id) where anchor_message_id is not null;
create index follow_ups_touch_idx on fonos.follow_ups (last_touch_message_id) where last_touch_message_id is not null;
create trigger follow_ups_updated before update on fonos.follow_ups for each row execute function fonos_private.touch_updated_at();

alter table fonos.follow_ups enable row level security;
create policy "miembros leen" on fonos.follow_ups for select to authenticated
  using (org_id in (select fonos_private.my_orgs()));
create policy "miembros crean" on fonos.follow_ups for insert to authenticated
  with check (org_id in (select fonos_private.my_orgs())
              and exists (select 1 from fonos.conversations c where c.id = follow_ups.conversation_id and c.org_id = follow_ups.org_id));
create policy "miembros editan" on fonos.follow_ups for update to authenticated
  using (org_id in (select fonos_private.my_orgs())) with check (org_id in (select fonos_private.my_orgs()));
grant select, insert, update on fonos.follow_ups to authenticated;
grant all on fonos.follow_ups to service_role;
alter publication supabase_realtime add table fonos.follow_ups;

-- ── Se abren y se cortan con los mensajes ────────────────────────────────────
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
create trigger messages_follow_up after insert on fonos.messages
  for each row execute function fonos_private.follow_up_on_message();

-- Si el mensaje (o el toque) no salió, no hay nada que seguir.
create or replace function fonos_private.follow_up_on_failed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update fonos.follow_ups
     set status = 'stopped', ended_at = now(), claimed_at = null,
         reason = case when last_touch_message_id = new.id then 'El toque no salió' else 'El mensaje no salió' end,
         touches = case when last_touch_message_id = new.id then greatest(touches - 1, 0) else touches end
   where conversation_id = new.conversation_id and status in ('active', 'paused')
     and (last_touch_message_id = new.id or (anchor_message_id = new.id and touches = 0));
  return null;
exception when others then
  raise warning 'follow_up_on_failed: %', sqlerrm;
  return null;
end $$;
create trigger messages_follow_up_failed after update of status on fonos.messages
  for each row when (new.status = 'failed' and old.status is distinct from 'failed' and new.direction = 'outbound')
  execute function fonos_private.follow_up_on_failed();

create or replace function fonos_private.follow_up_on_sale() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update fonos.follow_ups f set status = 'won', reason = 'Compró', ended_at = now(), claimed_at = null
    from fonos.conversations c
   where c.id = f.conversation_id and c.org_id = new.org_id and f.status in ('active', 'paused')
     and (c.contact_id = new.contact_id or c.id = new.conversation_id);
  return null;
exception when others then
  raise warning 'follow_up_on_sale: %', sqlerrm;
  return null;
end $$;
create trigger sales_follow_up after insert on fonos.sales
  for each row execute function fonos_private.follow_up_on_sale();

-- ── Mandar un toque ──────────────────────────────────────────────────────────
-- Reserva el toque: si dos lo intentan a la vez (la tarea y una persona), gana uno solo.
create or replace function fonos.claim_follow_up(p_id uuid, p_step int)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  update fonos.follow_ups set step = step + 1, claimed_at = now()
   where id = p_id and step = p_step and status = 'active'
     and (claimed_at is null or claimed_at < now() - interval '5 minutes');
  return found;
end $$;

-- No llegó a salir nada: se devuelve el lugar.
create or replace function fonos.release_follow_up(p_id uuid)
returns void language sql security invoker set search_path = '' as $$
  update fonos.follow_ups set step = greatest(step - 1, 0), claimed_at = null where id = p_id and claimed_at is not null
$$;

-- El toque se mandó desde el teléfono (pasadas las 24 h y sin plantilla).
create or replace function fonos.touch_by_hand(p_id uuid, p_step int)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  update fonos.follow_ups set step = step + 1, touches = touches + 1, last_touch_at = now(), next_at = null
   where id = p_id and step = p_step and status = 'active';
  return found;
end $$;

-- Programar a mano («hacele un toque mañana a las 10»), o con p_at nulo volver al ritmo normal.
create or replace function fonos.plan_follow_up(p_conversation uuid, p_at timestamptz default null)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid;
  v_org uuid;
begin
  if p_at is not null and p_at < now() - interval '1 minute' then raise exception 'Elegí un momento que todavía no pasó'; end if;
  select c.org_id into v_org from fonos.conversations c where c.id = p_conversation and c.kind = 'customer';
  if v_org is null then raise exception 'No encontramos ese chat'; end if;
  update fonos.follow_ups set status = 'active', next_at = p_at
   where conversation_id = p_conversation and status in ('active', 'paused') returning id into v_id;
  if v_id is null then
    insert into fonos.follow_ups (org_id, conversation_id, anchor_message_id, anchor_at, next_at)
    select v_org, p_conversation, m.id, coalesce(m.created_at, now()), p_at
      from (select 1) uno
      left join lateral (select mm.id, mm.created_at from fonos.messages mm
                          where mm.conversation_id = p_conversation and mm.direction = 'outbound'
                          order by mm.created_at desc limit 1) m on true
    returning id into v_id;
  end if;
  return v_id;
end $$;

-- ── Lecturas ─────────────────────────────────────────────────────────────────
-- Los seguimientos en curso, con su charla corta (la misma forma que pending_conversations).
create or replace function fonos.follow_ups_board(p_org uuid)
returns setof jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'id', f.id, 'conversation_id', f.conversation_id, 'status', f.status, 'step', f.step, 'touches', f.touches,
    'anchor_at', f.anchor_at, 'last_touch_at', f.last_touch_at, 'next_at', f.next_at, 'created_at', f.created_at,
    'conversation', jsonb_build_object(
      'id', c.id, 'platform', c.platform, 'kind', c.kind, 'archived', c.archived, 'waiting_since', null, 'last_inbound_at', c.last_inbound_at,
      'snoozed_until', null, 'intent', c.intent, 'summary', c.summary, 'unread_count', c.unread_count,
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

-- Cómo vienen: a cuántos se les hizo un toque, cuántos volvieron y cuántos compraron (hasta 14 días después).
create or replace function fonos.follow_up_stats(p_org uuid, p_days int default 30)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with f as (
    select x.*, v.usd
      from fonos.follow_ups x
      join fonos.conversations c on c.id = x.conversation_id
      left join lateral (
        select sum(s.total_usd) as usd from fonos.sales s
         where s.org_id = x.org_id and s.contact_id = c.contact_id and s.status = 'completed'
           and s.occurred_at between x.last_touch_at and x.last_touch_at + interval '14 days') v on true
     where x.org_id = p_org and x.touches > 0 and x.last_touch_at > now() - make_interval(days => p_days))
  select jsonb_build_object('people', count(*), 'touches', coalesce(sum(touches), 0),
    'replied', count(*) filter (where status in ('replied', 'won') or usd is not null),
    'won', count(*) filter (where usd is not null), 'won_usd', coalesce(sum(usd), 0)) from f
$$;

revoke all on function fonos_private.follow_up_on_message(), fonos_private.follow_up_on_failed(), fonos_private.follow_up_on_sale() from public, anon, authenticated;
revoke all on function fonos.claim_follow_up(uuid, int), fonos.release_follow_up(uuid), fonos.touch_by_hand(uuid, int),
  fonos.plan_follow_up(uuid, timestamptz), fonos.follow_ups_board(uuid), fonos.follow_up_stats(uuid, int) from public, anon;
grant execute on function fonos.claim_follow_up(uuid, int), fonos.release_follow_up(uuid), fonos.touch_by_hand(uuid, int),
  fonos.plan_follow_up(uuid, timestamptz), fonos.follow_ups_board(uuid), fonos.follow_up_stats(uuid, int) to authenticated, service_role;
