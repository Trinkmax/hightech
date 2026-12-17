-- =============================================================================
-- fonOS · 21 · Turnos, tasaciones y presupuestos (17/dic/2026)
--
-- · appointments: los turnos para pasar por el local. Los agenda el vendedor
--   desde el chat o el cliente desde WhatsApp (elige un horario y lo confirma).
--   Dos clientes no pueden quedarse con el mismo horario: book_appointment y
--   move_appointment cuentan los turnos que se pisan con un candado por local.
-- · calendar_feeds: el enlace privado que suscribe el calendario de Apple a los
--   turnos (sólo se guarda el hash, como las claves de API).
-- · appraisals: lo que se tasó de un usado (plan canje).
-- · quotes: los presupuestos que se mandan como imagen, numerados por local.
--
-- Qué horarios hay, cuánto dura cada servicio, cuántos turnos entran a la vez y
-- cuándo sale cada recordatorio viven en organizations.settings.agenda y los
-- calcula src/lib/domain/agenda.ts (el mismo código en la app y en fonos-agenda).
-- =============================================================================

-- ── Turnos ──────────────────────────────────────────────────────────────────
create table fonos.appointments (
  id                    uuid primary key default gen_random_uuid(),
  org_id                uuid not null references fonos.organizations (id) on delete cascade,
  -- Borrar a una persona (ver /privacidad) se lleva sus turnos.
  contact_id            uuid references fonos.contacts (id) on delete cascade,
  conversation_id       uuid references fonos.conversations (id) on delete set null,
  -- La clave del servicio en settings.agenda.services («retiro», «canje»…).
  service               text not null default 'visita' check (char_length(service) between 1 and 40),
  title                 text,
  -- Lo que viene a ver o a buscar («iPhone 17 Pro 256GB»).
  product               text,
  -- Para quien no tiene chat (vino o llamó).
  customer_name         text,
  customer_phone        text,
  starts_at             timestamptz not null,
  ends_at               timestamptz not null,
  -- pending: todavía no es firme (el cliente eligió y falta confirmar, o espera el visto bueno del local)
  -- confirmed: firme · done: vino · no_show: no vino · cancelled: se canceló
  status                text not null default 'confirmed' check (status in ('pending', 'confirmed', 'done', 'no_show', 'cancelled')),
  -- staff: lo agendó el local · customer: lo eligió el cliente por WhatsApp · ai: lo agendó Tex
  source                text not null default 'staff' check (source in ('staff', 'customer', 'ai')),
  -- Un horario que el cliente eligió y no confirmó: se le guarda un rato y después se libera.
  hold_until            timestamptz,
  -- Tocó «Confirmo» en WhatsApp.
  customer_confirmed_at timestamptz,
  -- Se le avisó del turno (o del último cambio).
  notified_at           timestamptz,
  reminded_day_at       timestamptz,
  reminded_hours_at     timestamptz,
  -- Candado del envío de recordatorios (fonos-agenda): nunca salen dos veces.
  reminder_claimed_at   timestamptz,
  -- Por qué un recordatorio no salió solo (pasaron 24 h sin plantilla, sin canal…).
  reminder_note         text,
  notes                 text,
  assigned_to           uuid references auth.users (id) on delete set null,
  cancel_reason         text,
  created_by            uuid references auth.users (id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint appointments_horario check (ends_at > starts_at and ends_at - starts_at <= interval '12 hours')
);
comment on table fonos.appointments is 'Turnos para pasar por el local. Los cupos los controlan book_appointment y move_appointment.';
create index appointments_org_dia_idx on fonos.appointments (org_id, starts_at);
create index appointments_contacto_idx on fonos.appointments (contact_id) where contact_id is not null;
create index appointments_chat_idx on fonos.appointments (conversation_id) where conversation_id is not null;
create index appointments_recordar_idx on fonos.appointments (starts_at)
  where status = 'confirmed' and (reminded_day_at is null or reminded_hours_at is null);
create index appointments_reserva_idx on fonos.appointments (hold_until) where status = 'pending' and hold_until is not null;
create trigger appointments_touch before update on fonos.appointments for each row execute function fonos_private.touch_updated_at();

-- ── Enlaces del calendario de Apple ─────────────────────────────────────────
create table fonos.calendar_feeds (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references fonos.organizations (id) on delete cascade,
  user_id      uuid references auth.users (id) on delete cascade,
  label        text,
  token_hash   text not null unique,
  -- Los últimos cuatro caracteres, para reconocerlo. El enlace entero no se guarda.
  hint         text,
  last_used_at timestamptz,
  revoked_at   timestamptz,
  created_at   timestamptz not null default now()
);
create index calendar_feeds_org_idx on fonos.calendar_feeds (org_id, created_at desc);

-- ── Tasaciones de usados ────────────────────────────────────────────────────
create table fonos.appraisals (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references fonos.organizations (id) on delete cascade,
  contact_id      uuid references fonos.contacts (id) on delete cascade,
  conversation_id uuid references fonos.conversations (id) on delete set null,
  category        text not null default 'iphone',
  model           text not null,
  storage         text,
  color           text,
  battery         int check (battery between 0 and 100),
  -- Lo que se marcó del estado (pantalla, batería, Face ID…), tal como lo arma src/lib/domain/tasacion.ts.
  answers         jsonb not null default '{}'::jsonb,
  base_usd        numeric(14,2) not null default 0,
  offer_usd       numeric(14,2) not null default 0,
  grade           text,
  status          text not null default 'sent' check (status in ('draft', 'sent', 'accepted', 'declined')),
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now()
);
create index appraisals_org_idx on fonos.appraisals (org_id, created_at desc);
create index appraisals_contacto_idx on fonos.appraisals (contact_id) where contact_id is not null;

-- ── Presupuestos ────────────────────────────────────────────────────────────
create table fonos.quotes (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references fonos.organizations (id) on delete cascade,
  -- Lo pone la base (quote_number): uno más que el último del local.
  number          int not null,
  contact_id      uuid references fonos.contacts (id) on delete cascade,
  conversation_id uuid references fonos.conversations (id) on delete set null,
  -- El mensaje con la imagen, si salió por el chat.
  message_id      uuid,
  customer_name   text,
  items           jsonb not null default '[]'::jsonb,
  trade_in        jsonb,
  discount_usd    numeric(14,2) not null default 0,
  total_usd       numeric(14,2) not null default 0,
  fx_rate         numeric(12,2),
  total_ars       numeric(16,2),
  template        text not null default 'caja',
  options         jsonb not null default '{}'::jsonb,
  valid_until     timestamptz,
  status          text not null default 'sent' check (status in ('draft', 'sent', 'accepted', 'cancelled')),
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint quotes_numero_unico unique (org_id, number)
);
create index quotes_org_idx on fonos.quotes (org_id, created_at desc);
create index quotes_contacto_idx on fonos.quotes (contact_id) where contact_id is not null;
create trigger quotes_touch before update on fonos.quotes for each row execute function fonos_private.touch_updated_at();

create or replace function fonos_private.quote_number() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Dos presupuestos al mismo tiempo no se llevan el mismo número.
  perform pg_advisory_xact_lock(hashtextextended('fonos.quotes:' || new.org_id::text, 0));
  select coalesce(max(q.number), 0) + 1 into new.number from fonos.quotes q where q.org_id = new.org_id;
  return new;
end $$;
create trigger quotes_number before insert on fonos.quotes for each row execute function fonos_private.quote_number();

-- ── Seguridad ───────────────────────────────────────────────────────────────
alter table fonos.appointments enable row level security;
alter table fonos.calendar_feeds enable row level security;
alter table fonos.appraisals enable row level security;
alter table fonos.quotes enable row level security;

do $$
declare t text;
begin
  -- Cualquier miembro los ve, los crea y los cambia; borrar es de dueño/admin (cancelar es un cambio de estado).
  foreach t in array array['appointments', 'appraisals', 'quotes'] loop
    execute format('create policy "miembros leen" on fonos.%I for select to authenticated using (org_id in (select fonos_private.my_orgs()))', t);
    execute format('create policy "miembros crean" on fonos.%I for insert to authenticated with check (org_id in (select fonos_private.my_orgs()))', t);
    execute format('create policy "miembros editan" on fonos.%I for update to authenticated using (org_id in (select fonos_private.my_orgs())) with check (org_id in (select fonos_private.my_orgs()))', t);
    execute format('create policy "admins borran" on fonos.%I for delete to authenticated using (org_id in (select fonos_private.my_admin_orgs()))', t);
    execute format('grant select, insert, update, delete on fonos.%I to authenticated', t);
    execute format('grant all on fonos.%I to service_role', t);
  end loop;
end $$;

-- Los enlaces del calendario: se crean por RPC (devuelve el enlace una sola vez).
-- Cada uno ve los de su local; anula el suyo, y dueño/admin cualquiera.
create policy "miembros leen" on fonos.calendar_feeds for select to authenticated
  using (org_id in (select fonos_private.my_orgs()));
create policy "anulan el suyo" on fonos.calendar_feeds for update to authenticated
  using (org_id in (select fonos_private.my_orgs()) and (user_id = (select auth.uid()) or org_id in (select fonos_private.my_admin_orgs())))
  with check (org_id in (select fonos_private.my_orgs()));
create policy "borran el suyo" on fonos.calendar_feeds for delete to authenticated
  using (org_id in (select fonos_private.my_orgs()) and (user_id = (select auth.uid()) or org_id in (select fonos_private.my_admin_orgs())));
grant select, update, delete on fonos.calendar_feeds to authenticated;
grant all on fonos.calendar_feeds to service_role;

-- El calendario se actualiza solo cuando un cliente agenda desde WhatsApp.
alter publication supabase_realtime add table fonos.appointments;

-- ── Agendar y mover, respetando los cupos ───────────────────────────────────
-- Un horario está ocupado cuando ya hay tantos turnos que se pisan como el cupo
-- del local (settings.agenda.capacity, 1 si no dice). Cuentan los confirmados
-- y los pendientes cuya reserva sigue vigente. Con force = true el local agenda
-- igual (alguien que espera en el mostrador): el cupo protege a los clientes
-- que eligen solos, no al vendedor.
create or replace function fonos_private.appointment_busy(p_org uuid, p_starts timestamptz, p_ends timestamptz, p_except uuid)
returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from fonos.appointments a
   where a.org_id = p_org and a.starts_at < p_ends and a.ends_at > p_starts
     and (p_except is null or a.id <> p_except)
     and (a.status = 'confirmed' or (a.status = 'pending' and (a.hold_until is null or a.hold_until > now())))
$$;

create or replace function fonos_private.agenda_capacity(p_org uuid)
returns int language sql stable security definer set search_path = '' as $$
  select case when (o.settings -> 'agenda' ->> 'capacity') ~ '^[0-9]{1,3}$'
              then greatest(1, least(50, (o.settings -> 'agenda' ->> 'capacity')::int)) else 1 end
    from fonos.organizations o where o.id = p_org
$$;

create or replace function fonos.book_appointment(p jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_org uuid := nullif(p ->> 'org_id', '')::uuid;
  v_starts timestamptz := nullif(p ->> 'starts_at', '')::timestamptz;
  v_minutes int := greatest(5, least(720, coalesce(nullif(p ->> 'minutes', '')::int, 30)));
  v_ends timestamptz;
  v_contact uuid := nullif(p ->> 'contact_id', '')::uuid;
  v_conv uuid := nullif(p ->> 'conversation_id', '')::uuid;
  v_status text := coalesce(nullif(p ->> 'status', ''), 'confirmed');
  v_source text := coalesce(nullif(p ->> 'source', ''), 'staff');
  v_hold int := nullif(p ->> 'hold_minutes', '')::int;
  v_row fonos.appointments;
begin
  if v_org is null or v_starts is null then raise exception 'Faltan el día y la hora del turno'; end if;
  if v_status not in ('pending', 'confirmed') then raise exception 'Un turno nuevo queda confirmado o pendiente'; end if;
  -- Con la sesión de alguien, sólo en sus locales (la clave de servicio de las funciones pasa).
  if (select auth.uid()) is not null and v_org not in (select fonos_private.my_orgs()) then
    raise exception 'No sos parte de esa organización' using errcode = '42501';
  end if;
  -- Lo que se nombra tiene que ser de este local (la clave foránea sola no lo asegura).
  if v_contact is not null and not exists (select 1 from fonos.contacts c where c.id = v_contact and c.org_id = v_org) then
    raise exception 'No encontramos a esa persona';
  end if;
  if v_conv is not null and not exists (select 1 from fonos.conversations c where c.id = v_conv and c.org_id = v_org) then
    raise exception 'No encontramos ese chat';
  end if;
  v_ends := v_starts + make_interval(mins => v_minutes);

  perform pg_advisory_xact_lock(hashtextextended('fonos.appointments:' || v_org::text, 0));
  if coalesce((p ->> 'force')::boolean, false) is not true
     and fonos_private.appointment_busy(v_org, v_starts, v_ends, null) >= fonos_private.agenda_capacity(v_org) then
    raise exception 'Ese horario ya está ocupado' using hint = 'ocupado';
  end if;

  insert into fonos.appointments (
    org_id, contact_id, conversation_id, service, title, product, customer_name, customer_phone, starts_at, ends_at,
    status, source, hold_until, customer_confirmed_at, notes, assigned_to, created_by)
  values (
    v_org, v_contact, v_conv, coalesce(nullif(btrim(p ->> 'service'), ''), 'visita'), nullif(btrim(p ->> 'title'), ''),
    nullif(btrim(p ->> 'product'), ''), nullif(btrim(p ->> 'customer_name'), ''), nullif(btrim(p ->> 'customer_phone'), ''),
    v_starts, v_ends, v_status, v_source,
    case when v_hold is not null then now() + make_interval(mins => greatest(1, least(v_hold, 120))) end,
    case when coalesce((p ->> 'customer_confirmed')::boolean, false) then now() end,
    nullif(btrim(p ->> 'notes'), ''), nullif(p ->> 'assigned_to', '')::uuid, (select auth.uid()))
  returning * into v_row;
  return to_jsonb(v_row);
end $$;

-- Mover un turno: otro día u horario (y opcionalmente otra duración). Lo que ya
-- se le había recordado o confirmado vuelve a cero: es un turno nuevo para el cliente.
create or replace function fonos.move_appointment(p_id uuid, p_starts timestamptz, p_minutes int default null, p_force boolean default false)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_old fonos.appointments;
  v_row fonos.appointments;
  v_ends timestamptz;
begin
  select * into v_old from fonos.appointments a where a.id = p_id;
  if not found then raise exception 'No encontramos ese turno'; end if;
  if v_old.status in ('cancelled', 'done', 'no_show') then raise exception 'Ese turno ya no se puede mover'; end if;
  -- (greatest y least ignoran los nulos: sin duración nueva se conserva la que tenía.)
  v_ends := p_starts + case when p_minutes is null then v_old.ends_at - v_old.starts_at
                            else make_interval(mins => greatest(5, least(720, p_minutes))) end;

  perform pg_advisory_xact_lock(hashtextextended('fonos.appointments:' || v_old.org_id::text, 0));
  if p_force is not true
     and fonos_private.appointment_busy(v_old.org_id, p_starts, v_ends, v_old.id) >= fonos_private.agenda_capacity(v_old.org_id) then
    raise exception 'Ese horario ya está ocupado' using hint = 'ocupado';
  end if;

  update fonos.appointments
     set starts_at = p_starts, ends_at = v_ends, hold_until = null,
         customer_confirmed_at = null, notified_at = null,
         reminded_day_at = null, reminded_hours_at = null, reminder_claimed_at = null, reminder_note = null
   where id = p_id
  returning * into v_row;
  return to_jsonb(v_row);
end $$;

-- ── Recordatorios (sólo fonos-agenda, con la clave de servicio) ─────────────
create or replace function fonos.claim_appointment_reminder(p_id uuid, p_kind text)
returns boolean language plpgsql security invoker set search_path = '' as $$
begin
  update fonos.appointments set reminder_claimed_at = now()
   where id = p_id and status = 'confirmed' and starts_at > now()
     and (reminder_claimed_at is null or reminder_claimed_at < now() - interval '5 minutes')
     and case when p_kind = 'day' then reminded_day_at is null else reminded_hours_at is null end;
  return found;
end $$;

-- ── Enlace privado para el calendario de Apple ──────────────────────────────
create or replace function fonos_private.create_calendar_feed(p_org uuid, p_label text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_token text := 'cal_' || replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if not exists (select 1 from fonos.memberships m where m.org_id = p_org and m.user_id = v_uid) then
    raise exception 'No sos parte de esa organización' using errcode = '42501';
  end if;
  insert into fonos.calendar_feeds (org_id, user_id, label, token_hash, hint)
  values (p_org, v_uid, coalesce(nullif(btrim(p_label), ''), 'Calendario'), encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), right(v_token, 4));
  return v_token;
end $$;

create or replace function fonos.create_calendar_feed(p_org uuid, p_label text default null)
returns text language sql security invoker set search_path = '' as $$ select fonos_private.create_calendar_feed(p_org, p_label) $$;

-- ── Permisos de las funciones ───────────────────────────────────────────────
revoke all on function fonos_private.quote_number(), fonos_private.appointment_busy(uuid, timestamptz, timestamptz, uuid),
  fonos_private.agenda_capacity(uuid), fonos_private.create_calendar_feed(uuid, text) from public, anon;
grant execute on function fonos_private.appointment_busy(uuid, timestamptz, timestamptz, uuid), fonos_private.agenda_capacity(uuid),
  fonos_private.create_calendar_feed(uuid, text) to authenticated, service_role;

revoke all on function fonos.book_appointment(jsonb), fonos.move_appointment(uuid, timestamptz, int, boolean),
  fonos.claim_appointment_reminder(uuid, text), fonos.create_calendar_feed(uuid, text) from public, anon;
grant execute on function fonos.book_appointment(jsonb), fonos.move_appointment(uuid, timestamptz, int, boolean),
  fonos.create_calendar_feed(uuid, text) to authenticated, service_role;
-- Reclamar un recordatorio es cosa de la tarea programada, no de la app.
revoke all on function fonos.claim_appointment_reminder(uuid, text) from authenticated;
grant execute on function fonos.claim_appointment_reminder(uuid, text) to service_role;
