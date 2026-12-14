import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// ── Plata ────────────────────────────────────────────────────────────────────
const ENTERO = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 })
const DOS = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** «1.195» · con centavos sólo si los tiene. */
export function num(n: number | null | undefined, decimals?: boolean): string {
  const v = Number(n ?? 0)
  if (!Number.isFinite(v)) return '0'
  const withDecimals = decimals ?? Math.abs(v % 1) > 0.004
  return withDecimals ? DOS.format(v) : ENTERO.format(v)
}

/** «USD 1.195» */
export function usd(n: number | null | undefined, decimals?: boolean): string {
  const v = Number(n ?? 0)
  return `${v < 0 ? '−' : ''}USD ${num(Math.abs(v), decimals)}`
}

/** «$ 1.697.000» */
export function ars(n: number | null | undefined, decimals = false): string {
  const v = Number(n ?? 0)
  return `${v < 0 ? '−' : ''}$ ${num(Math.abs(v), decimals)}`
}

export function money(n: number | null | undefined, currency: string): string {
  if (currency === 'ARS') return ars(n)
  if (currency === 'USDT') return `${num(n)} USDT`
  return usd(n)
}

/** «1,2 M» · «48,5 mil» · «9.850» */
export function compact(n: number | null | undefined): string {
  const v = Number(n ?? 0)
  const a = Math.abs(v)
  const one = (x: number) => x.toLocaleString('es-AR', { maximumFractionDigits: 1 })
  if (a >= 1_000_000) return `${one(v / 1_000_000)} M`
  if (a >= 100_000) return `${one(v / 1000)} mil`
  return ENTERO.format(v)
}

const PLAZAS: Record<string, string> = {
  nacional: 'Nacional', cordoba: 'Córdoba', 'buenos-aires': 'Buenos Aires', 'capital-federal': 'Capital Federal', 'santa-fe': 'Santa Fe',
  mendoza: 'Mendoza', tucuman: 'Tucumán', 'entre-rios': 'Entre Ríos', neuquen: 'Neuquén', 'rio-negro': 'Río Negro',
}
/** «cordoba» → «Córdoba» */
export function plaza(slug: string | null | undefined): string {
  if (!slug) return ''
  // «santiago-del-estero» → «Santiago del Estero»: los conectores van en minúscula.
  return PLAZAS[slug] ?? slug.replace(/-/g, ' ').replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase()).replace(/ (De|Del|La|Las|Los|Y) /g, (c) => c.toLowerCase())
}

export function pct(n: number, digits = 1): string {
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('es-AR', { maximumFractionDigits: digits })} %`
}

/** «1.250.000» → 1250000 · «1250,5» → 1250.5 (lo que tipea alguien de acá). */
export function parseMoney(text: string): number {
  const t = text.replace(/[^\d,.-]/g, '')
  if (!t) return 0
  const lastComma = t.lastIndexOf(',')
  const lastDot = t.lastIndexOf('.')
  let normalized: string
  if (lastComma > lastDot) {
    normalized = t.replace(/\./g, '').replace(',', '.')
  } else if (lastDot > -1 && t.length - lastDot - 1 === 3 && (t.match(/\./g) ?? []).length >= 1) {
    // «1.250» es mil doscientos cincuenta, no uno coma veinticinco.
    normalized = t.replace(/[.,]/g, '')
  } else {
    normalized = t.replace(/,/g, '')
  }
  const v = Number(normalized)
  return Number.isFinite(v) ? v : 0
}

// ── Fechas ───────────────────────────────────────────────────────────────────
const HORA = new Intl.DateTimeFormat('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })
const DIA_SEMANA = new Intl.DateTimeFormat('es-AR', { weekday: 'long' })
const FECHA_CORTA = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'numeric', year: '2-digit' })
const FECHA_LARGA = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'long' })
const FECHA_MEDIA = new Intl.DateTimeFormat('es-AR', { weekday: 'short', day: 'numeric', month: 'short' })

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}

export function daysAgo(iso: string | Date, now = new Date()): number {
  const d = typeof iso === 'string' ? new Date(iso) : iso
  return Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000)
}

export function hora(iso: string | Date | null | undefined): string {
  if (!iso) return ''
  const d = typeof iso === 'string' ? new Date(iso) : iso
  return Number.isNaN(d.getTime()) ? '' : HORA.format(d)
}

/** La hora de la lista de chats de WhatsApp: «12:38» · «Ayer» · «lunes» · «11/12/26». */
export function chatListTime(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const days = daysAgo(d, now)
  if (days <= 0) return HORA.format(d)
  if (days === 1) return 'Ayer'
  if (days < 7) return DIA_SEMANA.format(d)
  return FECHA_CORTA.format(d)
}

/** El separador de día dentro de un chat: «Hoy» · «Ayer» · «lunes» · «11 de diciembre». */
export function dayLabel(iso: string | Date, now = new Date()): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso
  const days = daysAgo(d, now)
  if (days <= 0) return 'Hoy'
  if (days === 1) return 'Ayer'
  if (days < 7) {
    const s = DIA_SEMANA.format(d)
    return s.charAt(0).toUpperCase() + s.slice(1)
  }
  return FECHA_LARGA.format(d)
}

export function dayKey(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

/** «vie 11 dic · 18:00» */
export function dateTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const days = daysAgo(d)
  const dia = days <= 0 ? 'Hoy' : days === 1 ? 'Ayer' : FECHA_MEDIA.format(d).replace(/\./g, '')
  return `${dia} · ${HORA.format(d)}`
}

/** «recién» · «hace 12 min» · «hace 3 h» · «ayer» · «hace 4 días» */
export function timeAgo(iso: string | null | undefined, now = Date.now()): string {
  const t = iso ? Date.parse(iso) : NaN
  if (!Number.isFinite(t)) return ''
  const ms = Math.max(0, now - t)
  if (ms < 60_000) return 'recién'
  if (ms < 3_600_000) return `hace ${Math.floor(ms / 60_000)} min`
  if (ms < 86_400_000) return `hace ${Math.floor(ms / 3_600_000)} h`
  const dias = Math.floor(ms / 86_400_000)
  return dias === 1 ? 'ayer' : `hace ${dias} días`
}

// ── Texto ────────────────────────────────────────────────────────────────────
export function initials(name: string | null | undefined): string {
  // Sólo letras y números: «Nacho (depósito)» es ND, no «N(».
  const parts = (name ?? '').split(/\s+/).map((p) => p.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
}

/** «benjamín DANIA» → «Benjamín». Null si no hay un nombre. */
export function firstName(name: string | null | undefined): string | null {
  const palabra = (name ?? '').trim().split(/\s+/).find((p) => /\p{L}/u.test(p))
  if (!palabra) return null
  const limpia = palabra.replace(/[^\p{L}'-]/gu, '')
  if (limpia.length < 2) return null
  return limpia.charAt(0).toLocaleUpperCase('es-AR') + limpia.slice(1).toLocaleLowerCase('es-AR')
}

export function fold(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

export function matches(haystack: string | null | undefined, needle: string): boolean {
  if (!needle.trim()) return true
  const h = fold(haystack ?? '')
  return fold(needle).split(/\s+/).filter(Boolean).every((w) => h.includes(w))
}

/** Un número estable a partir de un texto: para elegir el color de un avatar. */
export function hash(text: string): number {
  let h = 0
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0
  return Math.abs(h)
}

export function formatPhone(phone: string | null | undefined): string {
  const digits = (phone ?? '').replace(/\D/g, '')
  if (!digits) return ''
  // +54 9 351 555-1234
  const m = digits.match(/^54(9?)(\d{2,4})(\d{3})(\d{4})$/)
  if (m) return `+54 ${m[1] ? '9 ' : ''}${m[2]} ${m[3]}-${m[4]}`
  return `+${digits}`
}

export function waLink(phone: string | null | undefined, text?: string): string {
  const digits = (phone ?? '').replace(/\D/g, '')
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`
}

export function plural(n: number, uno: string, muchos: string): string {
  return `${num(n)} ${n === 1 ? uno : muchos}`
}

export function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms))
}
