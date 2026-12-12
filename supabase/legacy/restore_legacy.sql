-- =============================================================================
-- fonOS · Restaurar lo que se ocultó el 12/dic/2026 (migración fonos_00_ocultar_legado)
--
-- Nada se borró ni se movió: los proyectos anteriores (workos, clinicos,
-- laceleste, shangai, ventriculos) siguen en sus esquemas con todos sus datos.
-- Corré sólo el bloque del proyecto que quieras volver a prender.
--
-- Lo único que NO vuelve: el historial de corridas de pg_cron
-- (cron.job_run_details, 65.400 filas de registro de jobs que corrían en vacío).
-- =============================================================================

-- ── A) API: volver a exponer esquemas ───────────────────────────────────────
-- Estado anterior:  public, workos, graphql_public, laceleste, shangai, ventriculos
-- Estado actual:    public, graphql_public, fonos
-- Agregá a la lista los que quieras (fonos tiene que seguir estando):
-- alter role authenticator set pgrst.db_schemas = 'public, graphql_public, fonos, workos, laceleste, shangai, ventriculos';
-- notify pgrst, 'reload config';

-- ── B) Cron: reactivar jobs ─────────────────────────────────────────────────
-- select cron.alter_job(job_id := jobid, active := true) from cron.job where jobname = 'clinicos-followups-diario';
-- select cron.alter_job(job_id := jobid, active := true) from cron.job where jobname like 'laceleste_%';

-- ── C) Realtime: volver a publicar tablas ───────────────────────────────────
-- alter publication supabase_realtime add table shangai.pedidos;
-- alter publication supabase_realtime add table clinicos.maxsex_products, clinicos.conversations, clinicos.messages, clinicos.appointments;

-- ── D) Storage: buckets que eran públicos ───────────────────────────────────
-- update storage.buckets set public = true where id = 'shangai';   -- imágenes del catálogo de Shangai
-- update storage.buckets set public = true where id = 'catalog';   -- catálogo de La Celeste

-- ── Para ocultar también el turnero de `public` (hoy en uso, quedó intacto) ──
-- OJO: deja sin servicio la web de turnos. Sólo si ya no se usa.
-- alter role authenticator set pgrst.db_schemas = 'graphql_public, fonos';
-- notify pgrst, 'reload config';
-- alter publication supabase_realtime drop table public.appointments, public.blocked_slots;
