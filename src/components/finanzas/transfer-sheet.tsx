'use client'

// Pasar plata entre cuentas. Si las cuentas son de distinta moneda, es un
// cambio: así se anota la compra (o la venta) de dólares. Se puede escribir la
// cotización o directamente lo que entró: un número calcula al otro.
// La escritura es atómica (RPC transfer_between_accounts): salen dos renglones
// en el libro, uno por cuenta, con el mismo identificador.
//
// La pantalla monta esta hoja con una `key` por apertura: arranca siempre limpia.

import { useState } from 'react'
import { ArrowsLeftRight } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { Button, IconButton } from '@/components/ui/button'
import { Field, Input, MoneyInput, Select } from '@/components/ui/field'
import { Sheet, useIsDesktop } from '@/components/ui/sheet'
import { TONE_TEXT } from '@/components/stock/shared'
import { useAccounts, useFxRate } from '@/lib/data/core'
import { useFinanceActions } from '@/lib/data/stock-finance'
import type { AccountBalance } from '@/lib/db/types'
import { haptic } from '@/lib/haptics'
import { errorMessage } from '@/lib/supabase/client'
import { ars, cn, money, num } from '@/lib/utils'

const round2 = (v: number) => Math.round(v * 100) / 100

/** Lo más común es comprar dólares: sale de la cuenta en pesos con más saldo… */
function defaultFrom(accounts: AccountBalance[]): AccountBalance | undefined {
  const pesos = accounts.filter((a) => a.currency === 'ARS').sort((a, b) => b.balance - a.balance)
  return pesos[0] ?? accounts[0]
}

/** …y entra a la caja en dólares (o, si no hay, a cualquier otra cuenta). */
function defaultTo(accounts: AccountBalance[], from: AccountBalance | undefined): AccountBalance | undefined {
  const others = accounts.filter((a) => a.id !== from?.id)
  return (
    others.find((a) => a.currency !== from?.currency && a.currency === 'USD' && a.kind === 'cash') ??
    others.find((a) => a.currency !== from?.currency) ??
    others[0]
  )
}

export function TransferSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const desktop = useIsDesktop()
  const fx = useFxRate()
  const { data: accounts } = useAccounts()
  const actions = useFinanceActions()
  const [fromId, setFromId] = useState('')
  const [toId, setToId] = useState('')
  const [amountFrom, setAmountFrom] = useState(0)
  // null = la de hoy · null = lo que da la cuenta. Al escribir uno, el otro se recalcula.
  const [rate, setRate] = useState<number | null>(null)
  const [typedTo, setTypedTo] = useState<number | null>(null)
  const [note, setNote] = useState('')
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)

  const active = (accounts ?? []).filter((a) => a.is_active)
  const from = active.find((a) => a.id === fromId) ?? defaultFrom(active)
  const to = active.find((a) => a.id === toId && a.id !== from?.id) ?? defaultTo(active, from)

  const cross = !!from && !!to && from.currency !== to.currency
  // Con pesos de por medio la cotización es «pesos por dólar». Entre USD y USDT, cuánto entra por cada uno que sale.
  const withPesos = cross && (from.currency === 'ARS' || to.currency === 'ARS')
  const effRate = rate ?? (withPesos ? fx : 1)
  const convert = (amount: number, r: number) => (r <= 0 || !from ? 0 : round2(from.currency === 'ARS' ? amount / r : amount * r))
  /** La cotización que resulta de «salió tanto, entró tanto». */
  const rateOf = (out: number, into: number) => (from?.currency === 'ARS' ? out / into : into / out)
  const amountTo = cross ? typedTo ?? convert(amountFrom, effRate) : amountFrom
  const short = !!from && amountFrom > from.balance

  const error =
    active.length < 2 ? 'Hacen falta dos cuentas para pasar plata.'
    : !from || !to ? 'Elegí las dos cuentas.'
    : amountFrom <= 0 ? 'Poné cuánto sale.'
    : amountTo <= 0 ? (withPesos ? 'Falta la cotización del dólar.' : 'Poné cuánto entra.')
    : null

  const resetMath = () => {
    setRate(null)
    setTypedTo(null)
  }

  const save = async () => {
    setTried(true)
    if (error || !from || !to) return haptic('warning')
    setSaving(true)
    try {
      await actions.transfer({ from: from.id, to: to.id, amountFrom, amountTo, note })
      haptic('success')
      toast.success(cross ? 'Cambio anotado' : 'Pase anotado', {
        description: `${from.name} → ${to.name} · ${money(amountTo, to.currency)}`,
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
      title="Pasar entre cuentas"
      description="De una cuenta a otra. Si son de distinta moneda, queda anotado a qué cambio."
      footer={
        <>
          {tried && error && (
            <p role="alert" className="mb-2.5 text-center text-[13px] leading-[18px] text-sys-red">
              {error}
            </p>
          )}
          <Button block size="lg" loading={saving} onClick={save}>
            {from && amountFrom > 0 ? `Pasar ${money(amountFrom, from.currency)}` : 'Pasar'}
          </Button>
        </>
      }
    >
      <div className="space-y-5 pt-1 pb-2">
        <div className="flex items-start gap-1.5">
          <Field label="Sale de" className="flex-1" hint={from ? <span className={cn('nums', short && TONE_TEXT.orange)}>Hay {money(from.balance, from.currency)}</span> : undefined}>
            <Select
              value={from?.id ?? ''}
              onChange={(e) => {
                setFromId(e.target.value)
                // Si eligió la misma que el destino, se dan vuelta.
                if (e.target.value === to?.id && from) setToId(from.id)
                resetMath()
              }}
            >
              {active.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </Field>
          <IconButton
            label="Dar vuelta"
            tone="muted"
            className="mt-[30px] lg:mt-6"
            disabled={!from || !to}
            onClick={() => {
              if (!from || !to) return
              haptic('soft')
              setFromId(to.id)
              setToId(from.id)
              setTypedTo(null)
            }}
          >
            <ArrowsLeftRight size={18} weight="bold" />
          </IconButton>
          <Field label="Entra a" className="flex-1" hint={to ? <span className="nums">Hay {money(to.balance, to.currency)}</span> : undefined}>
            <Select
              value={to?.id ?? ''}
              onChange={(e) => {
                setToId(e.target.value)
                resetMath()
              }}
            >
              {active
                .filter((a) => a.id !== from?.id)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </Select>
          </Field>
        </div>

        <Field label="Cuánto sale">
          <MoneyInput
            big
            value={amountFrom}
            currency={from?.currency ?? 'ARS'}
            autoFocus={desktop}
            onChange={(v) => {
              setAmountFrom(v)
              // Si ya escribió cuánto entró, ese número manda: lo que se ajusta es la cotización.
              if (cross && typedTo !== null && typedTo > 0 && v > 0) setRate(round2(rateOf(v, typedTo)))
            }}
          />
        </Field>

        {cross && (
          <div>
            <div className="grid grid-cols-2 gap-3">
              <Field label={withPesos ? 'Dólar a' : 'Cotización'}>
                <MoneyInput
                  value={effRate}
                  currency={withPesos ? 'ARS' : to.currency}
                  onChange={(v) => {
                    setRate(v)
                    setTypedTo(null)
                  }}
                />
              </Field>
              <Field label="Cuánto entra">
                <MoneyInput
                  value={amountTo}
                  currency={to.currency}
                  onChange={(v) => {
                    setTypedTo(v)
                    // Escribió lo que le dieron: la cotización es la que resulta.
                    if (v > 0 && amountFrom > 0) setRate(round2(rateOf(amountFrom, v)))
                  }}
                />
              </Field>
            </div>
            <p className="nums mt-2 px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
              {withPesos && amountFrom > 0 && amountTo > 0
                ? from.currency === 'ARS'
                  ? `Comprás ${money(amountTo, to.currency)} a $ ${num(effRate)} cada uno.`
                  : `Vendés ${money(amountFrom, from.currency)} a $ ${num(effRate)} cada uno.`
                : withPesos
                  ? rate === null && fx > 0
                    ? `Arranca con el dólar de hoy (${ars(fx)}). Cambialo por el que te hicieron.`
                    : 'Poné la cotización o directamente cuánto entró.'
                  : 'Si no hubo comisión, es uno a uno.'}
            </p>
          </div>
        )}

        <Field label="Nota" optional>
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder={cross ? 'Compra de dólares en la cueva' : 'Depósito de la caja'} autoComplete="off" />
        </Field>
      </div>
    </Sheet>
  )
}
