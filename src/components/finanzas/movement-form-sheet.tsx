'use client'

// Anotar un gasto o un ingreso: cuánto, de qué cuenta, en qué rubro. El monto
// se escribe en la moneda de la cuenta y queda guardado también en dólares al
// cambio del momento (así el mes se puede sumar aunque el dólar se mueva).
//
// La pantalla monta esta hoja con una `key` por apertura: arranca siempre limpia.

import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Chips, Segmented } from '@/components/ui/controls'
import { Field, Input, MoneyInput, Select } from '@/components/ui/field'
import { Sheet, useIsDesktop } from '@/components/ui/sheet'
import { Labeled, TONE_TEXT } from '@/components/stock/shared'
import { useAccounts, useFxRate } from '@/lib/data/core'
import { useFinanceActions } from '@/lib/data/stock-finance'
import type { AccountBalance } from '@/lib/db/types'
import { haptic } from '@/lib/haptics'
import { errorMessage } from '@/lib/supabase/client'
import { ars, cn, money, usd } from '@/lib/utils'
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES, signed, toUsd } from './finance-lib'

export type MoneyKind = 'expense' | 'income'

const LAST_ACCOUNT = 'fonos-finanzas-cuenta-'

function remembered(kind: MoneyKind): string {
  try {
    return localStorage.getItem(LAST_ACCOUNT + kind) ?? ''
  } catch {
    return ''
  }
}

/** Sin una cuenta recordada: los gastos del local suelen salir en pesos. */
function fallbackAccount(accounts: AccountBalance[], kind: MoneyKind): AccountBalance | undefined {
  return (kind === 'expense' && accounts.find((a) => a.currency === 'ARS')) || accounts[0]
}

/** «2026-12-12T14:32»: lo que entiende un campo datetime-local, en hora del dispositivo. */
function toLocalInput(ms: number): string {
  const d = new Date(ms)
  const p = (v: number) => String(v).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

export function MovementFormSheet({
  open, onOpenChange, initialKind, openedAt,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  initialKind: MoneyKind
  /** Cuándo se abrió la hoja (ms): la fecha propuesta. */
  openedAt: number
}) {
  const desktop = useIsDesktop()
  const fx = useFxRate()
  const { data: accounts } = useAccounts()
  const actions = useFinanceActions()
  const [kind, setKind] = useState<MoneyKind>(initialKind)
  // Vacío = la de siempre para ese tipo de movimiento (o la primera que sirva).
  const [chosen, setChosen] = useState('')
  const [amount, setAmount] = useState(0)
  const [category, setCategory] = useState('')
  const [description, setDescription] = useState('')
  // null = no la tocó: se guarda con la hora en que confirma.
  const [when, setWhen] = useState<string | null>(null)
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)

  const active = (accounts ?? []).filter((a) => a.is_active)
  const account = active.find((a) => a.id === (chosen || remembered(kind))) ?? fallbackAccount(active, kind)
  const currency = account?.currency ?? 'ARS'
  const expense = kind === 'expense'
  const inUsd = toUsd(amount, currency, fx)
  const short = expense && !!account && amount > account.balance
  const error = !account ? 'Primero hace falta una cuenta.' : amount <= 0 ? 'Poné el monto.' : null

  const save = async () => {
    setTried(true)
    if (error || !account) return haptic('warning')
    setSaving(true)
    const sign = expense ? -1 : 1
    try {
      await actions.addMovement({
        accountId: account.id,
        amount: sign * amount,
        amountUsd: inUsd === null ? null : sign * inUsd,
        fxRate: fx > 0 ? fx : null,
        kind,
        category: category || null,
        description,
        occurredAt: when ? new Date(when).toISOString() : undefined,
      })
      try {
        localStorage.setItem(LAST_ACCOUNT + kind, account.id)
      } catch {
        // modo privado: la próxima vez arranca con la cuenta por defecto
      }
      haptic('success')
      toast.success(expense ? 'Gasto anotado' : 'Ingreso anotado', {
        description: `${signed(sign * amount, currency)} · ${account.name}`,
      })
      onOpenChange(false)
    } catch (err) {
      haptic('warning')
      toast.error(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={expense ? 'Gasto' : 'Ingreso'}
      description={expense ? 'Plata que sale y no es una rendición a un proveedor.' : 'Plata que entra y no es una venta.'}
      footer={
        <>
          {tried && error && (
            <p role="alert" className="mb-2.5 text-center text-[13px] leading-[18px] text-sys-red">
              {error}
            </p>
          )}
          <Button block size="lg" loading={saving} onClick={save}>
            {expense ? 'Anotar gasto' : 'Anotar ingreso'}
          </Button>
        </>
      }
    >
      <div className="space-y-5 pt-1 pb-2">
        <Segmented
          value={kind}
          onChange={(k) => {
            setKind(k)
            // Los rubros de un gasto no son los de un ingreso.
            setCategory('')
          }}
          options={[
            { value: 'expense', label: 'Gasto' },
            { value: 'income', label: 'Ingreso' },
          ]}
        />

        <div>
          <MoneyInput big value={amount} onChange={setAmount} currency={currency} autoFocus={desktop} onEnter={save} />
          <p className="nums mt-2 min-h-[18px] px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
            {short ? (
              <span className={TONE_TEXT.orange}>
                En {account.name} hay {money(account.balance, currency)}: va a quedar en negativo.
              </span>
            ) : currency === 'ARS' && amount > 0 ? (
              inUsd !== null ? `≈ ${usd(inUsd, true)} al dólar de hoy (${ars(fx)})` : 'Sin cotización del dólar: se guarda sólo en pesos.'
            ) : null}
          </p>
        </div>

        <Field label={expense ? 'Sale de' : 'Entra a'}>
          <Select value={account?.id ?? ''} onChange={(e) => setChosen(e.target.value)} disabled={active.length === 0}>
            {active.length === 0 && <option value="">No hay cuentas</option>}
            {active.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {money(a.balance, a.currency)}
              </option>
            ))}
          </Select>
        </Field>

        <Labeled label="Rubro">
          <Chips
            value={category}
            onChange={(c) => setCategory(category === c ? '' : c)}
            options={(expense ? EXPENSE_CATEGORIES : INCOME_CATEGORIES).map((c) => ({ value: c, label: c }))}
          />
        </Labeled>

        <Field label="Detalle" optional>
          <Input
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={expense ? 'Alquiler de diciembre' : 'Seña por un iPhone 17 Pro'}
            autoComplete="off"
          />
        </Field>

        <Field label="Cuándo">
          <Input
            type="datetime-local"
            value={when ?? toLocalInput(openedAt)}
            max={toLocalInput(openedAt + 86_400_000)}
            onChange={(e) => setWhen(e.target.value || null)}
            // En iOS el valor de un campo de fecha viene centrado: acá va a la izquierda, como los demás.
            className={cn('min-w-0 appearance-none [&::-webkit-date-and-time-value]:text-left', when === null && 'text-ink-2')}
          />
        </Field>
      </div>
    </Sheet>
  )
}
