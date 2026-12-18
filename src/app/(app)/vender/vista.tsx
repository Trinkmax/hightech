'use client'

// Vender: el punto de venta. A la izquierda (o arriba, en el celular) se elige
// qué se vende: lo que está en el local o algo «a pedido» de las listas de los
// proveedores. El ticket vive a la derecha en la compu y en una hoja en el
// celular, y no se pierde al cambiar de sección.

import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowRight, CheckCircle, Package, Plus } from '@phosphor-icons/react'
import { useOrg } from '@/lib/app/providers'
import { showModels, useView, type ShowUnit } from '@/lib/app/vitrina'
import { TICKET, volarAlTicket } from '@/lib/app/volar'
import { useCatalog, useContacts, useOffers, useStock, useSuppliers } from '@/lib/data/business'
import { useAccounts, useFxRate } from '@/lib/data/core'
import type { StockItem } from '@/lib/db/types'
import type { CatalogEntry } from '@/lib/domain/catalog'
import type { DeviceCategory } from '@/lib/domain/devices'
import { usdToArs } from '@/lib/domain/pricing'
import { haptic } from '@/lib/haptics'
import { computeTotals, usePos, type Line } from '@/lib/pos/store'
import { cn, fold, matches, num } from '@/lib/utils'
import { AnimatedNumber } from '@/components/ui/bits'
import { Chips, Pill } from '@/components/ui/controls'
import { SearchField } from '@/components/ui/field'
import { Empty, SkeletonRows } from '@/components/ui/list'
import { Sheet, useIsDesktop } from '@/components/ui/sheet'
import { DeviceTile } from '@/components/equipos/device-photo'
import { ModelSheet, ViewToggle, VitrinaGrid, VitrinaSkeleton } from '@/components/equipos/vitrina'
import { Screen } from '@/components/shell/screen'
import { SaleSuccess, Ticket, type SaleDone } from '@/components/vender/ticket'

type Filter = 'todo' | 'iphone' | 'usados' | 'otros' | 'accesorios' | 'pedido'

function lineFromStock(s: StockItem): Line {
  return {
    key: `s:${s.id}`, stockId: s.id, offerId: null, supplierId: s.supplier_id, costUsd: s.cost_usd,
    kind: s.kind === 'accessory' ? 'accessory' : 'device', title: s.title, model: s.model, storage: s.storage, color: s.color, imei: s.imei,
    category: s.category, condition: s.condition,
    qty: 1, maxQty: s.kind === 'accessory' ? s.qty : 1, unitPrice: s.price_usd, listPrice: s.price_usd,
  }
}

function lineFromOffer(e: CatalogEntry): Line {
  return {
    key: `o:${e.key}`, stockId: null, offerId: e.offerId, supplierId: e.offerSupplierId, costUsd: e.offerCostUsd ?? 0, kind: 'pedido',
    title: e.label, model: e.model, storage: e.storage, color: e.offerColors.length === 1 ? e.offerColors[0] : null, imei: null,
    category: e.category, condition: e.condition, qty: 1, maxQty: 9,
    unitPrice: e.offerPriceUsd ?? e.priceUsd, listPrice: e.offerPriceUsd ?? e.priceUsd,
  }
}

/** Lo que se elige en la vitrina: una unidad del local, o un color y una capacidad que se piden. */
function lineFromUnit(u: ShowUnit): Line | null {
  if (u.stock) return lineFromStock(u.stock)
  const o = u.offer
  if (!o) return null
  return {
    key: u.key, stockId: null, offerId: o.id, supplierId: o.supplier_id, costUsd: o.price_usd ?? 0, kind: 'pedido',
    title: [o.variant_label, u.color].filter(Boolean).join(' '), model: o.model, storage: o.storage, color: u.color, imei: null,
    category: o.category, condition: o.condition, qty: 1, maxQty: 9, unitPrice: u.priceUsd, listPrice: u.priceUsd,
  }
}

const PickRow = memo(function PickRow({
  title, meta, price, fx, inCart, qty, model, color, colors, category, onPick, badge,
}: {
  title: string
  meta: React.ReactNode
  price: number
  fx: number
  inCart: boolean
  qty?: number
  model: string | null
  color?: string | null
  colors?: string[]
  category: string
  /** El elemento que se tocó: de ahí sale volando el equipo. */
  onPick: (from: Element) => void
  badge?: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={(e) => onPick(e.currentTarget.firstElementChild ?? e.currentTarget)}
      aria-pressed={inCart}
      className={cn(
        'flex min-h-[64px] w-full items-center gap-3 px-4 py-2 text-left transition-colors duration-150 active:bg-fill-4 hoverable:hover:bg-fill-4',
        inCart && 'bg-[color-mix(in_srgb,var(--tint)_9%,transparent)]',
      )}
      style={{ '--row-inset': '74px' } as React.CSSProperties}
    >
      <DeviceTile model={model ?? title} color={color} colors={colors} category={category as DeviceCategory} size={46} />
      <span className="min-w-0 flex-1">
        {/* En el celular el nombre va entero (dos renglones si hace falta): «Pro» y «Pro Max» no se pueden confundir. */}
        <span className="flex items-center gap-2">
          <span className="line-clamp-2 text-[16px] leading-[21px] font-medium lg:line-clamp-1 lg:text-[14px] lg:leading-5">{title}</span>
          <span className="hidden shrink-0 lg:inline-flex">{badge}</span>
        </span>
        <span className="mt-0.5 flex min-w-0 items-center gap-x-2 text-[13px] leading-[17px] text-ink-2 lg:mt-px lg:text-[12px]">
          {badge && <span className="shrink-0 lg:hidden">{badge}</span>}
          <span className="flex min-w-0 items-center gap-x-2 truncate">{meta}</span>
        </span>
      </span>
      <span className="nums shrink-0 text-right">
        <span className="block text-[16px] leading-[21px] font-semibold lg:text-[14px]">USD {num(price)}</span>
        {fx > 0 && <span className="block text-[12.5px] leading-4 text-ink-2 lg:text-[11.5px]">$ {num(usdToArs(price, fx))}</span>}
      </span>
      <span className={cn('grid size-7 shrink-0 place-items-center rounded-full transition-colors duration-150', inCart ? 'bg-tint text-on-tint' : 'bg-fill-3 text-ink-2')}>
        {inCart ? (qty && qty > 1 ? <span className="nums text-[12px] font-semibold">{qty}</span> : <CheckCircle size={18} weight="fill" />) : <Plus size={14} weight="bold" />}
      </span>
    </button>
  )
})

export default function VenderPage() {
  const desktop = useIsDesktop()
  const { isAdmin } = useOrg()
  const stock = useStock()
  const { catalog } = useCatalog()
  const { data: offers } = useOffers()
  const { org } = useOrg()
  const { data: suppliers = [] } = useSuppliers()
  const { data: contacts = [] } = useContacts()
  const { data: accounts = [] } = useAccounts()
  const fxToday = useFxRate()
  const pos = usePos()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('todo')
  const [view, setView] = useView('vender', 'lista')
  const [model, setModel] = useState<{ key: string; n: number; open: boolean }>({ key: '', n: 0, open: false })
  const [sheet, setSheet] = useState(false)
  const [done, setDone] = useState<SaleDone | null>(null)
  const totals = useMemo(() => computeTotals(pos, fxToday, accounts), [pos, fxToday, accounts])
  const fx = totals.fx
  const supplierName = useMemo(() => new Map(suppliers.map((s) => [s.id, s.name])), [suppliers])
  const inCart = useMemo(() => new Map(pos.lines.map((l) => [l.key, l.qty])), [pos.lines])

  // Llegar desde Stock (?item=) o desde un chat (?cliente=&chat=): arranca la venta armada.
  const applied = useRef(false)
  useEffect(() => {
    if (applied.current || !stock.data) return
    const p = new URLSearchParams(window.location.search)
    const item = p.get('item')
    const cliente = p.get('cliente')
    const chat = p.get('chat')
    if (!item && !cliente) return
    if (cliente && contacts.length === 0) return
    applied.current = true
    const s = item ? stock.data.find((x) => x.id === item) : null
    if (s) pos.addLine(lineFromStock(s))
    const c = cliente ? contacts.find((x) => x.id === cliente) : null
    if (c) pos.setCustomer({ contactId: c.id, name: c.name ?? '', phone: c.phone ?? '' })
    if (chat) pos.setConversation(chat)
    window.history.replaceState(null, '', window.location.pathname)
    // Llegó desde Stock con un equipo: en el celular se abre el ticket (un cuadro después, ya con la línea puesta).
    if (s && !desktop) requestAnimationFrame(() => setSheet(true))
  }, [stock.data, contacts, pos, desktop])

  const { devices, accessories, onDemand } = useMemo(() => {
    const all = (stock.data ?? []).filter((s) => s.status === 'available' || s.status === 'reserved')
    const text = (s: StockItem) => `${s.title} ${s.imei ?? ''} ${supplierName.get(s.supplier_id ?? '') ?? ''}`
    const digits = query.replace(/\D/g, '')
    const hit = (s: StockItem) => matches(text(s), query) || (digits.length >= 4 && (s.imei ?? '').endsWith(digits))
    const dev = all.filter((s) => s.kind === 'device' && hit(s)).filter((s) => {
      if (filter === 'iphone') return s.category === 'iphone' && s.condition === 'new'
      if (filter === 'usados') return s.condition !== 'new'
      if (filter === 'otros') return s.category !== 'iphone'
      return filter === 'todo'
    })
    const acc = all.filter((s) => s.kind === 'accessory' && s.qty > 0 && hit(s)).filter(() => filter === 'todo' || filter === 'accesorios')
    const dem = catalog
      .filter((e) => e.inStock === 0 && e.offerPriceUsd && matches(e.label, query))
      .filter((e) => {
        if (filter === 'pedido' || filter === 'todo') return true
        if (filter === 'iphone') return e.category === 'iphone' && e.condition === 'new'
        if (filter === 'usados') return e.condition !== 'new'
        if (filter === 'otros') return e.category !== 'iphone' && e.category !== 'accessory'
        return false
      })
    return { devices: filter === 'pedido' ? [] : dev, accessories: acc, onDemand: dem }
  }, [stock.data, catalog, query, filter, supplierName])

  const add = (l: Line, from?: Element | null) => {
    if (l.kind === 'device' && inCart.has(l.key)) pos.removeLine(l.key)
    else {
      pos.addLine(l)
      volarAlTicket(from)
    }
    haptic('soft')
    setDone(null)
  }

  // La vitrina: los mismos equipos (con el buscador y los filtros), por modelo y color.
  // «A pedido» se arma con las ofertas de hoy, que dicen qué colores tiene cada proveedor.
  const pricing = org.settings.pricing
  const shelf = useMemo(() => {
    if (view !== 'vitrina') return []
    const wanted = new Set(onDemand.map((e) => e.key))
    return showModels(devices, (offers ?? []).filter((o) => wanted.has(`${o.variant_key}|${o.condition}`)), pricing ?? {})
  }, [view, devices, onDemand, offers, pricing])
  const opened = useMemo(() => {
    const m = shelf.find((x) => x.key === model.key)
    if (!m) return null
    const same = (name: string | null, title: string, category: string) => `${category}|${fold(name?.trim() || title)}` === m.key
    // Abierto muestra todo lo de ese modelo, aunque el filtro esté en «Usados» o se haya buscado un color.
    return showModels(
      (stock.data ?? []).filter((s) => s.status !== 'service' && same(s.model, s.title, s.category)),
      (offers ?? []).filter((o) => same(o.model, o.variant_label, o.category)), pricing ?? {},
    )[0] ?? m
  }, [shelf, model.key, stock.data, offers, pricing])
  const here = shelf.filter((m) => m.local > 0)
  const ordered = shelf.filter((m) => m.local === 0 && m.category !== 'accessory')
  const openModel = (m: { key: string }) => setModel((s) => ({ key: m.key, n: s.n + 1, open: true }))

  const last = pos.lines.at(-1)
  const empty = devices.length === 0 && accessories.length === 0 && onDemand.length === 0
  const ticket = done ? (
    <SaleSuccess done={done} onNew={() => { setDone(null); setSheet(false) }} />
  ) : (
    <Ticket onDone={setDone} />
  )

  return (
    <>
      <Screen
        title="Vender"
        flush
        className="lg:pr-[440px]"
        toolbar={
          <div className="space-y-3 lg:pr-[440px]">
            <div className="flex items-center gap-2">
              <SearchField value={query} onChange={setQuery} placeholder={desktop ? 'Modelo, color o últimos números del IMEI' : 'Modelo, color o IMEI'} className="min-w-0 flex-1" />
              <ViewToggle value={view} onChange={setView} />
            </div>
            <Chips
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'todo', label: 'Todo' },
                { value: 'iphone', label: 'iPhone' },
                { value: 'usados', label: 'Usados' },
                { value: 'otros', label: 'iPad · Watch · Mac' },
                { value: 'accesorios', label: 'Accesorios' },
                { value: 'pedido', label: 'A pedido' },
              ]}
            />
          </div>
        }
      >
        <div className="space-y-5 pb-24 lg:px-8 lg:pb-4">
          {stock.isPending ? (
            view === 'vitrina' ? <div className="px-4 lg:px-0"><VitrinaSkeleton n={6} /></div>
              : <div className="card mx-4 overflow-hidden lg:mx-0"><SkeletonRows rows={7} avatar={false} /></div>
          ) : empty ? (
            <Empty icon={<Package size={30} />} title={query ? 'Nada con ese nombre' : 'No hay nada para vender'} text={query ? 'Probá con otra palabra o mirá «A pedido».' : 'Cargá equipos en Stock o una lista de proveedor para vender a pedido.'} />
          ) : (
            <>
              {view === 'vitrina' && here.length > 0 && (
                <section>
                  <h2 className="mb-2 px-4 text-[13px] font-medium text-ink-2 lg:px-1">En el local · {devices.length}</h2>
                  <VitrinaGrid models={here} onOpen={openModel} className="px-4 lg:px-0" />
                </section>
              )}
              {view === 'lista' && devices.length > 0 && (
                <section>
                  <h2 className="mb-2 px-4 text-[13px] font-medium text-ink-2 lg:px-1">En el local · {devices.length}</h2>
                  <div className="card rows mx-4 overflow-hidden lg:mx-0">
                    {devices.map((s) => (
                      <PickRow
                        key={s.id}
                        title={s.title}
                        model={s.model}
                        color={s.color}
                        category={s.category}
                        price={s.price_usd}
                        fx={fx}
                        inCart={inCart.has(`s:${s.id}`)}
                        onPick={(from) => add(lineFromStock(s), from)}
                        badge={s.status === 'reserved' ? <Pill color="orange">Reservado</Pill> : s.condition !== 'new' ? <Pill color="yellow">Usado{s.battery_health ? ` ${s.battery_health}%` : ''}</Pill> : null}
                        meta={
                          <>
                            {s.imei && <span className="font-mono">••• {s.imei.slice(-5)}</span>}
                            <span className="truncate">{s.ownership === 'consignment' ? `Consignación${s.supplier_id ? ` · ${supplierName.get(s.supplier_id) ?? ''}` : ''}` : s.ownership === 'trade_in' ? 'Parte de pago' : 'Propio'}</span>
                            {isAdmin && <span className="hidden text-sys-green lg:inline">+{num(s.price_usd - s.cost_usd)}</span>}
                          </>
                        }
                      />
                    ))}
                  </div>
                </section>
              )}
              {accessories.length > 0 && (
                <section>
                  <h2 className="mb-2 px-4 text-[13px] font-medium text-ink-2 lg:px-1">Accesorios</h2>
                  <div className="card rows mx-4 overflow-hidden lg:mx-0">
                    {accessories.map((s) => (
                      <PickRow key={s.id} title={s.title} model={s.model} color={s.color} category={s.category} price={s.price_usd} fx={fx} inCart={inCart.has(`s:${s.id}`)} qty={inCart.get(`s:${s.id}`)} onPick={(from) => add(lineFromStock(s), from)} meta={<span>{s.qty} en stock</span>} />
                    ))}
                  </div>
                </section>
              )}
              {view === 'vitrina' && ordered.length > 0 && (
                <section>
                  <h2 className="mb-1 px-4 text-[13px] font-medium text-ink-2 lg:px-1">A pedido · de las listas de hoy</h2>
                  <p className="mb-2 px-4 text-[12.5px] leading-4 text-ink-3 lg:px-1">No está en el local: se lo pedís al proveedor y queda anotado en su cuenta corriente.</p>
                  <VitrinaGrid models={ordered} onOpen={openModel} className="px-4 lg:px-0" />
                </section>
              )}
              {view === 'lista' && onDemand.length > 0 && (
                <section>
                  <h2 className="mb-1 px-4 text-[13px] font-medium text-ink-2 lg:px-1">A pedido · de las listas de hoy</h2>
                  <p className="mb-2 px-4 text-[12.5px] leading-4 text-ink-3 lg:px-1">No está en el local: se lo pedís al proveedor y queda anotado en su cuenta corriente.</p>
                  <div className="card rows mx-4 overflow-hidden lg:mx-0">
                    {onDemand.slice(0, query ? 60 : 40).map((e) => (
                      <PickRow
                        key={e.key}
                        title={e.label}
                        model={e.model}
                        color={e.offerColors[0]}
                        colors={e.offerColors}
                        category={e.category}
                        price={e.offerPriceUsd ?? e.priceUsd}
                        fx={fx}
                        inCart={inCart.has(`o:${e.key}`)}
                        qty={inCart.get(`o:${e.key}`)}
                        onPick={(from) => add(lineFromOffer(e), from)}
                        badge={e.condition !== 'new' ? <Pill color="yellow">Usado{e.battery ? ` ${e.battery}%` : ''}</Pill> : null}
                        meta={
                          <>
                            <span className="truncate">{supplierName.get(e.offerSupplierId ?? '') ?? 'Proveedor'}{e.offersCount > 1 ? ` · ${e.offersCount} ofertas` : ''}</span>
                            {e.offerColors.length > 0 && <span className="truncate">{e.offerColors.slice(0, 3).join(', ')}</span>}
                            {isAdmin && <span className="hidden text-sys-green lg:inline">+{num((e.offerPriceUsd ?? 0) - (e.offerCostUsd ?? 0))}</span>}
                          </>
                        }
                      />
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </Screen>

      <ModelSheet
        key={model.n}
        model={opened}
        open={model.open}
        onOpenChange={(o) => setModel((s) => ({ ...s, open: o }))}
        fx={fx}
        adds
        isPicked={(u) => inCart.has(u.key)}
        onUnit={(u, from) => {
          const l = lineFromUnit(u)
          if (l) add(l, from)
        }}
        pedidoNote="se lo pedís al proveedor"
        meta={(u) => (
          <>
            {u.stock?.imei && <span className="shrink-0 font-mono">••• {u.stock.imei.slice(-5)}</span>}
            <span className="truncate">{supplierName.get((u.stock?.supplier_id ?? u.offer?.supplier_id) ?? '') ?? (u.stock ? 'Propio' : 'Proveedor')}</span>
            {isAdmin && <span className="nums shrink-0 text-sys-green">+{num(u.priceUsd - (u.stock?.cost_usd ?? u.offer?.price_usd ?? u.priceUsd))}</span>}
          </>
        )}
      />

      {/* Compu: el ticket, fijo a la derecha. */}
      {desktop && (
        <aside {...TICKET} className="card fixed top-3 right-3 bottom-3 z-20 flex w-[412px] flex-col overflow-hidden shadow-[0_20px_60px_-24px_rgba(0,0,0,0.5)]">
          <h2 className="t-title3 shrink-0 px-5 pt-5 pb-2">{done ? 'Listo' : 'Ticket'}</h2>
          <div className="min-h-0 flex-1">{ticket}</div>
        </aside>
      )}

      {/* Celular: la barra del ticket, flotando sobre la barra inferior. */}
      {!desktop && (
        <>
          <AnimatePresence>
            {last && !sheet && (
              <motion.button
                type="button"
                onClick={() => setSheet(true)}
                initial={{ y: 40, opacity: 0, scale: 0.96 }}
                animate={{ y: 0, opacity: 1, scale: 1 }}
                exit={{ y: 40, opacity: 0, scale: 0.96 }}
                transition={{ type: 'spring', duration: 0.42, bounce: 0.24 }}
                className="glass-tinted fixed inset-x-[18px] bottom-[calc(var(--tabbar-space)+2px)] z-30 mx-auto flex h-14 max-w-[430px] items-center gap-3 rounded-full px-2 text-left"
              >
                {/* Donde aterriza el equipo que se tocó: queda a la vista lo último que se sumó. */}
                <span {...TICKET} className="relative block size-10 shrink-0">
                  <DeviceTile key={last.key} model={last.model ?? last.title} color={last.color} category={last.category as DeviceCategory} size={40} className="animate-fade !rounded-full" />
                  <span className="nums absolute -top-1 -right-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-white px-1 text-[11px] leading-none font-bold text-tint">{totals.units}</span>
                </span>
                <span className="min-w-0 flex-1">
                  <AnimatedNumber value={totals.total} format={(n) => `USD ${num(Math.round(n))}`} className="block font-rounded text-[18px] leading-5 font-semibold" />
                  {fx > 0 && <span className="nums block text-[12px] leading-4 opacity-80">$ {num(totals.totalArs)}</span>}
                </span>
                <span className="flex h-10 items-center gap-1.5 rounded-full bg-white/20 px-4 text-[15px] font-semibold">Cobrar <ArrowRight size={16} weight="bold" /></span>
              </motion.button>
            )}
          </AnimatePresence>
          <Sheet open={sheet} onOpenChange={setSheet} title={done ? 'Listo' : 'Ticket'} tall flush>
            {ticket}
          </Sheet>
        </>
      )}
    </>
  )
}
