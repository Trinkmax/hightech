'use client'

// Las piezas que se repiten en Finanzas: el ícono de cada movimiento, su fila,
// el encabezado de un día y los íconos de las cuentas y de los medios de pago.

import { memo, type CSSProperties, type ReactNode } from 'react'
import { IconTile } from '@/components/ui/list'
import type { Account, AccountBalance, Movement, SalePayment } from '@/lib/db/types'
import { cn, dateTime, hora } from '@/lib/utils'
import { TONE_TEXT } from '@/components/stock/shared'
import { ACCOUNT_KIND, METHOD, movementMeta, movementTitle, signed } from './finance-lib'

/** El ícono redondo de un movimiento: el color dice qué fue (venta, gasto, rendición, pase, ajuste). */
export function KindIcon({ movement, size = 36 }: { movement: Pick<Movement, 'kind' | 'amount'>; size?: number }) {
  const meta = movementMeta(movement)
  const IconCmp = meta.icon
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-full"
      style={{
        width: size,
        height: size,
        background: `color-mix(in srgb, var(--${meta.color}) 15%, transparent)`,
        color: `color-mix(in srgb, var(--${meta.color}) 84%, var(--ink))`,
      }}
    >
      <IconCmp size={Math.round(size * 0.5)} weight="bold" />
    </span>
  )
}

/** Un monto con signo en la moneda de la cuenta: verde lo que entra, tinta lo que sale. */
export function Amount({ value, currency, className }: { value: number; currency: string; className?: string }) {
  return <span className={cn('nums', value > 0 ? TONE_TEXT.green : 'text-ink', className)}>{signed(value, currency)}</span>
}

const ROW_INSET = { '--row-inset': '64px' } as CSSProperties

export const MovementRow = memo(function MovementRow({
  movement: m, account, standalone, onOpen,
}: {
  movement: Movement
  account: AccountBalance | undefined
  /** En el historial de una cuenta: no se repite su nombre y, como no hay encabezado de día, lleva la fecha. */
  standalone?: boolean
  onOpen?: (movement: Movement) => void
}) {
  const title = movementTitle(m)
  const detail = [
    !standalone && account?.name,
    standalone ? dateTime(m.occurred_at) : hora(m.occurred_at),
    m.category && m.category !== title ? m.category : null,
  ]
    .filter(Boolean)
    .join(' · ')
  const body = (
    <>
      <KindIcon movement={m} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[16px] leading-[21px] lg:text-[14px] lg:leading-5">{title}</span>
        <span className="mt-px block truncate text-[13px] leading-[18px] text-ink-2 lg:text-[12px] lg:leading-4">{detail}</span>
      </span>
      <Amount
        value={m.amount}
        currency={account?.currency ?? 'USD'}
        className="shrink-0 text-right text-[16px] leading-[21px] font-semibold lg:text-[14px] lg:leading-5"
      />
    </>
  )
  const cls = 'flex w-full items-center gap-3 px-4 py-2.5 text-left lg:py-2'
  if (!onOpen) {
    return (
      <div className={cls} style={ROW_INSET}>
        {body}
      </div>
    )
  }
  return (
    <button
      type="button"
      onClick={() => onOpen(m)}
      style={ROW_INSET}
      className={cn(cls, 'outline-offset-[-2px] transition-colors duration-150 active:bg-fill-4 hoverable:hover:bg-fill-4')}
    >
      {body}
    </button>
  )
})

/** El encabezado de un día: a la izquierda la fecha, a la derecha el resumen (baja de renglón si no entra). */
export function DayHeader({ label, children }: { label: string; children?: ReactNode }) {
  return (
    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-4 lg:px-1">
      <h2 className="t-headline lg:text-[14px] lg:leading-5">{label}</h2>
      {children && <p className="nums ml-auto text-right text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">{children}</p>}
    </div>
  )
}

/** El cuadradito de una cuenta: el ícono según el tipo, con el color que eligió el local. */
export function AccountTile({ account, size = 34 }: { account: Pick<Account, 'kind' | 'color'>; size?: number }) {
  const IconCmp = (ACCOUNT_KIND[account.kind] ?? ACCOUNT_KIND.cash).icon
  return (
    <IconTile color={account.color || 'blue'} size={size}>
      <IconCmp size={Math.round(size * 0.56)} weight="fill" />
    </IconTile>
  )
}

/** Con qué se pagó una venta, en íconos (uno por medio, sin repetir). */
export function MethodIcons({ payments, className }: { payments: SalePayment[]; className?: string }) {
  const methods = [...new Set(payments.map((p) => p.method))]
  if (methods.length === 0) return null
  return (
    <span className={cn('inline-flex shrink-0 items-center gap-1 text-ink-2', className)}>
      {methods.map((m) => {
        const IconCmp = (METHOD[m] ?? METHOD.other).icon
        return <IconCmp key={m} size={15} alt={(METHOD[m] ?? METHOD.other).label} />
      })}
    </span>
  )
}
