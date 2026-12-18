'use client'

// Stock: lo que hay en el local. Arriba el resumen (cuánto hay, cuánto vale y
// de quién es), después el buscador con los filtros y los equipos: en vitrina
// (por modelo, con sus colores) o en lista (cada unidad con su costo y su margen).

import { useCallback, useDeferredValue, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useRouter } from 'next/navigation'
import { DeviceMobile, MagnifyingGlass, Plus, WarningCircle } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { Screen } from '@/components/shell/screen'
import { Button, GlassButton } from '@/components/ui/button'
import { Chips } from '@/components/ui/controls'
import { SearchField } from '@/components/ui/field'
import { Empty, SkeletonRows } from '@/components/ui/list'
import { ModelSheet, ViewToggle, VitrinaGrid, VitrinaSkeleton } from '@/components/equipos/vitrina'
import { useNow } from '@/lib/app/now'
import { useCart, useCartLines } from '@/lib/app/order-cart'
import { useOrg } from '@/lib/app/providers'
import { showModels, useView, type ShowModel, type ShowUnit } from '@/lib/app/vitrina'
import { useOffers, useStock, useSuppliers } from '@/lib/data/business'
import { useFxRate } from '@/lib/data/core'
import { useStockActions } from '@/lib/data/stock-finance'
import { haptic } from '@/lib/haptics'
import { errorMessage } from '@/lib/supabase/client'
import { fold, timeAgo, usd } from '@/lib/utils'
import type { DeviceDraft } from './add-stock-forms'
import { AddStockSheet, type AddResult } from './add-stock-sheet'
import { Age, ImeiTail, SupplierTag } from './parts'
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
  const router = useRouter()
  const { org, orgId } = useOrg()
  const stock = useStock()
  const { data: supplierRows } = useSuppliers()
  const { data: offers } = useOffers()
  const fx = useFxRate()
  const cart = useCartLines(orgId)
  const [view, setView] = useView('stock', 'vitrina')
  const open = useSheet<string>()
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
  const closeModel = open.close
  useLayoutEffect(
    () => () => {
      closeDetail()
      closeAdd()
      closeModel()
      if (again.current !== undefined) toast.dismiss(again.current)
    },
    [closeDetail, closeAdd, closeModel],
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

  // Buscar por IMEI es buscar una unidad: ahí siempre va la lista (con el número resaltado).
  const asList = view === 'lista' || filter === 'accessory' || /^\d{4,}$/.test(search.trim())
  const shelf = useMemo(() => (asList ? [] : showModels(groups.flatMap((g) => g.items), [])), [asList, groups])
  const accessories = useMemo(() => groups.filter((g) => g.accessory), [groups])
  // El modelo abierto se arma con todo su stock (sin el filtro) y lo que ofrecen hoy los proveedores.
  const pricing = org.settings.pricing
  const openKey = open.data
  const opened = useMemo<ShowModel | null>(() => {
    if (!openKey || !items) return null
    const same = (model: string | null, title: string, category: string) => `${category}|${fold(model?.trim() || title)}` === openKey
    return showModels(
      items.filter((s) => s.kind === 'device' && same(s.model, s.title, s.category)),
      (offers ?? []).filter((o) => same(o.model, o.variant_label, o.category)),
      pricing ?? {},
    )[0] ?? null
  }, [openKey, items, offers, pricing])

  const inOrder = (u: ShowUnit) => !!u.offer && cart.some((l) => l.offerId === u.offer!.id && (!l.color || fold(l.color) === fold(u.color ?? '')))
  const onUnit = (u: ShowUnit) => {
    if (u.stock) {
      haptic('soft')
      return detail.show(u.stock.id)
    }
    if (!u.offer || u.offer.price_usd === null) return
    const o = u.offer
    useCart.getState().add(orgId, o, u.offer.price_usd)
    // Del mismo precio pueden venir varios colores: queda anotado el que se tocó.
    const line = useCart.getState().byOrg[orgId]?.findLast((l) => l.offerId === o.id)
    if (line && !line.color && u.color) useCart.getState().setColor(orgId, line.id, u.color)
    haptic('tick')
    toast.success(`Sumado al pedido a ${suppliers.get(o.supplier_id)?.name ?? 'tu proveedor'}`, {
      description: `${o.variant_label}${u.color ? ` ${u.color}` : ''} · ${usd(o.price_usd)}`,
      action: { label: 'Ver pedido', onClick: () => router.push('/proveedores') },
      actionButtonStyle: TOAST_ACTION,
    })
  }
  const meta = (u: ShowUnit) =>
    u.stock ? (
      <>
        <ImeiTail imei={u.stock.imei} />
        <SupplierTag supplier={suppliers.get(u.stock.supplier_id ?? '')} />
        <Age since={u.stock.received_at} now={now} />
      </>
    ) : u.offer ? (
      <>
        <SupplierTag supplier={suppliers.get(u.offer.supplier_id)} />
        <span className="nums shrink-0">costo {usd(u.offer.price_usd)}</span>
        <span className="truncate">{timeAgo(u.offer.received_at, now)}</span>
      </>
    ) : null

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
              <div className="flex items-center gap-2 lg:contents">
                <SearchField value={query} onChange={setQuery} placeholder="Modelo, color o IMEI" className="min-w-0 flex-1 lg:w-[300px] lg:flex-none" />
                <ViewToggle value={view} onChange={setView} className="lg:order-last" />
              </div>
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
        view === 'vitrina' ? <VitrinaSkeleton /> : <ListSkeleton />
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
      ) : asList ? (
        <StockList groups={groups} suppliers={suppliers} query={search} now={now} onOpen={detail.show} onQty={onQty} />
      ) : (
        <div className="space-y-6">
          <VitrinaGrid models={shelf} onOpen={(m) => open.show(m.key)} />
          {accessories.length > 0 && <StockList groups={accessories} suppliers={suppliers} query={search} now={now} onOpen={detail.show} onQty={onQty} />}
        </div>
      )}

      <ModelSheet
        key={`modelo-${open.key}`}
        model={opened}
        open={open.open}
        onOpenChange={open.onOpenChange}
        fx={fx}
        meta={meta}
        onUnit={onUnit}
        isPicked={inOrder}
        pedidoNote="tocá para sumarlo al pedido"
      />
      <StockDetailSheet id={detail.data} open={detail.open} onOpenChange={detail.onOpenChange} />
      <AddStockSheet key={add.key} open={add.open} onOpenChange={add.onOpenChange} seed={add.data} onSaved={onSaved} />
    </Screen>
  )
}
