-- Dos listas del mismo proveedor en el mismo día.
--
-- Antes: valían las dos a la vez, y si la segunda cambiaba los colores de un
-- producto quedaban dos precios vivos para lo mismo.
-- Ahora:
--   · La lista más nueva gana producto por producto (variante + estado).
--   · Si la nueva repite al menos la mitad de una anterior del mismo día, la
--     anterior queda «ignored» entera: es el proveedor mandando la lista
--     actualizada, y lo que ya no figura es porque se vendió.
--   · Si no se pisan (un mensaje con los sellados y otro con los usados), se
--     siguen sumando, como antes.

create or replace function fonos.ingest_price_list(
  p_org uuid, p_supplier uuid, p_items jsonb, p_raw text default null, p_origin text default 'manual',
  p_parser text default 'rules', p_source uuid default null, p_message uuid default null,
  p_received_at timestamptz default now())
returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_id uuid := gen_random_uuid();
  v_n int;
  v_at timestamptz := coalesce(p_received_at, now());
begin
  if not exists (select 1 from fonos.suppliers s where s.id = p_supplier and s.org_id = p_org) then
    raise exception 'Proveedor inválido';
  end if;
  insert into fonos.price_lists (id, org_id, supplier_id, source_id, origin, raw_text, message_id, status, parser, received_at, parsed_at, created_by)
  values (v_id, p_org, p_supplier, p_source, coalesce(p_origin, 'manual'), p_raw, p_message, 'parsed', p_parser, v_at, now(), (select auth.uid()));

  insert into fonos.price_list_items (org_id, price_list_id, supplier_id, raw_line, category, model, storage, colors, condition,
                                      battery, variant_key, variant_label, price_usd, price_ars, notes, position)
  select p_org, v_id, p_supplier, x.raw_line, coalesce(nullif(x.category, ''), 'other'), nullif(x.model, ''), nullif(x.storage, ''),
         coalesce((select array_agg(c) from jsonb_array_elements_text(coalesce(x.colors, '[]'::jsonb)) c), '{}'),
         case when x.condition in ('new','used','cpo','openbox') then x.condition else 'new' end,
         x.battery, x.variant_key, x.variant_label, x.price_usd, x.price_ars, nullif(x.notes, ''),
         (row_number() over ())::int
  from jsonb_to_recordset(coalesce(p_items, '[]'::jsonb)) as x(
    raw_line text, category text, model text, storage text, colors jsonb, condition text, battery int,
    variant_key text, variant_label text, price_usd numeric, price_ars numeric, notes text)
  where nullif(x.variant_key, '') is not null and nullif(x.variant_label, '') is not null
    and (x.price_usd is not null or x.price_ars is not null);
  get diagnostics v_n = row_count;

  update fonos.price_lists set items_count = v_n, status = case when v_n = 0 then 'failed' else 'parsed' end,
         error = case when v_n = 0 then 'No se encontraron productos con precio' end
    where id = v_id;

  -- La lista nueva reemplaza a las anteriores del mismo día que repite en buena parte.
  if v_n > 0 then
    update fonos.price_lists p
       set status = 'ignored', error = 'Reemplazada por una lista más nueva del mismo día'
     where p.org_id = p_org and p.supplier_id = p_supplier and p.id <> v_id and p.status = 'parsed'
       and p.received_at <= v_at
       and (p.received_at at time zone 'America/Argentina/Buenos_Aires')::date = (v_at at time zone 'America/Argentina/Buenos_Aires')::date
       and (
         select count(distinct o.variant_key) filter (
                  where exists (select 1 from fonos.price_list_items n
                                 where n.price_list_id = v_id and n.variant_key = o.variant_key and n.condition = o.condition))::numeric
                / nullif(count(distinct o.variant_key), 0)
           from fonos.price_list_items o
          where o.price_list_id = p.id
       ) >= 0.5;
  end if;

  if p_source is not null then
    update fonos.supplier_sources set last_sync_at = now(), last_status = v_n || ' productos' where id = p_source and org_id = p_org;
  end if;
  return v_id;
end $$;

create or replace view fonos.supplier_offers with (security_invoker = true) as
with ultimo as (
  select pl.org_id, pl.supplier_id,
         max((pl.received_at at time zone 'America/Argentina/Buenos_Aires')::date) as dia
    from fonos.price_lists pl
   where pl.status = 'parsed'
   group by pl.org_id, pl.supplier_id
), cand as (
  select i.id, i.org_id, i.price_list_id, i.supplier_id, i.raw_line, i.category, i.model, i.storage, i.colors, i.condition,
         i.battery, i.variant_key, i.variant_label, i.price_usd, i.price_ars, i.notes, i."position",
         pl.received_at, pl.origin,
         -- De cada producto (variante + estado) vale lo que dice la lista más nueva que lo nombra…
         dense_rank() over (partition by i.org_id, i.supplier_id, i.variant_key, i.condition
                            order by pl.received_at desc, pl.id desc) as lista,
         -- …y dentro de esa lista, un renglón repetido cuenta una vez.
         row_number() over (partition by i.price_list_id, i.variant_key, i.condition, i.colors, coalesce(i.battery, -1)
                            order by i."position") as rn
    from fonos.price_list_items i
    join fonos.price_lists pl on pl.id = i.price_list_id and pl.status = 'parsed'
    join ultimo u on u.org_id = pl.org_id and u.supplier_id = pl.supplier_id
                 and (pl.received_at at time zone 'America/Argentina/Buenos_Aires')::date = u.dia
)
select id, org_id, price_list_id, supplier_id, raw_line, category, model, storage, colors, condition, battery,
       variant_key, variant_label, price_usd, price_ars, notes, "position", received_at, origin
  from cand
 where lista = 1 and rn = 1;
