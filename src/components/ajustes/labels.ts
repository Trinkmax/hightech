// Los nombres en castellano de lo que la base guarda en clave (roles, tipos de
// dólar, categorías, modelos…) y dos o tres formatos que comparten Ajustes y
// Más. Puro: sin React ni datos.

import type { Condition, Role, SysColor } from '@/lib/db/types'
import { daysAgo, plaza } from '@/lib/utils'

// ── Equipo ───────────────────────────────────────────────────────────────────
export const ROLE_LABEL: Record<Role, string> = { owner: 'Dueño', admin: 'Administrador', seller: 'Vendedor' }

// ── Tema ─────────────────────────────────────────────────────────────────────
export const THEME_OPTIONS = [
  { value: 'system', label: 'Automática' },
  { value: 'light', label: 'Clara' },
  { value: 'dark', label: 'Oscura' },
] as const

// ── Dólar ────────────────────────────────────────────────────────────────────
export type FxMode = 'max_dia' | 'ultimo' | 'manual'

export const FX_KINDS: { value: string; label: string }[] = [
  { value: 'blue', label: 'Blue' },
  { value: 'mep', label: 'MEP' },
  { value: 'ccl', label: 'CCL' },
  { value: 'promedio', label: 'Promedio' },
  { value: 'mayorista', label: 'Mayorista' },
  { value: 'tarjeta', label: 'Tarjeta' },
]

export function fxKindLabel(kind: string | null | undefined): string {
  const k = kind || 'blue'
  return FX_KINDS.find((x) => x.value === k)?.label ?? k.charAt(0).toUpperCase() + k.slice(1)
}

/** «Dólar blue» · «Dólar MEP»: como se dice en la calle (las siglas, en mayúscula). */
export function fxName(kind: string | null | undefined): string {
  const k = kind || 'blue'
  return `Dólar ${k === 'mep' || k === 'ccl' ? k.toUpperCase() : k}`
}

/** Las plazas que siempre se ofrecen para el blue; el resto sale de las cotizaciones que haya. */
export const FX_REGIONS = ['cordoba', 'nacional', 'buenos-aires', 'capital-federal', 'santa-fe', 'mendoza']

/**
 * El nombre de una plaza, con el mismo helper que usa el resto de la app. Acá
 * se listan todas las provincias, así que además se bajan los conectores:
 * «Santiago del Estero», no «Santiago Del Estero».
 */
export function regionLabel(slug: string): string {
  return plaza(slug).replace(/ (Del|De|La|Los|Las) (?=\S)/g, (m) => m.toLowerCase())
}

function parseDay(day: string): Date {
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, (m || 1) - 1, d || 1)
}

const DIA_CORTO = new Intl.DateTimeFormat('es-AR', { weekday: 'short', day: 'numeric', month: 'short' })
const DIA_MES = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'numeric' })

/** El día de una cotización («2026-12-11») visto desde `now` (useNow): «hoy» · «ayer» · «vie 11 dic». */
export function quoteDayLabel(day: string | null | undefined, now: number): string {
  if (!day) return ''
  const date = parseDay(day)
  if (Number.isNaN(date.getTime())) return ''
  const days = daysAgo(date, new Date(now))
  if (days <= 0) return 'hoy'
  if (days === 1) return 'ayer'
  return DIA_CORTO.format(date).replace(/[.,]/g, '')
}

/** «11/12» */
export function dayMonth(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? parseDay(iso) : new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : DIA_MES.format(date)
}

/** Cómo se elige el dólar, dicho corto: «el más alto de hoy» · «último valor» · «valor manual». */
export function fxModeLabel(mode: FxMode | null | undefined, quoteDay: string | null | undefined, now: number): string {
  if (mode === 'manual') return 'valor manual'
  if (mode === 'ultimo') return 'último valor'
  const when = quoteDayLabel(quoteDay, now)
  return when === 'hoy' || !when ? 'el más alto de hoy' : when === 'ayer' ? 'el más alto de ayer' : `el más alto del ${when}`
}

// ── Catálogo ─────────────────────────────────────────────────────────────────
export const CATEGORIES: { value: string; label: string }[] = [
  { value: 'iphone', label: 'iPhone' },
  { value: 'ipad', label: 'iPad' },
  { value: 'mac', label: 'Mac' },
  { value: 'watch', label: 'Apple Watch' },
  { value: 'airpods', label: 'AirPods' },
  { value: 'accessory', label: 'Accesorios' },
  { value: 'console', label: 'Consolas' },
  { value: 'other', label: 'Otros' },
]

export const CONDITIONS: { value: Condition; label: string }[] = [
  { value: 'new', label: 'Sellados' },
  { value: 'used', label: 'Usados' },
  { value: 'cpo', label: 'Reacondicionados' },
  { value: 'openbox', label: 'Caja abierta' },
]

export const PAY_METHODS: { value: string; label: string }[] = [
  { value: 'cash', label: 'Efectivo' },
  { value: 'transfer', label: 'Transferencia' },
  { value: 'card', label: 'Tarjeta' },
]

export const PAY_CURRENCIES: { value: string; label: string }[] = [
  { value: 'USD', label: 'Dólares' },
  { value: 'ARS', label: 'Pesos' },
  { value: 'USDT', label: 'USDT' },
]

export function labelOf(list: { value: string; label: string }[], value: string | null | undefined): string {
  return list.find((x) => x.value === value)?.label ?? value ?? ''
}

// ── Colores del sistema (para las etiquetas) ─────────────────────────────────
export const SYS_COLORS: { value: SysColor; label: string }[] = [
  { value: 'blue', label: 'Azul' },
  { value: 'cyan', label: 'Celeste' },
  { value: 'teal', label: 'Verde azulado' },
  { value: 'mint', label: 'Menta' },
  { value: 'green', label: 'Verde' },
  { value: 'yellow', label: 'Amarillo' },
  { value: 'orange', label: 'Naranja' },
  { value: 'red', label: 'Rojo' },
  { value: 'pink', label: 'Rosa' },
  { value: 'purple', label: 'Violeta' },
  { value: 'indigo', label: 'Índigo' },
  { value: 'brown', label: 'Marrón' },
  { value: 'gray', label: 'Gris' },
]

// ── Inteligencia artificial ──────────────────────────────────────────────────
// El tono viaja tal cual al prompt («Tono: cercano»): por eso son palabras.
export const AI_TONES: { value: string; label: string }[] = [
  { value: 'cercano', label: 'Cercano' },
  { value: 'formal', label: 'Formal' },
  { value: 'muy breve', label: 'Muy breve' },
]

// El modelo de fábrica, para responder y para leer listas, es el más capaz
// (igual que en las Edge Functions): si ai.model no está guardado, es éste.
export const AI_MODEL_CHAT = 'claude-opus-5-5'
export const AI_MODEL_PARSE = 'claude-opus-5-5'

export const AI_MODELS: { value: string; label: string }[] = [
  { value: 'claude-opus-5-5', label: 'El más capaz' },
  { value: 'claude-sonnet-5-5', label: 'Equilibrado' },
  { value: 'claude-haiku-5-5', label: 'Rápido y económico' },
]

/** Donde la organización crea su clave (la consola de Claude). */
export const ANTHROPIC_KEYS_URL = 'https://platform.claude.com/keys/api-keys'
