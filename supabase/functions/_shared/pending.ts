// ⚠️ COPIA GENERADA de src/lib/chats/pending.ts — no editar acá. Correr: npm run sync:shared
// =============================================================================
// «Por responder»: lo que espera a una persona en los chats.
//
// Módulo puro. La lista cruda sale de la RPC `pending_conversations` (una fila
// por conversación donde el cliente escribió lo último y nadie contestó) y acá
// se reparte en tres pilas, igual que en el CRM de la barbería:
//   - paraResponder: se puede contestar ya (ventana de 24 h de Meta abierta).
//   - cierres: lo que espera es un «gracias», «listo», «dale»: no hace falta
//     contestar. Van al final y sin borrador.
//   - vencidas: pasaron las 24 h (WhatsApp sólo deja mandar una plantilla;
//     Instagram ya no deja contestar por la API).
// Las postergadas («Después») no aparecen hasta que se cumple su hora.
// =============================================================================

export type PlataformaPendiente = 'whatsapp' | 'instagram'

export interface MensajeDelHilo {
  id: string
  direction: 'inbound' | 'outbound'
  type: string
  body: string | null
  media_url: string | null
  status: string | null
  sender: string | null
  created_at: string
}

export interface FilaPendiente {
  id: string
  platform: string
  waiting_since: string | null
  last_inbound_at: string | null
  snoozed_until: string | null
  intent: string | null
  summary: string | null
  unread_count: number
  contact: { id: string; name: string | null; phone: string | null; ig_username: string | null; avatar_url: string | null }
  tags: { id: string; name: string; color: string; slug: string | null }[]
  purchases: number
  spent_usd: number
  draft: string | null
  thread: MensajeDelHilo[]
}

export interface Pendiente {
  id: string
  plataforma: PlataformaPendiente
  contactId: string
  nombre: string
  nombrePila: string | null
  telefono: string | null
  usuarioIg: string | null
  avatarUrl: string | null
  esperandoDesde: string
  puedeResponderHasta: string | null
  intencion: string | null
  resumen: string | null
  etiquetas: FilaPendiente['tags']
  compras: number
  gastadoUsd: number
  borradorGuardado: string | null
  hilo: MensajeDelHilo[]
  /** Lo que escribió y espera respuesta, del más viejo al más nuevo. */
  loQueEspera: MensajeDelHilo[]
  esCierre: boolean
}

export interface Pilas {
  paraResponder: Pendiente[]
  cierres: Pendiente[]
  vencidas: Pendiente[]
}

const MINUTO = 60_000
const HORA = 60 * MINUTO

function pareceNombre(nombre: string | null | undefined): nombre is string {
  if (!nombre) return false
  const t = nombre.trim()
  if (!/\p{L}/u.test(t)) return false
  return !/^[\d\s+().-]+$/.test(t)
}

export function nombreDePila(nombre: string | null | undefined): string | null {
  if (!pareceNombre(nombre)) return null
  const palabra = nombre.trim().split(/\s+/).find((p) => /\p{L}/u.test(p))
  if (!palabra) return null
  const limpia = palabra.replace(/[^\p{L}'-]/gu, '')
  if (limpia.length < 2) return null
  return limpia.charAt(0).toLocaleUpperCase('es-AR') + limpia.slice(1).toLocaleLowerCase('es-AR')
}

export function normalizarPendiente(f: FilaPendiente): Pendiente {
  const hilo = [...(f.thread ?? [])].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
  const esperandoDesde = f.waiting_since ?? f.last_inbound_at ?? hilo.at(-1)?.created_at ?? new Date(0).toISOString()
  const desde = Date.parse(esperandoDesde)
  const loQueEspera = hilo.filter((m) => m.direction === 'inbound' && m.type !== 'system' && Date.parse(m.created_at) >= desde - 1000)
  const crudo = f.contact?.name?.trim() ?? ''
  const nombre = pareceNombre(crudo)
    ? crudo
    : f.contact?.ig_username
      ? `@${f.contact.ig_username.replace(/^@/, '')}`
      : f.contact?.phone ?? (crudo || 'Sin nombre')
  const ultimo = f.last_inbound_at ? Date.parse(f.last_inbound_at) : NaN
  return {
    id: f.id,
    plataforma: f.platform === 'instagram' ? 'instagram' : 'whatsapp',
    contactId: f.contact?.id,
    nombre,
    nombrePila: nombreDePila(crudo),
    telefono: f.contact?.phone ?? null,
    usuarioIg: f.contact?.ig_username ?? null,
    avatarUrl: f.contact?.avatar_url ?? null,
    esperandoDesde,
    puedeResponderHasta: Number.isFinite(ultimo) ? new Date(ultimo + 24 * HORA).toISOString() : null,
    intencion: f.intent,
    resumen: f.summary,
    etiquetas: f.tags ?? [],
    compras: Number(f.purchases ?? 0),
    gastadoUsd: Number(f.spent_usd ?? 0),
    borradorGuardado: f.draft ?? null,
    hilo,
    loQueEspera,
    esCierre: loQueEspera.length > 0 && loQueEspera.every((m) => esCierreDeCharla(m.body)),
  }
}

// ── Cierres de charla ────────────────────────────────────────────────────────
function plegar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es-AR')
    .replace(/(\p{L})\1{2,}/gu, '$1')
    .replace(/(\p{L})\1(?=\s|$)/gu, '$1')
}

const PALABRAS_DE_CIERRE = new Set([
  'gracias', 'graxias', 'grax', 'gracia', 'muchas', 'mil', 'genio', 'genios', 'ok', 'oka', 'okey', 'okay', 'oki',
  'dale', 'joya', 'listo', 'lista', 'perfecto', 'perfect', 'genial', 'buenisimo', 'buenisima', 'barbaro', 'excelente',
  'de', 'una', 'igualmente', 'saludos', 'chau', 'abrazo', 'abrazos', 'nos', 'vemos', 'todo', 'bien', 'muy', 'buena',
  'buen', 'atencion', 'x', 'por', 'la', 'el', 'info', 'data', 'informacion', 'crack', 'cracks', 'capo', 'capos',
  'idolo', 'idolos', 'hermano', 'amigo', 'bro', 'loco', 'fenomeno', 'jaja', 'jajaja', 'ja', 'si', 'obvio', 'claro',
  'tranqui', 'entendido', 'anotado', 'recibido', 'va', 'vamos', 'q', 'que', 'lo', 'thanks', 'te', 'les', 'agradezco',
  'un', 'y', 'ustedes', 'vos', 'a', 'tambien', 'ahi', 'voy', 'paso', 'manana', 'mañana', 'en', 'rato', 'luego',
])
const PALABRAS_DE_PREGUNTA =
  /\b(cuanto|cuando|donde|como|precio|precios|sale|salen|vale|tenes|tienen|hay|puedo|puede|podes|quiero|queria|necesito|consulta|reservar|cuotas|canje|envio|stock|disponible)\b/

/** «gracias», «Listoo», «dale joya», «👍»: no hace falta contestar. Una pregunta o un pedido, sí. */
export function esCierreDeCharla(texto: string | null | undefined): boolean {
  const crudo = (texto ?? '').trim()
  if (!crudo) return false
  if (crudo.includes('?') || crudo.includes('¿')) return false
  const plegado = plegar(crudo)
  if (!/[\p{L}\p{N}]/u.test(plegado)) return crudo.length <= 12
  if (PALABRAS_DE_PREGUNTA.test(plegado)) return false
  const palabras = plegado.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  if (palabras.length === 0 || palabras.length > 6) return false
  return palabras.every((p) => PALABRAS_DE_CIERRE.has(p))
}

// ── Ventana de 24 h y tiempos ────────────────────────────────────────────────
export type EstadoVentana = { tipo: 'abierta'; quedaMs: number; porCerrar: boolean } | { tipo: 'cerrada'; hace: number }

export function estadoVentana(p: Pick<Pendiente, 'puedeResponderHasta'>, ahora: number): EstadoVentana {
  const hasta = p.puedeResponderHasta ? Date.parse(p.puedeResponderHasta) : NaN
  if (!Number.isFinite(hasta) || hasta <= ahora) return { tipo: 'cerrada', hace: Number.isFinite(hasta) ? ahora - hasta : Infinity }
  const quedaMs = hasta - ahora
  return { tipo: 'abierta', quedaMs, porCerrar: quedaMs < 3 * HORA }
}

export function textoVentana(v: EstadoVentana): string {
  if (v.tipo === 'cerrada') {
    if (!Number.isFinite(v.hace)) return 'Sin ventana para responder'
    if (v.hace < HORA) return `Se cerró hace ${Math.max(1, Math.floor(v.hace / MINUTO))} min`
    if (v.hace < 24 * HORA) return `Se cerró hace ${Math.floor(v.hace / HORA)} h`
    const dias = Math.floor(v.hace / (24 * HORA))
    return `Se cerró hace ${dias} ${dias === 1 ? 'día' : 'días'}`
  }
  if (v.quedaMs < HORA) return `Quedan ${Math.max(1, Math.floor(v.quedaMs / MINUTO))} min`
  return `Quedan ${Math.floor(v.quedaMs / HORA)} h`
}

export function minutosEsperando(p: Pick<Pendiente, 'esperandoDesde'>, ahora: number): number {
  const t = Date.parse(p.esperandoDesde)
  return Number.isFinite(t) ? Math.max(0, Math.floor((ahora - t) / MINUTO)) : 0
}

/** Verde hasta 15 min, ámbar hasta 1 h, rojo después. */
export function tonoDeEspera(minutos: number): 'green' | 'orange' | 'red' {
  return minutos < 15 ? 'green' : minutos < 60 ? 'orange' : 'red'
}

// ── Orden y pilas ────────────────────────────────────────────────────────────
/** Las consultas por la ventana que se cierra antes (lo que más espera, adelante); los cierres al final. */
export function armarPilas(lista: Pendiente[], ahora: number): Pilas {
  const paraResponder: Pendiente[] = []
  const cierres: Pendiente[] = []
  const vencidas: Pendiente[] = []
  for (const p of lista) {
    const v = estadoVentana(p, ahora)
    if (v.tipo === 'cerrada') vencidas.push(p)
    else if (p.esCierre) cierres.push(p)
    else paraResponder.push(p)
  }
  const espera = (p: Pendiente) => Date.parse(p.esperandoDesde)
  paraResponder.sort((a, b) => espera(a) - espera(b))
  cierres.sort((a, b) => espera(a) - espera(b))
  vencidas.sort((a, b) => espera(b) - espera(a))
  return { paraResponder, cierres, vencidas }
}

/** «5 esperando · la más vieja hace 3 h» para la fila de la lista de chats. */
export function resumenDePilas(pilas: Pilas, ahora: number): string {
  const n = pilas.paraResponder.length
  if (n === 0) {
    const otras = pilas.cierres.length + pilas.vencidas.length
    return otras > 0 ? `Nada urgente · ${otras} para revisar` : 'Todo respondido'
  }
  const min = minutosEsperando(pilas.paraResponder[0], ahora)
  const hace = min < 1 ? 'recién' : min < 60 ? `hace ${min} min` : min < 1440 ? `hace ${Math.floor(min / 60)} h` : `hace ${Math.floor(min / 1440)} d`
  return `${n === 1 ? '1 persona espera' : `${n} personas esperan`} · la primera ${hace}`
}

export function ultimaFraseDelCliente(p: Pick<Pendiente, 'loQueEspera' | 'hilo'>): string | null {
  const conTexto = [...p.loQueEspera].reverse().find((m) => (m.body ?? '').trim())
  if (conTexto?.body) return conTexto.body.trim().replace(/\s+/g, ' ')
  const ultimo = p.loQueEspera.at(-1)
  if (ultimo?.type === 'image') return 'Mandó una foto'
  if (ultimo?.type === 'video') return 'Mandó un video'
  if (ultimo?.type === 'audio') return 'Mandó un audio'
  if (ultimo?.type === 'document') return 'Mandó un archivo'
  return null
}

export const MAX_CARACTERES_RESPUESTA = 4096
