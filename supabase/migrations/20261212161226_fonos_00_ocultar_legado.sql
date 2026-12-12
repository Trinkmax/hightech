-- =============================================================================
-- fonOS · 00 · Ocultar lo que ya vivía en esta base (12/dic/2026)
--
-- Todo es REVERSIBLE (ver supabase/legacy/restore_legacy.sql en el repo de fonOS):
-- no se borra ni se mueve ningún dato de los proyectos anteriores.
--
-- Queda INTACTO a propósito: el turnero de `public` (services / appointments /
-- blocked_slots + sus RPC): recibió una reserva real el 11/dic/2026.
-- =============================================================================

-- 1) Cron: se pausan los 5 jobs heredados (corrían 339 veces por día sobre tablas vacías).
select cron.alter_job(job_id := jobid, active := false)
from cron.job
where jobname in (
  'clinicos-followups-diario',
  'laceleste_birthday_gifts',
  'laceleste_cleanup_tokens',
  'laceleste_expire_coupons',
  'laceleste_expire_rewards'
);

-- 2) Realtime: fuera de la publicación las tablas de proyectos dormidos.
alter publication supabase_realtime drop table
  shangai.pedidos,
  clinicos.maxsex_products,
  clinicos.conversations,
  clinicos.messages,
  clinicos.appointments;

-- 3) El esquema de fonOS (vacío por ahora) y lo que la API expone:
--    antes: public, workos, graphql_public, laceleste, shangai, ventriculos
create schema if not exists fonos;
comment on schema fonos is 'fonOS: CRM + gestión para casas de iPhone (multi-organización).';
alter role authenticator set pgrst.db_schemas = 'public, graphql_public, fonos';
notify pgrst, 'reload config';

-- 4) Buckets públicos de proyectos ocultos: pasan a privados (los archivos quedan).
update storage.buckets set public = false where id in ('shangai', 'catalog');

-- 5) El historial de corridas del cron (65 mil filas, 11 MB de 37): sólo registro de jobs vacíos.
delete from cron.job_run_details;
