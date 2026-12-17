# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

El dueño y los vendedores de una casa de celulares en Argentina (hoy HighTech, en Córdoba). Lo usan tanto desde el celular como desde la compu del mostrador, en partes iguales: atienden WhatsApp e Instagram, cotizan, venden, toman equipos usados en parte de pago y coordinan cuándo pasa cada cliente por el local.

## Product Purpose

fonOS junta en un solo lugar lo que una casa de celulares hace todo el día: los chats de WhatsApp e Instagram con IA, el punto de venta, el stock con IMEI, los proveedores en consignación (listas de precios, pedidos, cuenta corriente) y las finanzas. Tiene éxito cuando nadie queda sin respuesta, cada consulta se convierte rápido en una cotización clara y el local vende más con menos trabajo manual.

## Positioning

Está hecho para el comercio argentino de productos Apple: el negocio está dolarizado (precios en dólares al dólar del día, pesos y cuotas calculados solos), las listas de los proveedores llegan por WhatsApp y se leen solas, y la bandeja «Por responder» deja contestar con una respuesta sugerida deslizando una tarjeta.

## Operating Context

- Lo que más se vende son productos Apple (iPhone ante todo; también Mac, iPad, Apple Watch, AirPods). Hay también otras marcas, consolas (PlayStation), monopatines y accesorios de todo tipo. El producto gira alrededor de Apple.
- Los clientes preguntan por chat; el vendedor pasa precios, arma presupuestos, ofrece cuotas y propone un turno para que el cliente pase por el local.
- El plan canje (el cliente entrega su equipo usado como parte de pago) es habitual: hay que tasar el usado rápido y bien.
- Los turnos los agenda sobre todo el vendedor desde el chat, pero el cliente también puede elegir y confirmar un horario desde WhatsApp. Los turnos tienen que poder verse en el calendario de Apple.
- Meta sólo deja escribir texto libre hasta 24 h después del último mensaje del cliente; pasado eso hace falta una plantilla aprobada.

## Capabilities and Constraints

- Next.js 16 como app de cliente sobre Supabase (esquema `fonos`, RLS por organización), Edge Functions para Meta, IA (Claude), dólar y tareas programadas. La base de Supabase es compartida con otros sistemas: sólo se toca el esquema `fonos`.
- Multi-organización: cada organización tiene su nombre, su logo y sus ajustes.
- Modo demo (`/demo`) con datos de ejemplo en memoria: todo lo nuevo tiene que andar ahí también.
- Texto de la interfaz en castellano rioplatense, de «vos», frases cortas y sin jerga técnica.

## Brand Commitments

- fonOS se ve como una app nativa de iOS 26 (Liquid Glass): vidrio sólo en la capa de navegación, contenido en superficies sólidas, tokens del sistema de diseño en `src/app/globals.css` (ver AGENTS.md).
- Tex es el asistente de IA de studiOS (mascota pixel art: un globo de diálogo azul con gorra verde). En fonOS, la IA se presenta como Tex. Imágenes en `/Users/ignaciobaldovino/Proyectos/textOS/public/mascot`.
- Los presupuestos que salen hacia el cliente llevan la marca de la organización (su logo y su color), no la de fonOS.

## Evidence on Hand

- Datos de ejemplo del modo demo (`src/lib/demo/`): una casa de iPhone ficticia, no un cliente real.
- No hay testimonios, métricas de uso ni casos publicados: no inventarlos.

## Product Principles

- Lo más rápido posible desde donde ya está la persona: el chat es el centro, las herramientas se abren ahí mismo.
- Visual antes que textual: equipos, estados y horarios se entienden de un vistazo.
- Nunca se le escribe a un cliente algo que el local no confirmó: toda acción que sale hacia afuera o mueve un turno pide confirmación.
- Precios y valores reales del día (dólar, listas de proveedores), nunca inventados.
- Celular y compu son igual de importantes: cada pantalla se piensa para los dos.
