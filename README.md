# fonOS

El sistema para casas de iPhone: **chats de WhatsApp e Instagram con IA**, **punto de venta**, **stock con IMEI**, **proveedores en consignación** (listas de precios, pedidos y cuenta corriente) y **finanzas** con trazabilidad por cuenta. Multi-organización. Se ve como una app nativa en el celular (barra inferior Liquid Glass) y como una app de escritorio en la compu.

## Probarlo ya

```bash
npm install
npm run dev
```

- **Sin cuenta:** abrí `http://localhost:3000/demo` — carga una casa de iPhone de ejemplo **en memoria** (no toca la base). Sirve para recorrer todo y para mostrárselo a alguien.
- **Vista de teléfono en la compu:** `http://localhost:3000/telefono.html?ir=/demo`.
- **Con cuenta real:** `http://localhost:3000/login` → «Crear cuenta» → elegí el nombre del local y, si querés, «Empezar con datos de ejemplo» (se guardan en tu organización y se borran desde Ajustes → Datos).
- **En el iPhone:** con la Mac y el teléfono en la misma red, abrí `http://<IP-de-la-Mac>:3000` en Safari → Compartir → «Agregar a inicio». (La IP local está permitida en `next.config.ts` → `allowedDevOrigins`.)

## Cómo está armado

| Capa | Qué hace | Dónde |
| --- | --- | --- |
| App (Next.js 16, cliente) | Las pantallas leen y escriben Supabase desde el navegador con la clave publicable; RLS limita todo a la organización del usuario | `src/app`, `src/components` |
| Datos | TanStack Query con caché persistida (abre al instante) y tiempo real | `src/lib/data`, `src/lib/app/providers.tsx` |
| Dominio puro | Precios y cuotas, catálogo de venta, intérprete de listas, borrador rápido, reglas de los seguimientos, agenda, tasación, presupuestos (y sus plantillas), fotos y dibujos de los equipos | `src/lib/domain`, `src/lib/chats` |
| Base | Esquema `fonos` (32 tablas y 4 vistas), RLS por organización, RPC atómicas (venta, anulación, rendición, pases) | `supabase/migrations` |
| Edge Functions | Dólar de InfoDolar, webhook de Meta, envío de mensajes, IA (Claude: Tex), ingesta de listas, turnos y recordatorios | `supabase/functions` (ver su [README](supabase/functions/README.md)) |
| Modo demo | Un Supabase de mentira en memoria con los mismos datos de ejemplo | `src/lib/demo` |

Las convenciones de código y de diseño están en [`AGENTS.md`](AGENTS.md).

### Secciones

- **Inicio** — dólar del día (el más alto de InfoDolar), ventas, quién espera respuesta, stock, deuda con proveedores y caja.
- **Chats** — la bandeja de WhatsApp + Instagram, igual a WhatsApp: fotos con visor, notas de voz que se escuchan ahí mismo (con velocidad), videos, documentos y ubicaciones; se mandan adjuntos eligiéndolos, pegándolos o arrastrándolos. **Por responder**: cada conversación sin contestar es una tarjeta con una respuesta sugerida (precios y cuotas del día; no habla de stock y ofrece un turno); deslizás a la derecha y se envía, a la izquierda «Listo», abajo «Después». Etiquetas automáticas, respuestas rápidas (`/`), «pasar un precio» y ficha del cliente con sus compras.
- **Seguimientos** — si a alguien le contestaste y no escribió más, el bot le hace hasta 5 toques («¿pudiste ver lo que te pasé?», dudas, último toque o un texto tuyo), en el horario que elijas. Cada uno espera tu visto bueno en Por responder o sale solo, según prefieras. Se corta si la persona contesta o compra, y no le escribe a quien dijo que no ni por un reclamo. Se ve cuántos volvieron a escribir y cuántos compraron.
- **Agenda** — los turnos en un calendario de día, semana o lista; se mueven arrastrando (siempre con confirmación y aviso al cliente). Los agenda el vendedor o los elige el cliente desde WhatsApp con botones (lista de horarios libres, confirmar, cambiar, cancelar). Recordatorios automáticos el día anterior y unas horas antes, y suscripción al Calendario de Apple.
- **Tasación de usados** — desde el chat o desde Vender: las fotos del equipo, de atrás y de frente (se tocan las partes con detalles y el daño aparece encima), batería, Face ID, cámaras, piezas cambiadas, bloqueos; el precio sale de las listas de los proveedores menos tu margen, con lo que descuenta cada detalle.
- **Presupuestos en imagen** — cinco plantillas (Caja, Keynote, Vidriera, Ticket, Wallet) con la foto y el color de cada equipo (o el color del local) y el logo, en vertical, historia o cuadrado. De un equipo o con opciones para elegir (nuevo, usado, otra capacidad): desde un chat se arman solos con lo que pidió el cliente, y si Tex responde solo, los manda él.
- **Mostrar los colores** — a «¿en qué colores lo tenés?» se contesta con una imagen: los equipos que hay en el local y los que se pueden pedir hoy, con su nombre y desde qué precio. Sale a un toque desde el chat, o desde la vitrina para compartir.
- **Tex** — el asistente de IA de studiOS: sugiere o escribe las respuestas con tus precios del día, ordena los chats, propone horarios libres y arma presupuestos.
- **Vender** — lo que está en el local o «a pedido» de las listas de hoy, en lista o en vitrina; descuentos y promos; cobro repartido entre cuentas (dólares, pesos al cambio del día, transferencia con alias a un toque, tarjeta en cuotas con recargo, equipo en parte de pago); comprobante por WhatsApp.
- **Stock** — en vitrina (una tarjeta por modelo con sus colores en foto; adentro, lo que hay y lo que se puede pedir) o en lista. Equipos con IMEI, batería, dueño (consignación / propio / parte de pago) y accesorios por cantidad.
- **Proveedores** — «Precios de hoy» comparando a todos los proveedores variante por variante, carga de listas pegando el texto de WhatsApp o una planilla de Google, pedido por proveedor listo para mandar por WhatsApp, cuenta corriente y rendiciones. Las listas se reconocen solas (por el nombre o por el formato): se pueden reenviar todas desde un mismo celular.
- **Finanzas** — cuentas con saldo, movimientos (ventas, gastos, rendiciones, pases y cambio de moneda) e historial de ventas con anulación.
- **Ajustes** — dólar, márgenes, cuotas, promos, canales de Meta, Tex (IA), turnos y recordatorios, presupuestos (logo, plantilla, color), tasación (margen y descuentos), etiquetas, respuestas rápidas, seguimientos, automatizaciones y claves de API por organización.

## Conectar lo externo (por organización, desde Ajustes)

- **Dólar:** se actualiza solo. La tarea programada `fonos-tick` (pg_cron, cada 15 min de 9 a 21 h, lunes a sábado) lee InfoDolar y guarda cada lectura; la app usa el máximo del último día con cotización. Se puede elegir tipo, plaza, ajuste o cargarlo a mano.
- **WhatsApp e Instagram (Meta):** Ajustes → WhatsApp e Instagram. Se carga el identificador del número, el token y el *app secret*; la URL del webhook es `…/functions/v1/fonos-meta-webhook/<id-de-la-organización>`.
  - **El número puede seguir en el celular:** si está en WhatsApp Business, el alta de Meta deja conectarlo a la API sin borrarlo de la app (convivencia) y traer una vez los chats de seis meses. En ese celular se apagan las difusiones.
  - **Instagram:** por la página de Facebook vinculada a la cuenta. Se le asigna esa página al usuario del sistema (Mensajes y llamadas + Actividad de la comunidad) y se carga en el canal la clave del usuario del sistema con `instagram_basic`, `instagram_manage_messages`, `pages_show_list`, `pages_read_engagement`, `pages_manage_metadata` y `business_management`; `fonos-connect` encuentra la página y guarda la clave de la página. En la app de Instagram hay que prender «Permitir el acceso a los mensajes».
- **Inteligencia artificial:** Ajustes → Inteligencia artificial → clave de Anthropic de la organización. Sin clave, las sugerencias salen de un borrador por reglas (precios y cuotas reales, sin IA).
- **Seguimientos:** vienen apagados; se prenden en Ajustes → Seguimientos y cuentan desde los mensajes que se manden a partir de ahí. La tarea `fonos-seguimientos` (pg_cron, cada 10 min de 8 a 24 h) manda los que tocan.
- **Chats del celular:** si Meta rechaza el pedido de los chats de un número recién conectado, la tarea `fonos-historial` (pg_cron, cada 15 min) lo vuelve a pedir durante las 24 horas que da Meta. Si no hay ninguno pendiente, no llama a nadie.
  - Para que salgan solos hace falta tener conectado WhatsApp o Instagram. Sin canal, o pasadas 24 h del último mensaje del cliente (límite de Meta), el toque aparece en Por responder y se manda desde el teléfono con el texto ya escrito.
  - Pasadas las 24 h, por WhatsApp también puede salir solo con una *plantilla* aprobada por Meta: se carga su nombre y su texto en el toque. En Instagram no hay plantillas.
  - Con la clave de Anthropic cargada, cada toque se escribe mirando la charla (y si la persona dijo que no, recomienda no insistir). Sin clave, salen textos por reglas.
- **Listas de proveedores:** pegando el texto, con un link de Google Sheets (se sincroniza solo cada 30 min), marcando el chat del proveedor (sus mensajes se leen como listas) o por API (`fonos-ingest`, con una clave de API de la organización).
  - **Comunidades, grupos y difusiones: es el límite más importante.** Por la conexión oficial de Meta entra sólo lo que se le escribe *directo* al número del local.
    - **Lo recomendado: reenviarlas.** Quien está en la comunidad reenvía la lista al WhatsApp del local desde su celular. fonOS reconoce de qué proveedor es, la carga y contesta «✅ Tecno Import · 24 productos cargados»; si no la reconoce, pregunta y alcanza con responder el nombre (o elegirlo en Proveedores). Se activa en Proveedores → Cargar lista → «¿Te llegan por una comunidad o un grupo?», o en el menú del chat («Acá reenvío listas»).
    - *Comunidades:* no tienen API, y los chats de grupo [no se sincronizan](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users/) aunque el número se use a la vez en la app de WhatsApp Business.
    - *Difusiones:* WhatsApp sólo se las entrega a quien tiene agendado al que las manda ([ayuda de WhatsApp](https://faq.whatsapp.com/861663048350950/)). Un número conectado sólo por la API no tiene agenda: no hay que contar con que lleguen.
    - *Grupos:* la API de grupos de Meta es para cuentas oficiales y grupos de hasta 8 personas ([documentación](https://developers.facebook.com/documentation/business-messaging/whatsapp/groups/)); no contempla leer un grupo que ya existe.
    - *Puente (gateway):* programas como Evolution API o WAHA pueden leer comunidades, grupos y difusiones y reenviarlos a `fonos-ingest/message` con una clave de API. **No son oficiales y WhatsApp puede suspender el número que los usa:** usar una línea aparte, nunca la del local.
    - *Sin riesgo:* pegar la lista en «Cargar lista», conectar la planilla de Google, o pedirle al proveedor que la mande directo al número del local y marcar ese chat como suyo.
  - Si un proveedor manda dos listas el mismo día, la más nueva reemplaza a la anterior.

Los secretos (tokens, claves) se guardan cifrados en Supabase Vault y nunca vuelven al navegador.

## Comandos

| | |
| --- | --- |
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Compilación de producción |
| `npm run typecheck` | Tipos |
| `npm run sync:shared` | Copia el dominio puro a `supabase/functions/_shared` (antes de desplegar funciones) |
| `node --experimental-strip-types src/lib/domain/price-list-parser.test.ts` | Las 65 pruebas del intérprete de listas |
| `node --experimental-strip-types src/lib/domain/list-owner.test.ts` | Las 8 pruebas de reconocer de qué proveedor es una lista |
| `node --experimental-strip-types src/lib/chats/followups.test.ts` | Las 17 pruebas de los seguimientos (cuándo sale cada toque, a quién y qué dice) |
| `node --experimental-strip-types src/lib/domain/photos.test.ts` | Las 9 pruebas de qué foto le toca a cada modelo y color |
| `python3 scripts/fotos/procesar.py <carpeta>` | Recorta las fotos de los equipos y las deja en `public/equipos` (necesita Pillow, numpy, scipy y opencv-python) |

Variables (`.env.local`): `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. No hay claves secretas en la app.

## Qué está en producción

Nueve Edge Functions desplegadas en el proyecto de Supabase (todas con `verify_jwt: false`: validan la sesión, la firma de Meta o la clave de API en su propio código): `fonos-signup`, `fonos-send`, `fonos-tick`, `fonos-meta-webhook`, `fonos-ai`, `fonos-ingest`, `fonos-followup`, `fonos-connect` y `fonos-agenda`. Para volver a desplegar una: `npm run sync:shared` y `supabase functions deploy <nombre> --no-verify-jwt` (con la CLI de Supabase con sesión iniciada).

## Base de datos compartida

El proyecto de Supabase aloja otros esquemas de proyectos anteriores. Quedaron **ocultos y sin consumo** (API sin exponer, crons pausados, buckets privados); se restauran con `supabase/legacy/restore_legacy.sql`. El turnero del esquema `public` sigue activo porque está en uso.
