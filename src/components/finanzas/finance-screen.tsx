'use client'

// Finanzas: tres vistas de la misma plata. Resumen (cuánto hay y dónde está),
// Movimientos (el libro, renglón por renglón) y Ventas (el historial).
// La vista vive en la URL (?v=): se puede volver a ella o llegar por un link.

import { useCallback, useLayoutEffect, useState } from 'react'
import { ArrowDownLeft, ArrowsLeftRight, ArrowUpRight, Plus, Wallet } from '@phosphor-icons/react'
import { Screen } from '@/components/shell/screen'
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/bits'
import { GlassButton } from '@/components/ui/button'
import { Segmented } from '@/components/ui/controls'
import { SearchField } from '@/components/ui/field'
import { useSheet } from '@/components/stock/shared'
import { useOrg } from '@/lib/app/providers'
import { useUrlState } from '@/lib/app/url'
import type { Movement } from '@/lib/db/types'
import { NewAccountSheet } from './account-form'
import { AccountSheet } from './account-sheet'
import type { MovementFilter } from './finance-lib'
import { MovementFormSheet, type MoneyKind } from './movement-form-sheet'
import { MovementSheet } from './movement-sheet'
import { MovementFilters, MovementsView } from './movements-view'
import { SaleSheet } from './sale-sheet'
import { SalesView } from './sales-view'
import { SummaryView } from './summary-view'
import { TransferSheet } from './transfer-sheet'

type View = 'resumen' | 'movimientos' | 'ventas'

const VIEWS: { value: View; label: string }[] = [
  { value: 'resumen', label: 'Resumen' },
  { value: 'movimientos', label: 'Movimientos' },
  { value: 'ventas', label: 'Ventas' },
]

/** Lo que tarda en irse el menú de «+»: la hoja sube después, sin pisarle el foco (como en iOS). */
const MENU_OUT = 140
/** Al pasar de una hoja a otra, la segunda espera a que la primera empiece a irse. */
const SHEET_SWAP = 180

function viewFromUrl(): View {
  if (typeof window === 'undefined') return 'resumen'
  const v = new URLSearchParams(window.location.search).get('v')
  return v === 'movimientos' || v === 'ventas' ? v : 'resumen'
}

/**
 * La vista sale de la URL (?v=) y vuelve a ella con replaceState (sin
 * useSearchParams, que obligaría a suspender la pantalla al prerenderizar).
 * Se lee dos veces a propósito: en el primer render, así reabrir la app en
 * /finanzas?v=ventas muestra Ventas de entrada; y antes de pintar, porque al
 * llegar por un link de la app Next pone la URL nueva recién al confirmar el
 * render. `params` avisa de los cambios que vienen de afuera (atrás/adelante).
 */
function useView(): [View, (v: View) => void] {
  const { params, replace } = useUrlState()
  const [view, setView] = useState<View>(viewFromUrl)
  useLayoutEffect(() => {
    const sync = () => setView(viewFromUrl())
    sync()
  }, [params])
  const change = useCallback(
    (v: View) => {
      setView(v)
      replace({ v: v === 'resumen' ? null : v })
    },
    [replace],
  )
  return [view, change]
}

export function FinanceScreen() {
  const { isAdmin } = useOrg()
  const [view, setView] = useView()

  // Los filtros quedan aunque se cambie de vista: al volver, la lista está como se la dejó.
  const [kind, setKind] = useState<MovementFilter>('all')
  const [accountId, setAccountId] = useState<string | null>(null)
  const [query, setQuery] = useState('')

  const money = useSheet<{ kind: MoneyKind; at: number }>()
  const transfer = useSheet()
  const newAccount = useSheet()
  const account = useSheet<string>()
  const movement = useSheet<Movement>()
  const sale = useSheet<string>()

  // Next deja la pantalla montada al navegar (Activity): que no vuelva con una hoja abierta.
  const closers = [money.close, transfer.close, newAccount.close, account.close, movement.close, sale.close]
  const [closeMoney, closeTransfer, closeNewAccount, closeAccount, closeMovement, closeSale] = closers
  useLayoutEffect(
    () => () => {
      closeMoney()
      closeTransfer()
      closeNewAccount()
      closeAccount()
      closeMovement()
      closeSale()
    },
    [closeMoney, closeTransfer, closeNewAccount, closeAccount, closeMovement, closeSale],
  )

  const showMoney = money.show
  const openExpense = useCallback(() => showMoney({ kind: 'expense', at: Date.now() }), [showMoney])
  const openIncome = useCallback(() => showMoney({ kind: 'income', at: Date.now() }), [showMoney])
  const later = (fn: () => void) => () => window.setTimeout(fn, MENU_OUT)

  const showSale = sale.show
  const fromMovementToSale = useCallback(
    (saleId: string) => {
      closeMovement()
      window.setTimeout(() => showSale(saleId), SHEET_SWAP)
    },
    [closeMovement, showSale],
  )

  const seeAccountMovements = useCallback(
    (id: string) => {
      setAccountId(id)
      setKind('all')
      setView('movimientos')
      window.scrollTo({ top: 0 })
    },
    [setView],
  )

  return (
    <Screen
      title="Finanzas"
      trailing={
        <Menu
          trigger={
            <GlassButton tinted label="Anotar un movimiento">
              <Plus size={22} weight="bold" />
            </GlassButton>
          }
        >
          <MenuItem icon={<ArrowUpRight size={18} />} onSelect={later(openExpense)}>
            Gasto
          </MenuItem>
          <MenuItem icon={<ArrowDownLeft size={18} />} onSelect={later(openIncome)}>
            Ingreso
          </MenuItem>
          <MenuItem icon={<ArrowsLeftRight size={18} />} onSelect={later(() => transfer.show())}>
            Pasar entre cuentas
          </MenuItem>
          {isAdmin && (
            <>
              <MenuSeparator />
              <MenuItem icon={<Wallet size={18} />} onSelect={later(() => newAccount.show())}>
                Nueva cuenta
              </MenuItem>
            </>
          )}
        </Menu>
      }
      toolbar={
        <div className="space-y-3">
          <Segmented className="lg:w-[380px]" value={view} onChange={setView} options={VIEWS} />
          {view === 'movimientos' && <MovementFilters kind={kind} onKind={setKind} accountId={accountId} onAccount={setAccountId} />}
          {view === 'ventas' && (
            <SearchField value={query} onChange={setQuery} placeholder="Cliente, producto o número de venta" className="lg:w-[380px]" />
          )}
        </div>
      }
    >
      {/* key: cada vista entra con un fundido corto. */}
      <div key={view} className="animate-fade">
        {view === 'resumen' ? (
          <SummaryView
            onAccount={account.show}
            onExpense={openExpense}
            onIncome={openIncome}
            onTransfer={() => transfer.show()}
            onNewAccount={() => newAccount.show()}
          />
        ) : view === 'movimientos' ? (
          <MovementsView
            kind={kind}
            accountId={accountId}
            onOpen={movement.show}
            onExpense={openExpense}
            onClear={() => {
              setKind('all')
              setAccountId(null)
            }}
          />
        ) : (
          <SalesView query={query} onOpen={sale.show} onClear={() => setQuery('')} />
        )}
      </div>

      {/* Los formularios llevan `key`: cada apertura arranca limpia. */}
      <MovementFormSheet
        key={`gasto-${money.key}`}
        open={money.open}
        onOpenChange={money.onOpenChange}
        initialKind={money.data?.kind ?? 'expense'}
        openedAt={money.data?.at ?? 0}
      />
      <TransferSheet key={`pase-${transfer.key}`} open={transfer.open} onOpenChange={transfer.onOpenChange} />
      <NewAccountSheet key={`cuenta-${newAccount.key}`} open={newAccount.open} onOpenChange={newAccount.onOpenChange} />
      <AccountSheet
        key={`detalle-${account.key}`}
        accountId={account.data}
        open={account.open}
        onOpenChange={account.onOpenChange}
        onSeeAll={seeAccountMovements}
      />
      <MovementSheet movement={movement.data} open={movement.open} onOpenChange={movement.onOpenChange} onSale={fromMovementToSale} />
      <SaleSheet saleId={sale.data} open={sale.open} onOpenChange={sale.onOpenChange} />
    </Screen>
  )
}
