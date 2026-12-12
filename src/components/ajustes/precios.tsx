'use client'

// Ajustes → Precios y márgenes: cuánto se le suma al costo del proveedor para
// llegar al precio al público. El ejemplo de abajo usa la misma fórmula que
// Vender y que la IA (lib/domain/pricing), así que lo que se ve es lo que va a
// pasar.

import { useState } from 'react'
import { Plus, Trash } from '@phosphor-icons/react'
import { useOrg } from '@/lib/app/providers'
import { useFxRate } from '@/lib/data/core'
import { newId } from '@/lib/data/settings'
import type { Condition } from '@/lib/db/types'
import { margin, publicPriceUsd, usdToArs, type PricingRule, type PricingSettings } from '@/lib/domain/pricing'
import { ars, num, usd } from '@/lib/utils'
import { AnimatedNumber } from '@/components/ui/bits'
import { Button, IconButton } from '@/components/ui/button'
import { Segmented } from '@/components/ui/controls'
import { Field, MoneyInput, Select } from '@/components/ui/field'
import { Sheet } from '@/components/ui/sheet'
import { useSettingsForm } from './forms'
import { CATEGORIES, CONDITIONS, labelOf } from './labels'
import { Fields, Labeled, ReadOnlyNote, SaveButton, type SectionProps } from './parts'

interface RuleDraft {
  key: string
  category: string
  condition: string
  min_cost: number
  max_cost: number
  markup_usd: number
  markup_pct: number
}

interface Draft {
  markup_usd: number
  used_markup_usd: number
  markup_pct: number
  round_to: number
  rules: RuleDraft[]
}

const ROUNDING = ['1', '5', '10'] as const

const emptyRule = (): RuleDraft => ({ key: newId(), category: '', condition: '', min_cost: 0, max_cost: 0, markup_usd: 0, markup_pct: 0 })
const hasContent = (r: RuleDraft) => !!(r.category || r.condition || r.min_cost || r.max_cost || r.markup_usd || r.markup_pct)
const badRange = (r: RuleDraft) => r.min_cost > 0 && r.max_cost > 0 && r.min_cost > r.max_cost

function toRule(r: RuleDraft): PricingRule {
  const rule: PricingRule = {}
  if (r.category) rule.category = r.category
  if (r.condition) rule.condition = r.condition as Condition
  if (r.min_cost > 0) rule.min_cost = r.min_cost
  if (r.max_cost > 0) rule.max_cost = r.max_cost
  if (r.markup_usd > 0) rule.markup_usd = r.markup_usd
  if (r.markup_pct > 0) rule.markup_pct = r.markup_pct
  return rule
}

function toSettings(d: Draft): PricingSettings {
  return {
    markup_usd: d.markup_usd,
    markup_pct: d.markup_pct,
    // Vacío = los usados llevan el mismo margen que los sellados.
    used_markup_usd: d.used_markup_usd > 0 ? d.used_markup_usd : undefined,
    round_to: d.round_to,
    rules: d.rules.filter(hasContent).map(toRule),
  }
}

/** «iPhone usados de USD 300 a 600 → + USD 90» */
function ruleTitle(r: RuleDraft): string {
  if (!hasContent(r)) return 'Regla nueva'
  const what = [r.category ? labelOf(CATEGORIES, r.category) : 'Cualquier producto', r.condition ? labelOf(CONDITIONS, r.condition).toLowerCase() : '']
    .filter(Boolean)
    .join(' · ')
  const range = r.min_cost > 0 && r.max_cost > 0
    ? ` de USD ${num(r.min_cost)} a ${num(r.max_cost)}`
    : r.min_cost > 0
      ? ` desde USD ${num(r.min_cost)}`
      : r.max_cost > 0
        ? ` hasta USD ${num(r.max_cost)}`
        : ''
  return `${what}${range}`
}

export function PreciosSheet({ open, onOpenChange }: SectionProps) {
  const { org, isAdmin, updateSettings } = useOrg()
  const fxRate = useFxRate()
  const [cost, setCost] = useState(1000)
  const [used, setUsed] = useState<'new' | 'used'>('new')

  const form = useSettingsForm<Draft>({
    initial: () => {
      const p = org.settings.pricing ?? {}
      return {
        markup_usd: Number(p.markup_usd) || 0,
        used_markup_usd: Number(p.used_markup_usd) || 0,
        markup_pct: Number(p.markup_pct) || 0,
        round_to: Number(p.round_to) || 1,
        rules: (p.rules ?? []).map((r) => ({
          key: newId(),
          category: r.category ?? '',
          condition: r.condition ?? '',
          min_cost: Number(r.min_cost) || 0,
          max_cost: Number(r.max_cost) || 0,
          markup_usd: Number(r.markup_usd) || 0,
          markup_pct: Number(r.markup_pct) || 0,
        })),
      }
    },
    valid: (d) => d.markup_pct <= 500 && !d.rules.some(badRange),
    save: (d) => updateSettings({ pricing: toSettings(d) }),
    saved: 'Márgenes guardados',
    what: 'los márgenes',
    canEdit: isAdmin,
    onOpenChange,
  })
  const d = form.draft

  const setRule = (key: string, patch: Partial<RuleDraft>) =>
    form.patch({ rules: d.rules.map((r) => (r.key === key ? { ...r, ...patch } : r)) })

  // El ejemplo, con lo que hay escrito ahora mismo.
  const settings = toSettings(d)
  const price = publicPriceUsd(cost, { condition: used, category: 'iphone' }, settings)
  const gain = margin(price, cost)
  const pesos = usdToArs(price, fxRate)

  return (
    <Sheet
      open={open}
      onOpenChange={form.onSheetChange}
      title="Precios y márgenes"
      size="lg"
      tall
      footer={isAdmin ? <SaveButton form={form.formId} busy={form.busy} disabled={!form.canSave} /> : undefined}
    >
      <form id={form.formId} onSubmit={form.submit} className="pt-1 pb-4">
        <Fields locked={!isAdmin}>
          {!isAdmin && <ReadOnlyNote />}

          <div className="grid gap-5 lg:grid-cols-3 lg:gap-3">
            <Field label="Margen en sellados" hint="Lo que le sumás al costo de un equipo nuevo.">
              <MoneyInput value={d.markup_usd} onChange={(v) => form.patch({ markup_usd: v })} currency="USD" disabled={!isAdmin} />
            </Field>
            <Field label="Margen en usados" hint="Vacío: el mismo que en sellados.">
              <MoneyInput
                value={d.used_markup_usd}
                onChange={(v) => form.patch({ used_markup_usd: v })}
                currency="USD"
                placeholder={d.markup_usd ? num(d.markup_usd) : '0'}
                disabled={!isAdmin}
              />
            </Field>
            <Field label="Margen extra en %" hint="Se suma al margen fijo.">
              <MoneyInput value={d.markup_pct} onChange={(v) => form.patch({ markup_pct: v })} currency="%" disabled={!isAdmin} />
            </Field>
          </div>

          <Labeled label="Redondeo" hint="El precio sube hasta el múltiplo que elijas: con USD 5, uno de USD 1.192 queda en USD 1.195.">
            <Segmented
              value={String(d.round_to)}
              onChange={(v) => form.patch({ round_to: Number(v) })}
              options={ROUNDING.map((v) => ({ value: v as string, label: `USD ${v}` }))}
            />
          </Labeled>
        </Fields>

        {/* El ejemplo se puede tocar aunque no puedas editar: es para entender.
            Enter acá no guarda: es un campo de prueba, no parte del formulario. */}
        <div
          className="mt-5 rounded-[22px] bg-surface-2 p-4"
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault()
          }}
        >
          <div className="flex items-center justify-between gap-3">
            <p className="t-section">Ejemplo</p>
            <Segmented
              className="w-[176px] lg:w-[150px]"
              value={used}
              onChange={setUsed}
              options={[
                { value: 'new', label: 'Sellado' },
                { value: 'used', label: 'Usado' },
              ]}
            />
          </div>
          <label className="mt-3 block">
            <span className="mb-1.5 block text-[13px] leading-[18px] font-medium text-ink-2 lg:text-[12px]">Si el proveedor te lo deja a</span>
            <MoneyInput value={cost} onChange={setCost} currency="USD" />
          </label>
          <p aria-live="polite" className="mt-3 text-[16px] leading-[23px] text-ink-2 lg:text-[14px] lg:leading-5">
            {cost > 0 ? (
              <>
                Un equipo que te cuesta <b className="nums font-semibold text-ink">{usd(cost)}</b> lo vendés a{' '}
                <AnimatedNumber value={price} format={(v) => usd(Math.round(v))} className="font-semibold text-ink" />
                {pesos > 0 && (
                  <>
                    {' · '}
                    <AnimatedNumber value={pesos} format={(v) => ars(Math.round(v / 100) * 100)} className="font-semibold text-ink" />
                  </>
                )}
                {' · '}ganás{' '}
                <AnimatedNumber value={gain.usd} format={(v) => usd(Math.round(v))} className="font-semibold text-sys-green" />{' '}
                <span className="nums">({gain.pct.toLocaleString('es-AR', { maximumFractionDigits: 1 })} %)</span>
              </>
            ) : (
              'Poné un costo para ver a cuánto lo venderías.'
            )}
          </p>
        </div>

        <Fields locked={!isAdmin} className="mt-6">
          <div>
            <p className="t-section mb-2 px-1">Reglas especiales</p>
            <p className="mb-3 px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
              Para cuando un producto necesita otro margen. Vale la primera regla que coincide; si ninguna coincide, los márgenes de arriba.
            </p>
            <div className="space-y-3">
              {d.rules.map((r) => (
                <div key={r.key} className="animate-rise rounded-[20px] bg-surface-2 p-3.5">
                  <div className="mb-3 flex items-center gap-2">
                    <p className="nums min-w-0 flex-1 truncate text-[15px] leading-5 font-semibold lg:text-[13.5px]">{ruleTitle(r)}</p>
                    <IconButton label="Quitar regla" tone="red" className="-my-1 -mr-1.5 size-11 lg:size-8" onClick={() => form.patch({ rules: d.rules.filter((x) => x.key !== r.key) })}>
                      <Trash size={18} />
                    </IconButton>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Producto">
                      <Select value={r.category} onChange={(e) => setRule(r.key, { category: e.target.value })}>
                        <option value="">Cualquiera</option>
                        {CATEGORIES.map((c) => (
                          <option key={c.value} value={c.value}>{c.label}</option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Estado">
                      <Select value={r.condition} onChange={(e) => setRule(r.key, { condition: e.target.value })}>
                        <option value="">Cualquiera</option>
                        {CONDITIONS.map((c) => (
                          <option key={c.value} value={c.value}>{c.label}</option>
                        ))}
                      </Select>
                    </Field>
                    <Field label="Costo desde" error={badRange(r) ? 'Es más alto que el «hasta».' : undefined}>
                      <MoneyInput value={r.min_cost} onChange={(v) => setRule(r.key, { min_cost: v })} currency="USD" placeholder="—" disabled={!isAdmin} />
                    </Field>
                    <Field label="Costo hasta">
                      <MoneyInput value={r.max_cost} onChange={(v) => setRule(r.key, { max_cost: v })} currency="USD" placeholder="—" disabled={!isAdmin} />
                    </Field>
                    <Field label="Margen fijo">
                      <MoneyInput value={r.markup_usd} onChange={(v) => setRule(r.key, { markup_usd: v })} currency="USD" disabled={!isAdmin} />
                    </Field>
                    <Field label="Margen en %">
                      <MoneyInput value={r.markup_pct} onChange={(v) => setRule(r.key, { markup_pct: v })} currency="%" disabled={!isAdmin} />
                    </Field>
                  </div>
                </div>
              ))}
              {isAdmin && (
                <Button variant="tinted" block icon={<Plus size={16} weight="bold" />} onClick={() => form.patch({ rules: [...d.rules, emptyRule()] })}>
                  Agregar regla
                </Button>
              )}
              {!isAdmin && d.rules.length === 0 && <p className="px-1 text-[14px] leading-[19px] text-ink-3">No hay reglas especiales.</p>}
            </div>
          </div>
        </Fields>
      </form>
    </Sheet>
  )
}
