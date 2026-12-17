// =============================================================================
// Tasar un usado (plan canje): cuánto se le reconoce al cliente por su equipo.
//
// PURO. La cuenta es: un valor de base para el modelo y la capacidad en estado
// perfecto, menos un porcentaje por cada detalle (pantalla, batería, Face ID,
// piezas no originales…) y más un poco por lo que suma (caja, garantía).
// Hay cosas que no se pueden tomar: un equipo con iCloud activo, IMEI
// denunciado o gestionado por una empresa no se compra, valga lo que valga.
//
// El valor de base sale, en este orden:
//  1. la tabla del dueño (Ajustes → Tasación), si cargó ese modelo;
//  2. el usado más barato de ese modelo en las listas de los proveedores del día;
//  3. lo que costó un usado igual que hoy está en el stock;
//  4. el sellado más barato, depreciado por la antigüedad (estimado);
// en los tres últimos casos, menos el margen del local.
// Los criterios siguen lo que miran los programas de canje (Apple, Back Market,
// Swappa): no hay una escala oficial, así que cada local ajusta sus porcentajes.
// =============================================================================

import type { DeviceCategory } from './devices.ts'
import type { Part } from './device-art.ts'

export interface TradeAnswers {
  pantalla?: string
  tapa?: string
  marco?: string
  /** Porcentaje de «Condición de la batería». Null: no se sabe. */
  bateria?: number | null
  biometria?: string
  camaras?: string
  fallas?: string[]
  piezas?: string[]
  agua?: string
  red?: string
  bloqueos?: string[]
  extras?: string[]
}

export interface Choice {
  value: string
  label: string
  hint?: string
  /** Lo que descuenta, como fracción del valor de base (0,3 = 30 %). Negativo suma. */
  deduct: number
  /** Si se elige, el equipo no se puede tomar (y esto dice por qué). */
  block?: string
  /** Para el semáforo: qué tan grave es. */
  tone?: 'ok' | 'leve' | 'grave'
}

export interface Question {
  key: keyof TradeAnswers & string
  title: string
  /** La zona del dibujo que abre esta pregunta. */
  part?: Part
  kind: 'one' | 'many' | 'battery'
  choices: Choice[]
  categories: DeviceCategory[]
  /** Qué agrupa en la pantalla. */
  group: 'estado' | 'funciones' | 'seguridad' | 'extras'
  /** Si suma en vez de restar. */
  bonus?: boolean
}

const PHONES: DeviceCategory[] = ['iphone', 'android']
const SCREENS: DeviceCategory[] = ['iphone', 'ipad', 'mac', 'watch', 'android']
const ALL: DeviceCategory[] = ['iphone', 'ipad', 'mac', 'watch', 'airpods', 'console', 'android', 'other', 'accessory']

export const QUESTIONS: Question[] = [
  {
    key: 'pantalla', title: 'Pantalla', part: 'screen', kind: 'one', group: 'estado', categories: SCREENS,
    choices: [
      { value: 'impecable', label: 'Impecable', hint: 'Sin marcas', deduct: 0, tone: 'ok' },
      { value: 'detalles', label: 'Rayones leves', hint: 'Sólo se ven con luz', deduct: 0.04, tone: 'leve' },
      { value: 'marcada', label: 'Marcas notorias', hint: 'Se ven con la pantalla prendida', deduct: 0.1, tone: 'leve' },
      { value: 'manchas', label: 'Manchas o líneas', hint: 'Píxeles muertos, manchas, quemada', deduct: 0.28, tone: 'grave' },
      { value: 'rota', label: 'Rota', hint: 'Vidrio astillado o partido', deduct: 0.35, tone: 'grave' },
    ],
  },
  {
    key: 'tapa', title: 'Atrás', part: 'back', kind: 'one', group: 'estado', categories: ['iphone', 'ipad', 'mac', 'android', 'console', 'airpods'],
    choices: [
      { value: 'impecable', label: 'Impecable', deduct: 0, tone: 'ok' },
      { value: 'detalles', label: 'Marcas de uso', deduct: 0.03, tone: 'leve' },
      { value: 'rota', label: 'Vidrio roto', hint: 'Partido o con astillas', deduct: 0.15, tone: 'grave' },
    ],
  },
  {
    key: 'marco', title: 'Bordes', part: 'frame', kind: 'one', group: 'estado', categories: ['iphone', 'ipad', 'mac', 'watch', 'android'],
    choices: [
      { value: 'impecable', label: 'Impecables', deduct: 0, tone: 'ok' },
      { value: 'detalles', label: 'Marcas leves', deduct: 0.02, tone: 'leve' },
      { value: 'golpes', label: 'Golpes', hint: 'Abolladuras o esquinas marcadas', deduct: 0.07, tone: 'grave' },
    ],
  },
  { key: 'bateria', title: 'Batería', kind: 'battery', group: 'estado', categories: ['iphone', 'ipad', 'mac', 'watch', 'airpods', 'android'], choices: [] },
  {
    key: 'biometria', title: 'Face ID', kind: 'one', group: 'funciones', categories: ['iphone', 'ipad', 'android'],
    choices: [
      { value: 'anda', label: 'Anda', deduct: 0, tone: 'ok' },
      { value: 'falla', label: 'No anda', hint: 'No reconoce la cara o el dedo', deduct: 0.3, tone: 'grave' },
    ],
  },
  {
    key: 'camaras', title: 'Cámaras', part: 'camera', kind: 'one', group: 'funciones', categories: ['iphone', 'ipad', 'android'],
    choices: [
      { value: 'anda', label: 'Andan bien', deduct: 0, tone: 'ok' },
      { value: 'lente', label: 'Lente marcado', hint: 'Rayado o con una astilla', deduct: 0.06, tone: 'leve' },
      { value: 'falla', label: 'Fallan', hint: 'No enfocan, tiemblan o manchan', deduct: 0.18, tone: 'grave' },
    ],
  },
  {
    key: 'fallas', title: 'Algo más que no anda', part: 'buttons', kind: 'many', group: 'funciones', categories: ALL,
    choices: [
      { value: 'sonido', label: 'Parlante', deduct: 0.06, tone: 'grave' },
      { value: 'microfono', label: 'Micrófono', deduct: 0.06, tone: 'grave' },
      { value: 'carga', label: 'Carga', deduct: 0.08, tone: 'grave' },
      { value: 'botones', label: 'Botones', deduct: 0.05, tone: 'grave' },
      { value: 'senal', label: 'Señal o wifi', deduct: 0.1, tone: 'grave' },
      { value: 'teclado', label: 'Teclado o trackpad', deduct: 0.12, tone: 'grave' },
      { value: 'auricular', label: 'Un auricular', deduct: 0.35, tone: 'grave' },
      { value: 'lectora', label: 'Lectora o ventilador', deduct: 0.15, tone: 'grave' },
      { value: 'joystick', label: 'Joystick con drift', deduct: 0.06, tone: 'grave' },
    ],
  },
  {
    key: 'piezas', title: 'Piezas cambiadas', kind: 'many', group: 'funciones', categories: ['iphone', 'ipad'],
    choices: [
      { value: 'pantalla', label: 'Pantalla', hint: 'Dice «pieza desconocida»', deduct: 0.15, tone: 'grave' },
      { value: 'bateria', label: 'Batería', hint: 'No es original', deduct: 0.05, tone: 'leve' },
      { value: 'camara', label: 'Cámara', deduct: 0.08, tone: 'grave' },
    ],
  },
  {
    key: 'agua', title: 'Se mojó', kind: 'one', group: 'funciones', categories: ['iphone', 'ipad', 'mac', 'watch', 'android'],
    choices: [
      { value: 'no', label: 'No', deduct: 0, tone: 'ok' },
      { value: 'si', label: 'Sí', hint: 'Humedad o se cayó al agua', deduct: 0.25, tone: 'grave' },
    ],
  },
  {
    key: 'red', title: 'Compañía', kind: 'one', group: 'seguridad', categories: PHONES,
    choices: [
      { value: 'liberado', label: 'Liberado', deduct: 0, tone: 'ok' },
      { value: 'esim', label: 'Sólo eSIM', hint: 'De EE. UU., sin bandeja de chip', deduct: 0.05, tone: 'leve' },
      { value: 'bloqueado', label: 'Bloqueado', hint: 'Atado a una compañía', deduct: 0.15, tone: 'grave' },
    ],
  },
  {
    key: 'bloqueos', title: 'Bloqueos', kind: 'many', group: 'seguridad', categories: ['iphone', 'ipad', 'mac', 'watch', 'airpods', 'android', 'console'],
    choices: [
      { value: 'icloud', label: 'iCloud activo', hint: '«Buscar» prendido o cuenta de otro', deduct: 0, block: 'Tiene que cerrar la sesión de iCloud y apagar «Buscar» antes de entregarlo.', tone: 'grave' },
      { value: 'imei', label: 'IMEI denunciado', hint: 'Reportado por robo o extravío', deduct: 0, block: 'Con el IMEI denunciado no se puede tomar.', tone: 'grave' },
      { value: 'mdm', label: 'De una empresa', hint: 'Gestión remota (MDM)', deduct: 0, block: 'Un equipo administrado por una empresa no se puede tomar: la empresa tiene que liberarlo.', tone: 'grave' },
      { value: 'cuenta', label: 'Cuenta de Google', hint: 'Sigue vinculado (FRP)', deduct: 0, block: 'Tiene que quitar su cuenta de Google antes de entregarlo.', tone: 'grave' },
    ],
  },
  {
    key: 'extras', title: 'Viene con', kind: 'many', group: 'extras', bonus: true, categories: ALL,
    choices: [
      { value: 'caja', label: 'Caja', deduct: -0.02, tone: 'ok' },
      { value: 'cargador', label: 'Cargador', deduct: -0.02, tone: 'ok' },
      { value: 'garantia', label: 'Garantía Apple', hint: 'Todavía vigente', deduct: -0.04, tone: 'ok' },
      { value: 'factura', label: 'Factura', deduct: -0.01, tone: 'ok' },
    ],
  },
]

/** Las preguntas de una categoría, con sus opciones (algunas sólo aplican a ciertos equipos). */
export function questionsFor(category: DeviceCategory, opts: { biometric?: 'faceid' | 'touchid' | null } = {}): Question[] {
  const only: Record<string, DeviceCategory[]> = {
    teclado: ['mac'], auricular: ['airpods'], lectora: ['console'], joystick: ['console'], senal: ['iphone', 'ipad', 'android', 'watch'],
    microfono: ['iphone', 'ipad', 'mac', 'airpods', 'android', 'watch'], icloud: ['iphone', 'ipad', 'mac', 'watch', 'airpods'],
    imei: ['iphone', 'ipad', 'android'], mdm: ['iphone', 'ipad', 'mac'], cuenta: ['android'], garantia: ['iphone', 'ipad', 'mac', 'watch', 'airpods'],
    esim: ['iphone'],
  }
  return QUESTIONS.filter((q) => q.categories.includes(category)).map((q) => {
    const choices = q.choices.filter((c) => !only[c.value] || only[c.value].includes(category))
    let title = q.title
    if (q.key === 'biometria') title = opts.biometric === 'touchid' ? 'Touch ID' : category === 'android' ? 'Huella o cara' : 'Face ID'
    if (q.key === 'tapa') title = category === 'mac' || category === 'console' || category === 'airpods' ? 'Carcasa' : 'Atrás'
    if (q.key === 'marco' && category === 'watch') title = 'Caja'
    return { ...q, title, choices }
  })
}

// ── Ajustes del local ────────────────────────────────────────────────────────
export interface TradeInSettings {
  /** Lo que se le descuenta al valor de mercado para dejar margen (por defecto 15 %). */
  margin_pct?: number
  /** Redondea hacia abajo a múltiplos de esto (por defecto 5). */
  round_to?: number
  /** Lo que el dueño paga por cada modelo en estado perfecto: clave de variante → USD. */
  values?: Record<string, number>
  /** Porcentajes propios: «pantalla.rota» → 0,4. */
  deductions?: Record<string, number>
}

export interface TradeInConfig {
  margin: number
  roundTo: number
  values: Record<string, number>
  deductions: Record<string, number>
}

export function tradeInConfig(s: TradeInSettings | null | undefined): TradeInConfig {
  const margin = Number(s?.margin_pct)
  const round = Number(s?.round_to)
  const deductions: Record<string, number> = {}
  for (const [k, v] of Object.entries(s?.deductions ?? {})) {
    const x = Number(v)
    if (Number.isFinite(x) && x >= -0.5 && x <= 0.95) deductions[k] = x
  }
  const values: Record<string, number> = {}
  for (const [k, v] of Object.entries(s?.values ?? {})) {
    const x = Number(v)
    if (k && Number.isFinite(x) && x > 0) values[k] = x
  }
  return {
    margin: Number.isFinite(margin) ? Math.min(60, Math.max(0, margin)) / 100 : 0.15,
    roundTo: Number.isFinite(round) && round >= 1 ? Math.min(100, round) : 5,
    values,
    deductions,
  }
}

/** El porcentaje de una opción, con el ajuste del local si lo hay. */
export function deductionOf(q: Question, c: Choice, cfg: TradeInConfig): number {
  return cfg.deductions[`${q.key}.${c.value}`] ?? c.deduct
}

// ── Valor de base ────────────────────────────────────────────────────────────
export interface BaseInput {
  /** La clave de variante («iphone-13-128»): con ella se busca en la tabla del dueño. */
  variantKey: string | null
  /** El usado más barato de ese modelo en las listas de hoy (costo del proveedor). */
  usedCost?: number | null
  /** Lo que costó el usado más barato de ese modelo que hay en el stock. */
  stockUsedCost?: number | null
  /** El sellado más barato en las listas (costo). */
  newCost?: number | null
  year?: number | null
}

export interface BaseResult {
  usd: number
  source: 'tabla' | 'listas' | 'stock' | 'sellado' | null
  /** En una línea, para que el vendedor sepa de dónde salió. */
  detail: string
}

/** Cuánto pierde un equipo por año desde que salió (sobre el precio del sellado). */
const AGE_FACTOR = [0.78, 0.68, 0.58, 0.5, 0.43, 0.37, 0.32]

const money = (n: number) => Math.round(n).toLocaleString('es-AR')

export function floorTo(n: number, step: number): number {
  return step > 0 ? Math.floor(n / step + 1e-9) * step : Math.floor(n)
}

export function tradeInBase(input: BaseInput, cfg: TradeInConfig, now = new Date()): BaseResult {
  const pct = Math.round(cfg.margin * 100)
  const own = input.variantKey ? cfg.values[input.variantKey] : undefined
  if (own) return { usd: own, source: 'tabla', detail: 'Tu valor para este modelo' }
  const less = (n: number) => floorTo(n * (1 - cfg.margin), cfg.roundTo)
  if (input.usedCost && input.usedCost > 0) {
    return { usd: less(input.usedCost), source: 'listas', detail: `Usado más barato en tus listas: USD ${money(input.usedCost)}${pct ? ` − ${pct} %` : ''}` }
  }
  if (input.stockUsedCost && input.stockUsedCost > 0) {
    return { usd: less(input.stockUsedCost), source: 'stock', detail: `Lo que te costó uno igual: USD ${money(input.stockUsedCost)}${pct ? ` − ${pct} %` : ''}` }
  }
  if (input.newCost && input.newCost > 0) {
    const age = Math.max(0, now.getFullYear() - (input.year ?? now.getFullYear()))
    const f = AGE_FACTOR[Math.min(age, AGE_FACTOR.length - 1)]
    return { usd: less(input.newCost * f), source: 'sellado', detail: `Estimado: sellado USD ${money(input.newCost)}, con ${age === 0 ? 'menos de un año' : age === 1 ? '1 año' : `${age} años`} de uso` }
  }
  return { usd: 0, source: null, detail: 'No hay precios de este modelo en tus listas' }
}

// ── La cuenta ────────────────────────────────────────────────────────────────
export type Grade = 'A+' | 'A' | 'B' | 'C' | 'D'
export const GRADE_LABEL: Record<Grade, string> = { 'A+': 'Como nuevo', A: 'Muy bueno', B: 'Bueno', C: 'Con detalles', D: 'Para repuesto' }

export interface Step {
  key: string
  label: string
  /** Fracción del valor de base (negativa si resta). */
  pct: number
  usd: number
  tone: 'ok' | 'leve' | 'grave'
}

export interface Appraisal {
  /** Por qué no se puede tomar, si es el caso. */
  blocked: string | null
  base: number
  steps: Step[]
  /** Lo que se le reconoce al cliente. */
  offer: number
  /** El piso: lo que vale «para repuesto». */
  floor: number
  grade: Grade
  /** Qué tan completa está la revisión (0 a 1): sin batería ni pantalla, la cifra es orientativa. */
  confidence: number
}

/** La parte de la batería: hasta 85 % no descuenta casi nada; debajo de 80 hay que cambiarla. */
export function batteryDeduct(pct: number | null | undefined, category: DeviceCategory, cfg: TradeInConfig): { pct: number; label: string; tone: Step['tone'] } | null {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return null
  const p = Math.round(pct)
  const own = (k: string, d: number) => cfg.deductions[`bateria.${k}`] ?? d
  if (category === 'airpods') {
    if (p >= 80) return null
    return { pct: own('baja', 0.15), label: `Batería floja (${p} %)`, tone: 'grave' }
  }
  if (p >= 90) return null
  if (p >= 85) return { pct: own('85', 0.03), label: `Batería ${p} %`, tone: 'leve' }
  if (p >= 80) return { pct: own('80', 0.06), label: `Batería ${p} %`, tone: 'leve' }
  return { pct: own('servicio', 0.12), label: `Batería ${p} %: hay que cambiarla`, tone: 'grave' }
}

export function appraise(category: DeviceCategory, answers: TradeAnswers, base: number, cfg: TradeInConfig, opts: { biometric?: 'faceid' | 'touchid' | null } = {}): Appraisal {
  const qs = questionsFor(category, opts)
  const steps: Step[] = []
  let blocked: string | null = null
  let cosmetic = 0
  let functional = 0
  let answered = 0

  for (const q of qs) {
    if (q.kind === 'battery') {
      const b = batteryDeduct(answers.bateria, category, cfg)
      if (answers.bateria !== null && answers.bateria !== undefined) answered += 1
      if (b) {
        steps.push({ key: 'bateria', label: b.label, pct: -b.pct, usd: 0, tone: b.tone })
        functional += b.pct
      }
      continue
    }
    const raw = answers[q.key]
    const picked = q.kind === 'many' ? (Array.isArray(raw) ? raw : []) : typeof raw === 'string' ? [raw] : []
    if (q.kind === 'one' && picked.length && q.key !== 'agua' && q.key !== 'red') answered += 1
    for (const value of picked) {
      const c = q.choices.find((x) => x.value === value)
      if (!c) continue
      if (c.block) {
        blocked ??= c.block
        continue
      }
      const d = deductionOf(q, c, cfg)
      if (d === 0) continue
      const label = q.kind === 'many'
        ? q.bonus ? `Con ${c.label.toLowerCase()}` : q.key === 'piezas' ? `${c.label} no original` : `${c.label}: falla`
        : `${q.title}: ${c.label.toLowerCase()}`
      steps.push({ key: `${q.key}.${c.value}`, label, pct: -d, usd: 0, tone: d < 0 ? 'ok' : c.tone ?? 'leve' })
      if (d > 0) {
        if (q.group === 'estado') cosmetic += d
        else functional += d
      }
    }
  }

  const deducted = Math.min(0.85, steps.filter((s) => s.pct < 0).reduce((a, s) => a - s.pct, 0))
  const bonus = Math.min(0.06, steps.filter((s) => s.pct > 0).reduce((a, s) => a + s.pct, 0))
  for (const s of steps) s.usd = Math.round(base * s.pct)
  const floor = floorTo(base * 0.15, cfg.roundTo)
  const offer = blocked || base <= 0 ? 0 : Math.max(floor, floorTo(base * (1 - deducted + bonus), cfg.roundTo))

  const screenBad = answers.pantalla === 'rota' || answers.pantalla === 'manchas'
  const total = cosmetic + functional
  const grade: Grade =
    total === 0 ? 'A+'
      : total >= 0.45 || answers.agua === 'si' || (screenBad && functional > 0) ? 'D'
        : cosmetic <= 0.05 && functional <= 0.03 ? 'A'
          : cosmetic <= 0.12 && functional <= 0.1 ? 'B'
            : 'C'
  // Lo que más mueve el valor: sin esto la cifra es orientativa.
  const main = qs.filter((q) => ['pantalla', 'tapa', 'marco', 'bateria', 'biometria', 'camaras'].includes(q.key)).length
  return {
    blocked,
    base,
    steps: steps.sort((a, b) => a.pct - b.pct),
    offer,
    floor,
    grade,
    confidence: main ? Math.min(1, answered / main) : 1,
  }
}

// ── Lo que se le escribe al cliente ──────────────────────────────────────────
export interface TradeTextInput {
  device: string
  battery?: number | null
  offer: number
  /** Lo que quiere llevarse, con su precio. */
  wants?: { label: string; priceUsd: number } | null
  /** La diferencia en pesos, ya calculada al dólar del día. */
  differenceArs?: number | null
  firstName?: string | null
}

export function tradeInMessage(t: TradeTextInput): string {
  const hola = t.firstName ? `${t.firstName}, ` : ''
  const bat = t.battery ? ` con batería al ${t.battery} %` : ''
  const lines = [`${hola}tu ${t.device}${bat} lo tomamos en *USD ${money(t.offer)}* como parte de pago.`]
  if (t.wants && t.wants.priceUsd > 0) {
    const diff = Math.max(0, t.wants.priceUsd - t.offer)
    const ars = t.differenceArs ? ` ($ ${money(t.differenceArs)} al cambio de hoy)` : ''
    lines.push(`Para el ${t.wants.label} (USD ${money(t.wants.priceUsd)}) te queda una diferencia de *USD ${money(diff)}*${ars}.`)
  }
  lines.push('El valor final lo confirmamos cuando lo revisamos en el local.')
  return lines.join('\n')
}

// ── Lo que dice el chat ──────────────────────────────────────────────────────
export interface Detected {
  /** «iPhone 13 Pro» */
  model: string | null
  storage: string | null
  battery: number | null
  answers: TradeAnswers
  /** Lo que quiere llevarse («17 pro»), para buscarlo en el catálogo. */
  wants: string | null
}

const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

function iphoneIn(text: string): { model: string; index: number } | null {
  const m = /\b(?:iphone|ip|i)?\s*(1[1-9]|xr|xs|se)\s*(pro\s*max|promax|pm|pro|plus|mini|e\b|air)?/.exec(text)
  if (!m) return null
  const gen = m[1].toUpperCase() === 'SE' ? 'SE' : /^\d/.test(m[1]) ? m[1] : m[1].toUpperCase()
  const v = (m[2] ?? '').replace(/\s+/g, '')
  const variant = v === 'promax' || v === 'pm' ? ' Pro Max' : v === 'pro' ? ' Pro' : v === 'plus' ? ' Plus' : v === 'mini' ? ' mini' : v === 'e' ? 'e' : ''
  if (v === 'air') return { model: 'iPhone Air', index: m.index }
  return { model: `iPhone ${gen}${variant}`, index: m.index }
}

/**
 * Lo que el cliente dijo de su equipo: «Toman mi 13 en parte de pago? Es de 128,
 * batería 87%». El modelo que viene después de «mi», «tengo» o «entrego» es el
 * suyo; el que viene después de «por el» o «quiero el», el que quiere llevarse.
 */
export function detectTradeIn(texts: string[]): Detected {
  const all = fold(texts.join(' \n '))
  const out: Detected = { model: null, storage: null, battery: null, answers: {}, wants: null }

  const mine = /\b(?:mi|tengo (?:un|el)|entrego (?:mi|un|el)|entregar (?:mi|un)|toman (?:mi|un)|reciben (?:mi|un)|dejo (?:mi|un))\s+((?:iphone|ip)?\s*(?:1[1-9]|xr|xs|se)[^.,;\n]{0,24})/.exec(all)
  const found = mine ? iphoneIn(mine[1]) : null
  if (found) out.model = found.model
  const wants = /\b(?:por (?:el|un)|quiero (?:el|un)|para (?:el|un)|cambiarlo por (?:el|un)|pasarme al)\s+((?:iphone|ip)?\s*(?:1[1-9]|air|se)[^.,;?\n]{0,18})/.exec(all)
  if (wants) out.wants = wants[1].trim()

  // La capacidad se busca cerca de SU equipo: la del que quiere llevarse no es la del suyo.
  const from = mine?.index ?? 0
  const to = wants && wants.index > from ? wants.index : from + (mine ? 90 : all.length)
  const storage = /\b(64|128|256|512)\s*(?:gb|g|gigas?)?\b(?!\s*%)|\b1\s*tb\b/.exec(all.slice(from, to))
  if (storage) out.storage = storage[0].includes('tb') ? '1TB' : `${storage[1]}GB`

  const battery = /\b(?:bater[ií]a|bateria|bat)\D{0,12}?(\d{2,3})\s*%?|(\d{2,3})\s*%\s*(?:de\s*)?(?:bater[ií]a|bateria|bat)?/.exec(all)
  const pct = battery ? Number(battery[1] ?? battery[2]) : NaN
  if (Number.isFinite(pct) && pct >= 50 && pct <= 100) out.battery = pct

  const a: TradeAnswers = {}
  if (/pantalla (?:rota|partida|astillada|estallada)|vidrio (?:roto|partido)|se (?:me )?rompio la pantalla/.test(all)) a.pantalla = 'rota'
  else if (/manchas?|lineas? en la pantalla|pixel/.test(all)) a.pantalla = 'manchas'
  else if (/rayad[oa]|rayones|rayaditos?/.test(all)) a.pantalla = 'detalles'
  if (/(tapa|atras|vidrio de atras|trasera) (?:rota|partida|astillada)/.test(all)) a.tapa = 'rota'
  if (/face ?id (?:no|sin)|no (?:me )?(?:anda|funciona) el face ?id|sin face ?id/.test(all)) a.biometria = 'falla'
  if (/pieza desconocida|pantalla (?:no original|cambiada|generica)|le cambie la pantalla/.test(all)) a.piezas = ['pantalla']
  if (/mojad[oa]|se (?:me )?cayo al agua|humedad/.test(all)) a.agua = 'si'
  if (/con (?:la )?caja|tengo la caja/.test(all)) a.extras = ['caja']
  if (/esim|e-sim|sin chip|de (?:eeuu|usa|estados unidos)/.test(all)) a.red = 'esim'
  if (out.battery !== null) a.bateria = out.battery
  out.answers = a
  return out
}
