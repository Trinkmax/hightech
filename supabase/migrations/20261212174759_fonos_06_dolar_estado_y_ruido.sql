-- =============================================================================
-- fonOS · 06 · Estado de la consulta del dólar y mensajes «de ruido»
-- =============================================================================

-- Cuándo se consultó InfoDolar por última vez (haya o no valores nuevos): con
-- esto la Edge Function fonos-tick se frena sola aunque la cotización no cambie,
-- y la app puede mostrar «actualizado hace 3 min».
create table fonos.fx_sync (
  id         boolean primary key default true check (id),
  checked_at timestamptz not null default now(),
  ok         boolean not null default true,
  readings   int not null default 0,
  message    text
);
insert into fonos.fx_sync (id, checked_at, ok) values (true, now() - interval '1 day', true);
alter table fonos.fx_sync enable row level security;
create policy "sesion lee" on fonos.fx_sync for select to authenticated using (true);
grant select on fonos.fx_sync to authenticated;
grant all on fonos.fx_sync to service_role;

-- Una reacción o un aviso del sistema no es alguien esperando respuesta: no
-- suma «sin leer» ni manda la conversación a «Por responder».
create or replace function fonos_private.on_message_insert()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_ruido boolean := new.type = 'system' or new.sender = 'system';
begin
  update fonos.conversations c set
    last_message_at      = new.created_at,
    last_message_preview = left(coalesce(new.body, ''), 240),
    last_message_dir     = new.direction,
    last_message_type    = new.type,
    last_message_status  = new.status,
    unread_count         = case
                             when new.direction = 'inbound' and not v_ruido then c.unread_count + 1
                             when new.direction = 'inbound' then c.unread_count
                             else 0 end,
    last_inbound_at      = case when new.direction = 'inbound' and not v_ruido then new.created_at else c.last_inbound_at end,
    waiting_since        = case
                             when new.direction = 'inbound' and c.kind = 'customer' and not v_ruido then coalesce(c.waiting_since, new.created_at)
                             when new.direction = 'outbound' and not v_ruido then null
                             else c.waiting_since end,
    snoozed_until        = case when new.direction = 'inbound' and not v_ruido then null else c.snoozed_until end,
    status               = case when new.direction = 'inbound' and not v_ruido then 'open' else c.status end,
    updated_at           = now()
  where c.id = new.conversation_id
    and (c.last_message_at is null or c.last_message_at <= new.created_at);
  return new;
end $$;

-- Los datos de ejemplo arrancan con ventas de hoy y de ayer (el tablero se ve vivo).
do $$
declare d text;
begin
  select pg_get_functiondef('fonos.seed_demo(uuid)'::regprocedure) into d;
  d := replace(d, 'k := (i * 5 + 3) % 12 + 1;', 'k := case when i >= 19 then (array[4, 1, 8, 2, 11])[i - 18] else (i * 5 + 3) % 12 + 1 end;');
  d := replace(d, 'v_day := 13 - (i * 13) / 23;', 'v_day := case when i >= 21 then 0 when i >= 19 then 1 else 13 - (i * 13) / 23 end;');
  execute d;
end $$;
revoke execute on function fonos.seed_demo(uuid) from public, anon;
grant execute on function fonos.seed_demo(uuid) to authenticated, service_role;
