-- Equipo: sumar a alguien por su mail y reglas para que los roles no se puedan escalar.
--
-- Hasta acá la única protección eran las políticas (dueño y administradores escriben
-- en memberships), con lo cual un administrador podía nombrarse dueño o sacar al dueño.
-- Reglas nuevas, en un disparador (valen para cualquier camino de escritura):
--   · Sólo un dueño nombra dueños, le cambia el rol a alguien o toca a otro dueño.
--   · Un administrador puede sumar vendedores y sacar vendedores; nada más.
--   · Una organización siempre conserva al menos un dueño.

create or replace function fonos_private.guard_memberships() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_actor text;
  v_owners int;
begin
  -- Las funciones del servidor (sin usuario) pasan.
  if v_uid is null then return coalesce(new, old); end if;

  if tg_op = 'INSERT' then
    -- La primera persona de una organización es quien la crea (create_organization).
    if not exists (select 1 from fonos.memberships m where m.org_id = new.org_id) then return new; end if;
    select m.role into v_actor from fonos.memberships m where m.org_id = new.org_id and m.user_id = v_uid;
    if new.role <> 'seller' and v_actor is distinct from 'owner' then
      raise exception 'Sólo el dueño puede sumar dueños o administradores' using errcode = '42501';
    end if;
    return new;
  end if;

  -- Al borrar la organización entera se van todos: no hay nada que cuidar.
  if tg_op = 'DELETE' and not exists (select 1 from fonos.organizations o where o.id = old.org_id) then return old; end if;

  select m.role into v_actor from fonos.memberships m where m.org_id = old.org_id and m.user_id = v_uid;

  if tg_op = 'UPDATE' then
    if new.org_id <> old.org_id or new.user_id <> old.user_id then
      raise exception 'No se puede mover a una persona de organización' using errcode = '42501';
    end if;
    if new.role <> old.role and v_actor is distinct from 'owner' then
      raise exception 'Sólo el dueño puede cambiar los roles' using errcode = '42501';
    end if;
  elsif old.role <> 'seller' and v_actor is distinct from 'owner' then
    raise exception 'Sólo el dueño puede sacar a un administrador o a otro dueño' using errcode = '42501';
  end if;

  -- Siempre queda al menos un dueño.
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner') then
    select count(*) into v_owners from fonos.memberships m
     where m.org_id = old.org_id and m.role = 'owner' and m.user_id <> old.user_id;
    if v_owners = 0 then
      raise exception 'La organización tiene que tener al menos un dueño' using errcode = '42501';
    end if;
  end if;
  return coalesce(new, old);
end $$;

create trigger memberships_guard before insert or update or delete on fonos.memberships
  for each row execute function fonos_private.guard_memberships();

-- Sumar a alguien que ya tiene cuenta, por su mail. (No se mandan invitaciones:
-- la persona crea su cuenta en fonOS y el dueño la suma desde Ajustes → Equipo.)
create or replace function fonos_private.add_member(p_org uuid, p_email text, p_role text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_actor text;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_role text := coalesce(nullif(btrim(p_role), ''), 'seller');
  v_user uuid;
  v_user_email text;
  v_meta jsonb;
  v_name text;
begin
  select m.role into v_actor from fonos.memberships m where m.org_id = p_org and m.user_id = v_uid;
  if v_actor is null or v_actor not in ('owner', 'admin') then
    raise exception 'Sólo el dueño o un administrador pueden sumar gente al equipo' using errcode = '42501';
  end if;
  if v_role not in ('admin', 'seller') then raise exception 'Ese rol no existe'; end if;
  if v_role = 'admin' and v_actor <> 'owner' then
    raise exception 'Sólo el dueño puede sumar administradores' using errcode = '42501';
  end if;
  if v_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then
    raise exception 'Revisá el mail: no parece válido';
  end if;

  select au.id, au.email, au.raw_user_meta_data into v_user, v_user_email, v_meta
    from auth.users au where lower(au.email) = v_email limit 1;
  if v_user is null then
    raise exception 'Esa persona todavía no tiene cuenta en fonOS. Pedile que cree su cuenta con ese mail y volvé a sumarla.';
  end if;
  if exists (select 1 from fonos.memberships m where m.org_id = p_org and m.user_id = v_user) then
    raise exception 'Esa persona ya es parte del equipo';
  end if;

  v_name := coalesce(nullif(btrim(v_meta->>'full_name'), ''), split_part(v_user_email, '@', 1));
  insert into fonos.memberships (org_id, user_id, role, display_name, email)
  values (p_org, v_user, v_role, v_name, v_user_email);
  return jsonb_build_object('user_id', v_user, 'role', v_role, 'display_name', v_name, 'email', v_user_email);
end $$;

create or replace function fonos.add_member(p_org uuid, p_email text, p_role text default 'seller')
returns jsonb language sql security invoker set search_path = '' as $$
  select fonos_private.add_member(p_org, p_email, p_role)
$$;

revoke all on function fonos_private.guard_memberships() from public, anon, authenticated;
revoke all on function fonos_private.add_member(uuid, text, text) from public, anon;
revoke all on function fonos.add_member(uuid, text, text) from public, anon;
grant execute on function fonos_private.add_member(uuid, text, text), fonos.add_member(uuid, text, text) to authenticated, service_role;
