'use client'

// Ajustes → Promos y descuentos. Una promo es un descuento (en % o en dólares)
// que vale siempre o sólo en ciertos casos: un tipo de producto, pagando en
// efectivo, entre dos fechas… Los vendedores la ven al cobrar y la IA la ofrece.

import { useState } from 'react'
import { SealPercent } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useNow } from '@/lib/app/now'
import { useOrg } from '@/lib/app/providers'
import { qk, usePromos } from '@/lib/data/core'
import { newId, useCrud } from '@/lib/data/settings'
import type { Condition, Currency, Promotion } from '@/lib/db/types'
import { errorMessage } from '@/lib/supabase/client'
import { num, usd } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Pill, Segmented } from '@/components/ui/controls'
import { Field, Input, MoneyInput, Select, Textarea } from '@/components/ui/field'
import { Empty } from '@/components/ui/list'
import { Confirm, Sheet, useIsDesktop } from '@/components/ui/sheet'
import { useAction, useEditor } from './forms'
import { CATEGORIES, CONDITIONS, dayMonth, labelOf, PAY_CURRENCIES, PAY_METHODS } from './labels'
import {
  AddRow, BackButton, DeleteRow, Fields, Group, Labeled, ListSkeleton, LoadError, NAV_SHEET, Pane, ReadOnlyNote, SaveButton,
  ToggleRow, type SectionProps,
} from './parts'

type Applies = Promotion['applies_to']

interface Draft {
  id: string | null
  name: string
  description: string
  kind: Promotion['kind']
  value: number
  category: string
  condition: string
  method: string
  currency: string
  /** Fechas como las da el campo de fecha: «2026-12-24». Vacío = sin límite. */
  from: string
  to: string
  /** Lo que la promo traiga y este editor no toca (modelo puntual, mínimo de productos). */
  rest: Applies
}

const pad = (n: number) => String(n).padStart(2, '0')

function toDateInput(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** El día elegido, en hora del local: desde las 0:00 o hasta las 23:59. */
function fromDateInput(value: string, endOfDay: boolean): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!m) return null
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

function toDraft(p: Promotion): Draft {
  const { category, condition, method, currency, ...rest } = p.applies_to ?? {}
  return {
    id: p.id, name: p.name, description: p.description ?? '', kind: p.kind, value: p.value,
    category: category ?? '', condition: condition ?? '', method: method ?? '', currency: currency ?? '',
    from: toDateInput(p.starts_at), to: toDateInput(p.ends_at), rest,
  }
}

function toFields(d: Draft) {
  const applies_to: Applies = { ...d.rest }
  if (d.category) applies_to.category = d.category
  if (d.condition) applies_to.condition = d.condition as Condition
  if (d.method) applies_to.method = d.method
  if (d.currency) applies_to.currency = d.currency as Currency
  return {
    name: d.name.trim(),
    description: d.description.trim() || null,
    kind: d.kind,
    value: d.value,
    applies_to,
    starts_at: fromDateInput(d.from, false),
    ends_at: fromDateInput(d.to, true),
  }
}

/** «5 % de descuento · iPhone · con efectivo · en dólares» */
function summary(p: Pick<Promotion, 'kind' | 'value' | 'applies_to'>): string {
  const a = p.applies_to ?? {}
  return [
    `${p.kind === 'percent' ? `${num(p.value)} %` : usd(p.value)} de descuento`,
    a.category && labelOf(CATEGORIES, a.category),
    a.condition && labelOf(CONDITIONS, a.condition).toLowerCase(),
    a.method && `con ${labelOf(PAY_METHODS, a.method).toLowerCase()}`,
    a.currency && `en ${labelOf(PAY_CURRENCIES, a.currency).toLowerCase()}`,
  ].filter(Boolean).join(' · ')
}

/** ¿Se está ofreciendo ahora? Prendida y sin vencer. */
export function promoLive(p: Pick<Promotion, 'is_active' | 'ends_at'>, now: number): boolean {
  return p.is_active && !(p.ends_at && Date.parse(p.ends_at) < now)
}

function validity(p: Promotion, now: number): { text: string; over: boolean } | null {
  if (p.ends_at && Date.parse(p.ends_at) < now) return { text: `Venció el ${dayMonth(p.ends_at)}`, over: true }
  if (p.starts_at && Date.parse(p.starts_at) > now) return { text: `Empieza el ${dayMonth(p.starts_at)}`, over: false }
  if (p.ends_at) return { text: `Hasta el ${dayMonth(p.ends_at)}`, over: false }
  return null
}

export function PromosSheet({ open, onOpenChange }: SectionProps) {
  const { orgId, isAdmin } = useOrg()
  const promos = usePromos()
  const crud = useCrud<Promotion>('promotions', qk.promos)
  const desktop = useIsDesktop()
  const removing = useAction()
  const now = useNow(60_000)
  const [asking, setAsking] = useState(false)
  const list = promos.data ?? []

  const badDates = (d: Draft) => !!d.from && !!d.to && d.from > d.to
  const editor = useEditor<Draft>({
    valid: (d) => d.name.trim().length > 0 && d.value > 0 && (d.kind !== 'percent' || d.value <= 100) && !badDates(d),
    save: async (d) => {
      const fields = toFields(d)
      if (d.id) await crud.update(d.id, fields)
      else await crud.create({ id: newId(), org_id: orgId, ...fields, is_active: true, created_at: new Date().toISOString() })
    },
    saved: 'Promo guardada',
    what: 'la promo',
    onOpenChange,
  })
  const d = editor.draft

  const add = () =>
    editor.start(
      { id: null, name: '', description: '', kind: 'percent', value: 0, category: '', condition: '', method: '', currency: '', from: '', to: '', rest: {} },
      true,
    )

  const toggle = (p: Promotion, on: boolean) => {
    crud.update(p.id, { is_active: on }).catch((err) => toast.error(errorMessage(err)))
  }

  const options = (items: { value: string; label: string }[]) => (
    <>
      <option value="">Cualquiera</option>
      {items.map((o) => (
        <option key={o.value} value={o.value}>{o.label}</option>
      ))}
    </>
  )

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={editor.onSheetChange}
        title={d ? (editor.isNew ? 'Nueva promo' : 'Editar promo') : 'Promos y descuentos'}
        leading={d ? <BackButton onClick={editor.back} /> : undefined}
        footer={d ? <SaveButton form={editor.formId} busy={editor.busy} disabled={!editor.canSave} /> : undefined}
        tall
        className={NAV_SHEET}
      >
        <Pane id={d ? 'promo' : 'lista'} depth={d ? 1 : 0}>
          {d ? (
            <form id={editor.formId} onSubmit={editor.submit}>
              <Fields>
                <Field label="Nombre">
                  <Input
                    value={d.name}
                    onChange={(e) => editor.patch({ name: e.target.value })}
                    placeholder="Efectivo en dólares"
                    maxLength={80}
                    autoComplete="off"
                    autoFocus={desktop && editor.isNew}
                  />
                </Field>

                <Labeled label="Descuento">
                  <Segmented<Promotion['kind']>
                    value={d.kind}
                    onChange={(kind) => editor.patch({ kind })}
                    options={[
                      { value: 'percent', label: 'En porcentaje' },
                      { value: 'amount_usd', label: 'En dólares' },
                    ]}
                  />
                </Labeled>
                <Field
                  label={d.kind === 'percent' ? 'Cuánto, en %' : 'Cuánto, en dólares'}
                  error={d.kind === 'percent' && d.value > 100 ? 'No puede pasar de 100 %.' : undefined}
                >
                  <MoneyInput value={d.value} onChange={(v) => editor.patch({ value: v })} currency={d.kind === 'percent' ? '%' : 'USD'} />
                </Field>

                <Field label="Qué le decimos al cliente" optional hint="Con estas palabras la ofrecen los vendedores y la IA.">
                  <Textarea
                    value={d.description}
                    onChange={(e) => editor.patch({ description: e.target.value })}
                    rows={2}
                    maxLength={300}
                    placeholder="5 % de descuento pagando todo en dólares billete."
                  />
                </Field>

                <div>
                  <p className="t-section mb-2 px-1">Cuándo vale</p>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Producto">
                      <Select value={d.category} onChange={(e) => editor.patch({ category: e.target.value })}>{options(CATEGORIES)}</Select>
                    </Field>
                    <Field label="Estado">
                      <Select value={d.condition} onChange={(e) => editor.patch({ condition: e.target.value })}>{options(CONDITIONS)}</Select>
                    </Field>
                    <Field label="Forma de pago">
                      <Select value={d.method} onChange={(e) => editor.patch({ method: e.target.value })}>{options(PAY_METHODS)}</Select>
                    </Field>
                    <Field label="Moneda">
                      <Select value={d.currency} onChange={(e) => editor.patch({ currency: e.target.value })}>{options(PAY_CURRENCIES)}</Select>
                    </Field>
                    <Field label="Desde" optional>
                      <Input type="date" value={d.from} max={d.to || undefined} onChange={(e) => editor.patch({ from: e.target.value })} className="nums min-w-0 appearance-none text-left" />
                    </Field>
                    <Field label="Hasta" optional error={badDates(d) ? 'Es anterior al «desde».' : undefined}>
                      <Input type="date" value={d.to} min={d.from || undefined} onChange={(e) => editor.patch({ to: e.target.value })} className="nums min-w-0 appearance-none text-left" />
                    </Field>
                  </div>
                  <p className="mt-2 px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
                    Lo que dejes en «Cualquiera» o sin fecha no limita la promo.
                  </p>
                </div>

                {d.id && <DeleteRow label="Eliminar promo" onClick={() => setAsking(true)} />}
              </Fields>
            </form>
          ) : promos.isPending ? (
            <ListSkeleton rows={3} />
          ) : promos.isError ? (
            <LoadError error={promos.error} onRetry={() => void promos.refetch()} />
          ) : list.length === 0 ? (
            <Empty
              icon={<SealPercent size={30} />}
              title="Todavía no hay promos"
              text="Creá una (por ejemplo, un descuento por pagar en efectivo) y la van a ofrecer tus vendedores y la IA."
              action={isAdmin ? <Button onClick={add}>Crear promo</Button> : undefined}
            />
          ) : (
            <>
              {!isAdmin && <ReadOnlyNote />}
              <Group footer="Los vendedores las ven al cobrar y la IA se las ofrece a los clientes. Las apagadas no se ofrecen.">
                {list.map((p) => {
                  const when = validity(p, now)
                  return (
                    <ToggleRow
                      key={p.id}
                      title={
                        <span className="flex items-center gap-2">
                          <span className="truncate">{p.name}</span>
                          {when?.over && <Pill>Vencida</Pill>}
                        </span>
                      }
                      subtitle={summary(p)}
                      meta={when && !when.over ? when.text : undefined}
                      checked={p.is_active}
                      onToggle={(on) => toggle(p, on)}
                      onOpen={isAdmin ? () => editor.start(toDraft(p)) : undefined}
                      disabled={!isAdmin}
                      toggleLabel={`Ofrecer ${p.name}`}
                    />
                  )
                })}
                {isAdmin && <AddRow label="Crear promo" onClick={add} />}
              </Group>
            </>
          )}
        </Pane>
      </Sheet>

      <Confirm
        open={asking}
        onOpenChange={setAsking}
        title={`¿Eliminar «${d?.name || 'la promo'}»?`}
        message="Deja de ofrecerse. Las ventas que ya la usaron no cambian."
        confirmLabel="Eliminar"
        destructive
        loading={removing.busy}
        onConfirm={async () => {
          if (!d?.id) return
          const ok = await removing.run(() => crud.remove(d.id as string), 'Promo eliminada')
          setAsking(false)
          if (ok) editor.stop()
        }}
      />
    </>
  )
}
