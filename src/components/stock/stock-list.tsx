'use client'

// La lista de stock: equipos agrupados por modelo y los accesorios al final.
// Filas livianas (sin vidrio ni sombras) para que el scroll vaya a 60 fps.

import { memo, type CSSProperties } from 'react'
import { Headphones, Package } from '@phosphor-icons/react'
import { Pill, Stepper } from '@/components/ui/controls'
import { Section } from '@/components/ui/list'
import { DeviceTile } from '@/components/equipos/device-photo'
import type { StockItem, SupplierBalance } from '@/lib/db/types'
import type { DeviceCategory } from '@/lib/domain/devices'
import { margin } from '@/lib/domain/pricing'
import { cn, usd } from '@/lib/utils'
import { Age, ConditionTag, ImeiTail, pctPlain, SupplierTag } from './parts'
import { TONE_TEXT } from './shared'
import { imeiHit, OWNERSHIP_META, STATUS_META, unitTitle, type StockGroup } from './stock-lib'

// El separador arranca donde arranca el texto (después de la bandeja con el equipo).
const INSET = { '--row-inset': '74px' } as CSSProperties
const INSET_ACCESSORY = { '--row-inset': '56px' } as CSSProperties

const TITLE = 'min-w-0 truncate text-[16px] leading-[22px] font-medium lg:text-[14px] lg:leading-5'
const META = 'flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[13px] leading-[18px] text-ink-2 lg:text-[12px] lg:leading-4'
// En la compu, tres columnas de números alineadas a la derecha (las mismas en todas las filas).
const COL = 'nums hidden text-right text-[14px] leading-5 lg:block'
// Dentro de la grilla de un equipo, esas columnas ocupan los dos renglones, centradas.
const TALL = 'lg:row-span-2 lg:row-start-1 lg:self-center'

function Margin({ item }: { item: StockItem }) {
  const m = margin(item.price_usd, item.cost_usd)
  return (
    <span className={m.usd < 0 ? TONE_TEXT.red : 'text-ink-2'}>
      {usd(m.usd)} <span className="text-[12px] text-ink-3">{pctPlain(m.pct)}</span>
    </span>
  )
}

const DeviceRow = memo(function DeviceRow({
  item, supplier, hit, now, onOpen,
}: {
  item: StockItem
  supplier: SupplierBalance | undefined
  hit: number
  now: number
  onOpen: (id: string) => void
}) {
  const own = OWNERSHIP_META[item.ownership]
  const status = STATUS_META[item.status]
  return (
    <button
      type="button"
      onClick={() => onOpen(item.id)}
      style={INSET}
      className="grid w-full grid-cols-[46px_minmax(0,1fr)_auto] items-start gap-x-3 px-4 py-2.5 text-left outline-offset-[-2px] transition-colors duration-150 active:bg-fill-4 hoverable:hover:bg-fill-4 lg:grid-cols-[46px_minmax(0,1fr)_92px_112px_100px] lg:py-2"
    >
      <span className="row-span-2 row-start-1 self-center">
        <DeviceTile model={item.model ?? item.title} color={item.color} category={item.category as DeviceCategory} size={46} />
      </span>
      <span className="col-start-2 row-start-1 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
        <span className={TITLE}>{unitTitle(item)}</span>
        <Pill color={own.color}>{own.label}</Pill>
        {status && <Pill color={status.color}>{status.label}</Pill>}
      </span>
      {/* En el celular el renglón de datos pasa por debajo del precio: entra en una línea. */}
      <span className={cn(META, 'col-span-2 col-start-2 row-start-2 mt-0.5 lg:col-span-1')}>
        <ImeiTail imei={item.imei} hit={hit} />
        <ConditionTag item={item} />
        <SupplierTag supplier={supplier} />
        <Age since={item.received_at} now={now} />
      </span>
      <span className={cn(COL, TALL, 'text-ink-2 lg:col-start-3')}>{usd(item.cost_usd)}</span>
      <span className={cn(COL, TALL, 'lg:col-start-4')}>
        <Margin item={item} />
      </span>
      <span className={cn('nums col-start-3 row-start-1 text-right text-[16px] leading-[22px] font-semibold lg:col-start-5 lg:text-[14px] lg:leading-5', TALL)}>
        {usd(item.price_usd)}
      </span>
    </button>
  )
})

const AccessoryRow = memo(function AccessoryRow({
  item, supplier, onOpen, onQty,
}: {
  item: StockItem
  supplier: SupplierBalance | undefined
  onOpen: (id: string) => void
  onQty: (id: string, qty: number) => void
}) {
  const own = OWNERSHIP_META[item.ownership]
  const IconCmp = item.category === 'airpods' ? Headphones : Package
  return (
    // El contador no puede ir dentro de un botón: la fila es un contenedor y el botón es la parte de la izquierda.
    <div
      style={INSET_ACCESSORY}
      className="flex items-center gap-3 px-4 transition-colors duration-150 has-[[data-main]:active]:bg-fill-4 hoverable:hover:bg-fill-4"
    >
      <button
        type="button"
        data-main
        onClick={() => onOpen(item.id)}
        className="flex min-w-0 flex-1 items-center gap-3 py-2.5 text-left outline-offset-[-2px] lg:py-2"
      >
        <span className="grid size-7 shrink-0 place-items-center rounded-[8px] bg-fill-3 text-ink-2">
          <IconCmp size={17} />
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn(TITLE, 'block')}>{item.title}</span>
          <span className={cn(META, 'mt-0.5')}>
            <span className="nums shrink-0 font-semibold text-ink lg:hidden">{usd(item.price_usd)}</span>
            {item.qty === 0 ? <Pill color="red">Sin stock</Pill> : <Pill color={own.color}>{own.label}</Pill>}
            <SupplierTag supplier={supplier} />
          </span>
        </span>
      </button>
      <Stepper value={item.qty} min={0} max={999} onChange={(q) => onQty(item.id, q)} />
      <span className={cn(COL, 'w-[92px] text-ink-2')}>{usd(item.cost_usd)}</span>
      <span className={cn(COL, 'w-[112px]')}>
        <Margin item={item} />
      </span>
      <span className={cn(COL, 'w-[100px] font-semibold')}>{usd(item.price_usd)}</span>
    </div>
  )
})

/** Los nombres de las columnas, sólo en la compu. Alineados con los números de las filas. */
function Columns() {
  return (
    <div aria-hidden className="hidden gap-3 pr-3 text-[11.5px] leading-4 text-ink-3 lg:flex">
      <span className="w-[92px] text-right">Costo</span>
      <span className="w-[112px] text-right">Margen</span>
      <span className="w-[100px] text-right">Precio</span>
    </div>
  )
}

export function StockList({
  groups, suppliers, query, now, onOpen, onQty,
}: {
  groups: StockGroup[]
  suppliers: Map<string, SupplierBalance>
  /** Lo que se está buscando: para resaltar el final del IMEI que coincidió. */
  query: string
  /** El reloj de la pantalla (useNow): «hace 3 días» se calcula contra esto. */
  now: number
  onOpen: (id: string) => void
  onQty: (id: string, qty: number) => void
}) {
  return (
    <div className="stagger space-y-6 lg:space-y-5">
      {groups.map((g) => (
        <Section
          key={g.key}
          title={
            <>
              {g.title}
              <span className="nums ml-2 font-normal text-ink-3">{g.items.length}</span>
            </>
          }
          action={<Columns />}
        >
          {g.items.map((item) => {
            const supplier = item.supplier_id ? suppliers.get(item.supplier_id) : undefined
            return g.accessory ? (
              <AccessoryRow key={item.id} item={item} supplier={supplier} onOpen={onOpen} onQty={onQty} />
            ) : (
              <DeviceRow key={item.id} item={item} supplier={supplier} hit={imeiHit(query, item.imei)} now={now} onOpen={onOpen} />
            )
          })}
        </Section>
      ))}
    </div>
  )
}
