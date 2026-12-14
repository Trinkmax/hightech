<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# fonOS — convenciones del proyecto

Sistema para casas de iPhone (CRM de WhatsApp/Instagram + punto de venta + stock + proveedores en consignación + finanzas). Multi-organización. Todo el texto de la interfaz va en castellano rioplatense («vos», frases cortas, sin jerga técnica).

## Arquitectura
- **Next.js 16 (App Router) como app de cliente**: las pantallas son Client Components que leen/escriben Supabase desde el navegador con la clave publicable; RLS limita todo a la organización del usuario. No hay server actions ni service key en Next.
- **Supabase** (`xxpyblnhedtjtvbhljcy`, esquema `fonos`; `fonos_private` no está expuesto): tablas y RPC en `supabase/migrations/`, Edge Functions en `supabase/functions/` (Meta, IA, dólar, alta). El esquema `public` y los demás son de otros proyectos: no tocarlos.
- **Datos**: TanStack Query. Claves `['org', orgId, …]` en `src/lib/data/core.ts` (`qk`). Lecturas compartidas en `src/lib/data/core.ts` y `business.ts`; tipos de filas en `src/lib/db/types.ts`. Tras una escritura: `qc.invalidateQueries({ queryKey: qk.x(orgId) })`. Los `numeric` de Postgres se pasan a `Number` en el hook.
- **Operaciones atómicas** van por RPC (`create_sale`, `void_sale`, `settle_supplier`, `transfer_between_accounts`, `ingest_price_list`). No replicarlas con varios inserts.
- **Dominio puro** en `src/lib/domain/` (precios, catálogo, intérprete de listas, borrador rápido): sin imports de la app. `npm run sync:shared` copia `pricing.ts`, `price-list-parser.ts`, `list-owner.ts` y, de `src/lib/chats/`, `pending.ts` y `followups.ts` a `supabase/functions/_shared/` (por eso importan con extensión y no usan `@/`).
- **Cada ruta** de `src/app/(app)/` es un `page.tsx` de servidor mínimo (`export const instant = false` + `<Vista />`) y un `vista.tsx` con `'use client'`: Next 16.5 valida la navegación instantánea por página y una página cliente la rompe.
- **La hora dentro de un render** sale de `useNow()` (`src/lib/app/now.ts`), nunca de `Date.now()` directo (regla `react-hooks/purity`).
- **Adjuntos de los chats**: bucket privado `fonos-media`, ruta `<org_id>/…`; en `messages.media_url` va `fonos-media/<ruta>` y la app la cambia por un link firmado con `useMediaUrl` (`src/lib/data/media.ts`). Mostrar: `<Attachment>` (`src/components/chats/media.tsx`). Mandar: `send(conversationId, texto, 'user', media)`; reintentar: `resend(mensaje)` (mismo `client_id`, no duplica).
- **De quién es una lista**: `src/lib/domain/list-owner.ts` (puro, compartido con `fonos-ingest`) la reconoce por el nombre o por el formato de las anteriores; si no hay certeza devuelve null y se pregunta (`loose_lists`). Nunca atribuirla por descarte: precios del proveedor equivocado es peor que preguntar.
- **Quién espera respuesta** (`conversations.waiting_since`) lo mantiene la base: sólo lo apaga un mensaje de una persona o de la IA que haya salido; un aviso automático o un envío fallido, no. Un contacto de WhatsApp puede no tener número (`wa_user_id`): no asumir `phone`. Las fichas con `merged_into` no se muestran.
- **Seguimientos («toques»)**: la base abre, corre y corta la fila de `follow_ups` con disparadores (mensajes y ventas); *cuándo* toca cada uno, por dónde sale y qué dice lo decide `src/lib/chats/followups.ts`, el mismo código en la app (`src/lib/data/followups.ts`) y en la función `fonos-followup`. Si se cambia: `npm run sync:shared`, sus tests y volver a desplegar la función. Antes de mandar un toque se reserva con `claim_follow_up`: nunca se manda sin esa reserva.
- **Modo demo** (`/demo`): `src/lib/demo/fake-client.ts` imita supabase-js en memoria. Soporta `from().select().eq/neq/in/is/not/gt/gte/lt/lte/ilike().order().limit().single()/maybeSingle()`, `insert/update/delete/upsert`, `rpc()` (las de negocio) y canales. Relaciones embebidas sólo: `conversations → contact, tags`, `memberships → org`, `sales → items, payments`, `purchase_orders → items`. Cualquier consulta nueva tiene que funcionar ahí también (o sumar el caso en el fake).

## Diseño (iOS 26 / Liquid Glass)
- Tokens en `src/app/globals.css`. Usar SIEMPRE las utilidades semánticas: fondos `bg-canvas` (página) / `bg-surface` (tarjeta) / `bg-fill-3`, `bg-fill-4` (rellenos); texto `text-ink`, `text-ink-2` (secundario), `text-ink-3`; líneas `border-line`; acento `text-tint`/`bg-tint`; colores del sistema `text-sys-green|red|orange|yellow|blue|purple|…`. Nunca hex sueltos ni `dark:` (los tokens ya cambian con el tema) salvo casos puntuales.
- Tipografía: `t-large`, `t-title1..3`, `t-headline`, `t-body`, `t-callout`, `t-subhead`, `t-footnote`, `t-caption`; números con `nums` (tabulares) y los protagonistas con `font-rounded`. Plata con los helpers de `src/lib/utils.ts` (`usd`, `ars`, `num`, `money`, `pct`), fechas con `dateTime`, `timeAgo`, `chatListTime`.
- **El vidrio (`.glass`) es sólo para la capa de navegación** que flota sobre el contenido: barra inferior, barra lateral, botones redondos de arriba (`GlassButton`), hojas. El contenido va en superficies sólidas (`.card`, radio 22 px). Nada de vidrio dentro de listas que scrollean.
- Celular primero (se ve como una app nativa: barra inferior, títulos grandes, hojas desde abajo); `lg:` adapta a compu (barra lateral, tipografía 1–2 px más chica, tablas/columnas). Zona táctil mínima 44 px en celular.
- Cada pantalla usa `<Screen title … trailing toolbar>` (`src/components/shell/screen.tsx`). Formularios y detalles en `<Sheet>` (`src/components/ui/sheet.tsx`): hoja desde abajo en celular, diálogo centrado en compu. Confirmaciones destructivas con `<Confirm>`.
- Kit en `src/components/ui/`: `Button`/`GlassButton`/`IconButton`/`Spinner`, `Sheet`/`Confirm`/`useIsDesktop`, `Segmented`/`Chips`/`Switch`/`Stepper`/`Pill`, `Section`/`Row`/`IconTile`/`Stat`/`Empty`/`SkeletonRows`, `Field`/`Input`/`Textarea`/`Select`/`MoneyInput`/`SearchField`, `Avatar`/`AnimatedNumber`/`Menu`/`MenuItem`, la marca `Wordmark` (el logotipo, toma el color del texto) y `Logo` (sólo «OS», para cuadrados chicos), y los gráficos `Bars`/`Sparkline`/`SplitBar` (`charts.tsx`). Íconos: `@phosphor-icons/react` (regular; `weight="fill"` para estados activos; `bold` en íconos chicos).
- Movimiento: todo lo apretable lleva `pressable` (escala 0,97). Transiciones < 300 ms con `ease-[var(--ease-out)]`; resortes (motion) para gestos; nunca `transition-all`, nunca animar desde `scale(0)`; hover sólo con la variante `hoverable:`. Listas que entran: clase `stagger` en el contenedor. Avisos con `toast` de `sonner`; respuesta táctil con `haptic()` de `src/lib/haptics.ts` en acciones que importan.
- Estados: siempre esqueleto mientras carga (`SkeletonRows` / `.skeleton`), vacío con `Empty` (qué es + qué hacer), error legible con `errorMessage(err)` de `src/lib/supabase/client.ts`.
- Comentarios en castellano, cortos, explicando el porqué.

## Verificación
- `npx tsc --noEmit` tiene que pasar. No hay tests de UI; lo visual se revisa en `/demo`. Lo puro sí tiene: `price-list-parser.test.ts`, `list-owner.test.ts` y `followups.test.ts` (`node --experimental-strip-types <archivo>`).
