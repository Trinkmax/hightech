-- La tarea programada de fonOS: cada 15 minutos, de 9 a 21 h de Argentina (12 a 23:59 UTC),
-- de lunes a sábado, llama a la función fonos-tick, que:
--   · lee InfoDolar y guarda las cotizaciones nuevas (fonos.fx_readings);
--   · le pide a fonos-ingest que sincronice las planillas de proveedores vencidas.
-- La función es pública y barata (frena sola si la llaman seguido): no lleva claves.
create extension if not exists pg_net;

select cron.schedule(
  'fonos-tick',
  '*/15 12-23 * * 1-6',
  $cron$
  select net.http_post(
    url := 'https://xxpyblnhedtjtvbhljcy.supabase.co/functions/v1/fonos-tick',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
  $cron$
);
