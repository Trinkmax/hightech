'use client'

// Rendirle a un proveedor: pagarle (todo o una parte) lo que se le debe por los
// equipos en consignación que ya se vendieron. La plata sale de una cuenta del
// local; si la cuenta es en pesos, queda anotado a qué dólar se pagó.

import { useId, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useOrg } from '@/lib/app/providers'
import { useSuppliers } from '@/lib/data/business'
import { qk, useAccounts, useFxRate } from '@/lib/data/core'
import { settleSupplier, useInvalidate } from '@/lib/data/suppliers'
import { haptic } from '@/lib/haptics'
import { errorMessage } from '@/lib/supabase/client'
import { ars, money, num, usd } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Chips } from '@/components/ui/controls'
import { Field, Input, MoneyInput, Select } from '@/components/ui/field'
import { Sheet, useIsDesktop } from '@/components/ui/sheet'
import { Aviso } from './comun'

const cents = (n: number) => Math.round(n * 100) / 100

export function Rendir({
  supplierId, open, onOpenChange,
}: {
  supplierId: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { orgId } = useOrg()
  const desktop = useIsDesktop()
  const suppliers = useSuppliers()
  const accounts = useAccounts()
  const fx = useFxRate()
  const invalidate = useInvalidate()
  const formId = useId()

  const supplier = suppliers.data?.find((s) => s.id === supplierId) ?? null
  const owed = cents(supplier?.balance_usd ?? 0)
  const balance = Math.max(0, owed)
  const active = useMemo(() => (accounts.data ?? []).filter((a) => a.is_active), [accounts.data])

  const [amount, setAmount] = useState(0)
  const [accountId, setAccountId] = useState('')
  // Cotización y pesos: mientras no se toquen, salen del dólar del día.
  const [rateInput, setRateInput] = useState<number | null>(null)
  const [arsInput, setArsInput] = useState<number | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  // Cada vez que se abre arranca con todo el saldo (lo más común es rendir todo).
  const [seen, setSeen] = useState<string | null>(null)
  const token = open ? supplierId : null
  if (token !== seen) {
    setSeen(token)
    if (token) {
      setAmount(balance)
      setRateInput(null)
      setArsInput(null)
      setNote('')
    }
  }

  // Por defecto, de los dólares en efectivo (así se le paga casi siempre a un proveedor).
  const account = active.find((a) => a.id === accountId) ?? active.find((a) => a.currency === 'USD') ?? active[0] ?? null
  const inArs = account?.currency === 'ARS'
  const rate = rateInput ?? fx
  const pesos = arsInput ?? Math.round(amount * rate)
  /** Lo que sale de la cuenta, en su moneda. */
  const paid = inArs ? pesos : amount
  const valid = !!supplier && !!account && amount > 0 && (!inArs || (rate > 0 && pesos > 0))
  const remaining = cents(owed - amount)
  const half = cents(balance / 2)
  const short = account && paid > account.balance + 0.005 ? cents(paid - account.balance) : 0

  async function rendir(e: React.FormEvent) {
    e.preventDefault()
    if (!valid || busy || !supplier || !account) return
    setBusy(true)
    try {
      await settleSupplier({
        orgId,
        supplierId: supplier.id,
        amountUsd: amount,
        accountId: account.id,
        amount: paid,
        fxRate: inArs ? rate : null,
        notes: note.trim() || null,
      })
      void invalidate(
        qk.suppliers(orgId), qk.ledger(orgId, supplier.id), qk.accounts(orgId), qk.movements(orgId), qk.dashboard(orgId),
      )
      haptic('success')
      toast.success(`Le rendiste ${usd(amount)} a ${supplier.name}`, {
        description: inArs ? `${ars(paid)} desde ${account.name}, con el dólar a $ ${num(rate)}` : `Desde ${account.name}`,
      })
      onOpenChange(false)
    } catch (err) {
      haptic('warning')
      toast.error('No se pudo rendir', { description: errorMessage(err) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      open={open && !!supplier}
      onOpenChange={onOpenChange}
      title={`Rendir a ${supplier?.name ?? 'proveedor'}`}
      description={
        owed > 0.5
          ? `Le debés ${usd(owed)}`
          : owed < -0.5
            ? `Tenés ${usd(-owed)} a favor: esto se suma como pago a cuenta.`
            : 'Estás al día: esto queda como pago a cuenta.'
      }
      size="sm"
      footer={
        <Button type="submit" form={formId} size="lg" block loading={busy} disabled={!valid}>
          {amount > 0 ? `Rendir ${usd(amount)}` : 'Rendir'}
        </Button>
      }
    >
      <form id={formId} onSubmit={rendir} className="space-y-4 pb-2">
        <div>
          <Field label="Cuánto le rendís">
            <MoneyInput
              big
              currency="USD"
              value={amount}
              onChange={(v) => {
                setAmount(v)
                setArsInput(null)
              }}
              autoFocus={desktop}
            />
          </Field>
          {balance > 0 && (
            <Chips<'todo' | 'mitad' | ''>
              className="mt-2.5"
              value={amount === balance ? 'todo' : amount === half ? 'mitad' : ''}
              onChange={(v) => {
                setAmount(v === 'mitad' ? half : balance)
                setArsInput(null)
              }}
              options={[
                { value: 'todo', label: 'Todo' },
                { value: 'mitad', label: 'La mitad' },
              ]}
            />
          )}
        </div>

        {accounts.isPending ? (
          <div aria-hidden className="skeleton h-12 lg:h-9" />
        ) : active.length === 0 ? (
          <Aviso tone="orange">No tenés cuentas activas para sacar la plata. Creá una en Finanzas y volvé.</Aviso>
        ) : (
          <Field label="De qué cuenta sale">
            <Select
              value={account?.id ?? ''}
              onChange={(e) => {
                setAccountId(e.target.value)
                setArsInput(null)
              }}
            >
              {active.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {money(a.balance, a.currency)}
                </option>
              ))}
            </Select>
          </Field>
        )}

        {inArs && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Dólar a">
              <MoneyInput
                currency="ARS"
                value={rate}
                onChange={(v) => {
                  setRateInput(v)
                  setArsInput(null)
                }}
              />
            </Field>
            <Field label="Pesos que salen">
              <MoneyInput
                currency="ARS"
                value={pesos}
                onChange={(v) => {
                  setArsInput(v)
                  // Si se acordó un monto redondo en pesos, la cotización es la que resulta.
                  if (amount > 0 && v > 0) setRateInput(cents(v / amount))
                }}
              />
            </Field>
          </div>
        )}

        <Field label="Nota" optional>
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={140} placeholder="Semana del 7 al 12" autoComplete="off" />
        </Field>

        {/* Avisa, pero no frena: a veces la plata sale antes de anotar que entró. */}
        {account && short > 0 && (
          <Aviso tone="orange">
            En {account.name} hay {money(account.balance, account.currency)}: faltan {money(short, account.currency)} y la cuenta quedaría en
            negativo.
          </Aviso>
        )}
        {inArs && rate <= 0 && <Aviso tone="orange">Todavía no hay cotización del dólar: cargá a cuánto lo tomás.</Aviso>}

        {amount > 0 && (
          <p className="px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
            {remaining > 0.5
              ? `Después de esto le vas a seguir debiendo ${usd(remaining)}.`
              : remaining < -0.5
                ? `Es más de lo que le debés: te quedan ${usd(-remaining)} a favor.`
                : 'Con esto quedás al día.'}
          </p>
        )}
      </form>
    </Sheet>
  )
}
