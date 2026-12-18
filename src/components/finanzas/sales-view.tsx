'use client'

// Ventas: el historial, por día, con lo vendido (y lo ganado, para el dueño).
// Se busca por cliente, producto, IMEI o número de venta.

import { memo, useDeferredValue, useMemo, type CSSProperties } from 'react'
import { MagnifyingGlass, Storefront, WarningCircle } from '@phosphor-icons/react'
import { SoldTile } from '@/components/equipos/device-photo'
import { Button } from '@/components/ui/button'
import { Pill } from '@/components/ui/controls'
import { Empty, SkeletonRows } from '@/components/ui/list'
import { ButtonLink, TONE_TEXT, useReveal } from '@/components/stock/shared'
import { useNow } from '@/lib/app/now'
import { useOrg } from '@/lib/app/providers'
import { useSales, type SaleFull } from '@/lib/data/business'
import { errorMessage } from '@/lib/supabase/client'
import { ars, cn, hora, matches, plural, usd } from '@/lib/utils'
import { groupByDay, itemsSummary, saleSearchText, signed, takeRows, type DayGroup } from './finance-lib'
import { DayHeader, MethodIcons } from './parts'

type Day = DayGroup<SaleFull> & { count: number; totalUsd: number; profitUsd: number }

const SaleRow = memo(function SaleRow({
  sale: s, showProfit, onOpen,
}: {
  sale: SaleFull
  showProfit: boolean
  onOpen: (id: string) => void
}) {
  const voided = s.status === 'voided'
  const who = [s.seller_name, hora(s.occurred_at)].filter(Boolean).join(' · ')
  const profit = (
    <span className={cn('nums', s.profit_usd < 0 ? TONE_TEXT.red : TONE_TEXT.green)}>{signed(s.profit_usd, 'USD')}</span>
  )
  return (
    <button
      type="button"
      onClick={() => onOpen(s.id)}
      className="flex w-full items-start gap-3 px-4 py-3 text-left outline-offset-[-2px] transition-colors duration-150 active:bg-fill-4 hoverable:hover:bg-fill-4 lg:items-center lg:py-2.5"
      style={{ '--row-inset': '74px' } as CSSProperties}
    >
      <SoldTile titles={s.items.map((i) => i.title)} className={voided ? 'opacity-45 grayscale' : undefined} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="nums shrink-0 text-[14px] leading-[21px] text-ink-2 lg:text-[13px] lg:leading-5">#{s.number}</span>
          <span className={cn('min-w-0 truncate text-[16px] leading-[21px] font-medium lg:text-[14px] lg:leading-5', voided && 'text-ink-3 line-through')}>
            {s.customer_name || 'Consumidor final'}
          </span>
          {voided && <Pill color="red">Anulada</Pill>}
        </span>
        <span className={cn('mt-0.5 block truncate text-[14px] leading-[19px] text-ink-2 lg:text-[12.5px] lg:leading-[17px]', voided && 'line-through')}>
          {itemsSummary(s.items)}
        </span>
        <span className="mt-1 flex items-center gap-1.5 text-[13px] leading-[18px] text-ink-2 lg:hidden">
          <MethodIcons payments={s.payments} />
          <span className="truncate">{who}</span>
        </span>
      </span>

      {/* En la compu: columnas alineadas, como una tabla. */}
      <span className="hidden w-[168px] shrink-0 items-center gap-2 text-[12.5px] leading-[17px] text-ink-2 lg:flex">
        <MethodIcons payments={s.payments} />
        <span className="truncate">{who}</span>
      </span>
      <span className="nums hidden w-[116px] shrink-0 text-right text-[13px] leading-5 text-ink-2 lg:block">
        {s.total_ars > 0 ? ars(s.total_ars) : ''}
      </span>
      {showProfit && (
        <span className="hidden w-[92px] shrink-0 text-right text-[13px] leading-5 font-medium lg:block">{voided ? '' : profit}</span>
      )}

      <span className="shrink-0 text-right lg:w-[100px]">
        <span className={cn('nums block text-[16px] leading-[21px] font-semibold lg:text-[14px] lg:leading-5', voided && 'text-ink-3 line-through')}>
          {usd(s.total_usd)}
        </span>
        {s.total_ars > 0 && <span className="nums mt-0.5 block text-[13px] leading-[18px] text-ink-2 lg:hidden">{ars(s.total_ars)}</span>}
        {showProfit && !voided && <span className="mt-0.5 block text-[13px] leading-[18px] font-medium lg:hidden">{profit}</span>}
      </span>
    </button>
  )
})

function SalesList({
  groups, total, showProfit, onOpen,
}: {
  groups: Day[]
  total: number
  showProfit: boolean
  onOpen: (id: string) => void
}) {
  const { count, sentinel } = useReveal(total, 50)
  return (
    <div className="space-y-6 lg:space-y-5">
      {takeRows(groups, count).map((g) => (
        <section key={g.key}>
          <DayHeader label={g.label}>
            {g.count > 0 ? (
              <>
                {plural(g.count, 'venta', 'ventas')} · <span className="font-medium text-ink">{usd(Math.round(g.totalUsd))}</span>
                {showProfit && (
                  <>
                    {' · '}
                    <span className={cn('font-medium', g.profitUsd < 0 ? TONE_TEXT.red : TONE_TEXT.green)}>{signed(Math.round(g.profitUsd), 'USD')}</span>
                  </>
                )}
              </>
            ) : (
              'Sólo anuladas'
            )}
          </DayHeader>
          <div className="card rows overflow-hidden">
            {g.rows.map((s) => (
              <SaleRow key={s.id} sale={s} showProfit={showProfit} onOpen={onOpen} />
            ))}
          </div>
        </section>
      ))}
      {sentinel}
    </div>
  )
}

export function SalesView({ query, onOpen, onClear }: { query: string; onOpen: (id: string) => void; onClear: () => void }) {
  const { isAdmin } = useOrg()
  const sales = useSales()
  // La lista se filtra un instante después de cada tecla.
  const search = useDeferredValue(query)
  // «Hoy» y «Ayer» salen del reloj de la pantalla; la lista sólo se reagrupa cuando cambia el día.
  const midnight = new Date(useNow(60_000)).setHours(0, 0, 0, 0)

  const all = sales.data
  const { groups, total } = useMemo(() => {
    const rows = (all ?? []).filter((s) => matches(saleSearchText(s), search))
    const days: Day[] = groupByDay(rows, (s) => s.occurred_at, new Date(midnight)).map((g) => {
      // Las anuladas se ven en la lista pero no suman.
      const standing = g.rows.filter((s) => s.status !== 'voided')
      return {
        ...g,
        count: standing.length,
        totalUsd: standing.reduce((a, s) => a + s.total_usd, 0),
        profitUsd: standing.reduce((a, s) => a + s.profit_usd, 0),
      }
    })
    return { groups: days, total: rows.length }
  }, [all, search, midnight])

  if (sales.isPending) {
    return (
      <div aria-hidden className="space-y-6">
        {[4, 3].map((rows) => (
          <div key={rows}>
            <span className="skeleton mb-3 ml-4 block h-4 w-28 lg:ml-1" />
            <div className="card overflow-hidden py-1">
              <SkeletonRows rows={rows} avatar={false} />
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
        title="No pudimos cargar las ventas"
        text={errorMessage(sales.error)}
        action={
          <Button variant="gray" onClick={() => void sales.refetch()}>
            Reintentar
          </Button>
        }
      />
    )
  }

  if (all.length === 0) {
    return (
      <Empty
        icon={<Storefront size={30} />}
        title="Todavía no hay ventas"
        text="Cada venta que cobres aparece acá, con lo que se llevó el cliente, cómo pagó y cuánto dejó."
        action={<ButtonLink href="/vender">Hacer la primera venta</ButtonLink>}
      />
    )
  }

  if (total === 0) {
    return (
      <Empty
        icon={<MagnifyingGlass size={28} />}
        title="Sin resultados"
        text={`No hay ventas con «${search.trim()}». Probá con el nombre del cliente, el modelo o el número de venta.`}
        action={
          <Button variant="gray" onClick={onClear}>
            Ver todas
          </Button>
        }
      />
    )
  }

  return (
    <>
      <SalesList groups={groups} total={total} showProfit={isAdmin} onOpen={onOpen} />
      {all.length >= 200 && !search.trim() && (
        <p className="mt-5 px-4 text-center text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">Se ven las últimas 200 ventas.</p>
      )}
    </>
  )
}
