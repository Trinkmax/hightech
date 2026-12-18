'use client'

// Ajustes → Tasación de usados: cuánto margen se deja sobre el valor de
// mercado, cuánto descuenta cada detalle y, si el dueño quiere, un valor fijo
// por modelo (gana a las listas de los proveedores).

import { useState } from 'react'
import { Plus, Trash } from '@phosphor-icons/react'
import { useOrg } from '@/lib/app/providers'
import { DEVICES } from '@/lib/domain/devices'
import { QUESTIONS, tradeInConfig, type TradeInSettings } from '@/lib/domain/tasacion'
import { tradeKey } from '@/lib/data/tasacion'
import { num } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Segmented, Stepper } from '@/components/ui/controls'
import { MoneyInput, Select } from '@/components/ui/field'
import { Row } from '@/components/ui/list'
import { Sheet } from '@/components/ui/sheet'
import { DeviceThumb } from '@/components/equipos/device-photo'
import { useSettingsForm } from './forms'
import { Fields, Group, Labeled, Note, ReadOnlyNote, SaveButton, type SectionProps } from './parts'

/** Los descuentos que más mueven la cifra: los que vale la pena poder ajustar. */
const MAIN: [key: string, label: string][] = [
  ['pantalla.rota', 'Pantalla rota'],
  ['pantalla.manchas', 'Manchas o líneas en la pantalla'],
  ['tapa.rota', 'Vidrio de atrás roto'],
  ['biometria.falla', 'Face ID o Touch ID no anda'],
  ['camaras.falla', 'Cámaras que fallan'],
  ['piezas.pantalla', 'Pantalla no original'],
  ['bateria.servicio', 'Batería por debajo del 80 %'],
  ['agua.si', 'Se mojó'],
]

function defaultOf(key: string): number {
  if (key === 'bateria.servicio') return 0.12
  const [q, v] = key.split('.')
  return QUESTIONS.find((x) => x.key === q)?.choices.find((c) => c.value === v)?.deduct ?? 0
}

interface Draft {
  margin: number
  round: number
  deductions: Record<string, number>
  values: Record<string, number>
}

export function TasacionAjustesSheet({ open, onOpenChange }: SectionProps) {
  const { org, isAdmin, updateSettings } = useOrg()
  const [model, setModel] = useState('iPhone 13')
  const [storage, setStorage] = useState('128GB')
  const [value, setValue] = useState(0)

  const form = useSettingsForm<Draft>({
    initial: () => {
      const c = tradeInConfig(org.settings.tradein)
      return { margin: Math.round(c.margin * 100), round: c.roundTo, deductions: c.deductions, values: c.values }
    },
    save: async (d) => {
      const tradein: TradeInSettings = { margin_pct: d.margin, round_to: d.round, deductions: d.deductions, values: d.values }
      await updateSettings({ tradein })
    },
    saved: 'Tasación actualizada',
    what: 'la tasación',
    canEdit: isAdmin,
    onOpenChange,
  })
  const d = form.draft
  const device = DEVICES.find((x) => x.name === model)
  const storages = device?.storages ?? []
  const own = Object.entries(d.values)

  const add = () => {
    if (!value || !device) return
    const key = tradeKey(device.category, device.name, storages.length ? storage : null)
    form.patch({ values: { ...d.values, [key]: value } })
    setValue(0)
  }
  const labelOf = (key: string) => {
    for (const x of DEVICES) {
      for (const s of x.storages.length ? x.storages : [null]) {
        if (tradeKey(x.category, x.name, s) === key) return { model: x.name, text: `${x.name}${s ? ` ${s.replace('GB', ' GB')}` : ''}` }
      }
    }
    return { model: null, text: key }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={form.onSheetChange}
      title="Tasación de usados"
      description="Cómo se calcula lo que le pagás a un cliente por su equipo"
      size="lg"
      tall
      footer={isAdmin ? <SaveButton form={form.formId} busy={form.busy} disabled={!form.canSave} /> : undefined}
    >
      <form id={form.formId} onSubmit={form.submit} className="pt-1 pb-4">
        <Fields locked={!isAdmin}>
          {!isAdmin && <ReadOnlyNote />}

          <Note title="De dónde sale el valor">
            Del usado más barato de ese modelo en las listas de tus proveedores (o de lo que te costó uno igual), menos tu margen. Si cargás un valor fijo para un modelo, manda ese.
          </Note>

          <div className="grid gap-5 sm:grid-cols-2">
            <Labeled label="Tu margen sobre el mercado" hint={`Un usado que en las listas está USD 400 se toma en USD ${num(Math.floor((400 * (1 - d.margin / 100)) / d.round) * d.round)}.`}>
              <div className="flex items-center gap-2">
                <Stepper value={d.margin} onChange={(margin) => form.patch({ margin })} min={0} max={50} />
                <span className="text-[15px] text-ink-2 lg:text-[13px]">%</span>
              </div>
            </Labeled>
            <Labeled label="Redondear hacia abajo, de a (USD)">
              <Segmented value={String(d.round)} onChange={(v) => form.patch({ round: Number(v) })} options={['1', '5', '10', '20'].map((v) => ({ value: v, label: v }))} />
            </Labeled>
          </div>

          <Group title="Cuánto descuenta cada detalle" footer="Sobre el valor de un equipo impecable. Los demás detalles usan los porcentajes de fábrica.">
            {MAIN.map(([key, label]) => {
              const v = Math.round((d.deductions[key] ?? defaultOf(key)) * 100)
              return (
                <Row
                  key={key}
                  title={label}
                  right={
                    <span className="flex items-center gap-2">
                      <Stepper value={v} onChange={(n) => form.patch({ deductions: { ...d.deductions, [key]: n / 100 } })} min={0} max={90} />
                      <span className="text-[15px] text-ink-2 lg:text-[13px]">%</span>
                    </span>
                  }
                />
              )
            })}
          </Group>

          <Group title="Valores fijos por modelo" footer="Lo que pagás por cada modelo en estado impecable. Ganan a las listas de los proveedores.">
            {own.map(([key, usd]) => {
              const l = labelOf(key)
              return (
                <Row
                  key={key}
                  icon={l.model ? <DeviceThumb model={l.model} className="h-8 w-6" /> : undefined}
                  title={l.text}
                  right={
                    <span className="flex items-center gap-1">
                      <MoneyInput value={usd} onChange={(n) => form.patch({ values: { ...d.values, [key]: n } })} className="!h-9 w-[132px] !px-3 lg:!h-8" />
                      <button type="button" aria-label={`Quitar ${l.text}`} onClick={() => { const next = { ...d.values }; delete next[key]; form.patch({ values: next }) }} className="pressable grid size-9 place-items-center rounded-full text-ink-3 hoverable:hover:bg-fill-4"><Trash size={16} /></button>
                    </span>
                  }
                />
              )
            })}
            <div className="flex flex-wrap items-center gap-2 px-4 py-3">
              <Select value={model} onChange={(e) => { setModel(e.target.value); setStorage(DEVICES.find((x) => x.name === e.target.value)?.storages[0] ?? '') }} className="!h-10 min-w-[180px] flex-1 lg:!h-8">
                {DEVICES.filter((x) => x.category !== 'console').map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
              </Select>
              {storages.length > 0 && (
                <Select value={storage} onChange={(e) => setStorage(e.target.value)} className="!h-10 w-[120px] lg:!h-8">
                  {storages.map((s) => <option key={s} value={s}>{s}</option>)}
                </Select>
              )}
              <MoneyInput value={value} onChange={setValue} className="!h-10 w-[132px] !px-3 lg:!h-8" onEnter={add} />
              <Button variant="tinted" size="sm" icon={<Plus size={14} weight="bold" />} disabled={!value} onClick={add}>Agregar</Button>
            </div>
          </Group>
        </Fields>
      </form>
    </Sheet>
  )
}
