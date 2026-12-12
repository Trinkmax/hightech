'use client'

// Ajustes → Cuotas: los planes de pago con tarjeta y su recargo. Cada plan
// muestra cuánto queda la cuota de un equipo de USD 1.000 al dólar de hoy, con
// la misma cuenta que usa Vender (installmentQuote).

import { useState } from 'react'
import { CreditCard } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useOrg } from '@/lib/app/providers'
import { qk, useFxRate, usePlans } from '@/lib/data/core'
import { newId, useCrud } from '@/lib/data/settings'
import type { PaymentPlan } from '@/lib/db/types'
import { installmentQuote } from '@/lib/domain/pricing'
import { errorMessage } from '@/lib/supabase/client'
import { ars, num } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Field, Input, MoneyInput } from '@/components/ui/field'
import { Empty } from '@/components/ui/list'
import { Confirm, Sheet, useIsDesktop } from '@/components/ui/sheet'
import { useAction, useEditor } from './forms'
import {
  AddRow, BackButton, DeleteRow, Fields, Group, ListSkeleton, LoadError, NAV_SHEET, Pane, ReadOnlyNote, SaveButton, ToggleRow,
  type SectionProps,
} from './parts'

interface Draft {
  id: string | null
  name: string
  /** El nombre se arma solo («6 cuotas») hasta que alguien lo escribe a mano. */
  auto: boolean
  installments: string
  surcharge_pct: number
}

const EXAMPLE_USD = 1000

const autoName = (n: number, pct: number) => (n <= 1 ? '1 pago' : `${n} cuotas${pct === 0 ? ' sin interés' : ''}`)
const count = (d: Pick<Draft, 'installments'>) => Math.round(Number(d.installments)) || 0

/** «6 cuotas · 34 % de recargo», sin repetir lo que el nombre ya dice. */
function detail(p: { name: string; installments: number; surcharge_pct: number }): string | undefined {
  const name = p.name.toLowerCase()
  const label = p.installments === 1 ? '1 pago' : `${p.installments} cuotas`
  // «12 cuotas» no cuenta como que ya dice «2 cuotas».
  const said = new RegExp(`(^|\\D)${label}(\\s|$)`).test(name)
  const parts = [
    said ? null : label,
    p.surcharge_pct > 0 ? `${num(p.surcharge_pct)} % de recargo` : name.includes('sin interés') ? null : 'sin recargo',
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : undefined
}

/** «USD 1.000 → 6 cuotas de $ 379.000» */
function example(plan: { name: string; installments: number; surcharge_pct: number }, fxRate: number): string | null {
  if (!fxRate || plan.installments < 1) return null
  const q = installmentQuote(EXAMPLE_USD, fxRate, plan)
  return q.installments === 1
    ? `USD ${num(EXAMPLE_USD)} → 1 pago de ${ars(q.totalArs)}`
    : `USD ${num(EXAMPLE_USD)} → ${q.installments} cuotas de ${ars(q.perInstallmentArs)}`
}

export function CuotasSheet({ open, onOpenChange }: SectionProps) {
  const { orgId, isAdmin } = useOrg()
  const plans = usePlans()
  const crud = useCrud<PaymentPlan>('payment_plans', qk.plans)
  const fxRate = useFxRate()
  const desktop = useIsDesktop()
  const removing = useAction()
  const [asking, setAsking] = useState(false)
  const list = plans.data ?? []

  const editor = useEditor<Draft>({
    valid: (d) => d.name.trim().length > 0 && count(d) >= 1 && count(d) <= 36 && d.surcharge_pct >= 0 && d.surcharge_pct < 1000,
    save: async (d) => {
      const row = { name: d.name.trim(), installments: count(d), surcharge_pct: d.surcharge_pct }
      if (d.id) await crud.update(d.id, row)
      else {
        const sort = Math.max(0, ...list.map((p) => p.sort)) + 1
        await crud.create({ id: newId(), org_id: orgId, ...row, account_id: null, is_active: true, sort })
      }
    },
    saved: 'Plan guardado',
    what: 'el plan',
    onOpenChange,
  })
  const d = editor.draft

  const edit = (p: PaymentPlan) =>
    editor.start({
      id: p.id,
      name: p.name,
      auto: p.name === autoName(p.installments, p.surcharge_pct),
      installments: String(p.installments),
      surcharge_pct: p.surcharge_pct,
    })
  const add = () => editor.start({ id: null, name: autoName(3, 0), auto: true, installments: '3', surcharge_pct: 0 }, true)

  /** Cambiar cuotas o recargo re-arma el nombre mientras nadie lo haya escrito. */
  const tune = (patch: Partial<Draft>) => {
    if (!d) return
    const next = { ...d, ...patch }
    editor.patch(next.auto ? { ...patch, name: autoName(count(next), next.surcharge_pct) } : patch)
  }

  const toggle = (p: PaymentPlan, on: boolean) => {
    crud.update(p.id, { is_active: on }).catch((err) => toast.error(errorMessage(err)))
  }

  const n = d ? count(d) : 0
  const preview = d && n >= 1 ? example({ name: d.name, installments: n, surcharge_pct: d.surcharge_pct }, fxRate) : null

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={editor.onSheetChange}
        title={d ? (editor.isNew ? 'Nuevo plan' : 'Editar plan') : 'Cuotas'}
        leading={d ? <BackButton onClick={editor.back} /> : undefined}
        footer={d ? <SaveButton form={editor.formId} busy={editor.busy} disabled={!editor.canSave} /> : undefined}
        tall
        className={NAV_SHEET}
      >
        <Pane id={d ? 'plan' : 'lista'} depth={d ? 1 : 0}>
          {d ? (
            <form id={editor.formId} onSubmit={editor.submit}>
              <Fields>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Cuotas" error={d.installments !== '' && (n < 1 || n > 36) ? 'Entre 1 y 36.' : undefined}>
                    <Input
                      value={d.installments}
                      onChange={(e) => tune({ installments: e.target.value.replace(/\D/g, '').slice(0, 2) })}
                      inputMode="numeric"
                      autoComplete="off"
                      placeholder="6"
                      autoFocus={desktop}
                      className="nums"
                    />
                  </Field>
                  <Field label="Recargo">
                    <MoneyInput value={d.surcharge_pct} onChange={(v) => tune({ surcharge_pct: v })} currency="%" />
                  </Field>
                </div>
                <Field label="Nombre" hint="Así lo ven el vendedor y el cliente.">
                  <Input
                    value={d.name}
                    onChange={(e) => editor.patch({ name: e.target.value, auto: false })}
                    placeholder="6 cuotas"
                    maxLength={60}
                    autoComplete="off"
                  />
                </Field>

                <div className="rounded-[22px] bg-surface-2 p-4">
                  <p className="t-section">Ejemplo</p>
                  <p aria-live="polite" className="nums mt-1.5 text-[17px] leading-[23px] font-semibold lg:text-[15px] lg:leading-5">
                    {preview ?? (fxRate ? 'Poné cuántas cuotas son.' : 'Cuando haya cotización del dólar vas a ver acá cuánto queda la cuota.')}
                  </p>
                  {preview && (
                    <p className="nums mt-0.5 text-[13px] leading-[18px] text-ink-2">
                      {d.surcharge_pct > 0
                        ? `En total paga ${ars(installmentQuote(EXAMPLE_USD, fxRate, { name: d.name, installments: n, surcharge_pct: d.surcharge_pct }).totalArs)}: ${num(d.surcharge_pct)} % más que de contado.`
                        : 'Paga lo mismo que de contado.'}
                    </p>
                  )}
                </div>

                {d.id && <DeleteRow label="Eliminar plan" onClick={() => setAsking(true)} />}
              </Fields>
            </form>
          ) : plans.isPending ? (
            <ListSkeleton />
          ) : plans.isError ? (
            <LoadError error={plans.error} onRetry={() => void plans.refetch()} />
          ) : list.length === 0 ? (
            <Empty
              icon={<CreditCard size={30} />}
              title="Todavía no hay planes"
              text="Cargá los planes de tu posnet con su recargo y fonOS calcula la cuota en cada venta."
              action={isAdmin ? <Button onClick={add}>Agregar plan</Button> : undefined}
            />
          ) : (
            <>
              {!isAdmin && <ReadOnlyNote />}
              <Group footer="El recargo se suma al precio de contado cuando el cliente paga con tarjeta. Los planes apagados no se ofrecen.">
                {list.map((p) => (
                  <ToggleRow
                    key={p.id}
                    title={p.name}
                    subtitle={detail(p)}
                    meta={example(p, fxRate)}
                    checked={p.is_active}
                    onToggle={(on) => toggle(p, on)}
                    onOpen={isAdmin ? () => edit(p) : undefined}
                    disabled={!isAdmin}
                    toggleLabel={`Ofrecer ${p.name}`}
                  />
                ))}
                {isAdmin && <AddRow label="Agregar plan" onClick={add} />}
              </Group>
            </>
          )}
        </Pane>
      </Sheet>

      <Confirm
        open={asking}
        onOpenChange={setAsking}
        title={`¿Eliminar «${d?.name ?? 'el plan'}»?`}
        message="Deja de ofrecerse. Las ventas que ya hiciste con este plan no cambian."
        confirmLabel="Eliminar"
        destructive
        loading={removing.busy}
        onConfirm={async () => {
          if (!d?.id) return
          const ok = await removing.run(() => crud.remove(d.id as string), 'Plan eliminado')
          setAsking(false)
          if (ok) editor.stop()
        }}
      />
    </>
  )
}
