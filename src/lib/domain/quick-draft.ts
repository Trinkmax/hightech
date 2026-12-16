// =============================================================================
// El borrador rápido: una respuesta sugerida SIN inteligencia artificial.
//
// Sale de reglas simples sobre lo último que escribió el cliente y el catálogo
// del día (precios, cuotas, datos del local). Se usa cuando la
// organización todavía no cargó su clave de IA y en el modo demo: la tarjeta
// de «Por responder» nunca queda vacía. Con la clave cargada, el borrador lo
// escribe Claude (Edge Function fonos-ai) con mucho más contexto.
// =============================================================================

import { findInCatalog, type CatalogEntry } from './catalog'
import { installmentQuote, usdToArs, type PaymentPlan } from './pricing'

export interface DraftContext {
  /** Nombre de pila del cliente, si se sabe. */
  firstName: string | null
  /** Lo que escribió el cliente y espera respuesta, del más viejo al más nuevo. */
  waiting: string[]
  /** ¿Ya hablamos antes en esta charla? (para no saludar dos veces) */
  alreadyTalking: boolean
  catalog: CatalogEntry[]
  fxRate: number
  plans: PaymentPlan[]
  business: { address?: string; hours?: string; shipping?: string; warranty?: string; payment?: string }
  /** Promos activas, en una línea cada una. */
  promos: string[]
}

const miles = (n: number) => Math.round(n).toLocaleString('es-AR')
const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

function priceLine(e: CatalogEntry, fx: number): string {
  const ars = fx > 0 ? ` (o $ ${miles(usdToArs(e.priceUsd, fx))} al cambio de hoy)` : ''
  const cond = e.condition === 'used' ? ` usado${e.battery ? ` con ${e.battery}% de batería` : ''}` : ''
  return `El ${e.label}${cond} está USD ${miles(e.priceUsd)}${ars}`
}

/**
 * El paso que sigue, sin hablar de stock: los locales casi no tienen (los
 * proveedores lo tienen en el momento), así que no se dice si está o no: se
 * ofrece un turno. Los colores sí, que son del producto.
 */
function nextStep(e: CatalogEntry): string {
  const colors = [...new Set([...e.stockColors, ...e.offerColors].map((c) => c.toLowerCase()))].slice(0, 4)
  return `${colors.length ? `Viene en ${listar(colors)}. ` : ''}Si querés, coordinamos un turno para que lo pases a buscar.`
}

function listar(xs: string[]): string {
  const l = xs.map((x) => x.toLowerCase())
  if (l.length <= 1) return l.join('')
  return `${l.slice(0, -1).join(', ')} o ${l.at(-1)}`
}

function cuotas(e: CatalogEntry, fx: number, plans: PaymentPlan[]): string | null {
  const con = plans.filter((p) => p.installments > 1).slice(0, 2)
  if (con.length === 0 || fx <= 0) return null
  const partes = con.map((p) => {
    const q = installmentQuote(e.priceUsd, fx, p)
    return `${q.installments} cuotas de $ ${miles(q.perInstallmentArs)}`
  })
  return `Con tarjeta te queda en ${partes.join(' o ')}.`
}

/** Escribe una respuesta corta, lista para mandar (o para editar). */
export function suggestReply(ctx: DraftContext): string {
  const text = fold(ctx.waiting.join(' \n '))
  // Como se escribe en el chat: sólo los signos de cierre.
  const hola = ctx.alreadyTalking ? '' : ctx.firstName ? `Hola ${ctx.firstName}! ` : 'Hola! '
  const b = ctx.business

  // 1) Un problema con algo que compró: primero la persona.
  if (/\b(no (me )?(carga|anda|funciona|prende)|falla|roto|rota|problema|garantia|devol)/.test(text) && /\b(compre|compramos|me vendieron|que les compre|la semana pasada)\b/.test(text)) {
    return `${hola}Uh, qué mal. Traelo cuando puedas y lo revisamos en el momento${b.hours ? ` (${b.hours.toLowerCase()})` : ''}. Si es el cable o el cargador te lo cambiamos sin vueltas.`
  }

  const found = findInCatalog(ctx.catalog, ctx.waiting.join(' '))

  // 2) Plan canje.
  if (/\b(canje|parte de pago|toman mi|entrego mi|reciben mi|permuta)/.test(text)) {
    const quiere = found[0]
    const tieneDatos = /\b\d{2,3}\s*%/.test(text) && /\b(64|128|256|512)\b/.test(text)
    const pide = tieneDatos
      ? 'Tiene algún detalle estético o de pantalla? Con eso te paso cuánto te lo tomamos.'
      : 'Me pasás modelo, capacidad, porcentaje de batería y si tiene algún detalle? Con eso te paso cuánto te lo tomamos.'
    return `${hola}Sí, tomamos tu equipo en parte de pago. ${quiere ? `${priceLine(quiere, ctx.fxRate)}. ` : ''}${pide}`
  }

  // 3) Busca usados o tiene un presupuesto.
  const tope = Number(text.match(/hasta\s+(?:los\s+)?(?:u\$?s?d?\s*)?(\d{3,4})/)?.[1] ?? 0)
  if (found.length === 0 && (/\busad/.test(text) || tope > 0)) {
    const opciones = ctx.catalog
      .filter((e) => e.category === 'iphone' && (/\busad/.test(text) ? e.condition !== 'new' : true) && (tope ? e.priceUsd <= tope : true))
      .sort((a, b) => b.priceUsd - a.priceUsd)
      .slice(0, 3)
    if (opciones.length > 0) {
      const lista = opciones.map((e) => `${e.label}${e.battery ? ` (${e.battery}% de batería)` : ''} a USD ${miles(e.priceUsd)}`).join(', ')
      return `${hola}${tope ? `Hasta USD ${miles(tope)} te puedo ofrecer` : 'Te puedo ofrecer'} ${lista}. Querés que te pase más info de alguno?`
    }
  }

  // 4) Preguntó por un modelo: precio, el turno y, si pidió, cuotas.
  if (found.length > 0) {
    const e = found[0]
    const mismoModelo = found.filter((x) => x.model === e.model && x.condition === e.condition)
    const pideCuotas = /\b(cuota|cuotas|tarjeta|financ)/.test(text)
    const pideDescuento = /\b(descuento|efectivo|contado|rebaja|mejor precio)/.test(text)
    const partes: string[] = []
    const elegir = mismoModelo.length > 1 && !/\b(64|128|256|512|1\s*tb)\b/.test(text)
    if (elegir) {
      partes.push(`${hola}El ${e.model} está en ${mismoModelo.slice(0, 3).map((x) => `${x.storage} a USD ${miles(x.priceUsd)}`).join(' y ')}.`)
      partes.push('Cuál te sirve más?')
    } else {
      partes.push(`${hola}${priceLine(e, ctx.fxRate)}.`)
    }
    if (pideCuotas) {
      const c = cuotas(e, ctx.fxRate, ctx.plans)
      if (c) partes.push(c)
    }
    if (pideDescuento && ctx.promos[0]) partes.push(`${ctx.promos[0]}.`)
    // Lo último, el paso que sigue (si no le estamos preguntando cuál quiere).
    if (!elegir) partes.push(nextStep(e))
    return partes.join(' ')
  }

  // 5) Descuento o forma de pago, sin modelo.
  if (/\b(descuento|efectivo|contado)/.test(text) && ctx.promos[0]) {
    return `${hola}Sí: ${ctx.promos[0].charAt(0).toLowerCase()}${ctx.promos[0].slice(1)}. Querés que coordinemos un turno?`
  }
  if (/\b(cuota|cuotas|tarjeta|financ|forma de pago|formas de pago|como pago)/.test(text)) {
    const planes = ctx.plans.filter((p) => p.installments > 1).map((p) => `${p.installments}`).join(', ')
    return `${hola}${b.payment ?? 'Podés pagar en efectivo, transferencia o tarjeta.'}${planes ? ` Con tarjeta tenemos ${planes} cuotas.` : ''} Qué modelo estás mirando?`
  }

  // 6) Datos del local.
  if (/\b(ubicacion|direccion|donde (estan|queda|quedan)|local|como llego)/.test(text) && b.address) {
    return `${hola}Estamos en ${b.address}.${b.hours ? ` ${b.hours}.` : ''} 📍`
  }
  if (/\b(horario|abren|cierran|abierto|atienden)/.test(text) && b.hours) return `${hola}${b.hours}.`
  if (/\b(envio|envios|envian|mandan|correo|interior)/.test(text) && b.shipping) return `${hola}${b.shipping} A dónde sería?`
  if (/\bgarantia/.test(text) && b.warranty) return `${hola}${b.warranty}`

  // 7) Sin pista: que cuente qué busca.
  return `${hola}Gracias por escribirnos. Qué modelo estás buscando? Te paso el precio al toque.`
}

/** Las etiquetas (por slug) que le corresponden a una charla, por palabras clave. */
export function quickClassify(waiting: string[]): { intent: string; tags: string[] } {
  const text = fold(waiting.join(' '))
  const tags: string[] = []
  if (/\b(canje|parte de pago|toman mi|entrego mi|permuta)/.test(text)) tags.push('canje')
  if (/\b(cuota|cuotas|tarjeta|financ)/.test(text)) tags.push('cuotas')
  if (/\b(no (me )?(carga|anda|funciona|prende)|falla|roto|garantia|service|servicio tecnico)/.test(text)) tags.push('soporte')
  if (/\b(lo quiero|lo llevo|reserva|te transfiero|sena|seña|paso a buscar|me lo guardas)/.test(text)) tags.push('compra')
  if (/\b(precio|cuanto|sale|vale|esta|tienen|tenes|disponible|stock)\b/.test(text) && !tags.includes('soporte')) tags.push('consulta_precio')
  return { intent: tags[0] ?? 'otro', tags }
}
