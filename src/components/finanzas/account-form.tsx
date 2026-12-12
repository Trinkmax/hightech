'use client'

// Los campos de una cuenta (los comparten «Nueva cuenta» y «Editar cuenta») y
// la hoja de alta. Crear y editar cuentas es cosa de dueño y administradores:
// si la base lo rechaza, se muestra el porqué en castellano.

import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/controls'
import { Field, Input, MoneyInput } from '@/components/ui/field'
import { Sheet, useIsDesktop } from '@/components/ui/sheet'
import { Labeled } from '@/components/stock/shared'
import { useFinanceActions, type AccountInput } from '@/lib/data/stock-finance'
import type { Account, Currency, SysColor } from '@/lib/db/types'
import { haptic } from '@/lib/haptics'
import { errorMessage } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'
import { ACCOUNT_COLORS, transferLabels } from './finance-lib'

export interface AccountDraft {
  name: string
  kind: Account['kind']
  currency: Currency
  color: SysColor
  holder: string
  alias: string
  cbu: string
  opening: number
}

export const emptyAccount = (): AccountDraft => ({
  name: '', kind: 'cash', currency: 'ARS', color: 'blue', holder: '', alias: '', cbu: '', opening: 0,
})

export const draftOf = (a: Account): AccountDraft => ({
  name: a.name, kind: a.kind, currency: a.currency, color: a.color, holder: a.holder ?? '', alias: a.alias ?? '',
  cbu: a.cbu ?? '', opening: Number(a.opening_balance) || 0,
})

export function accountError(d: AccountDraft): string | null {
  if (d.name.trim().length < 2) return 'Ponele un nombre a la cuenta.'
  if (d.kind !== 'cash' && d.kind !== 'crypto' && d.cbu && d.cbu.length !== 22) return `El ${transferLabels(d.kind).cbu} tiene 22 números.`
  return null
}

/** Lo que se guarda: el efectivo no tiene alias ni CBU, y una cripto sólo tiene dirección. */
export function accountInput(d: AccountDraft): AccountInput {
  const digital = d.kind !== 'cash'
  return {
    name: d.name.trim(),
    kind: d.kind,
    currency: d.currency,
    color: d.color,
    holder: (digital && d.holder.trim()) || null,
    alias: (digital && d.alias.trim()) || null,
    cbu: (d.kind === 'bank' || d.kind === 'wallet' ? d.cbu.trim() : '') || null,
    opening_balance: d.opening,
  }
}

const COLOR_NAME: Record<SysColor, string> = {
  green: 'Verde', mint: 'Menta', teal: 'Verde azulado', cyan: 'Celeste', blue: 'Azul', indigo: 'Índigo', purple: 'Violeta',
  pink: 'Rosa', red: 'Rojo', orange: 'Naranja', yellow: 'Amarillo', brown: 'Marrón', gray: 'Gris',
}

export function AccountFields({
  d, patch, lockCurrency, autoFocus,
}: {
  d: AccountDraft
  patch: (changes: Partial<AccountDraft>) => void
  /** La cuenta ya tiene movimientos en su moneda: cambiarla los dejaría sin sentido. */
  lockCurrency?: boolean
  autoFocus?: boolean
}) {
  const labels = transferLabels(d.kind)
  return (
    <div className="space-y-5 pt-1 pb-2">
      <Field label="Nombre">
        <Input
          value={d.name}
          onChange={(e) => patch({ name: e.target.value })}
          placeholder="Mercado Pago, Efectivo USD, Banco…"
          autoComplete="off"
          autoFocus={autoFocus}
        />
      </Field>

      <Labeled label="Qué es">
        <Segmented
          value={d.kind}
          onChange={(kind) =>
            // Una cuenta cripto en pesos no existe: pasa sola a USDT (y vuelve a pesos si deja de serlo).
            patch({
              kind,
              ...(lockCurrency ? {} : kind === 'crypto' ? { currency: 'USDT' as Currency } : d.currency === 'USDT' ? { currency: 'ARS' as Currency } : {}),
            })
          }
          options={[
            { value: 'cash', label: 'Efectivo' },
            { value: 'bank', label: 'Banco' },
            { value: 'wallet', label: 'Billetera' },
            { value: 'crypto', label: 'Cripto' },
          ]}
        />
      </Labeled>

      <Labeled
        label="Moneda"
        hint={lockCurrency ? 'No se puede cambiar: la cuenta ya tiene movimientos en esta moneda.' : undefined}
      >
        <div className={cn(lockCurrency && 'pointer-events-none opacity-50')} aria-disabled={lockCurrency || undefined}>
          <Segmented
            value={d.currency}
            onChange={(currency) => patch({ currency })}
            options={[
              { value: 'ARS', label: 'Pesos' },
              { value: 'USD', label: 'Dólares' },
              { value: 'USDT', label: 'USDT' },
            ]}
          />
        </div>
      </Labeled>

      <Labeled label="Color">
        <div className="-mx-1 flex flex-wrap">
          {ACCOUNT_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              aria-label={COLOR_NAME[c]}
              aria-pressed={d.color === c}
              onClick={() => {
                haptic('soft')
                patch({ color: c })
              }}
              className="pressable grid size-11 place-items-center rounded-full lg:size-9"
            >
              {/* El elegido lleva un aro de su color, separado por la superficie (como el selector de iOS). */}
              <span
                className={cn(
                  'block size-7 rounded-full transition-shadow duration-200 ease-[var(--ease-out)] lg:size-6',
                  d.color === c && 'shadow-[0_0_0_2.5px_var(--surface),0_0_0_4.5px_currentColor]',
                )}
                style={{ background: `var(--${c})`, color: `var(--${c})` }}
              />
            </button>
          ))}
        </div>
      </Labeled>

      {d.kind !== 'cash' && (
        <>
          <Field label={labels.alias} optional hint={d.kind === 'crypto' ? undefined : 'Es lo que se le pasa al cliente para que transfiera.'}>
            <Input
              value={d.alias}
              onChange={(e) => patch({ alias: e.target.value })}
              placeholder={d.kind === 'crypto' ? 'T…' : 'mi.local.mp'}
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
            />
          </Field>
          {d.kind !== 'crypto' && (
            <Field label={labels.cbu} optional>
              <Input
                value={d.cbu}
                onChange={(e) => patch({ cbu: e.target.value.replace(/\D/g, '').slice(0, 22) })}
                placeholder="22 números"
                inputMode="numeric"
                autoComplete="off"
                className="font-mono tracking-[-0.01em]"
              />
            </Field>
          )}
          <Field label="Titular" optional>
            <Input value={d.holder} onChange={(e) => patch({ holder: e.target.value })} placeholder="A nombre de quién está" autoComplete="off" />
          </Field>
        </>
      )}

      <Field label="Saldo inicial" hint="Con cuánta plata arranca la cuenta en fonOS. Después el saldo se mueve solo con cada venta, gasto o pase.">
        <MoneyInput value={d.opening} onChange={(opening) => patch({ opening })} currency={d.currency} />
      </Field>
    </div>
  )
}

/** Guarda una cuenta y avisa. Devuelve si salió bien. */
export function useSaveAccount() {
  const actions = useFinanceActions()
  const [saving, setSaving] = useState(false)
  const save = async (id: string | null, d: AccountDraft): Promise<boolean> => {
    setSaving(true)
    try {
      await actions.saveAccount(id, accountInput(d))
      haptic('success')
      toast.success(id ? 'Cuenta actualizada' : `Cuenta «${d.name.trim()}» creada`)
      return true
    } catch (err) {
      haptic('warning')
      // Sin permiso (RLS) llega 42501: errorMessage lo dice en castellano y acá se explica a quién pedírselo.
      const denied = (err as { code?: string } | null)?.code === '42501'
      toast.error(errorMessage(err), denied ? { description: 'Las cuentas las crea y edita el dueño o un administrador.' } : undefined)
      return false
    } finally {
      setSaving(false)
    }
  }
  return { save, saving }
}

/** Nueva cuenta. La pantalla la monta con una `key` por apertura: arranca siempre vacía. */
export function NewAccountSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const desktop = useIsDesktop()
  const [d, setD] = useState(emptyAccount)
  const [tried, setTried] = useState(false)
  const { save, saving } = useSaveAccount()
  const error = accountError(d)

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Nueva cuenta"
      description="Un lugar donde guardás plata: una caja, el banco, una billetera."
      footer={
        <>
          {tried && error && (
            <p role="alert" className="mb-2.5 text-center text-[13px] leading-[18px] text-sys-red">
              {error}
            </p>
          )}
          <Button
            block
            size="lg"
            loading={saving}
            onClick={async () => {
              setTried(true)
              if (error) return haptic('warning')
              if (await save(null, d)) onOpenChange(false)
            }}
          >
            Crear cuenta
          </Button>
        </>
      }
    >
      <AccountFields d={d} patch={(changes) => setD((prev) => ({ ...prev, ...changes }))} autoFocus={desktop} />
    </Sheet>
  )
}
