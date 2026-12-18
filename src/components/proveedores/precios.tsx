'use client'

// «Precios de hoy»: lo que ofrece cada proveedor, variante por variante, con el
// más barato primero. Tocar un precio lo suma al pedido; tocar el precio de
// venta lo copia listo para pegarle al cliente.
//  · Celular: una sección por modelo (su nombre queda fijo arriba mientras se
//    scrollea) y una fila por variante.
//  · Compu: la tabla comparativa (tabla-precios.tsx).

import { memo, useDeferredValue, useMemo } from 'react'
import { BatteryMedium, ClipboardText, Copy, MagnifyingGlass, Tag, WarningCircle } from '@phosphor-icons/react'
import { useNow } from '@/lib/app/now'
import { useCartQty } from '@/lib/app/order-cart'
import { useOrg } from '@/lib/app/providers'
import {
  CHIP_LABEL, filterBoard, usePriceBoard, type BoardFilter, type BoardSupplier, type ChipCategory, type ModelGroup,
  type OfferCell, type PriceBoard, type VariantRow,
} from '@/lib/data/suppliers'
import { errorMessage } from '@/lib/supabase/client'
import { ars, cn, num, plural, timeAgo, usd } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Chips, Pill, Segmented } from '@/components/ui/controls'
import { SearchField } from '@/components/ui/field'
import { Empty } from '@/components/ui/list'
import { useIsDesktop } from '@/components/ui/sheet'
import { DeviceTile } from '@/components/equipos/device-photo'
import type { DeviceCategory } from '@/lib/domain/devices'
import { agregarAlPedido, copiarPrecio } from './acciones'
import { CONDICION, capitalizar, coloresDe, Movimiento, Punto, tinta } from './comun'
import { EsqueletoTabla, TablaPrecios } from './tabla-precios'

export const FILTROS_INICIALES: BoardFilter = { query: '', category: 'todos', condition: 'new' }

// ── Celular: una fila por variante ───────────────────────────────────────────

/** El precio de otro proveedor: una pastilla chica que se toca para sumarlo al pedido. */
function Pastilla({ cell, supplier, orgId }: { cell: OfferCell; supplier: BoardSupplier; orgId: string }) {
  const qty = useCartQty(orgId, cell.offer.id)
  const o = cell.offer
  const used = o.condition !== 'new'
  // Un usado es una unidad: va con su color. Si el proveedor tiene dos precios
  // para lo mismo, los colores son lo que los distingue.
  const colors = used ? (o.colors?.[0] ? capitalizar(o.colors[0]) : '') : cell.multi ? (o.colors ?? []).map(capitalizar).join(', ') : ''
  return (
    <button
      type="button"
      onClick={() => agregarAlPedido(orgId, cell)}
      aria-label={`Sumar al pedido: ${supplier.name}, USD ${num(cell.price)}${qty > 0 ? ` (${qty} en el pedido)` : ''}`}
      // El botón mide 44 px de alto (zona táctil); la pastilla que se ve, 36.
      className="pressable flex h-11 shrink-0 items-center pr-2 last:pr-0"
    >
      <span
        className={cn(
          'flex h-9 items-center gap-1.5 rounded-full pr-3 pl-2.5 text-[13px] leading-none transition-colors duration-200',
          qty > 0 ? 'bg-[color-mix(in_srgb,var(--tint)_15%,transparent)]' : 'bg-fill-4',
        )}
      >
        <Punto color={supplier.color} />
        <span className="max-w-[92px] truncate text-ink-2">{supplier.short}</span>
        <span className="nums font-semibold text-ink">
          {cell.approx ? '≈ ' : ''}
          {num(cell.price)}
        </span>
        {/* Pegado al precio: cuánto lo movió ese proveedor desde su lista anterior. */}
        <Movimiento value={cell.move} />
        {/* Y aparte, cuánto más sale que el más barato. */}
        {cell.diff > 0 && <span className="nums text-ink-3">· +{num(cell.diff)}</span>}
        {used && o.battery !== null && (
          <span className="nums flex items-center gap-0.5 text-ink-2">
            <BatteryMedium size={14} />
            {o.battery}%
          </span>
        )}
        {colors && <span className="max-w-[132px] truncate text-ink-2">{colors}</span>}
        {o.notes && <span className="max-w-[132px] truncate text-ink-2">{o.notes}</span>}
        {supplier.stale && <span style={tinta('orange')}>{supplier.lastLabel.toLowerCase()}</span>}
        {qty > 0 && (
          <span
            key={qty}
            aria-hidden
            className="nums -mr-1 grid h-5 min-w-5 animate-pop place-items-center rounded-full bg-tint px-1.5 text-[11px] font-semibold text-on-tint"
          >
            {qty}
          </span>
        )}
      </span>
    </button>
  )
}

/** El mejor costo y quién lo tiene, en grande: se toca para sumarlo al pedido. */
function Mejor({ row, supplier, orgId }: { row: VariantRow; supplier: BoardSupplier; orgId: string }) {
  const best = row.best
  const qty = useCartQty(orgId, best.offer.id)
  return (
    <button
      type="button"
      onClick={() => agregarAlPedido(orgId, best)}
      aria-label={`Sumar al pedido: ${row.label} de ${supplier.name}, USD ${num(best.price)}${qty > 0 ? ` (${qty} en el pedido)` : ''}`}
      className="pressable -mr-1.5 flex min-h-11 shrink-0 origin-right flex-col items-end justify-center pr-1.5 pl-1 text-right"
    >
      <span className="flex max-w-[140px] items-center gap-1.5 text-[12px] leading-4 text-ink-2">
        <Punto color={supplier.color} />
        <span className="truncate">
          {best.multi && row.condition === 'new' && best.offer.colors?.length
            ? `${supplier.short} · ${best.offer.colors.map(capitalizar).join(', ')}`
            : supplier.name}
        </span>
        {supplier.stale && (
          <span className="shrink-0" style={tinta('orange')}>
            · {supplier.lastLabel.toLowerCase()}
          </span>
        )}
      </span>
      <span className="flex items-center gap-1.5">
        {qty > 0 && (
          <span
            key={qty}
            aria-hidden
            className="nums grid h-5 min-w-5 shrink-0 animate-pop place-items-center rounded-full bg-tint px-1.5 text-[11px] leading-none font-semibold text-on-tint"
          >
            {qty}
          </span>
        )}
        <Movimiento value={best.move} />
        <span className={cn('nums font-rounded text-[22px] leading-7 font-semibold tracking-[-0.02em] transition-colors duration-200', qty > 0 && 'text-tint')}>
          {best.approx ? '≈ ' : ''}
          {num(best.price)}
        </span>
      </span>
    </button>
  )
}

const FilaVariante = memo(function FilaVariante({
  row, suppliers, orgId,
}: {
  row: VariantRow
  suppliers: Record<string, BoardSupplier>
  orgId: string
}) {
  const supplier = suppliers[row.best.supplierId]
  const others = row.cells.length > 1 ? row.cells.slice(1) : null
  const cond = row.condition === 'cpo' || row.condition === 'openbox' ? CONDICION[row.condition] : null
  return (
    <li className={cn('px-4 pt-2.5', others ? 'pb-1.5' : 'pb-2.5')}>
      <div className="flex items-stretch gap-2">
        {/* Qué es y a cuánto se vende: se toca para copiarlo. */}
        <button
          type="button"
          onClick={() => void copiarPrecio(row)}
          aria-label={`Copiar el precio de venta de ${row.label}`}
          className="pressable flex min-h-11 min-w-0 flex-1 origin-left flex-col justify-center text-left"
        >
          <span className="flex min-w-0 items-baseline gap-2">
            <span className={cn('t-headline', row.compact ? 'shrink-0' : 'min-w-0 truncate')}>{row.short}</span>
            {cond && (
              <Pill color={cond.color} className="self-center">
                {cond.label}
              </Pill>
            )}
            {row.detail && <span className="min-w-[2ch] flex-1 truncate text-[13px] leading-[18px] text-ink-3">{row.detail}</span>}
          </span>
          <span className="nums mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[13px] leading-[18px] text-ink-2">
            <span className="whitespace-nowrap">
              Venta <span className="font-semibold text-ink">{usd(row.publicUsd)}</span>
            </span>
            {row.publicArs > 0 && <span className="whitespace-nowrap">· {ars(row.publicArs)}</span>}
            <Copy size={12} weight="bold" className="shrink-0 text-ink-3" />
          </span>
        </button>

        <Mejor row={row} supplier={supplier} orgId={orgId} />
      </div>

      {others && (
        <div className="no-scrollbar -mx-4 mt-0.5 flex overflow-x-auto px-4">
          {others.map((cell) => (
            <Pastilla key={cell.offer.id} cell={cell} supplier={suppliers[cell.supplierId]} orgId={orgId} />
          ))}
        </div>
      )}
    </li>
  )
})

// El nombre del modelo queda fijo debajo de la barra mientras pasan sus
// variantes. Su fondo se estira hacia arriba (::before) para tapar las filas
// que ya pasaron: sin eso se verían asomar, desteñidas, entre la barra y el
// nombre. El degradé de abajo (::after) hace que las filas se pierdan suave.
const ENCABEZADO =
  't-headline sticky top-[calc(var(--safe-top)+52px)] z-10 -mx-1 flex h-[52px] items-center gap-2.5 bg-canvas px-2 ' +
  'before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-32 before:bg-canvas ' +
  'after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-2 after:bg-[linear-gradient(to_bottom,var(--canvas),transparent)]'

function Secciones({
  groups, suppliers, orgId,
}: {
  groups: ModelGroup[]
  suppliers: Record<string, BoardSupplier>
  orgId: string
}) {
  return (
    // `isolate` encierra los z-index de las secciones. El recorte (arriba y abajo,
    // no a los costados) corta el fondo estirado del primer encabezado para que
    // no tape los filtros. Va con clip-path y no con overflow: clip-path sólo
    // recorta el dibujo, así el `sticky` sigue pegándose a la pantalla en
    // cualquier navegador.
    <div className="isolate animate-fade pb-1 [clip-path:inset(0_-100vmax)]">
      {groups.map((g, i) => (
        // Cada sección queda por encima de la siguiente: el fondo estirado de un
        // encabezado nunca tapa la tarjeta de la sección de arriba.
        <section key={g.key} className="relative" style={{ zIndex: groups.length - i }}>
          <h3 className={ENCABEZADO}>
            <DeviceTile model={g.title} colors={coloresDe(g)} category={g.rows[0]?.category as DeviceCategory} cover size={38} />
            <span className="truncate">{g.title}</span>
          </h3>
          <ul className="card rows mt-1 overflow-hidden">
            {g.rows.map((r) => (
              <FilaVariante key={r.key} row={r} suppliers={suppliers} orgId={orgId} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function EsqueletoSecciones() {
  return (
    <div aria-hidden className="space-y-6 pt-5">
      {[3, 2, 3].map((rows, i) => (
        <div key={i}>
          <span className="skeleton ml-4 block h-4 w-40" />
          <div className="card rows mt-3 overflow-hidden">
            {Array.from({ length: rows }, (_, j) => (
              <div key={j} className="flex items-center gap-3 px-4 py-3.5">
                <div className="min-w-0 flex-1 space-y-2">
                  <span className="skeleton block h-4 w-16" />
                  <span className="skeleton block h-3 w-44" />
                </div>
                <div className="flex flex-col items-end gap-2">
                  <span className="skeleton h-3 w-20" />
                  <span className="skeleton h-5 w-14" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

// ── El resumen de arriba ─────────────────────────────────────────────────────

function Resumen({
  board, loading, onCargar,
}: {
  board: PriceBoard
  loading: boolean
  onCargar: (supplierId?: string) => void
}) {
  // El «hace 12 min» se mantiene al día aunque no llegue nada nuevo.
  const now = useNow(60_000)
  const withOffers = board.suppliers.filter((s) => s.offers > 0).length
  const ago = timeAgo(board.lastListAt, now)
  return (
    <div>
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12.5px]">
          {loading ? (
            <span aria-hidden className="skeleton block h-3.5 w-52 max-w-full" />
          ) : board.variants === 0 ? (
            <p>Las listas de tus proveedores, comparadas.</p>
          ) : (
            // En el celular son dos renglones prolijos (sin un «·» colgando); más ancho, una sola línea.
            <p>
              <span>
                {plural(withOffers, 'proveedor', 'proveedores')} · {plural(board.variants, 'producto', 'productos')}
              </span>
              <span className="hidden sm:inline"> · </span>
              <span className="block first-letter:uppercase sm:inline">
                {ago === 'recién' ? 'la última lista llegó recién' : `última lista ${ago}`}
              </span>
            </p>
          )}
        </div>
        <Button icon={<ClipboardText size={17} weight="bold" />} onClick={() => onCargar()}>
          Cargar lista
        </Button>
      </div>

      {/* Quién no mandó lista hoy: se toca para cargársela. */}
      {!loading && board.variants > 0 && board.missing.length > 0 && (
        <div className="no-scrollbar -mx-4 flex items-center overflow-x-auto px-4 lg:mx-0 lg:px-0">
          <span className="shrink-0 pr-2 text-[13px] leading-[18px] font-medium lg:text-[12.5px]" style={tinta('orange')}>
            Sin lista hoy
          </span>
          {board.missing.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onCargar(s.id)}
              title={`Cargar la lista de ${s.name}`}
              className="pressable flex h-11 shrink-0 items-center pr-1.5 lg:h-9"
            >
              <Pill color="orange" dot>
                {s.name}
              </Pill>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ── La vista ─────────────────────────────────────────────────────────────────

export function Precios({
  filtros, onFiltros, onCargar, onProveedor, onComunidades,
}: {
  filtros: BoardFilter
  onFiltros: (next: BoardFilter) => void
  /** Abre «Cargar lista» (con un proveedor ya elegido, si viene). */
  onCargar: (supplierId?: string) => void
  onProveedor: (supplierId: string) => void
  /** Cómo traer las listas que pasan por comunidades. */
  onComunidades: () => void
}) {
  const { orgId } = useOrg()
  const desktop = useIsDesktop()
  const { board, loading, error, retry } = usePriceBoard()
  // Lo que se tipea se aplica sin trabar el teclado.
  const query = useDeferredValue(filtros.query)
  const view = useMemo(
    () => filterBoard(board, { query, category: filtros.category, condition: filtros.condition }),
    [board, query, filtros.category, filtros.condition],
  )
  const categories = useMemo(
    () => [
      { value: 'todos' as const, label: 'Todos' },
      ...view.categories.map((c) => ({ value: c, label: CHIP_LABEL[c] })),
    ],
    [view.categories],
  )
  // Si no hay nada con ese filtro, ¿lo hay del otro lado (sellados ↔ usados)?
  const other = view.condition === 'new' ? 'used' : 'new'
  const elsewhere = useMemo(
    () => (view.rows > 0 || !(board.has.fresh && board.has.used) ? 0 : filterBoard(board, { query, category: 'todos', condition: other }).rows),
    [board, query, other, view.rows],
  )

  if (loading) {
    return (
      <div>
        <Resumen board={board} loading onCargar={onCargar} />
        {desktop ? <EsqueletoTabla /> : <EsqueletoSecciones />}
      </div>
    )
  }

  if (board.variants === 0) {
    return (
      <div>
        <Resumen board={board} loading={false} onCargar={onCargar} />
        {error ? (
          <Empty
            icon={<WarningCircle size={30} />}
            title="No pudimos traer los precios"
            text={errorMessage(error)}
            action={
              <Button variant="gray" onClick={retry}>
                Probar de nuevo
              </Button>
            }
          />
        ) : (
          <Empty
            icon={<Tag size={30} />}
            title="Todavía no hay precios"
            text="Pegá la lista que te manda cada proveedor por WhatsApp y acá vas a ver quién tiene cada equipo más barato."
            action={
              <div className="flex flex-col items-center gap-1">
                <Button icon={<ClipboardText size={17} weight="bold" />} onClick={() => onCargar()}>
                  Cargar la primera lista
                </Button>
                <Button variant="plain" onClick={onComunidades}>Me llegan por una comunidad</Button>
              </div>
            }
          />
        )}
      </div>
    )
  }

  return (
    <div>
      <Resumen board={board} loading={false} onCargar={onCargar} />

      <div className="mt-2 lg:mt-3 lg:flex lg:items-center lg:gap-3">
        {/* Buscador y sellados/usados comparten renglón (miden lo mismo de alto): quedan más precios a la vista. */}
        <div className="flex items-center gap-2 lg:contents">
          <SearchField
            value={filtros.query}
            onChange={(v) => onFiltros({ ...filtros, query: v })}
            placeholder={desktop ? 'Buscar modelo, capacidad o color' : 'Buscar'}
            className="min-w-0 flex-1 lg:w-[280px] lg:flex-none"
          />
          {board.has.fresh && board.has.used && (
            <Segmented
              value={view.condition}
              onChange={(v) => onFiltros({ ...filtros, condition: v })}
              options={[
                { value: 'new', label: 'Sellados' },
                { value: 'used', label: 'Usados' },
              ]}
              className="w-[168px] shrink-0 lg:w-[200px]"
            />
          )}
        </div>
        {view.categories.length > 1 && (
          <Chips<ChipCategory | 'todos'>
            value={view.category}
            onChange={(v) => onFiltros({ ...filtros, category: v })}
            options={categories}
            className="mt-2.5 lg:mx-0 lg:mt-0 lg:min-w-0 lg:flex-1 lg:px-0 lg:[mask-image:none]"
          />
        )}
      </div>

      {view.rows === 0 ? (
        elsewhere > 0 ? (
          <Empty
            icon={<MagnifyingGlass size={30} />}
            title={`Nada entre los ${view.condition === 'new' ? 'sellados' : 'usados'}`}
            text={`Pero hay ${plural(elsewhere, 'producto', 'productos')} con eso entre los ${other === 'new' ? 'sellados' : 'usados'}.`}
            action={
              <Button onClick={() => onFiltros({ ...filtros, condition: other, category: 'todos' })}>
                Ver en {other === 'new' ? 'Sellados' : 'Usados'}
              </Button>
            }
          />
        ) : (
          <Empty
            icon={<MagnifyingGlass size={30} />}
            title="Nada con ese filtro"
            text={
              filtros.query.trim()
                ? `Ningún proveedor tiene «${filtros.query.trim()}» en sus listas de hoy.`
                : 'No hay productos en esta categoría.'
            }
            action={
              <Button variant="gray" onClick={() => onFiltros({ ...filtros, query: '', category: 'todos' })}>
                Limpiar filtros
              </Button>
            }
          />
        )
      ) : desktop ? (
        <div className="mt-3">
          <TablaPrecios groups={view.groups} columns={view.columns} orgId={orgId} onProveedor={onProveedor} />
        </div>
      ) : (
        <Secciones groups={view.groups} suppliers={board.byId} orgId={orgId} />
      )}
    </div>
  )
}
