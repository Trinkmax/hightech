'use client'

// Stock: lo que hay en el local. Arriba el resumen (cuánto hay, cuánto vale y
// de quién es), después el buscador con los filtros y la lista por modelo.

import { useCallback, useDeferredValue, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { DeviceMobile, MagnifyingGlass, Plus, WarningCircle } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { Screen } from '@/components/shell/screen'
import { Button, GlassButton } from '@/components/ui/button'
import { Chips } from '@/components/ui/controls'
import { SearchField } from '@/components/ui/field'
import { Empty, SkeletonRows } from '@/components/ui/list'
import { useNow } from '@/lib/app/now'
import { useStock, useSuppliers } from '@/lib/data/business'
import { useStockActions } from '@/lib/data/stock-finance'
import { haptic } from '@/lib/haptics'
import { errorMessage } from '@/lib/supabase/client'
import type { DeviceDraft } from './add-stock-forms'
import { AddStockSheet, type AddResult } from './add-stock-sheet'
import { useSheet } from './shared'
import { StockDetailSheet } from './stock-detail-sheet'
import { buildSearch, countByFilter, groupStock, matchesFilter, summarize, type StockFilter } from './stock-lib'
import { StockList } from './stock-list'
import { StockSummaryStrip } from './stock-summary'

const FILTERS: { value: StockFilter; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'new', label: 'Sellados' },
  { value: 'used', label: 'Usados' },
  { value: 'consignment', label: 'Consignación' },
  { value: 'own', label: 'Propio' },
  { value: 'reserved', label: 'Reservados' },
  { value: 'accessory', label: 'Accesorios' },
]

// El botón del aviso («Otro color») con el acento de la app, no el negro por defecto de sonner.
const TOAST_ACTION: CSSProperties = {
  background: 'var(--tint)', color: 'var(--on-tint)', borderRadius: 999, height: 30, padding: '0 12px', fontSize: 13, fontWeight: 600,
}

function ListSkeleton() {
  return (
    <div aria-hidden className="space-y-6">
      {[4, 3, 2].map((rows) => (
        <div key={rows}>
          <span className="skeleton mb-3 ml-4 block h-5 w-40 lg:ml-1" />
          <div className="card overflow-hidden py-1">
            <SkeletonRows rows={rows} avatar={false} />
          </div>
        </div>
      ))}
    </div>
  )
}

export function StockScreen() {
  const stock = useStock()
  const { data: supplierRows } = useSuppliers()
  const actions = useStockActions()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<StockFilter>('all')
  const detail = useSheet<string>()
  const add = useSheet<DeviceDraft>()
  const again = useRef<string | number | undefined>(undefined)
  const now = useNow(60_000)
  // La lista se filtra un instante después de cada tecla: escribir nunca se traba.
  const search = useDeferredValue(query)

  // Next deja la pantalla montada al navegar (Activity): que no vuelva con una
  // hoja abierta ni con el aviso de «otro color» apuntando a algo que ya no se ve.
  const closeDetail = detail.close
  const closeAdd = add.close
  useLayoutEffect(
    () => () => {
      closeDetail()
      closeAdd()
      if (again.current !== undefined) toast.dismiss(again.current)
    },
    [closeDetail, closeAdd],
  )

  const items = stock.data
  const suppliers = useMemo(() => new Map((supplierRows ?? []).map((s) => [s.id, s])), [supplierRows])
  const summary = useMemo(() => (items ? summarize(items) : null), [items])
  const counts = useMemo(() => countByFilter(items ?? []), [items])
  const groups = useMemo(() => {
    if (!items) return []
    const found = buildSearch(search, (id) => (id ? suppliers.get(id)?.name ?? '' : ''))
    return groupStock(items.filter((s) => matchesFilter(s, filter) && (!found || found(s))))
  }, [items, filter, search, suppliers])

  const onQty = useCallback(
    (id: string, qty: number) => {
      haptic('soft')
      void actions.setQty(id, qty, (err) => toast.error(errorMessage(err)))
    },
    [actions],
  )

  const showAdd = add.show
  const onSaved = useCallback(
    (r: AddResult) => {
      haptic('success')
      const next = r.again
      again.current = toast.success(r.message, {
        description: r.description,
        // Llegó una caja con varios colores: un toque y sigue con el mismo equipo.
        ...(next ? { duration: 7000, action: { label: 'Otro color', onClick: () => showAdd(next) }, actionButtonStyle: TOAST_ACTION } : {}),
      })
    },
    [showAdd],
  )

  const empty = !!items && items.length === 0

  return (
    <Screen
      title="Stock"
      trailing={
        <GlassButton tinted label="Agregar stock" onClick={() => add.show()}>
          <Plus size={22} weight="bold" />
        </GlassButton>
      }
      toolbar={
        empty ? undefined : (
          <div className="space-y-3">
            <StockSummaryStrip summary={summary} filter={filter} onFilter={setFilter} />
            <div className="space-y-3 lg:flex lg:items-center lg:gap-4 lg:space-y-0">
              <SearchField value={query} onChange={setQuery} placeholder="Modelo, color o IMEI" className="lg:w-[300px] lg:shrink-0" />
              <Chips
                className="lg:min-w-0 lg:flex-1"
                value={filter}
                // Tocar el filtro que ya está puesto lo saca.
                onChange={(v) => setFilter((f) => (f === v ? 'all' : v))}
                options={FILTERS.map((f) => ({ ...f, count: counts[f.value] }))}
              />
            </div>
          </div>
        )
      }
    >
      {stock.isPending ? (
        <ListSkeleton />
      ) : !items ? (
        <Empty
          icon={<WarningCircle size={30} />}
          title="No pudimos cargar el stock"
          text={errorMessage(stock.error)}
          action={
            <Button variant="gray" onClick={() => void stock.refetch()}>
              Reintentar
            </Button>
          }
        />
      ) : empty ? (
        <Empty
          icon={<DeviceMobile size={30} />}
          title="Todavía no hay stock"
          text="Cargá lo que tenés en el local. Lo que es del proveedor va en consignación: recién le debés el costo cuando lo vendés."
          action={
            <Button icon={<Plus size={18} weight="bold" />} onClick={() => add.show()}>
              Agregar el primer equipo
            </Button>
          }
        />
      ) : groups.length === 0 ? (
        <Empty
          icon={<MagnifyingGlass size={28} />}
          title="Nada por acá"
          text={
            search.trim()
              ? `No hay nada con «${search.trim()}»${filter !== 'all' ? ' en este filtro' : ''}. Probá con el modelo, el color o los últimos números del IMEI.`
              : 'No hay unidades en este filtro.'
          }
          action={
            <Button
              variant="gray"
              onClick={() => {
                setQuery('')
                setFilter('all')
              }}
            >
              Ver todo el stock
            </Button>
          }
        />
      ) : (
        <StockList groups={groups} suppliers={suppliers} query={search} now={now} onOpen={detail.show} onQty={onQty} />
      )}

      <StockDetailSheet id={detail.data} open={detail.open} onOpenChange={detail.onOpenChange} />
      <AddStockSheet key={add.key} open={add.open} onOpenChange={add.onOpenChange} seed={add.data} onSaved={onSaved} />
    </Screen>
  )
}
