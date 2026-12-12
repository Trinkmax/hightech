'use client'

// El detalle de un movimiento: de qué cuenta fue, a cuánto estaba el dólar, la
// otra punta si fue un pase y la venta de la que salió. Es la trazabilidad de
// la plata: cada renglón se puede seguir hasta su origen.

import { Receipt } from '@phosphor-icons/react'
import { IconTile, Row } from '@/components/ui/list'
import { Sheet } from '@/components/ui/sheet'
import { Group } from '@/components/stock/shared'
import { useMovements } from '@/lib/data/business'
import { useAccounts } from '@/lib/data/core'
import type { Movement } from '@/lib/db/types'
import { ars, dateTime, usd } from '@/lib/utils'
import { movementMeta, movementTitle, signed } from './finance-lib'
import { Amount, KindIcon } from './parts'

export function MovementSheet({
  movement: m, open, onOpenChange, onSale,
}: {
  movement: Movement | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onSale: (saleId: string) => void
}) {
  const { data: accounts } = useAccounts()
  const { data: all } = useMovements()

  if (!m) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange} title="Movimiento" size="sm">
        <span />
      </Sheet>
    )
  }

  const account = accounts?.find((a) => a.id === m.account_id)
  const currency = account?.currency ?? 'USD'
  // Un pase son dos renglones con el mismo transfer_id: éste y el de la otra cuenta.
  const other = m.transfer_id ? all?.find((x) => x.transfer_id === m.transfer_id && x.id !== m.id) : undefined
  const otherAccount = other ? accounts?.find((a) => a.id === other.account_id) : undefined
  const exchanged = !!otherAccount && otherAccount.currency !== currency
  const title = movementTitle(m)
  const meta = movementMeta(m)

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={meta.label} description={dateTime(m.occurred_at)} size="sm">
      <div className="flex flex-col items-center pt-3 pb-6 text-center">
        <KindIcon movement={m} size={52} />
        <Amount value={m.amount} currency={currency} className="mt-3 font-rounded text-[34px] leading-[41px] font-bold tracking-[-0.02em]" />
        {title !== meta.label && <p className="mt-1 max-w-[30ch] text-[15px] leading-5 text-ink-2 lg:text-[13.5px]">{title}</p>}
      </div>

      <Group>
        <Row title="Cuenta" value={account?.name ?? '—'} />
        {other && otherAccount && (
          <Row title={m.amount < 0 ? 'Pasó a' : 'Vino de'} value={`${otherAccount.name} · ${signed(other.amount, otherAccount.currency)}`} />
        )}
        {m.category && <Row title="Rubro" value={m.category} />}
        {currency === 'ARS' && m.amount_usd !== null && Math.abs(m.amount_usd) > 0 && (
          <Row title="En dólares" value={usd(Math.abs(m.amount_usd))} />
        )}
        {(currency === 'ARS' || exchanged) && !!m.fx_rate && <Row title="Dólar de ese momento" value={ars(m.fx_rate)} />}
      </Group>

      {m.sale_id && (
        <Group className="mt-4">
          <Row
            icon={
              <IconTile color="green">
                <Receipt size={17} weight="fill" />
              </IconTile>
            }
            title={m.amount < 0 ? 'Ver la venta anulada' : 'Ver la venta'}
            onClick={() => onSale(m.sale_id!)}
          />
        </Group>
      )}
    </Sheet>
  )
}
