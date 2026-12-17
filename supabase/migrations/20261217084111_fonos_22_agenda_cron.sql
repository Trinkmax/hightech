-- =============================================================================
-- fonOS · 22 · La vuelta de los turnos (17/dic/2026)
--
-- Cada 10 minutos, todo el día, fonos-agenda:
--  · suelta los horarios que un cliente eligió por WhatsApp y no confirmó a tiempo
--    (a los 15 minutos vuelven a estar libres para otro);
--  · manda los recordatorios que tocan (el día anterior y unas horas antes). Que no
--    salga nada entre las 21 y las 9 de cada local lo decide la función.
-- Es pública y barata, con freno propio: no lleva claves. Sólo se la llama cuando
-- hay algo que hacer: un turno firme en las próximas 25 horas al que le falta un
-- recordatorio, o una reserva vencida.
-- =============================================================================
select cron.schedule(
  'fonos-agenda',
  '*/10 * * * *',
  $cron$
  select net.http_post(
    url := 'https://xxpyblnhedtjtvbhljcy.supabase.co/functions/v1/fonos-agenda',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 30000
  )
  where exists (
    select 1 from fonos.appointments a
     where (a.status = 'confirmed' and a.starts_at > now() and a.starts_at < now() + interval '25 hours'
            and (a.reminded_day_at is null or a.reminded_hours_at is null))
        or (a.status = 'pending' and a.hold_until < now() and a.customer_confirmed_at is null)
  );
  $cron$
);
