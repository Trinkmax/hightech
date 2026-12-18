'use client'

// Tasar un usado (plan canje), rápido y a la vista. Arriba, el equipo en sus
// fotos, de atrás y de frente: tocar la pantalla, la tapa, la cámara o los bordes
// lleva a esa pregunta, y lo que se marca se ve (se raja el vidrio, se golpea el
// marco). Lo que no tiene foto se dibuja. La
// cifra se arma en vivo con el porqué de cada descuento y, si el cliente dijo
// qué se quiere llevar, cuánto le queda por pagar. Lo que escribió en el chat
// («mi 13 de 128, batería 87 %») ya viene marcado.

import { useMemo, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { AnimatePresence, motion } from 'motion/react'
import {
  ArrowsClockwise, BatteryFull, CheckCircle, Copy, LockSimple, PaperPlaneRight, Prohibit, Receipt, ShoppingBag, Warning,
} from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useOrg } from '@/lib/app/providers'
import { openTool, type Tool } from '@/lib/app/tools'
import { useCatalog } from '@/lib/data/business'
import { useChatActions } from '@/lib/data/chats'
import { useFxRate, usePlans } from '@/lib/data/core'
import { useAppraisalActions, useTradeBase, useTradeInConfig } from '@/lib/data/tasacion'
import { findInCatalog, type CatalogEntry } from '@/lib/domain/catalog'
import type { Part } from '@/lib/domain/device-art'
import { CATEGORY_LABEL, DEVICES, findModel, TRADE_CATEGORIES, type DeviceCategory } from '@/lib/domain/devices'
import { installmentQuote, usdToArs } from '@/lib/domain/pricing'
import {
  appraise, GRADE_LABEL, questionsFor, tradeInMessage, type Choice, type Grade, type Question, type TradeAnswers,
} from '@/lib/domain/tasacion'
import { haptic } from '@/lib/haptics'
import { usePos } from '@/lib/pos/store'
import { errorMessage } from '@/lib/supabase/client'
import { cn, firstName, matches, num, usd } from '@/lib/utils'
import { AnimatedNumber } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Chips } from '@/components/ui/controls'
import { Input, MoneyInput, SearchField } from '@/components/ui/field'
import { Sheet, useIsDesktop } from '@/components/ui/sheet'
import { DeviceArt } from '@/components/equipos/device-art'
import { ColorPhones, DeviceThumb, DeviceTile, stageBackground, stageTone } from '@/components/equipos/device-photo'
import { hasInspector, Inspector } from '@/components/equipos/inspector'
import { TexFace } from '@/components/tex/tex'
import { copiar } from '@/components/proveedores/comun'

type TasarTool = Extract<Tool, { kind: 'tasar' }>

const GRADE_COLOR: Record<Grade, string> = { 'A+': 'green', A: 'mint', B: 'blue', C: 'orange', D: 'red' }
const TONE_COLOR = { ok: 'var(--green)', leve: 'var(--orange)', grave: 'var(--red)' } as const

/** Lo que se da por bueno hasta que se diga otra cosa: así se marca sólo lo que está mal. */
const OPTIMISTA: TradeAnswers = { pantalla: 'impecable', tapa: 'impecable', marco: 'impecable', biometria: 'anda', camaras: 'anda', agua: 'no', red: 'liberado' }

/** Qué pregunta abre cada zona del dibujo. */
const PART_QUESTION: Record<Part, keyof TradeAnswers> = { screen: 'pantalla', back: 'tapa', camera: 'camaras', frame: 'marco', buttons: 'fallas' }
const QUESTION_VIEW: Partial<Record<keyof TradeAnswers, 'front' | 'back'>> = { pantalla: 'front', biometria: 'front', tapa: 'back', camaras: 'back' }

function batteryColor(p: number | null | undefined): string {
  if (p === null || p === undefined) return 'var(--gray)'
  return p >= 85 ? 'var(--green)' : p >= 80 ? 'var(--yellow)' : 'var(--red)'
}

// ── La batería ───────────────────────────────────────────────────────────────
function BatteryMeter({ value, onChange }: { value: number | null | undefined; onChange: (v: number | null) => void }) {
  const known = value !== null && value !== undefined
  const v = known ? value : 90
  return (
    <div className="flex items-center gap-4">
      <div className="relative h-[46px] w-[92px] shrink-0" aria-hidden>
        <span className="absolute inset-y-0 left-0 right-[7px] rounded-[12px] border-[2.5px] border-ink-3 p-[3px]">
          <span
            className="block h-full rounded-[7px] transition-[width,background-color] duration-300 ease-[var(--ease-out)]"
            style={{ width: known ? `${Math.max(6, Math.min(100, ((v - 50) / 50) * 100))}%` : '0%', background: batteryColor(value) }}
          />
        </span>
        <span className="absolute top-1/2 right-0 h-[16px] w-[5px] -translate-y-1/2 rounded-r-[3px] bg-ink-3" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline gap-2">
          <span className="nums font-rounded text-[30px] leading-8 font-semibold tracking-[-0.02em]" style={{ color: known ? batteryColor(value) : undefined }}>
            {known ? `${v} %` : '—'}
          </span>
          <button type="button" onClick={() => { haptic('soft'); onChange(known ? null : 90) }} className="pressable text-[13px] font-medium text-tint lg:text-[12px]">
            {known ? 'No sé' : 'Cargar'}
          </button>
        </p>
        <input
          type="range"
          min={60}
          max={100}
          step={1}
          value={v}
          aria-label="Condición de la batería"
          onChange={(e) => onChange(Number(e.target.value))}
          className="battery-range mt-1 w-full"
          style={{ '--bat': batteryColor(known ? v : null), '--pct': `${((v - 60) / 40) * 100}%` } as React.CSSProperties}
        />
        <p className="text-[12px] leading-4 text-ink-2">Ajustes → Batería → Condición de la batería</p>
      </div>
    </div>
  )
}

// ── Una pregunta ─────────────────────────────────────────────────────────────
function ChoiceChip({ c, on, multi, onClick }: { c: Choice; on: boolean; multi: boolean; onClick: () => void }) {
  const tone = c.block ? 'var(--red)' : TONE_COLOR[c.tone ?? 'leve']
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      title={c.hint}
      className={cn(
        'pressable flex min-h-[38px] shrink-0 items-center gap-2 rounded-full px-3.5 text-left text-[14.5px] leading-[18px] font-medium transition-[background-color,box-shadow,color] duration-200 lg:min-h-8 lg:px-3 lg:text-[13px]',
        on ? 'bg-surface text-ink shadow-[0_0_0_1.5px_var(--chip-tone),0_4px_14px_-6px_var(--chip-tone)]' : 'bg-fill-3 text-ink-2 hoverable:hover:text-ink',
      )}
      style={{ '--chip-tone': tone } as React.CSSProperties}
    >
      <span
        aria-hidden
        className={cn('size-2 shrink-0 transition-transform duration-200', multi ? 'rounded-[2.5px]' : 'rounded-full', on ? 'scale-100' : 'scale-75 opacity-50')}
        style={{ background: on ? tone : 'var(--ink-3)' }}
      />
      <span>
        {c.label}
        {c.hint && on && <span className="block text-[11.5px] leading-[14px] font-normal text-ink-2">{c.hint}</span>}
      </span>
    </button>
  )
}

function QuestionRow({ q, answers, onAnswer, focused }: { q: Question; answers: TradeAnswers; onAnswer: (q: Question, value: string) => void; focused: boolean }) {
  const value = answers[q.key]
  return (
    <div data-q={q.key} className={cn('rounded-[18px] px-3 py-3 transition-[background-color,box-shadow] duration-300', focused && 'bg-[color-mix(in_srgb,var(--tint)_8%,transparent)] shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--tint)_40%,transparent)]')}>
      <p className="mb-2 px-0.5 text-[13px] leading-4 font-semibold text-ink-2 lg:text-[12px]">{q.title}</p>
      <div className="flex flex-wrap gap-1.5">
        {q.choices.map((c) => (
          <ChoiceChip
            key={c.value}
            c={c}
            multi={q.kind === 'many'}
            on={q.kind === 'many' ? Array.isArray(value) && value.includes(c.value) : value === c.value}
            onClick={() => onAnswer(q, c.value)}
          />
        ))}
      </div>
    </div>
  )
}

// ── Elegir el equipo ─────────────────────────────────────────────────────────
/** Lo que más se toma en parte de pago: ahí arranca la tira de modelos (no en el último que salió). */
const TYPICAL: Partial<Record<DeviceCategory, string>> = { iphone: 'iPhone 14 Pro' }

function ModelPicker({ category, model, onModel }: { category: DeviceCategory; model: string; onModel: (name: string) => void }) {
  const [q, setQ] = useState('')
  const start = findModel(model)?.name ?? TYPICAL[category]
  const list = DEVICES.filter((d) => d.category === category && (!q.trim() || matches(d.name, q)))
  if (category === 'android') {
    return <Input value={model} onChange={(e) => onModel(e.target.value)} placeholder="Marca y modelo: Samsung S24 Ultra, Moto G85…" autoComplete="off" />
  }
  return (
    <div>
      {list.length > 6 && <SearchField value={q} onChange={setQ} placeholder={`Buscar ${CATEGORY_LABEL[category]}`} className="mb-2" />}
      <div key={category} className="no-scrollbar relative -mx-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 py-1 [mask-image:linear-gradient(90deg,transparent,#000_14px,#000_calc(100%-14px),transparent)] lg:-mx-6 lg:px-6">
        {list.map((d) => {
          const on = d.name === model
          return (
            <button
              key={d.name}
              // Al abrir, el elegido (o el más común) ya queda a la vista.
              ref={d.name === start ? (el) => { const row = el?.parentElement; if (el && row && !row.dataset.listo) { row.dataset.listo = '1'; row.scrollLeft = el.offsetLeft - row.clientWidth / 2 + el.clientWidth / 2 } } : undefined}
              type="button"
              aria-pressed={on}
              onClick={() => { haptic('soft'); onModel(d.name) }}
              className={cn(
                'pressable flex w-[92px] shrink-0 snap-start flex-col items-center gap-1.5 rounded-[18px] px-2 pt-3 pb-2 text-center transition-[background-color,box-shadow] duration-200',
                on ? 'bg-surface shadow-[0_0_0_2px_var(--tint)]' : 'bg-fill-4 hoverable:hover:bg-fill-3',
              )}
            >
              <DeviceThumb model={d.name} category={d.category} cover className="h-[66px]" />
              <span className={cn('line-clamp-2 text-[12px] leading-[14px]', on ? 'font-semibold text-ink' : 'font-medium text-ink-2')}>{d.name.replace(/^(iPhone|Apple Watch|MacBook) /, '')}</span>
            </button>
          )
        })}
        {list.length === 0 && <p className="px-1 py-3 text-[14px] text-ink-2">No está en la lista: escribilo arriba tal cual.</p>}
      </div>
    </div>
  )
}

// ── La hoja ──────────────────────────────────────────────────────────────────
export function TasacionSheet({ tool, open, onOpenChange }: { tool: TasarTool; open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter()
  const desktop = useIsDesktop()
  const { org, isAdmin, updateSettings } = useOrg()
  const cfg = useTradeInConfig()
  const fx = useFxRate()
  const { data: plans = [] } = usePlans()
  const { catalog } = useCatalog()
  const { send } = useChatActions()
  const { save } = useAppraisalActions()
  const addTradeIn = usePos((s) => s.addTradeIn)

  const detected = tool.detected
  const firstModel = findModel(detected?.model)
  const [category, setCategory] = useState<DeviceCategory>(firstModel?.category ?? 'iphone')
  const [modelName, setModelName] = useState(firstModel?.name ?? detected?.model ?? '')
  const model = findModel(modelName)
  const [storage, setStorage] = useState<string | null>(detected?.storage ?? null)
  const [color, setColor] = useState<string | null>(null)
  const [answers, setAnswers] = useState<TradeAnswers>(() => ({ ...OPTIMISTA, bateria: detected?.battery ?? null, ...(detected?.answers ?? {}) }))
  const [view, setView] = useState<'back' | 'front'>('back')
  const [focus, setFocus] = useState<keyof TradeAnswers | null>(null)
  const [manualBase, setManualBase] = useState(0)
  const [keepBase, setKeepBase] = useState(true)
  const [wantsQuery, setWantsQuery] = useState(detected?.wants ?? '')
  const [wantsKey, setWantsKey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const list = useRef<HTMLDivElement>(null)

  const storages = model?.storages ?? []
  const effectiveStorage = storage && (storages.length === 0 || storages.includes(storage)) ? storage : storages.length === 1 ? storages[0] : storage
  const base = useTradeBase(category, modelName.trim(), effectiveStorage ?? null, model?.year ?? null)
  const baseUsd = base.usd > 0 ? base.usd : manualBase
  // Son cuentas chicas: el compilador de React ya las memoriza.
  const biometric = model?.biometric ?? null
  const result = appraise(category, answers, baseUsd, cfg, { biometric })
  const questions = questionsFor(category, { biometric })

  const wantsList = useMemo(() => (wantsQuery.trim() ? findInCatalog(catalog, wantsQuery).filter((e) => e.condition === 'new' || e.condition === 'cpo').slice(0, 6) : []), [catalog, wantsQuery])
  const wanted: CatalogEntry | null = catalog.find((e) => e.key === wantsKey) ?? (wantsKey === null ? wantsList[0] ?? null : null)
  const diff = wanted ? Math.max(0, wanted.priceUsd - result.offer) : 0
  const longest = plans.filter((p) => p.is_active && p.installments > 1).sort((a, b) => b.installments - a.installments)[0]

  const deviceLabel = [modelName.trim() || CATEGORY_LABEL[category], effectiveStorage?.replace('GB', ' GB')].filter(Boolean).join(' ')
  const ready = !!modelName.trim() && baseUsd > 0
  const damage = {
    screen: answers.pantalla && answers.pantalla !== 'impecable' ? (answers.pantalla as 'detalles') : null,
    back: answers.tapa === 'rota' ? ('rota' as const) : answers.tapa === 'detalles' ? ('detalles' as const) : null,
    frame: answers.marco && answers.marco !== 'impecable' ? (answers.marco as 'golpes') : null,
    lens: answers.camaras === 'lente',
  }
  const tintColor = stageTone(modelName || null, color)
  const photos = category === 'iphone' && hasInspector(modelName)
  const marked = focus ? (Object.entries(PART_QUESTION).find(([, k]) => k === focus)?.[0] as Part | undefined) ?? null : null

  const goTo = (key: keyof TradeAnswers) => {
    setFocus(key)
    const v = QUESTION_VIEW[key]
    if (v) setView(v)
    requestAnimationFrame(() => list.current?.querySelector(`[data-q="${key}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }))
  }

  const answer = (q: Question, value: string) => {
    haptic('tick')
    setFocus(q.key)
    const v = QUESTION_VIEW[q.key]
    if (v) setView(v)
    setAnswers((old) => {
      if (q.kind === 'many') {
        const cur = Array.isArray(old[q.key]) ? (old[q.key] as string[]) : []
        return { ...old, [q.key]: cur.includes(value) ? cur.filter((x) => x !== value) : [...cur, value] }
      }
      return { ...old, [q.key]: value }
    })
  }

  const pickCategory = (c: DeviceCategory) => {
    setCategory(c)
    const first = DEVICES.find((d) => d.category === c)
    setModelName(c === 'android' ? '' : TYPICAL[c] ?? first?.name ?? '')
    setStorage(null)
    setColor(null)
  }

  const message = () =>
    tradeInMessage({
      device: deviceLabel, battery: answers.bateria ?? null, offer: result.offer, firstName: firstName(tool.name),
      wants: wanted ? { label: wanted.label, priceUsd: wanted.priceUsd } : null,
      differenceArs: wanted && fx > 0 ? usdToArs(diff, fx) : null,
    })

  /** Guarda lo tasado (y el valor de base que cargó a mano, si lo pidió). */
  const persist = async (status: 'sent' | 'accepted' | 'draft') => {
    if (base.usd <= 0 && manualBase > 0 && keepBase && isAdmin && base.key) {
      void updateSettings({ tradein: { ...org.settings.tradein, values: { ...(org.settings.tradein?.values ?? {}), [base.key]: manualBase } } }).catch(() => {})
    }
    try {
      await save({
        contact_id: tool.contactId ?? null, conversation_id: tool.conversationId ?? null, category, model: modelName.trim(), storage: effectiveStorage ?? null,
        color, battery: answers.bateria ?? null,
        answers: { ...answers, grade: result.grade, steps: result.steps.map((s) => ({ label: s.label, usd: s.usd })) },
        base_usd: baseUsd, offer_usd: result.offer, grade: result.grade, status,
      })
    } catch (err) {
      // Que no se guarde el historial no frena lo que se está haciendo.
      console.warn('[tasación]', errorMessage(err))
    }
  }

  const sendToChat = async () => {
    if (!tool.conversationId || busy) return
    setBusy(true)
    haptic('success')
    const ok = await send(tool.conversationId, message())
    setBusy(false)
    if (ok) {
      void persist('sent')
      toast.success('Tasación enviada')
      onOpenChange(false)
    }
  }

  const useInSale = () => {
    haptic('success')
    addTradeIn({
      key: crypto.randomUUID(), title: deviceLabel, model: modelName.trim(), storage: effectiveStorage ?? '', color: color ?? '', battery: answers.bateria ?? null,
      imei: '', valueUsd: result.offer, resaleUsd: base.resaleUsd ?? result.offer,
    })
    void persist('accepted')
    onOpenChange(false)
    if (!tool.forSale) router.push(tool.contactId ? `/vender?cliente=${tool.contactId}${tool.conversationId ? `&chat=${tool.conversationId}` : ''}` : '/vender')
    toast.success(`${deviceLabel} en parte de pago: ${usd(result.offer)}`)
  }

  const toQuote = () => {
    void persist('draft')
    openTool({
      kind: 'presupuesto', conversationId: tool.conversationId, contactId: tool.contactId, name: tool.name,
      draft: {
        tradeIn: {
          title: deviceLabel, valueUsd: result.offer, model: modelName.trim(), category, color,
          detail: [answers.bateria ? `Batería ${answers.bateria} %` : null, GRADE_LABEL[result.grade]].filter(Boolean).join(' · '),
        },
        items: wanted ? [{ key: crypto.randomUUID(), title: wanted.label, category: wanted.category, model: wanted.model, color: wanted.stockColors[0] ?? wanted.offerColors[0] ?? null, condition: wanted.condition, qty: 1, unitUsd: wanted.priceUsd, variantKey: wanted.variant_key, detail: null }] : [],
      },
    })
  }

  const groups: [string, Question[]][] = [
    ['Cómo está', questions.filter((q) => q.group === 'estado' && q.kind !== 'battery')],
    ['Qué anda', questions.filter((q) => q.group === 'funciones')],
    ['Seguridad', questions.filter((q) => q.group === 'seguridad')],
    ['Viene con', questions.filter((q) => q.group === 'extras')],
  ]
  const hasBattery = questions.some((q) => q.kind === 'battery')
  const hasFront = ['iphone', 'ipad', 'android'].includes(category)

  // ── El escenario: el equipo en grande ──────────────────────────────────────
  const stage = (
    <div
      className="relative overflow-hidden rounded-[26px] bg-fill-4"
      style={{ background: stageBackground(tintColor) }}
    >
      {photos ? (
        <Inspector
          key={modelName}
          model={modelName}
          color={color}
          damage={damage}
          highlight={marked}
          onPart={(p) => goTo(PART_QUESTION[p])}
          battery={hasBattery ? answers.bateria : null}
          onBattery={() => goTo('bateria')}
          batteryColor={batteryColor(answers.bateria)}
          className="px-4 pt-14 pb-11"
        />
      ) : (
        <div className="flex h-[236px] items-center justify-center py-4 lg:h-[250px]" style={{ perspective: 900 }}>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={`${modelName}-${view}`}
              initial={{ rotateY: view === 'front' ? -90 : 90, opacity: 0 }}
              animate={{ rotateY: 0, opacity: 1 }}
              exit={{ rotateY: view === 'front' ? 90 : -90, opacity: 0 }}
              transition={{ type: 'spring', duration: 0.5, bounce: 0.18 }}
              className="h-full"
            >
              <DeviceArt
                spec={{ model: modelName || null, category, color: tintColor, view, damage }}
                className="h-full w-auto drop-shadow-[0_18px_30px_rgba(0,0,0,0.35)]"
                onPart={(p) => goTo(PART_QUESTION[p])}
                highlight={marked}
              />
            </motion.div>
          </AnimatePresence>
        </div>
      )}
      {!photos && hasBattery && answers.bateria !== null && answers.bateria !== undefined && (
        <button type="button" onClick={() => goTo('bateria')} className="glass glass-clear pressable absolute top-3 right-3 flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold">
          <BatteryFull size={18} weight="fill" style={{ color: batteryColor(answers.bateria) }} />
          <span className="nums">{answers.bateria} %</span>
        </button>
      )}
      <span className="absolute top-3 left-3 inline-flex h-8 items-center rounded-full px-3 text-[13px] font-semibold text-white" style={{ background: `var(--${GRADE_COLOR[result.grade]})` }}>
        {GRADE_LABEL[result.grade]}
      </span>
      {photos && color && <span className="absolute top-3 right-3 inline-flex h-8 max-w-[50%] items-center truncate rounded-full bg-fill-3 px-3 text-[13px] font-medium text-ink-2">{color}</span>}
      {!photos && hasFront && (
        <button type="button" onClick={() => { haptic('soft'); setView((v) => (v === 'back' ? 'front' : 'back')) }} className="glass glass-clear pressable absolute right-3 bottom-3 flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold">
          <ArrowsClockwise size={15} weight="bold" /> {view === 'back' ? 'Ver frente' : 'Ver atrás'}
        </button>
      )}
      <p className={cn('pointer-events-none absolute bottom-3 text-[12px] leading-4 text-ink-2', photos ? 'inset-x-0 text-center' : 'left-4')}>Tocá una parte para marcarla</p>
    </div>
  )

  // ── El resultado ───────────────────────────────────────────────────────────
  const span = Math.max(1, result.base - result.floor)
  const pos = Math.min(100, Math.max(0, ((result.offer - result.floor) / span) * 100))
  const resultCard = (
    <div className="space-y-3">
      <div className="card p-4">
        <div className="flex items-center gap-2 text-[13px] leading-4 font-semibold text-ink-2">
          <TexFace size={15} /> Tex tasó · {deviceLabel}
        </div>
        {result.blocked ? (
          <div className="mt-3 flex items-start gap-3 rounded-[16px] bg-[color-mix(in_srgb,var(--red)_12%,transparent)] p-3.5 text-sys-red">
            <Prohibit size={22} weight="bold" className="shrink-0" />
            <div>
              <p className="text-[16px] leading-5 font-semibold">No se puede tomar</p>
              <p className="mt-0.5 text-[14px] leading-[19px]">{result.blocked}</p>
            </div>
          </div>
        ) : (
          <>
            <p className="mt-2 font-rounded text-[44px] leading-[48px] font-semibold tracking-[-0.03em]">
              {baseUsd > 0 ? <AnimatedNumber value={result.offer} format={(n) => usd(Math.round(n))} /> : <span className="text-ink-3">USD —</span>}
            </p>
            {fx > 0 && result.offer > 0 && <p className="nums text-[13px] leading-[18px] text-ink-2">$ {num(usdToArs(result.offer, fx))} al dólar de hoy</p>}
            {baseUsd > 0 && (
              <div className="mt-4">
                <div className="relative h-2.5 rounded-full bg-[linear-gradient(90deg,var(--red),var(--orange)_35%,var(--yellow)_60%,var(--green))] opacity-90">
                  <motion.span
                    className="absolute top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-surface bg-ink shadow-[0_2px_8px_rgba(0,0,0,0.35)]"
                    animate={{ left: `${pos}%` }}
                    transition={{ type: 'spring', stiffness: 260, damping: 26 }}
                  />
                </div>
                <div className="nums mt-1.5 flex justify-between text-[11.5px] leading-4 text-ink-2">
                  <span>Para repuesto {usd(result.floor)}</span>
                  <span>Como nuevo {usd(result.base)}</span>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <div className="card overflow-hidden">
        {base.usd > 0 ? (
          <div className="px-4 py-3">
            <p className="flex items-baseline justify-between gap-3 text-[15px] leading-5 font-medium lg:text-[13.5px]">
              Base impecable <span className="nums font-semibold">{usd(base.usd)}</span>
            </p>
            <p className="mt-0.5 text-[12.5px] leading-4 text-ink-2">{base.detail}</p>
          </div>
        ) : (
          <div className="px-4 py-3">
            <p className="text-[15px] leading-5 font-medium lg:text-[13.5px]">¿Cuánto pagás por uno impecable?</p>
            <p className="mt-0.5 text-[12.5px] leading-4 text-ink-2">{modelName ? base.detail : 'Elegí el modelo y la capacidad.'}</p>
            <MoneyInput value={manualBase} onChange={setManualBase} className="mt-2.5" />
            {isAdmin && base.key && (
              <label className="mt-2 flex items-center gap-2 text-[13px] text-ink-2">
                <input type="checkbox" checked={keepBase} onChange={(e) => setKeepBase(e.target.checked)} className="size-4 accent-[var(--tint)]" />
                Recordarlo para este modelo
              </label>
            )}
          </div>
        )}
        {result.steps.length > 0 && (
          <ul className="border-t border-line">
            {result.steps.map((s) => (
              <li key={s.key} className="flex items-center gap-3 px-4 py-2 text-[14.5px] leading-[19px] lg:text-[13px]">
                <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: TONE_COLOR[s.tone] }} />
                <span className="min-w-0 flex-1 truncate">{s.label}</span>
                <span className={cn('nums shrink-0 font-semibold', s.usd > 0 ? 'text-sys-green' : 'text-ink')}>{s.usd > 0 ? '+' : '−'}{usd(Math.abs(s.usd))}</span>
              </li>
            ))}
          </ul>
        )}
        {base.resaleUsd && result.offer > 0 && !result.blocked && (
          <p className="flex items-center gap-2 border-t border-line px-4 py-2.5 text-[12.5px] leading-4 text-ink-2">
            <LockSimple size={13} weight="bold" className="shrink-0" />
            Sólo para vos: lo revendés a {usd(base.resaleUsd)} · margen {usd(base.resaleUsd - result.offer)}
          </p>
        )}
      </div>

      {!tool.forSale && !result.blocked && result.offer > 0 && (
        <div className="card p-4">
          <p className="text-[13px] leading-4 font-semibold text-ink-2">Qué se quiere llevar</p>
          <SearchField value={wantsQuery} onChange={(v) => { setWantsQuery(v); setWantsKey(null) }} placeholder="17 pro 256, airpods…" className="mt-2" />
          {wantsList.length > 0 && (
            <div className="no-scrollbar -mx-1 mt-2 flex gap-1.5 overflow-x-auto px-1">
              {wantsList.map((e) => (
                <button key={e.key} type="button" onClick={() => setWantsKey(e.key)} className={cn('pressable flex shrink-0 items-center gap-2 rounded-full py-1 pr-3 pl-1 text-[13px] font-medium', wanted?.key === e.key ? 'bg-ink text-canvas' : 'bg-fill-3 text-ink-2')}>
                  <DeviceTile model={e.model ?? e.label} color={e.stockColors[0] ?? e.offerColors[0]} category={e.category as DeviceCategory} cover size={28} className="!rounded-full" />
                  {e.label}
                </button>
              ))}
            </div>
          )}
          {wanted && (
            <div className="mt-3 rounded-[16px] bg-fill-4 p-3">
              <p className="flex items-baseline justify-between text-[14px] text-ink-2"><span className="truncate">{wanted.label}</span><span className="nums">{usd(wanted.priceUsd)}</span></p>
              <p className="flex items-baseline justify-between text-[14px] text-ink-2"><span>Su {modelName || 'equipo'}</span><span className="nums">− {usd(result.offer)}</span></p>
              <p className="mt-1 flex items-baseline justify-between border-t border-line pt-1.5 text-[16px] font-semibold"><span>Le queda</span><span className="nums font-rounded text-[20px]">{usd(diff)}</span></p>
              {fx > 0 && (
                <p className="nums mt-0.5 text-right text-[12.5px] text-ink-2">
                  $ {num(usdToArs(diff, fx))}{longest ? ` · ${longest.installments} cuotas de $ ${num(installmentQuote(diff, fx, longest).perInstallmentArs)}` : ''}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )

  const footer = (
    <div className="flex items-center gap-2">
      <div className="min-w-0 flex-1 lg:hidden">
        <p className="truncate text-[12px] leading-4 text-ink-2">{result.blocked ? 'No se puede tomar' : GRADE_LABEL[result.grade]}</p>
        <p className="nums font-rounded text-[22px] leading-7 font-semibold tracking-[-0.02em]">{result.blocked ? '—' : baseUsd > 0 ? usd(result.offer) : 'USD —'}</p>
      </div>
      <span className="hidden flex-1 lg:block" />
      <Button variant="gray" size="lg" aria-label="Copiar el texto" className="!px-4" disabled={!ready || !!result.blocked} onClick={() => void copiar(message()).then((ok) => ok && toast.success('Copiado'))}>
        <Copy size={19} weight="bold" />
      </Button>
      {!tool.forSale && (
        <Button variant="gray" size="lg" icon={<Receipt size={19} weight="bold" />} disabled={!ready || !!result.blocked} onClick={toQuote} className="hidden sm:inline-flex">
          Presupuesto
        </Button>
      )}
      {tool.conversationId && !tool.forSale ? (
        <Button variant="wa" size="lg" icon={<PaperPlaneRight size={19} weight="fill" />} loading={busy} disabled={!ready || !!result.blocked} onClick={() => void sendToChat()}>
          Mandar
        </Button>
      ) : (
        <Button size="lg" icon={<ShoppingBag size={19} weight="fill" />} disabled={!ready || !!result.blocked} onClick={useInSale}>
          {tool.forSale ? 'Sumar al ticket' : 'Usar en una venta'}
        </Button>
      )}
    </div>
  )

  const questionsBlock = (
    <div ref={list} className="space-y-5">
      <section>
        <Chips value={category} onChange={pickCategory} options={TRADE_CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABEL[c] }))} />
      </section>
      <section>
        <ModelPicker category={category} model={modelName} onModel={(name) => { setModelName(name); setStorage(null); setColor(null) }} />
        {(storages.length > 1 || (!model && category !== 'airpods')) && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {storages.length > 0 ? storages.map((s) => (
              <button key={s} type="button" aria-pressed={effectiveStorage === s} onClick={() => { haptic('soft'); setStorage(s) }} className={cn('pressable h-9 rounded-full px-3.5 text-[14px] font-semibold lg:h-8 lg:text-[13px]', effectiveStorage === s ? 'bg-ink text-canvas' : 'bg-fill-3 text-ink-2')}>
                {s.replace('GB', ' GB').replace('TB', ' TB')}
              </button>
            )) : (
              <Input value={storage ?? ''} onChange={(e) => setStorage(e.target.value || null)} placeholder="Capacidad (128GB, 256GB…)" className="max-w-[240px]" />
            )}
          </div>
        )}
        {model && model.colors.length > 0 && <ColorPhones model={model.name} category={category} value={color} onChange={setColor} className="mt-3" />}
      </section>

      {hasBattery && (
        <section data-q="bateria" className={cn('rounded-[18px] px-3 py-3 transition-[background-color,box-shadow] duration-300', focus === 'bateria' && 'bg-[color-mix(in_srgb,var(--tint)_8%,transparent)] shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--tint)_40%,transparent)]')}>
          <p className="mb-2 px-0.5 text-[13px] leading-4 font-semibold text-ink-2 lg:text-[12px]">Batería</p>
          <BatteryMeter value={answers.bateria} onChange={(v) => { setFocus('bateria'); setAnswers((a) => ({ ...a, bateria: v })) }} />
        </section>
      )}

      {groups.map(([title, qs]) => qs.length > 0 && (
        <section key={title}>
          <h3 className="mb-1 px-3 text-[15px] leading-5 font-semibold lg:text-[13.5px]">{title}</h3>
          <div className="-mx-0">
            {qs.map((q) => <QuestionRow key={q.key} q={q} answers={answers} onAnswer={answer} focused={focus === q.key} />)}
          </div>
        </section>
      ))}

      {result.confidence < 1 && !result.blocked && (
        <p className="flex items-center gap-2 px-3 text-[13px] leading-[18px] text-sys-orange">
          <Warning size={16} weight="fill" className="shrink-0" /> Faltan datos: la cifra es orientativa.
        </p>
      )}
      {!result.blocked && result.confidence === 1 && result.offer > 0 && (
        <p className="flex items-center gap-2 px-3 text-[13px] leading-[18px] text-ink-2">
          <CheckCircle size={16} weight="fill" className="shrink-0 text-sys-green" /> El valor final se confirma al revisarlo en el local.
        </p>
      )}
    </div>
  )

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Tasar un usado"
      description={tool.name ? `Plan canje · ${tool.name}` : 'Plan canje: cuánto le reconocés'}
      size="xl"
      tall
      footer={footer}
    >
      {desktop ? (
        // En la compu el equipo queda a la vista al lado de la cifra: lo que se marca se ve al instante.
        <div className="grid grid-cols-[minmax(0,1fr)_340px] gap-5 pb-2">
          <div className="min-w-0">{questionsBlock}</div>
          <div className="no-scrollbar sticky top-0 max-h-[calc(min(86dvh,860px)-190px)] space-y-3 self-start overflow-y-auto">
            {stage}
            {resultCard}
          </div>
        </div>
      ) : (
        <div className="space-y-4 pb-4">
          {stage}
          {questionsBlock}
          <div className="pt-2">{resultCard}</div>
          {!tool.forSale && (
            <Button variant="gray" block icon={<Receipt size={18} weight="bold" />} disabled={!ready || !!result.blocked} onClick={toQuote} className="sm:hidden">
              Armar un presupuesto con este canje
            </Button>
          )}
        </div>
      )}
      <span className="sr-only" aria-live="polite">{result.blocked ? 'No se puede tomar' : `Tasado en ${usd(result.offer)}`}</span>
    </Sheet>
  )
}

/** Lo que se ve de una tasación en el chat o en la ficha. */
export function TasacionResumen({ model, storage, color, offer, grade, children }: { model: string; storage?: string | null; color?: string | null; offer: number; grade?: string | null; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <DeviceTile model={model} color={color} size={42} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[14.5px] leading-[19px] font-medium lg:text-[13px]">{model}{storage ? ` ${storage.replace('GB', ' GB')}` : ''}</p>
        <p className="text-[12.5px] leading-4 text-ink-2">{grade && grade in GRADE_LABEL ? GRADE_LABEL[grade as Grade] : 'Tasado'}{children}</p>
      </div>
      <span className="nums shrink-0 font-rounded text-[16px] font-semibold">{usd(offer)}</span>
    </div>
  )
}
