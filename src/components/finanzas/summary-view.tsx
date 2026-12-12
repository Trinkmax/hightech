'use client'

// Resumen de Finanzas: cuánta plata hay (por moneda, por cuenta y todo junto en
// dólares), las acciones de todos los días y tres datos para el dueño: cuánto
// se les debe a los proveedores, cuánto dejó el mes y en qué se fue la plata.

import Link from 'next/link'
import { memo, useEffect, useState, type ReactNode } from 'react'
import {
  ArrowDownLeft, ArrowsLeftRight, ArrowUpRight, CaretRight, Check, Copy, Plus, Storefront, TrendUp, Truck, Wallet, WarningCircle,
} from '@phosphor-icons/react'
import { toast } from 'sonner'
import { AnimatedNumber } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Empty, IconTile, Section } from '@/components/ui/list'
import { copyText, TONE_TEXT, useFlash } from '@/components/stock/shared'
import { useNow } from '@/lib/app/now'
import { useOrg } from '@/lib/app/providers'
import { useSuppliers } from '@/lib/data/business'
import { useAccounts, useDashboard, useFxRate } from '@/lib/data/core'
import { useMonthExpenses } from '@/lib/data/stock-finance'
import type { AccountBalance, Movement } from '@/lib/db/types'
import { haptic } from '@/lib/haptics'
import { errorMessage } from '@/lib/supabase/client'
import { ars, cn, money, num, plural, timeAgo, usd } from '@/lib/utils'
import { ACCOUNT_KIND, CURRENCY_TITLE, holdings, toUsd, transferText, type Holdings } from './finance-lib'
import { AccountTile } from './parts'

const whole = (v: number) => num(Math.round(v))

// ── Lo que tenés ─────────────────────────────────────────────────────────────
/** Qué parte del total hay en cada cuenta. Las tarjetas de abajo (mismo color, mismo orden) dicen cuánto. */
function BreakdownBar({ parts }: { parts: Holdings['parts'] }) {
  const total = parts.reduce((s, p) => s + p.usd, 0)
  return (
    <div
      role="img"
      aria-label={
        total > 0
          ? `Reparto por cuenta: ${parts.map((p) => `${p.name} ${Math.round((p.usd / total) * 100)} %`).join(', ')}`
          : 'Sin saldo en las cuentas'
      }
      className="mt-4 flex h-2.5 gap-[2px] overflow-hidden rounded-full"
    >
      {total <= 0 ? (
        <span className="h-full flex-1 rounded-full bg-fill-3" />
      ) : (
        parts.map((p) => (
          <span
            key={p.id}
            title={`${p.name}: ${usd(Math.round(p.usd))} · ${Math.round((p.usd / total) * 100)} %`}
            className="h-full min-w-[3px] basis-0 rounded-[3px] transition-[flex-grow] duration-500 ease-[var(--ease-out)]"
            style={{ flexGrow: p.usd, background: `var(--${p.color})` }}
          />
        ))
      )}
    </div>
  )
}

// El total «cuenta» desde cero una sola vez por visita; al volver de otra pestaña ya aparece puesto.
let introPlayed = false

function Hero({ accounts, fx }: { accounts: AccountBalance[] | undefined; fx: number }) {
  const [intro] = useState(() => !introPlayed)
  const ready = !!accounts
  useEffect(() => {
    if (ready) introPlayed = true
  }, [ready])
  if (!accounts) {
    return (
      <section aria-hidden className="card p-5 lg:p-6">
        <span className="skeleton block h-3.5 w-28" />
        <span className="skeleton mt-3 block h-11 w-52" />
        <span className="skeleton mt-5 block h-2.5 w-full !rounded-full" />
        <span className="skeleton mt-5 block h-4 w-full" />
        <span className="skeleton mt-2.5 block h-4 w-full" />
      </section>
    )
  }
  const h = holdings(accounts, fx)
  return (
    <section className="card p-5 lg:p-6">
      <p className="text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">Tenés en total</p>
      <p className="mt-1 flex items-baseline gap-2 font-rounded">
        <span className="text-[22px] leading-7 font-semibold text-ink-2 lg:text-[20px]">{h.totalUsd < 0 ? '−USD' : 'USD'}</span>
        <AnimatedNumber
          intro={intro}
          value={Math.abs(h.totalUsd)}
          format={whole}
          className="text-[48px] leading-[52px] font-bold tracking-[-0.03em] lg:text-[44px] lg:leading-[48px]"
        />
      </p>
      <p className="mt-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
        {h.missingFx
          ? 'Todavía no hay cotización del dólar: los pesos no están sumados.'
          : fx > 0
            ? `Los pesos, al dólar de hoy (${ars(fx)}).`
            : 'Sumando todas las cuentas.'}
      </p>

      <BreakdownBar parts={h.parts} />

      {/* En el celular, un renglón por moneda (los números a la derecha, sin cortarse); en la compu, columnas. */}
      {h.byCurrency.length > 0 && (
        <dl className="mt-4 space-y-1.5 lg:grid lg:auto-cols-fr lg:grid-flow-col lg:gap-6 lg:space-y-0">
          {h.byCurrency.map((c) => (
            <div key={c.currency} className="flex items-baseline justify-between gap-3 lg:block">
              <dt className="shrink-0 text-[14px] leading-5 text-ink-2 lg:text-[12px] lg:leading-4">{CURRENCY_TITLE[c.currency]}</dt>
              <dd className="flex min-w-0 items-baseline justify-end gap-2 lg:mt-0.5 lg:flex-col-reverse lg:items-start lg:gap-0">
                {c.currency === 'ARS' && c.usd !== null && (
                  <span className="nums truncate text-[12px] leading-4 text-ink-2">≈ {usd(Math.round(c.usd))}</span>
                )}
                <span className={cn('nums font-rounded text-[17px] leading-[22px] font-semibold tracking-[-0.01em]', c.amount < 0 && TONE_TEXT.red)}>
                  {money(c.amount, c.currency)}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}

// ── Cuentas ──────────────────────────────────────────────────────────────────
const ZONE = 'outline-offset-[-2px] transition-colors duration-150 active:bg-fill-4 hoverable:hover:bg-fill-4'

const AccountCard = memo(function AccountCard({
  account: a, now, onOpen,
}: {
  account: AccountBalance
  /** El reloj de la pantalla (useNow), para «hace 2 h». */
  now: number
  onOpen: (id: string) => void
}) {
  const text = transferText(a)
  const [copied, flash] = useFlash(1500)

  const copy = async () => {
    if (!text) return
    if (!(await copyText(text))) return toast.error('No se pudo copiar')
    haptic('success')
    flash()
    // El aviso muestra exactamente lo que quedó en el portapapeles.
    toast.success(`Datos de ${a.name} copiados`, { description: text })
  }

  return (
    // Dos zonas: arriba abre la cuenta; abajo, un toque copia a qué cuenta se transfiere.
    <div className={cn('card flex min-w-0 flex-col overflow-hidden', !a.is_active && 'opacity-60')}>
      <button type="button" onClick={() => onOpen(a.id)} className={cn('flex min-w-0 flex-1 flex-col items-start p-4 pb-3.5 text-left', ZONE)}>
        <span className="flex w-full items-center justify-between gap-2">
          <AccountTile account={a} />
          <span className="text-[11.5px] leading-4 font-semibold tracking-[0.02em] text-ink-3">{a.is_active ? a.currency : 'Inactiva'}</span>
        </span>
        <span className="mt-3 block w-full truncate text-[15px] leading-5 text-ink-2 lg:text-[13px] lg:leading-[18px]">{a.name}</span>
        <span
          className={cn(
            'nums mt-0.5 block w-full truncate font-rounded text-[21px] leading-[26px] font-semibold tracking-[-0.02em] lg:text-[20px]',
            a.balance < 0 && TONE_TEXT.red,
          )}
        >
          {money(a.balance, a.currency)}
        </span>
        {!text && (
          <span className="mt-1 block w-full truncate text-[12px] leading-4 text-ink-3">
            {ACCOUNT_KIND[a.kind]?.label ?? 'Cuenta'}
            {a.last_movement_at ? ` · ${timeAgo(a.last_movement_at, now)}` : ''}
          </span>
        )}
      </button>
      {text && (
        <button
          type="button"
          onClick={copy}
          aria-label={`Copiar los datos de ${a.name} para transferir`}
          className={cn('flex h-11 w-full items-center gap-2 border-t border-line px-4 text-left lg:h-9', ZONE)}
        >
          <span className="min-w-0 flex-1 truncate text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">{a.alias ?? a.cbu}</span>
          {copied ? (
            <Check size={16} weight="bold" className="shrink-0 text-sys-green" />
          ) : (
            <Copy size={16} className="shrink-0 text-tint" />
          )}
        </button>
      )}
    </div>
  )
})

// ── Datos para el dueño ──────────────────────────────────────────────────────
function Insight({
  href, color, icon, label, value, sub, loading,
}: {
  href?: string
  color: string
  icon: ReactNode
  label: string
  value: string
  sub: ReactNode
  loading?: boolean
}) {
  const body = (
    <>
      <span className="flex items-center justify-between">
        <IconTile color={color}>{icon}</IconTile>
        {href && <CaretRight size={14} weight="bold" className="text-ink-3" />}
      </span>
      <span className="mt-3 block text-[13px] leading-[17px] text-ink-2 lg:text-[12px] lg:leading-4">{label}</span>
      {/* mt-auto: si un título ocupa dos renglones, los números de las dos tarjetas igual quedan a la par. */}
      <span className="mt-auto block pt-1">
        {loading ? (
          <span className="skeleton my-1 block h-5 w-24" />
        ) : (
          <span className="nums block truncate font-rounded text-[22px] leading-7 font-semibold tracking-[-0.02em] lg:text-[20px]">{value}</span>
        )}
        <span className="mt-0.5 block truncate text-[12px] leading-4 text-ink-2">{loading ? ' ' : sub}</span>
      </span>
    </>
  )
  const cls = 'card flex min-w-0 flex-col p-4'
  return href ? (
    <Link href={href} className={cn(cls, 'pressable')}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  )
}

/** En qué se fue la plata este mes: una barra por rubro, de mayor a menor, todo en dólares. */
function ExpensesCard({ fx, currencyOf }: { fx: number; currencyOf: (accountId: string) => string | undefined }) {
  const expenses = useMonthExpenses()
  const byCategory = new Map<string, number>()
  for (const m of (expenses.data ?? []) as Movement[]) {
    const value = Math.abs(m.amount_usd ?? toUsd(m.amount, currencyOf(m.account_id) ?? 'USD', fx) ?? 0)
    const name = m.category?.trim() || 'Sin rubro'
    byCategory.set(name, (byCategory.get(name) ?? 0) + value)
  }
  const sorted = [...byCategory.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value)
  // Más de siete rubros no se leen: la cola se junta en «Otros».
  const rows = sorted.length > 7
    ? [...sorted.slice(0, 6), { name: 'Otros', value: sorted.slice(6).reduce((s, r) => s + r.value, 0) }]
    : sorted
  const total = sorted.reduce((s, r) => s + r.value, 0)
  const max = Math.max(1, ...rows.map((r) => r.value))

  return (
    <section className="card p-4 lg:p-5">
      <header className="flex items-baseline justify-between gap-3">
        <h2 className="t-headline lg:text-[14px] lg:leading-5">Gastos del mes</h2>
        {!expenses.isPending && total > 0 && (
          <p className="nums font-rounded text-[17px] leading-[22px] font-semibold lg:text-[15px]">{usd(Math.round(total))}</p>
        )}
      </header>
      {expenses.isPending ? (
        <div aria-hidden className="mt-4 space-y-4">
          {[72, 48, 30].map((w) => (
            <div key={w}>
              <span className="skeleton block h-3.5 w-24" />
              <span className="skeleton mt-2 block h-1.5 !rounded-full" style={{ width: `${w}%` }} />
            </div>
          ))}
        </div>
      ) : rows.length === 0 ? (
        <p className="mt-2 text-[14px] leading-5 text-ink-2 lg:text-[13px]">
          Este mes todavía no cargaste gastos. Anotá el alquiler, los sueldos o la publicidad y acá vas a ver en qué se va la plata.
        </p>
      ) : (
        <ul className="mt-3.5 space-y-3">
          {rows.map((r) => (
            <li key={r.name} title={`${r.name}: ${usd(Math.round(r.value))} · ${Math.round((r.value / total) * 100)} % de los gastos del mes`}>
              <div className="flex items-baseline justify-between gap-3 text-[14px] leading-5 lg:text-[13px] lg:leading-[18px]">
                <span className="min-w-0 truncate">{r.name}</span>
                <span className="nums shrink-0 text-ink-2">{usd(Math.round(r.value))}</span>
              </div>
              {/* Una sola serie, un solo color: la barra nace a la izquierda y redondea sólo la punta. */}
              <div className="mt-1.5 h-1.5">
                <span
                  className="block h-full min-w-[4px] rounded-r-[4px] bg-tint transition-[width] duration-500 ease-[var(--ease-out)]"
                  style={{ width: `${(r.value / max) * 100}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function SummaryView({
  onAccount, onExpense, onIncome, onTransfer, onNewAccount,
}: {
  onAccount: (id: string) => void
  onExpense: () => void
  onIncome: () => void
  onTransfer: () => void
  onNewAccount: () => void
}) {
  const { isAdmin } = useOrg()
  const accounts = useAccounts()
  const fx = useFxRate()
  const suppliers = useSuppliers()
  const dashboard = useDashboard()
  const now = useNow(60_000)

  const list = accounts.data
  // Las inactivas quedan al final (y no cuentan en el total).
  const ordered = list ? [...list.filter((a) => a.is_active), ...list.filter((a) => !a.is_active)] : undefined
  const currencyOf = (id: string) => list?.find((a) => a.id === id)?.currency

  const owed = (suppliers.data ?? []).filter((s) => s.balance_usd > 0.5)
  const debt = (suppliers.data ?? []).reduce((s, x) => s + x.balance_usd, 0)
  const top = owed.slice().sort((a, b) => b.balance_usd - a.balance_usd)[0]
  const month = dashboard.data?.month

  if (accounts.isError && !list) {
    return (
      <Empty
        icon={<WarningCircle size={30} />}
        title="No pudimos cargar las cuentas"
        text={errorMessage(accounts.error)}
        action={
          <Button variant="gray" onClick={() => void accounts.refetch()}>
            Reintentar
          </Button>
        }
      />
    )
  }

  return (
    <div className="space-y-6 lg:grid lg:grid-cols-3 lg:items-start lg:gap-6 lg:space-y-0">
      <div className="stagger space-y-5 lg:col-span-2">
        <Hero accounts={list} fx={fx} />

        <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 [mask-image:linear-gradient(90deg,transparent,#000_16px,#000_calc(100%-16px),transparent)] lg:mx-0 lg:flex-wrap lg:overflow-visible lg:px-0 lg:[mask-image:none]">
          <Button variant="tinted" icon={<ArrowUpRight size={18} weight="bold" />} onClick={onExpense}>
            Gasto
          </Button>
          <Button variant="tinted" icon={<ArrowDownLeft size={18} weight="bold" />} onClick={onIncome}>
            Ingreso
          </Button>
          <Button variant="tinted" icon={<ArrowsLeftRight size={18} weight="bold" />} onClick={onTransfer}>
            Pasar entre cuentas
          </Button>
          {isAdmin && (
            <Button variant="tinted" icon={<Plus size={18} weight="bold" />} onClick={onNewAccount}>
              Nueva cuenta
            </Button>
          )}
        </div>

        <Section title="Cuentas" plain>
          {!ordered ? (
            <div aria-hidden className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => (
                <div key={i} className="card p-4">
                  <span className="skeleton block size-[34px]" />
                  <span className="skeleton mt-3.5 block h-3.5 w-20" />
                  <span className="skeleton mt-2 block h-5 w-28" />
                </div>
              ))}
            </div>
          ) : ordered.length === 0 ? (
            <div className="card">
              <Empty
                icon={<Wallet size={30} />}
                title="Todavía no hay cuentas"
                text="Una cuenta es cada lugar donde guardás plata: la caja en dólares, la de pesos, Mercado Pago, el banco."
                action={
                  isAdmin ? (
                    <Button icon={<Plus size={18} weight="bold" />} onClick={onNewAccount}>
                      Crear la primera cuenta
                    </Button>
                  ) : undefined
                }
                className="py-10"
              />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-4">
              {ordered.map((a) => (
                <AccountCard key={a.id} account={a} now={now} onOpen={onAccount} />
              ))}
            </div>
          )}
        </Section>
      </div>

      <div className="stagger space-y-3 lg:space-y-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-1 lg:gap-4">
          <Insight
            href="/proveedores?v=proveedores"
            color="orange"
            icon={<Truck size={17} weight="fill" />}
            label="Deuda con proveedores"
            value={usd(Math.round(debt))}
            loading={suppliers.isPending}
            // Corto: en el celular la tarjeta mide media pantalla.
            sub={owed.length === 0 ? 'Estás al día' : owed.length === 1 ? `A ${top.name}` : `A ${plural(owed.length, 'proveedor', 'proveedores')}`}
          />
          {isAdmin ? (
            <Insight
              color="green"
              icon={<TrendUp size={17} weight="bold" />}
              label="Ganancia del mes"
              value={usd(Math.round(month?.profit_usd ?? 0))}
              loading={dashboard.isPending}
              sub={!month ? '' : month.count === 0 ? 'Todavía sin ventas' : `En ${plural(month.count, 'venta', 'ventas')}`}
            />
          ) : (
            // La ganancia es cosa del dueño: quien vende ve cuánto se vendió.
            <Insight
              color="blue"
              icon={<Storefront size={17} weight="fill" />}
              label="Ventas del mes"
              value={usd(Math.round(month?.total_usd ?? 0))}
              loading={dashboard.isPending}
              sub={!month ? '' : month.count === 0 ? 'Todavía sin ventas' : plural(month.count, 'venta', 'ventas')}
            />
          )}
        </div>
        <ExpensesCard fx={fx} currencyOf={currencyOf} />
      </div>
    </div>
  )
}
