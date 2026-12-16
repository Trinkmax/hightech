-- =============================================================================
-- fonOS 20 · Si Meta todavía no deja traer los chats del celular, se vuelve a pedir
--
-- Al conectar un número que sigue en WhatsApp Business, Meta puede rechazar el
-- pedido de la agenda y los chats aunque el número ya figure conectado. Un rechazo
-- no gasta la única oportunidad, pero el plazo es de 24 horas. El reloj insiste
-- cada 15 minutos mientras haya alguno pendiente; si no hay, no llama a nadie.
-- =============================================================================

alter table fonos.channels add column phone_since timestamptz;
comment on column fonos.channels.phone_since is 'Desde cuándo Meta lo reconoce como número que sigue en el celular: hay 24 horas para pedir sus chats.';
comment on column fonos.channels.history_at is 'La última vez que se pidieron los chats del celular.';

-- Si el canal pasa a otro número, lo del anterior ya no vale.
create function fonos_private.channel_phone_state() returns trigger
language plpgsql set search_path to '' as $$
begin
  if new.external_id is distinct from old.external_id then
    new.on_phone := false;
    new.phone_since := null;
    new.history_status := null;
    new.history_progress := 0;
    new.history_at := null;
  elsif new.on_phone and not old.on_phone then
    new.phone_since := now();
  elsif not new.on_phone then
    new.phone_since := null;
  end if;
  return new;
end $$;

create trigger channels_phone_state before update of external_id, on_phone on fonos.channels
  for each row execute function fonos_private.channel_phone_state();

update fonos.channels set phone_since = now() where on_phone and phone_since is null;

-- Los que hay que volver a intentar. Quedan reservados por unos minutos: la función que
-- los pide no exige sesión (la llama el reloj), y así nadie puede hacernos insistirle a Meta.
create function fonos.claim_phone_history()
returns table (id uuid, org_id uuid, platform text, external_id text, waba_id text, graph_version text, status text, history_status text, history_progress smallint)
language sql set search_path to '' as $$
  update fonos.channels c set history_at = now()
   where c.id in (select x.id from fonos.channels x
                   where x.platform = 'whatsapp' and x.on_phone and x.status = 'connected' and x.history_status is null
                     and x.phone_since > now() - interval '24 hours'
                     and (x.history_at is null or x.history_at < now() - interval '12 minutes')
                   order by x.history_at nulls first limit 5 for update skip locked)
  returning c.id, c.org_id, c.platform::text, c.external_id, c.waba_id, c.graph_version, c.status::text, c.history_status, c.history_progress
$$;
revoke all on function fonos.claim_phone_history() from public, anon, authenticated;
grant execute on function fonos.claim_phone_history() to service_role;

select cron.schedule(
  'fonos-historial',
  '*/15 * * * *',
  $cron$
  select net.http_post(
    url := 'https://xxpyblnhedtjtvbhljcy.supabase.co/functions/v1/fonos-connect/historial',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  )
  where exists (select 1 from fonos.channels
                 where on_phone and history_status is null and status = 'connected' and phone_since > now() - interval '24 hours');
  $cron$
);
