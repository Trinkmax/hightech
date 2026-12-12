'use client'

// Movimientos: el libro de todas las cuentas. Cada venta, gasto, rendición y
// pase es un renglón; agrupados por día, con el neto del día por moneda.

import { useMemo } from 'react'
import { CaretDown, Check, Receipt, Wallet, WarningCircle } from '@phosphor-icons/react'
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Chips } from '@/components/ui/controls'
import { Empty, SkeletonRows } from '@/components/ui/list'
import { useReveal } from '@/components/stock/shared'
import { useNow } from '@/lib/app/now'
import { useMovements } from '@/lib/data/business'
import { useAccounts } from '@/lib/data/core'
import type { AccountBalance, Movement } from '@/lib/db/types'
import { errorMessage } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'
import { groupByDay, netByCurrency, signed, takeRows, type DayGroup, type MovementFilter } from './finance-lib'
import { DayHeader, MovementRow } from './parts'

const KINDS: { value: MovementFilter; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'sale', label: 'Ventas' },
  { value: 'expense', label: 'Gastos' },
  { value: 'income', label: 'Ingresos' },
  { value: 'settlement', label: 'Rendiciones' },
  { value: 'transfer', label: 'Pases' },
]

/** Los filtros: de qué cuenta (un menú) y qué tipo de movimiento (chips), en un solo renglón. */
export function MovementFilters({
  kind, onKind, accountId, onAccount,
}: {
  kind: MovementFilter
  onKind: (k: MovementFilter) => void
  accountId: string | null
  onAccount: (id: string | null) => void
}) {
  const { data: accounts } = useAccounts()
  const selected = accounts?.find((a) => a.id === accountId)
  return (
    <div className="flex items-center gap-2">
      <Menu
        align="start"
        trigger={
          <button
            type="button"
            aria-label={selected ? `Cuenta: ${selected.name}. Cambiar` : 'Filtrar por cuenta'}
            className={cn(
              'pressable flex h-[34px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[15px] leading-none font-medium whitespace-nowrap transition-[background-color,color] duration-200 lg:h-8 lg:px-3 lg:text-[13px]',
              selected ? 'bg-ink text-canvas' : 'bg-fill-3 text-ink-2 hoverable:hover:text-ink',
            )}
          >
            {selected ? (
              <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: `var(--${selected.color})` }} />
            ) : (
              <Wallet size={16} />
            )}
            <span className="max-w-[128px] truncate">{selected ? selected.name : 'Cuentas'}</span>
            <CaretDown size={12} weight="bold" className="opacity-70" />
          </button>
        }
      >
        <MenuItem checked={!selected} icon={!selected ? <Check size={16} weight="bold" /> : undefined} onSelect={() => onAccount(null)}>
          Todas las cuentas
        </MenuItem>
        <MenuSeparator />
        {(accounts ?? []).map((a) => (
          <MenuItem
            key={a.id}
            checked={a.id === accountId}
            icon={a.id === accountId ? <Check size={16} weight="bold" /> : undefined}
            onSelect={() => onAccount(a.id)}
          >
            {a.name}
          </MenuItem>
        ))}
      </Menu>
      {/* Los chips arrancan pegados al menú (sin el sangrado izquierdo) y se desvanecen al pasar por debajo. */}
      <Chips
        className="ml-0 min-w-0 flex-1 pl-3 [mask-image:linear-gradient(90deg,transparent,#000_12px,#000_calc(100%-16px),transparent)]"
        value={kind}
        onChange={(v) => onKind(kind === v ? 'all' : v)}
        options={KINDS}
      />
    </div>
  )
}

type Day = DayGroup<Movement> & { net: { currency: string; amount: number }[] }

function MovementList({
  groups, total, accounts, onOpen,
}: {
  groups: Day[]
  total: number
  accounts: Map<string, AccountBalance>
  onOpen: (m: Movement) => void
}) {
  const { count, sentinel } = useReveal(total)
  const shown = takeRows(groups, count)
  return (
    <div className="space-y-6 lg:space-y-5">
      {shown.map((g) => (
        <section key={g.key}>
          <DayHeader label={g.label}>{g.net.map((n) => signed(n.amount, n.currency)).join(' · ')}</DayHeader>
          <div className="card rows overflow-hidden">
            {g.rows.map((m) => (
              <MovementRow key={m.id} movement={m} account={accounts.get(m.account_id)} onOpen={onOpen} />
            ))}
          </div>
        </section>
      ))}
      {sentinel}
    </div>
  )
}

export function MovementsView({
  kind, accountId, onOpen, onExpense, onClear,
}: {
  kind: MovementFilter
  accountId: string | null
  onOpen: (m: Movement) => void
  onExpense: () => void
  onClear: () => void
}) {
  const movements = useMovements()
  const { data: accounts } = useAccounts()
  const byId = useMemo(() => new Map((accounts ?? []).map((a) => [a.id, a])), [accounts])
  // «Hoy» y «Ayer» salen del reloj de la pantalla; la lista sólo se reagrupa cuando cambia el día.
  const midnight = new Date(useNow(60_000)).setHours(0, 0, 0, 0)

  const all = movements.data
  const { groups, total } = useMemo(() => {
    const rows = (all ?? []).filter((m) => (kind === 'all' || m.kind === kind) && (!accountId || m.account_id === accountId))
    const days: Day[] = groupByDay(rows, (m) => m.occurred_at, new Date(midnight)).map((g) => ({
      ...g,
      // El neto es del día completo, aunque todavía no se hayan dibujado todas sus filas.
      net: netByCurrency(g.rows, (id) => byId.get(id)?.currency),
    }))
    return { groups: days, total: rows.length }
  }, [all, kind, accountId, byId, midnight])

  if (movements.isPending) {
    return (
      <div aria-hidden className="space-y-6">
        {[5, 4].map((rows) => (
          <div key={rows}>
            <span className="skeleton mb-3 ml-4 block h-4 w-28 lg:ml-1" />
            <div className="card overflow-hidden py-1">
              <SkeletonRows rows={rows} />
            </div>
          </div>
        ))}
      </div>
    )
  }

  if (!all) {
    return (
      <Empty
        icon={<WarningCircle size={30} />}
        title="No pudimos cargar los movimientos"
        text={errorMessage(movements.error)}
        action={
          <Button variant="gray" onClick={() => void movements.refetch()}>
            Reintentar
          </Button>
        }
      />
    )
  }

  if (all.length === 0) {
    return (
      <Empty
        icon={<Receipt size={30} />}
        title="Todavía no hay movimientos"
        text="Acá queda anotado cada peso que entra o sale: ventas, gastos, rendiciones a proveedores y pases entre cuentas."
        action={<Button onClick={onExpense}>Anotar un gasto</Button>}
      />
    )
  }

  if (total === 0) {
    return (
      <Empty
        icon={<Receipt size={30} />}
        title="Nada con ese filtro"
        text="No hay movimientos de ese tipo en esa cuenta entre los últimos cargados."
        action={
          <Button variant="gray" onClick={onClear}>
            Ver todos
          </Button>
        }
      />
    )
  }

  return (
    <>
      {/* key: al cambiar el filtro, la lista vuelve a arrancar por la primera tanda. */}
      <MovementList key={`${kind}|${accountId ?? ''}`} groups={groups} total={total} accounts={byId} onOpen={onOpen} />
      {all.length >= 400 && (
        <p className="mt-5 px-4 text-center text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
          Se ven los últimos 400 movimientos. Para ir más atrás en una cuenta, abrila desde Resumen.
        </p>
      )}
    </>
  )
}
