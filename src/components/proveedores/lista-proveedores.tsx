'use client'

// La pestaña Proveedores: una tarjeta por proveedor con lo que importa de un
// vistazo (¿mandó la lista de hoy?, ¿cuántos equipos suyos tengo?, ¿cuánto le
// debo?) y la hoja para crear o editar uno.

import { useId, useMemo, useState } from 'react'
import { CaretRight, Check, CheckCircle, Plus, Truck, WarningCircle } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useOrg } from '@/lib/app/providers'
import { useOffers, useSuppliers } from '@/lib/data/business'
import { qk } from '@/lib/data/core'
import {
  createSupplier, nextSupplierColor, normalizePhone, SUPPLIER_COLORS, updateSupplier, useInvalidate,
} from '@/lib/data/suppliers'
import type { SupplierBalance, SysColor } from '@/lib/db/types'
import { haptic } from '@/lib/haptics'
import { errorMessage } from '@/lib/supabase/client'
import { chatListTime, cn, daysAgo, fold, formatPhone, hora, initials, plural, usd } from '@/lib/utils'
import { AnimatedNumber } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/controls'
import { Field, Input, Textarea } from '@/components/ui/field'
import { Empty, IconTile, Row, Section, Stat } from '@/components/ui/list'
import { Sheet, useIsDesktop } from '@/components/ui/sheet'
import { Etiqueta, tinta } from './comun'

/** El cuadradito de color con las iniciales: la cara del proveedor. */
export function Ficha({ supplier, size = 44 }: { supplier: Pick<SupplierBalance, 'name' | 'color'>; size?: number }) {
  return (
    <IconTile color={supplier.color} size={size}>
      <span className="font-rounded leading-none font-semibold select-none" style={{ fontSize: Math.round(size * 0.38) }}>
        {initials(supplier.name)}
      </span>
    </IconTile>
  )
}

// ── La tarjeta de un proveedor ───────────────────────────────────────────────

function Tarjeta({
  supplier: s, products, onOpen,
}: {
  supplier: SupplierBalance
  products: number
  onOpen: (supplierId: string) => void
}) {
  const today = !!s.last_list_at && daysAgo(s.last_list_at) === 0
  const owes = s.balance_usd > 0.5
  const favor = s.balance_usd < -0.5
  return (
    <button
      type="button"
      onClick={() => onOpen(s.id)}
      className="card pressable block w-full p-4 text-left outline-offset-[-2px] hoverable:hover:shadow-[0_0_0_1px_var(--line-strong)]"
    >
      <div className="flex items-start gap-3">
        <Ficha supplier={s} />
        <div className="min-w-0 flex-1">
          <p className="t-headline truncate lg:text-[15px] lg:leading-5">{s.name}</p>
          <p className="truncate text-[14px] leading-[19px] text-ink-2 lg:text-[13px] lg:leading-[18px]" style={today ? undefined : tinta('orange')}>
            {today
              ? `Lista de hoy ${hora(s.last_list_at)} · ${plural(products, 'producto', 'productos')}`
              : s.last_list_at
                ? `Sin lista hoy · la última, ${chatListTime(s.last_list_at).toLowerCase()}`
                : 'Sin lista hoy'}
          </p>
          <p className="truncate text-[14px] leading-[19px] text-ink-2 lg:text-[13px] lg:leading-[18px]">
            {s.consigned_units > 0
              ? `${plural(s.consigned_units, 'equipo', 'equipos')} en consignación · ${usd(s.consigned_value_usd)}`
              : 'Sin equipos suyos en el local'}
          </p>
        </div>
        <CaretRight size={14} weight="bold" className="mt-1 shrink-0 text-ink-3" />
      </div>

      <div className="mt-3 flex min-h-7 items-center justify-between gap-3 border-t border-line pt-3">
        {owes || favor ? (
          <>
            <span className="text-[14px] leading-[19px] text-ink-2 lg:text-[13px]">{owes ? 'Le debés' : 'A tu favor'}</span>
            <span
              className="nums font-rounded text-[22px] leading-7 font-semibold tracking-[-0.02em] lg:text-[19px] lg:leading-6"
              style={favor ? tinta('blue') : undefined}
            >
              {usd(Math.abs(s.balance_usd))}
            </span>
          </>
        ) : (
          <span className="flex items-center gap-1.5 text-[15px] leading-5 font-semibold lg:text-[13.5px]" style={tinta('green')}>
            <CheckCircle size={18} weight="fill" />
            Al día
          </span>
        )}
      </div>
    </button>
  )
}

function EsqueletoTarjetas() {
  return (
    <div aria-hidden className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className="card p-4">
          <div className="flex items-start gap-3">
            <span className="skeleton size-11 shrink-0 !rounded-[12px]" />
            <div className="min-w-0 flex-1 space-y-2 pt-1">
              <span className="skeleton block h-4 w-32" />
              <span className="skeleton block h-3 w-48 max-w-full" />
              <span className="skeleton block h-3 w-40 max-w-full" />
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-line pt-3.5">
            <span className="skeleton h-3 w-16" />
            <span className="skeleton h-5 w-24" />
          </div>
        </div>
      ))}
    </div>
  )
}

// ── La vista ─────────────────────────────────────────────────────────────────

export function ListaProveedores({
  onOpen, onNuevo,
}: {
  onOpen: (supplierId: string) => void
  onNuevo: () => void
}) {
  const suppliers = useSuppliers()
  const offers = useOffers()
  const [archivados, setArchivados] = useState(false)
  const products = useMemo(() => {
    const count = new Map<string, number>()
    for (const o of offers.data ?? []) count.set(o.supplier_id, (count.get(o.supplier_id) ?? 0) + 1)
    return count
  }, [offers.data])

  if (suppliers.isPending) {
    return (
      <div>
        <div aria-hidden className="card mb-4 p-5">
          <span className="skeleton block h-3 w-28" />
          <span className="skeleton mt-3 block h-8 w-44" />
          <span className="skeleton mt-3 block h-3 w-56 max-w-full" />
        </div>
        <EsqueletoTarjetas />
      </div>
    )
  }
  if (suppliers.error && !suppliers.data) {
    return (
      <Empty
        icon={<WarningCircle size={30} />}
        title="No pudimos traer los proveedores"
        text={errorMessage(suppliers.error)}
        action={
          <Button variant="gray" onClick={() => void suppliers.refetch()}>
            Probar de nuevo
          </Button>
        }
      />
    )
  }

  // Por nombre, sin distinguir mayúsculas («iPoint» va antes que «Tecno»).
  const all = (suppliers.data ?? []).slice().sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }))
  const active = all.filter((s) => s.is_active)
  const archived = all.filter((s) => !s.is_active)
  if (all.length === 0) {
    return (
      <Empty
        icon={<Truck size={30} />}
        title="Sumá tu primer proveedor"
        text="Cargá a quién le comprás: vas a poder comparar sus listas, hacerle pedidos y llevar la cuenta de lo que le debés."
        action={
          <Button icon={<Plus size={17} weight="bold" />} onClick={onNuevo}>
            Nuevo proveedor
          </Button>
        }
      />
    )
  }

  // Lo que se debe no desaparece por archivar al proveedor.
  const debt = all.reduce((sum, s) => sum + Math.max(0, s.balance_usd), 0)
  const debtors = all.filter((s) => s.balance_usd > 0.5).length
  const units = active.reduce((sum, s) => sum + s.consigned_units, 0)
  const value = active.reduce((sum, s) => sum + s.consigned_value_usd, 0)
  const withList = active.filter((s) => s.last_list_at && daysAgo(s.last_list_at) === 0).length

  return (
    <div>
      <div className="card mb-4 flex flex-wrap items-end gap-x-10 gap-y-4 p-5">
        <div className="min-w-0 flex-1 basis-56">
          <p className="text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">{debt > 0.5 ? 'Les debés en total' : 'Cuenta con proveedores'}</p>
          <p className="nums mt-0.5 font-rounded text-[34px] leading-[41px] font-semibold tracking-[-0.022em] lg:text-[30px] lg:leading-9">
            {debt > 0.5 ? (
              <AnimatedNumber value={debt} format={(n) => usd(Math.abs(n - debt) < 0.5 ? debt : Math.round(n))} intro />
            ) : (
              <span style={tinta('green')}>Al día</span>
            )}
          </p>
          <p className="mt-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
            {debt > 0.5
              ? `A ${plural(debtors, 'proveedor', 'proveedores')}, por equipos en consignación que ya vendiste.`
              : 'No le debés nada a ningún proveedor.'}
          </p>
        </div>
        <div className="flex gap-8">
          <Stat
            label="En consignación"
            value={units > 0 ? plural(units, 'equipo', 'equipos') : '—'}
            sub={units > 0 ? usd(value) : 'Nada en el local'}
          />
          <Stat
            label="Listas de hoy"
            value={`${withList} de ${active.length}`}
            tone={withList < active.length ? 'orange' : undefined}
            sub={withList < active.length ? 'Faltan listas' : 'Están todas'}
          />
        </div>
      </div>

      <div className="stagger grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
        {active.map((s) => (
          <Tarjeta key={s.id} supplier={s} products={products.get(s.id) ?? 0} onOpen={onOpen} />
        ))}
      </div>

      {archived.length > 0 && (
        <div className="mt-6">
          {archivados ? (
            <Section title="Archivados" className="lg:max-w-[560px]">
              {archived.map((s) => (
                <Row
                  key={s.id}
                  inset={64}
                  icon={<Ficha supplier={s} size={36} />}
                  title={s.name}
                  subtitle={s.balance_usd > 0.5 ? `Todavía le debés ${usd(s.balance_usd)}` : 'Sin deuda'}
                  onClick={() => onOpen(s.id)}
                />
              ))}
            </Section>
          ) : (
            <Button variant="plain" onClick={() => setArchivados(true)}>
              Ver archivados ({archived.length})
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

// ── Crear o editar un proveedor ──────────────────────────────────────────────

const COLOR_NAME: Record<SysColor, string> = {
  blue: 'Azul', green: 'Verde', red: 'Rojo', orange: 'Naranja', yellow: 'Amarillo', mint: 'Menta', teal: 'Verde azulado',
  cyan: 'Celeste', indigo: 'Índigo', purple: 'Violeta', pink: 'Rosa', brown: 'Marrón', gray: 'Gris',
}

export function FormProveedor({
  open, onOpenChange, supplier, onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** null = proveedor nuevo */
  supplier: SupplierBalance | null
  onSaved?: (supplierId: string) => void
}) {
  const { orgId } = useOrg()
  const desktop = useIsDesktop()
  const suppliers = useSuppliers()
  const invalidate = useInvalidate()
  const formId = useId()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [color, setColor] = useState<SysColor>('blue')
  const [ownership, setOwnership] = useState<'consignment' | 'own'>('consignment')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)

  // Cada vez que se abre, el formulario arranca con los datos de ese proveedor
  // (o en blanco). Se ajusta durante el render: la hoja nunca muestra lo anterior.
  const [seen, setSeen] = useState<string | null>(null)
  const token = open ? supplier?.id ?? 'nuevo' : null
  if (token !== seen) {
    setSeen(token)
    if (token) {
      setName(supplier?.name ?? '')
      setPhone(supplier?.phone ? formatPhone(supplier.phone) : '')
      setColor(supplier?.color ?? nextSupplierColor(suppliers.data ?? []))
      setOwnership(supplier?.default_ownership ?? 'consignment')
      setNotes(supplier?.notes ?? '')
    }
  }

  const clean = name.trim().replace(/\s+/g, ' ')
  const duplicate = clean.length > 0 && (suppliers.data ?? []).some((s) => s.id !== supplier?.id && fold(s.name) === fold(clean))
  const normalized = normalizePhone(phone)
  const valid = clean.length >= 2 && !duplicate

  async function guardar(e: React.FormEvent) {
    e.preventDefault()
    if (!valid || busy) return
    setBusy(true)
    try {
      const input = { name: clean, phone: normalized, color, default_ownership: ownership, notes: notes.trim() || null }
      let id = supplier?.id
      if (supplier) await updateSupplier(supplier.id, input)
      else id = (await createSupplier(orgId, input)).id
      await invalidate(qk.suppliers(orgId))
      haptic('success')
      toast.success(supplier ? 'Proveedor actualizado' : `${clean} ya es tu proveedor`)
      onOpenChange(false)
      if (id) onSaved?.(id)
    } catch (err) {
      haptic('warning')
      toast.error('No se pudo guardar', { description: errorMessage(err) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={supplier ? 'Editar proveedor' : 'Nuevo proveedor'}
      size="sm"
      footer={
        <Button type="submit" form={formId} size="lg" block loading={busy} disabled={!valid}>
          {supplier ? 'Guardar cambios' : 'Crear proveedor'}
        </Button>
      }
    >
      <form id={formId} onSubmit={guardar} className="space-y-4 pb-2">
        <Field label="Nombre" error={duplicate ? 'Ya tenés un proveedor con ese nombre.' : undefined}>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Tecno Import"
            maxLength={80}
            autoComplete="off"
            autoCapitalize="words"
            enterKeyHint="next"
            // En el celular el teclado no salta solo: primero se ve el formulario entero.
            autoFocus={desktop && !supplier}
          />
        </Field>

        <Field
          label="WhatsApp"
          optional
          hint={normalized ? `Se guarda como ${formatPhone(normalized)}.` : 'Con característica. Sirve para mandarle los pedidos con un toque.'}
        >
          <Input
            type="tel"
            inputMode="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="351 555 0111"
            autoComplete="off"
            maxLength={24}
          />
        </Field>

        <div>
          <Etiqueta>Color</Etiqueta>
          <div className="-mx-1 flex flex-wrap">
            {SUPPLIER_COLORS.map((c) => {
              const on = c === color
              return (
                <button
                  key={c}
                  type="button"
                  aria-label={COLOR_NAME[c]}
                  aria-pressed={on}
                  title={COLOR_NAME[c]}
                  onClick={() => {
                    if (!on) haptic('soft')
                    setColor(c)
                  }}
                  className="pressable grid size-11 place-items-center rounded-full lg:size-9"
                >
                  <span
                    className={cn(
                      'grid size-8 place-items-center rounded-full text-white transition-shadow duration-200 lg:size-[26px]',
                      on && 'shadow-[0_0_0_2px_var(--surface),0_0_0_4px_var(--sw)]',
                    )}
                    style={{ background: `var(--${c})`, '--sw': `var(--${c})` } as React.CSSProperties}
                  >
                    {on && <Check size={14} weight="bold" className="animate-pop" />}
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        <div>
          <Etiqueta>Cómo trabajás con él</Etiqueta>
          <Segmented
            value={ownership}
            onChange={setOwnership}
            options={[
              { value: 'consignment', label: 'Consignación' },
              { value: 'own', label: 'Compra directa' },
            ]}
          />
          <p className="mt-1.5 px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
            {ownership === 'consignment'
              ? 'Te deja los equipos y le pagás cada uno cuando lo vendés: la deuda aparece sola en su cuenta corriente.'
              : 'Le comprás la mercadería: lo que entra al stock es tuyo y vender no genera deuda.'}
          </p>
        </div>

        <Field label="Notas" optional>
          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            maxLength={400}
            placeholder="Manda la lista todos los días a las 10. Transferencia +3%."
          />
        </Field>
      </form>
    </Sheet>
  )
}
