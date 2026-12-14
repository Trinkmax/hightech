-- La tarea que manda los toques: cada 10 minutos, de 8 a 24 h de Argentina (11 a 2:59 UTC),
-- todos los días, llama a fonos-followup. La función sólo mira a las organizaciones que
-- prendieron los seguimientos y respeta el horario que eligió cada una (la pantalla no deja
-- elegir antes de las 8). Es pública y barata, con freno propio: no lleva claves.
select cron.schedule(
  'fonos-seguimientos',
  '*/10 0-2,11-23 * * *',
  $cron$
  select net.http_post(
    url := 'https://xxpyblnhedtjtvbhljcy.supabase.co/functions/v1/fonos-followup',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $cron$
);
