'use client'

// La tabla comparativa de la compu: una fila por variante y una columna por
// proveedor. La celda más barata va en verde; las demás dicen cuánto más salen.
// Un clic en una celda suma esa oferta al pedido; en «Venta», copia el precio
// listo para pegarle al cliente.

import { memo, useEffect, useRef, useState } from 'react'
import { useCartQty } from '@/lib/app/order-cart'
import type { BoardSupplier, ModelGroup, OfferCell, VariantRow } from '@/lib/data/suppliers'
import { ars, cn, num, usd } from '@/lib/utils'
import { Pill } from '@/components/ui/controls'
import { DeviceTile } from '@/components/equipos/device-photo'
import type { DeviceCategory } from '@/lib/domain/devices'
import { agregarAlPedido, copiarPrecio } from './acciones'
import { CONDICION, capitalizar, coloresDe, Movimiento, Punto, tinta } from './comun'

const TH =
  'bg-surface px-2 py-2.5 text-right align-bottom text-[12.5px] leading-4 font-medium text-ink-2 shadow-[inset_0_-1px_0_var(--line)]'
const TD = 'border-b border-line align-middle'
// `pressable` ya trae la transición del fondo: sumarle otra utilidad de transición se la pisaría.
const CELDA = 'pressable relative flex min-h-[42px] w-full flex-col items-end justify-center rounded-[10px] px-2.5 py-1 text-right'

function Celda({ cell, orgId, supplier }: { cell: OfferCell; orgId: string; supplier: BoardSupplier }) {
  const qty = useCartQty(orgId, cell.offer.id)
  const o = cell.offer
  const best = cell.diff === 0
  const colors = (o.colors ?? []).map(capitalizar)
  // En un usado cada oferta es una unidad: su batería y su color van en la celda.
  // En un sellado con dos precios del mismo proveedor, los colores los distinguen.
  const unit =
    o.condition === 'new'
      ? cell.multi ? colors.join(', ') : ''
      : [o.battery ? `${o.battery}%` : null, colors[0] ?? null].filter(Boolean).join(' · ')
  const second = [cell.diff > 0 ? `+${num(cell.diff)}` : null, unit || null, (o.notes ?? '').trim() || null].filter(Boolean).join(' · ')
  return (
    <button
      type="button"
      onClick={() => agregarAlPedido(orgId, cell)}
      title={`Sumar al pedido · ${supplier.name}${colors.length ? ` · ${colors.join(', ')}` : ''}`}
      aria-label={`Sumar al pedido: ${supplier.name}, USD ${num(cell.price)}${qty > 0 ? ` (${qty} en el pedido)` : ''}`}
      className={cn(
        CELDA,
        best
          ? 'bg-[color-mix(in_srgb,var(--green)_16%,transparent)] hoverable:hover:bg-[color-mix(in_srgb,var(--green)_26%,transparent)]'
          : 'hoverable:hover:bg-fill-3',
        qty > 0 && 'shadow-[inset_0_0_0_1.5px_var(--tint)]',
      )}
    >
      <span className={cn('nums flex items-center gap-1.5', best && 'font-semibold')}>
        <Movimiento value={cell.move} />
        <span>
          {cell.approx ? '≈ ' : ''}
          {num(cell.price)}
        </span>
      </span>
      {second && <span className="nums max-w-full truncate text-[11px] leading-[14px] text-ink-3">{second}</span>}
      {qty > 0 && (
        <span
          key={qty}
          aria-hidden
          className="nums absolute -top-1.5 -right-1.5 grid h-[18px] min-w-[18px] animate-pop place-items-center rounded-full bg-tint px-1 text-[10.5px] leading-none font-semibold text-on-tint"
        >
          {qty}
        </span>
      )}
    </button>
  )
}

const Fila = memo(function Fila({
  row, columns, orgId,
}: {
  row: VariantRow
  columns: BoardSupplier[]
  orgId: string
}) {
  const cond = row.condition === 'cpo' || row.condition === 'openbox' ? CONDICION[row.condition] : null
  return (
    <tr className="transition-colors duration-150 hoverable:hover:bg-fill-4">
      <td className={cn(TD, 'py-2 pr-2 pl-5')}>
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn('font-semibold', !row.compact && 'truncate')}>{row.short}</span>
          {cond && <Pill color={cond.color}>{cond.label}</Pill>}
        </div>
        {/* En usados cada celda ya dice batería y color de su unidad: acá sería repetirlo. */}
        {row.detail && row.condition === 'new' && <div className="truncate text-[12px] leading-4 text-ink-3">{row.detail}</div>}
      </td>
      {columns.map((c) => {
        const cells = row.bySupplier[c.id]
        return (
          <td key={c.id} className={cn(TD, 'p-1')}>
            {cells ? (
              <div className="space-y-1">
                {cells.map((cell) => (
                  <Celda key={cell.offer.id} cell={cell} orgId={orgId} supplier={c} />
                ))}
              </div>
            ) : (
              <span aria-label="No lo ofrece" className="block pr-2.5 text-right text-ink-4">
                —
              </span>
            )}
          </td>
        )
      })}
      <td className={cn(TD, 'py-1 pr-3 pl-1')}>
        <button
          type="button"
          onClick={() => void copiarPrecio(row)}
          title="Copiar para pasarle al cliente"
          className={cn(CELDA, 'hoverable:hover:bg-fill-3')}
        >
          <span className="nums font-semibold">{usd(row.publicUsd)}</span>
          {row.publicArs > 0 && <span className="nums text-[11.5px] leading-[14px] text-ink-2">{ars(row.publicArs)}</span>}
        </button>
      </td>
    </tr>
  )
})

export function TablaPrecios({
  groups, columns, orgId, onProveedor,
}: {
  groups: ModelGroup[]
  columns: BoardSupplier[]
  orgId: string
  onProveedor: (supplierId: string) => void
}) {
  // Lo que la tabla necesita de ancho para que ningún precio se corte. Si entra,
  // el encabezado queda fijo contra la página al scrollear. Si no (muchos
  // proveedores en una ventana angosta), scrollea de costado; ahí el encabezado
  // ya no puede quedar fijo: el que scrollea pasa a ser el contenedor.
  const need = 210 + columns.length * 104 + 150
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const wide = width > 0 && width < need
  const fijo = wide ? '' : 'sticky top-16 z-10'
  return (
    // La tarjeta (con su sombra) por fuera; adentro, lo que recorta la tabla a
    // sus esquinas redondas. Si entra, se recorta con clip-path (sólo dibujo: el
    // encabezado fijo sigue funcionando); si no, scrollea de costado.
    <div ref={box} className="card animate-fade">
      <div className={wide ? 'overflow-x-auto rounded-[22px]' : '[clip-path:inset(0_round_22px)]'}>
        <table
          className="w-full table-fixed border-separate border-spacing-0 text-[13.5px] leading-[18px] [&_tbody:last-child_tr:last-child_td]:border-b-0"
          style={wide ? { minWidth: need } : undefined}
        >
          <colgroup>
            <col style={{ width: wide ? 210 : '26%' }} />
            {columns.map((c) => (
              <col key={c.id} />
            ))}
            <col style={{ width: 150 }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col" className={cn(TH, fijo, 'pl-5 text-left')}>
                Producto
              </th>
              {columns.map((c) => (
                <th key={c.id} scope="col" className={cn(TH, fijo)}>
                  <button
                    type="button"
                    onClick={() => onProveedor(c.id)}
                    title={`Abrir ${c.name}`}
                    className="pressable ml-auto flex max-w-full flex-col items-end rounded-[8px] px-1.5 py-0.5 text-right hoverable:hover:bg-fill-4"
                  >
                    <span className="flex max-w-full items-center gap-1.5">
                      <Punto color={c.color} />
                      <span className="truncate text-[13px] leading-[18px] font-semibold text-ink">{c.name}</span>
                    </span>
                    <span className="nums text-[11.5px] leading-4 font-normal" style={c.old ? tinta('orange') : undefined}>
                      {c.lastLabel || 'Sin lista'}
                    </span>
                  </button>
                </th>
              ))}
              <th scope="col" className={cn(TH, fijo, 'pr-[22px]')}>
                Venta
              </th>
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g.key}>
              <tr>
                <th
                  scope="colgroup"
                  colSpan={columns.length + 2}
                  className="bg-fill-4 py-1.5 pr-5 pl-3 text-left text-[13.5px] leading-[18px] font-semibold"
                >
                  <span className="flex items-center gap-2.5">
                    <DeviceTile model={g.title} colors={coloresDe(g)} category={g.rows[0]?.category as DeviceCategory} cover size={32} />
                    {g.title}
                  </span>
                </th>
              </tr>
              {g.rows.map((r) => (
                <Fila key={r.key} row={r} columns={columns} orgId={orgId} />
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </div>
  )
}

export function EsqueletoTabla() {
  return (
    <div aria-hidden className="card mt-3 overflow-hidden">
      <div className="flex items-end gap-6 px-5 pt-4 pb-3">
        <span className="skeleton h-3 w-20" />
        <span className="flex-1" />
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="skeleton h-7 w-24" />
        ))}
      </div>
      {Array.from({ length: 9 }, (_, i) => (
        <div key={i} className="flex items-center gap-6 border-t border-line px-5 py-3.5">
          <span className="skeleton h-3.5" style={{ width: `${14 + ((i * 7) % 12)}%` }} />
          <span className="flex-1" />
          {[0, 1, 2, 3].map((j) => (
            <span key={j} className="skeleton h-3.5 w-24" />
          ))}
        </div>
      ))}
    </div>
  )
}
