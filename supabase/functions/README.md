# Edge Functions de fonOS

Deno + TypeScript. Todo vive en el esquema `fonos`; lo común está en `_shared/`. Los errores son siempre JSON `{ code, message }`,
con el mensaje en castellano: `invalido` 400 · `sin_sesion` 401 · `sin_permiso` 403 · `no_encontrada` 404 · `sin_clave` 422 · `limite` 429 · `error` 5xx. Todas se despliegan con `verify_jwt: false`: cada una comprueba en su código quién llama, antes de hacer nada.

| Función | Quién la llama y cómo se identifica | Qué hace |
|---|---|---|
| `fonos-tick` | pg_cron y la app, sin sesión; «sincronizar planilla» pide la sesión de un miembro | Dólar de InfoDolar → `fx_readings`; le pide las planillas a `fonos-ingest` |
| `fonos-meta-webhook` | Meta: firma `X-Hub-Signature-256` con el secreto de la organización | WhatsApp e Instagram: mensajes, estados, medios, ecos (lo contestado desde el teléfono), automatizaciones, IA, listas reenviadas |
| `fonos-send` | la app: sesión de un miembro (el JWT se valida con `getClaims`) | Manda texto o adjuntos por el canal de la conversación y lo registra |
| `fonos-connect` | la app: sesión del dueño o de un administrador; `/historial`, pg_cron sin sesión | Prueba un canal contra Meta (clave, número, firma, vencimiento) y suscribe la cuenta a la app: sin eso Meta no avisa de ningún mensaje. En Instagram, con la clave de un usuario del sistema busca la página de Facebook vinculada (`me/accounts`), la anota en `waba_id` y guarda en su lugar la clave de la página; la página se suscribe con `messages,message_reactions` o, si Meta pide `pages_messaging`, con `feed`. `/historial` vuelve a pedir los chats del celular que Meta rechazó |
| `fonos-ai` | la app (sesión de un miembro de `org_id`) y nuestras funciones (firma interna) | Claude: borrador (streaming), respuesta, clasificación, lectura de listas. Cuando responde solo y le piden precio, completa la plantilla de presupuesto del local y la deja lista para mandar |
| `fonos-ingest` | integraciones (clave `fonos_…`) y nuestras funciones (firma interna) | Listas de precios: reglas + IA, planillas, grupos, listas reenviadas. Es la única que carga el parser |
| `fonos-followup` | pg_cron, sin sesión (la vuelta programada); la app con la sesión de un miembro (`draft`, `send`) | Seguimientos («toques»): cierra los que ya no van y, en modo auto, manda los que tocan |
| `fonos-signup` | la app | Alta de cuentas (ver el encabezado de su `index.ts`) |
| `fonos-agenda` | la app (sesión de un miembro), pg_cron sin sesión, el calendario de Apple (`/ics/<token>`) y el webhook (firma interna) | Turnos: avisarle al cliente con botones, ofrecerle los horarios libres, atender lo que toca (elegir, confirmar, cambiar, cancelar), soltar las reservas vencidas y mandar los recordatorios. El calendario para suscribirse |

**Llamadas internas** (`_shared/internal.ts`): lo pesado vive en una sola función y las demás se lo piden por HTTP con el encabezado
`x-fonos-internal: v1.<ms>.<HMAC-SHA256 de «<ms>.<cuerpo>» con la clave secreta del proyecto>` (vale 5 min y sólo para ese cuerpo; la clave no viaja).
Webhook → `fonos-ai` (`classify`, `reply`), `fonos-ingest` (`supplier_message`, `forwarded_list`, `assign_list`) y `fonos-agenda/internal` (`reply`, `offer`) · `fonos-tick` → `fonos-ingest` (`sync_sheets`, `sync_sheet`) · `fonos-ingest` ⇄
`fonos-ai` (`parse_list` / `clean_items`). Si cambia el parser de listas sólo se vuelve a desplegar `fonos-ingest`: `POST /fonos-ingest/internal` atiende esas acciones.

## Antes de desplegar

1. `npm run sync:shared` — copia a `_shared/` el código puro de la app (la lista está en `scripts/sync-shared.mjs`: precios, listas, seguimientos, agenda, presupuestos, y las fotos y dibujos de los equipos; no se editan acá).
2. `deno check --no-lock --node-modules-dir=none supabase/functions/*/index.ts` (las dos opciones hacen falta porque la raíz
   tiene `package.json`: sin ellas Deno busca el SDK de Anthropic en el `node_modules` de la app y deja un `deno.lock`).
3. `node --experimental-strip-types supabase/functions/_shared/infodolar.test.ts` (y lo mismo con `meta-payload.test.ts`).
4. `supabase functions deploy <función> --no-verify-jwt`. (Lo subido sin la CLI es el mismo código en un archivo por función: `deno bundle --platform deno --external 'npm:*'`; o, como el repositorio es público, un `index.ts` de una línea que importa el `index.ts` de la función desde `raw.githubusercontent.com/Trinkmax/hightech/<commit>/…`: Supabase lo empaqueta al desplegar y queda fijo a ese commit.)

Usan sólo las variables que inyecta Supabase (`SUPABASE_URL`, `SUPABASE_SECRET_KEYS`, `SUPABASE_PUBLISHABLE_KEYS`, o las heredadas). Los medios van al bucket
privado `fonos-media`: lo que entra, en `<org_id>/<wa_id o ig_id>/<id del mensaje>.<ext>`; lo que sale, donde lo suba la app (`<org_id>/…`).

## Secretos por organización (Vault, se cargan con `fonos.set_secret`)

| Nombre | Para qué |
|---|---|
| `anthropic_api_key` | Toda la IA. Sin ella `fonos-ai` responde 422 `sin_clave`; el resto sigue sin IA |
| `meta_app_secret` | Validar la firma `X-Hub-Signature-256` de cada webhook (sin él: 401) |
| `meta_verify_token` | Verificar la suscripción del webhook (el GET de Meta) |
| `channel:<channel_id>:token` | Token de acceso de Meta de ese número o cuenta: enviar y bajar medios |

## Webhook de Meta

Cada organización usa su propia app de Meta. URL de devolución (WhatsApp e Instagram, campo `messages`):

    https://<proyecto>.supabase.co/functions/v1/fonos-meta-webhook/<org_id>

**La cuenta tiene que estar suscrita a la app** (`POST /<WABA_ID>/subscribed_apps`; en el panel de Meta no hay un botón y todo figura en verde aunque falte). Lo hace `fonos-connect` al guardar el canal o con «Probar conexión». El usuario del sistema necesita «Acceso total» a la cuenta de WhatsApp **y** a la cuenta de mensajes: con acceso parcial, o a una sola, Meta responde 100/33.

El canal tiene que existir en `fonos.channels` con `external_id` = `phone_number_id` (WhatsApp) o el id de la cuenta de Instagram. Un evento firmado por una organización que nombra el canal de otra se descarta. Con cada mensaje nuevo: lo guarda (`fonos.receive_message`) y recién ahí responde 200; después, en segundo plano, copia los medios al bucket (`media_url = 'fonos-media/<ruta>'`;
si falla queda `media_meta.media_error`, con `media_id` en WhatsApp o la URL del CDN en Instagram), manda a leer las listas de los chats de proveedores y, en chats de clientes, corre automatizaciones `message_received` (`reply`, `tag`, `ai_reply`) y, con la IA activada, etiqueta y resume (y responde sólo en modo `auto`). Nunca le contesta sola a un proveedor.
**WhatsApp sin número (BSUID)**: quien usa nombre de usuario llega sin `from`; se guarda por `from_user_id` (`contacts.wa_user_id`) y se le responde con `recipient: <BSUID>` en vez de `to`. Con el número, va por el número.
**Ecos**: lo que el negocio contesta desde su teléfono (Instagram `is_echo`; WhatsApp `smb_message_echoes`, sin `revoke` ni `edit`) se guarda con `fonos.record_echo` unos 6 s después del 200, con la hora del evento y su adjunto. No dispara nada (salvo una lista en el chat que las lee: sirve para reenviarlas desde el celular del local), y lo que salió por fonOS no se duplica.
**Número que sigue en el celular** (convivencia con WhatsApp Business, `channels.on_phone`): al conectarlo, Meta deja traer UNA vez, en 24 h, la agenda y los chats de seis meses. Los pide `fonos-connect` (`/smb_app_data`) y llegan como `smb_app_state_sync` y `history`: cada aviso se guarda crudo (`fonos.keep_sync`), se responde 200 y se procesa aparte (`past.ts`); si algo se corta, lo retoma el próximo aviso. Los mensajes van a `fonos.past_messages` (sin tiempo real ni disparadores; el hilo se lee de la vista `fonos.thread_messages`) y los nombres mandan sobre el del perfil. Los archivos viejos no se bajan. `account_update` avisa si el número se desconectó. Meta puede rechazar el pedido aunque el número figure conectado (131000/10, «only available to WhatsApp Business App phone numbers onboarded…»; con `last_onboarded_time` vacío). Un rechazo no gasta la oportunidad: `fonos-historial` reintenta cada 15 min durante las 24 h (`claim_phone_history` reserva cada canal 12 min, porque la ruta no pide sesión) y el registro anota cómo ve Meta al número. Campos a suscribir: `messages`, `smb_message_echoes`, `smb_app_state_sync`, `history`, `account_update`.
**Pasar a una persona**: en modo automático, si el cliente lo pide la IA no contesta y ese chat queda en `suggest` (lo exigen las reglas de WhatsApp).
**Turnos**: si el cliente toca un botón o una fila cuyo id empieza con `turno:` (`media_meta.reply_id` en WhatsApp, `payload` en el botón de una plantilla, `quick_reply` en Instagram), lo atiende `fonos-agenda` y no corre nada más (ni automatizaciones ni IA). Un botón de plantilla sin datos devuelve su texto («Confirmo», «Cambiar horario»): se pasa como `turno:word:…` y vale para el próximo turno de ese chat. Con `settings.agenda.auto_offer`, si alguien pide un turno («¿tenés turno mañana?») le llega la lista de horarios libres y la IA no contesta ese mensaje.
**Listas reenviadas**: en el chat con `conversations.reads_lists` (gente del local que reenvía listas de varios proveedores) se deduce de quién es cada una (`_shared/list-owner.ts`). Si se reconoce, se carga y se avisa por ese chat; si no, queda en `fonos.loose_lists` y se pregunta: la respuesta con el nombre del proveedor la carga.

## Tarea programada

La del dólar ya está creada (migración `fonos_09_cron_dolar`): cada 15 minutos de 12 a 23 h UTC (de 9 a 20 h de Argentina), de lunes a sábado. La de los seguimientos se agenda igual, contra `/fonos-followup` y cada 10 minutos (`*/10 * * * *`): el horario de cada local lo respeta la función. La de los turnos (`fonos_22_agenda_cron`) llama a `/fonos-agenda` cada 10 minutos, todo el día, sólo cuando hay algo que hacer (un turno firme en las próximas 25 h al que le falta un recordatorio, o una reserva vencida); que no salga nada entre las 21 y las 9 lo decide la función.

```sql
select cron.schedule('fonos-tick', '*/15 12-23 * * 1-6', $$ select net.http_post(url := 'https://<proyecto>.supabase.co/functions/v1/fonos-tick',
  headers := '{"Content-Type": "application/json"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 20000); $$);
```

## Contratos

**fonos-tick** · `GET` o `POST {}` → `{ ok, scraped, inserted, skipped, message?, last: { kind, region, sell, quoted_at } | null, sheets }`.
`skipped: true` si pasaron menos de 4 min desde el último intento (`fonos.fx_sync.checked_at`). `POST { action: 'sheet', source_id }` con sesión de un miembro → `{ ok, items, unchanged?, message? }`.

**fonos-send** · `POST { conversation_id, body?, media?: { path, mime, filename?, size?, width?, height? }, reply_to_id?, client_id? }` →
`{ ok: true, row }` · `{ ok: true, simulated: true, row }` (sólo si el local todavía no configuró ese canal: ningún canal de esa plataforma con su `external_id`) · `{ ok: false, message, row }` (Meta lo rechazó, o el canal está configurado pero no se puede mandar: desconectado, sin token, contacto sin WhatsApp/Instagram; HTTP 200, fila `failed`).
`media.path`: un archivo ya subido a `fonos-media/<org_id>/…` (`body` es su epígrafe). Repetir el `client_id` reintenta ESA fila: se reenvía si falló (o quedó `pending` más de 2 min); si ya salió, no.

**fonos-ai** · `POST { action, org_id, … }`. Modelos: `settings.ai.model` y `settings.ai.model_parse` (de fábrica, `claude-opus-5-5` los dos).
`draft` `{ conversation_id, adjust?, previous? }` → `text/plain` en streaming (queda en `ai_drafts`; los errores previos al primer texto, en JSON) · `classify` `{ conversation_id }` → `{ intent, tags, summary }`, ya aplicado · `parse_list` `{ supplier_id?, text }` → `{ items }` (no guarda).
Interno: `reply` `{ conversation_id }` → `{ text, model, media?, quote_id? }`. Si el último mensaje pide precio de algo del catálogo (y `settings.quotes.auto_send` no es `false`), arma las opciones con `_shared/quote-auto.ts`, las dibuja en la plantilla del local con `_shared/quote-render.ts` (Skia, las mismas plantillas y fotos que la app: las baja del sitio —`FONOS_APP_URL`, opcional; si no, hightech-tan.vercel.app— o del repositorio, y lo que no consigue lo dibuja), guarda el presupuesto numerado y sube el PNG a `fonos-media/<org>/presupuestos/<id>.png`; `text` es su epígrafe. El webhook lo manda con `deliver` y ata el presupuesto al mensaje (si no sale, queda anulado). No repite si en esa conversación salió otro hace menos de 20 minutos. Los borradores también reciben los próximos horarios libres de la agenda (sólo si el local la configuró).

**fonos-ingest** · `Authorization: Bearer fonos_…` o `x-api-key: fonos_…`; cuerpo de hasta 200 KB. `POST /fonos-ingest/price-list` `{ supplier_id? | supplier_name?, text, received_at? }` → `{ ok, list_id, items, ignored, parser }` ·
`POST /fonos-ingest/message` `{ chat_id, chat_name?, from?, text, timestamp? }` → `{ ok, list_id, items, parser }` o `{ ok: true, ignored: true, reason }` (202 `chat_sin_proveedor`: falta una fuente con ese `external_ref`; si trae una lista clara queda esperando en `loose_lists` y suma `held: true`, y de cualquier otro texto no se guarda nada).

**fonos-followup** · `GET` o `POST {}` → `{ ok, orgs, sent, closed, skipped, throttled? }`: como mucho una vuelta por minuto, y sólo mira las organizaciones con `settings.followups.enabled`.
Cierra los seguimientos que ya no van (`done` o `stopped`, con el motivo) y, en modo `auto`, manda el toque que toca: lo escribe la IA si el local la tiene (si no, o si falla, frases por reglas);
pasadas las 24 h sale la plantilla del paso, o queda para mandar a mano (`skipped`). Topes: 20 por organización y 60 por vuelta. Las reglas son las de `_shared/followups.ts`, las mismas de la app.
`POST { action: 'draft', id, previous? }` → `{ ok, send, text, origin: 'ia' | 'reglas', reason? }` (no manda) · `POST { action: 'send', id, step, text }` → como `fonos-send`. Los dos, con sesión de un miembro.

**fonos-agenda** · Los textos, los horarios libres y cuándo toca cada recordatorio salen de `_shared/agenda.ts` (el mismo código de la app).
`GET /fonos-agenda/ics/<token>` → el calendario (`text/calendar`): los turnos del local de 60 días para atrás y 180 para adelante, sin los cancelados (los «a confirmar», como tentativos). El token (`cal_…`) lo crea `fonos.create_calendar_feed` y en la base sólo queda su sha256; anulado, de alguien que ya no es miembro o inexistente → 404.
`POST {}` (pg_cron) → `{ ok, released, reminded, noted, throttled? }`: como mucho una vuelta por minuto. Suelta los horarios que un cliente eligió y no confirmó en 15 minutos (`cancelled`, «No confirmó a tiempo») y manda los recordatorios que tocan, cada uno reservado antes con `claim_appointment_reminder`. Dentro de las 24 h salen con botones («Confirmo» / «Cambiar horario»); pasadas, la plantilla de `settings.agenda.reminders.template` (se lee de Meta cómo es, para mandar sus variables y los datos de sus botones; si no se puede leer, sin datos en los botones). Si no sale, queda `reminder_note` («El recordatorio del día anterior no salió solo: …») y no se reintenta.
`POST { action: 'notify', appointment_id, kind }` (sesión de un miembro; `kind`: `booked`, `moved`, `remind` con botones; `confirmed`; `cancelled` con «Elegir otro horario») → `{ ok, sent, text, manual?, message? }`. `manual: true`: no salió solo (sin chat, pasaron 24 h sin plantilla, Meta lo rechazó) y `text` es para mandarlo a mano.
`POST { action: 'offer', conversation_id, service? }` (sesión de un miembro) → igual, más `slots`: la lista de hasta 10 horarios libres (`turno:pick:<ms>:<servicio>`).
`POST /fonos-agenda/internal` (firma interna): `{ action: 'reply', org_id, conversation_id, message_id, reply }` → `{ ok, handled }` · `{ action: 'offer', org_id, conversation_id }` → `{ ok, sent }` (no ofrece si ya tiene un turno en pie o si ya se le ofreció en las últimas 6 h).
Lo que toca el cliente: elegir un horario lo guarda 15 minutos como `pending` (`source: customer`) y le pregunta «¿Lo confirmamos?»; «Confirmar» lo deja `confirmed` (o, con `customer_booking: approve`, esperando que el local lo apruebe); «Cambiar horario» le manda la lista y el horario que elija mueve ESE turno; «Elegir otro horario» después de cancelar ofrece de nuevo. Lo que manda fonos-agenda queda en el chat como `interactive`, con los botones en `media_meta.interactive` (como los dibuja la app).

