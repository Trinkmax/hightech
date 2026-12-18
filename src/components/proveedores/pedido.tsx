'use client'

// El pedido que se está armando: la cápsula que flota mientras se miran los
// precios y la hoja «Armar pedido», con un mensaje listo para mandarle a cada
// proveedor por WhatsApp.

import { memo, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { CaretRight, Copy, NotePencil, Package, Plus, Trash, WhatsappLogo } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useOrg } from '@/lib/app/providers'
import { orderMessage, orderTotal, orderUnits, useCart, useCartLines, type CartLine } from '@/lib/app/order-cart'
import { useSuppliers } from '@/lib/data/business'
import { qk } from '@/lib/data/core'
import { saveOrder, useInvalidate } from '@/lib/data/suppliers'
import type { SupplierBalance } from '@/lib/db/types'
import { readDevice, toneOf } from '@/lib/domain/photos'
import { haptic } from '@/lib/haptics'
import { errorMessage } from '@/lib/supabase/client'
import { formatPhone, num, plural, usd, waLink } from '@/lib/utils'
import { AnimatedNumber } from '@/components/ui/bits'
import { Button, IconButton } from '@/components/ui/button'
import { Chips, Stepper } from '@/components/ui/controls'
import { Input, Textarea } from '@/components/ui/field'
import { Empty } from '@/components/ui/list'
import { Confirm, Sheet } from '@/components/ui/sheet'
import { DeviceTile } from '@/components/equipos/device-photo'
import { abrirAfuera, Aviso, capitalizar, copiar, Grupo, Punto, tinta } from './comun'

// ── La cápsula ───────────────────────────────────────────────────────────────

const entero = (n: number) => num(Math.round(n))

/** Flota arriba de la barra inferior mientras el pedido tenga algo (como el reproductor de Música). */
export function CapsulaPedido({ onOpen }: { onOpen: () => void }) {
  const { orgId } = useOrg()
  const lines = useCartLines(orgId)
  const units = orderUnits(lines)
  const total = orderTotal(lines)
  const suppliers = useMemo(() => new Set(lines.map((l) => l.supplierId)).size, [lines])
  // Mientras el número «cuenta» va sin centavos; al llegar muestra el total exacto.
  const money = (n: number) => usd(Math.abs(n - total) < 0.5 ? total : Math.round(n))

  return (
    <>
      {/* Lugar para que la cápsula no tape la última fila. */}
      {units > 0 && <div aria-hidden className="h-[76px] lg:h-16" />}
      <AnimatePresence>
        {units > 0 && (
          <motion.div
            key="capsula"
            initial={{ y: 28, opacity: 0, scale: 0.94 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 20, opacity: 0, scale: 0.96, transition: { duration: 0.18, ease: 'easeIn' } }}
            transition={{ type: 'spring', stiffness: 420, damping: 30, mass: 0.9 }}
            className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--tabbar-space)+8px)] z-30 flex justify-center px-4 lg:bottom-7 lg:left-[var(--sidebar-w)] lg:justify-end lg:px-8"
          >
            <button
              type="button"
              onClick={() => {
                haptic('soft')
                onOpen()
              }}
              className="glass pressable pointer-events-auto flex h-14 max-w-full items-center gap-3 rounded-full pr-4 pl-2 text-left lg:h-[52px]"
            >
              <motion.span
                key={units}
                initial={{ scale: 1.2 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 520, damping: 17 }}
                className="grid size-10 shrink-0 place-items-center rounded-full bg-tint text-on-tint lg:size-9"
              >
                <Package size={20} weight="fill" />
              </motion.span>
              <span className="min-w-0">
                <span className="block truncate text-[15px] leading-5 font-semibold lg:text-[14px]">
                  Pedido · <AnimatedNumber value={units} format={entero} /> {units === 1 ? 'producto' : 'productos'}
                </span>
                <span className="block truncate text-[13px] leading-[17px] text-ink-2 lg:text-[12.5px]">
                  <AnimatedNumber value={total} format={money} />
                  {suppliers > 1 ? ` · ${suppliers} proveedores` : ''}
                </span>
              </span>
              <span className="ml-1 flex shrink-0 items-center gap-0.5 text-[15px] font-semibold text-tint lg:text-[14px]">
                Ver
                <CaretRight size={13} weight="bold" />
              </span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}

// ── Un renglón del pedido ────────────────────────────────────────────────────

const LineaPedido = memo(function LineaPedido({
  line, orgId, supplierName,
}: {
  line: CartLine
  orgId: string
  supplierName: string
}) {
  const [noting, setNoting] = useState(false)
  const cart = useCart.getState()
  const model = readDevice(line.title)?.model ?? line.title
  // Cada color con su muestra (la de ese modelo): se elige de un vistazo.
  const colors = useMemo(
    () =>
      line.colors.map((c) => {
        const tone = toneOf(model, c)
        return {
          value: c,
          label: capitalizar(c),
          icon: tone ? (
            <span
              aria-hidden
              className="size-3 shrink-0 rounded-full shadow-[0_0_0_1px_color-mix(in_srgb,currentColor_32%,transparent)]"
              style={{ background: tone }}
            />
          ) : undefined,
        }
      }),
    [line.colors, model],
  )
  const was = line.priceWas
  return (
    <li className="px-4 py-3">
      <div className="flex items-start gap-3">
        <DeviceTile model={model} color={line.color} colors={line.color ? undefined : line.colors} size={44} />
        <div className="min-w-0 flex-1 self-center">
          <p className="text-[16px] leading-[21px] font-medium lg:text-[14px] lg:leading-5">{line.title}</p>
          {/* Con una sola unidad el precio ya está a la derecha: acá sólo va lo que suma. */}
          {(line.qty > 1 || was !== undefined) && (
            <p className="nums mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[13px] leading-[18px] text-ink-2 lg:text-[12.5px]">
              {line.qty > 1 && <span>{usd(line.unitPriceUsd)} c/u</span>}
              {was !== undefined && (
                <span style={tinta(line.unitPriceUsd > was ? 'red' : 'green')}>
                  {line.unitPriceUsd > was ? 'Subió' : 'Bajó'}: antes {usd(was)}
                </span>
              )}
            </p>
          )}
        </div>
        <p className="nums shrink-0 self-center font-rounded text-[17px] leading-[22px] font-semibold lg:text-[15px] lg:leading-5">
          {usd(line.qty * line.unitPriceUsd)}
        </p>
      </div>

      {line.gone && (
        <p className="mt-1 text-[13px] leading-[18px] lg:text-[12.5px]" style={tinta('orange')}>
          Ya no figura en la lista de hoy de {supplierName}.
        </p>
      )}

      {colors.length > 0 && (
        <Chips
          className="mt-2.5"
          value={line.color ?? ''}
          // Tocar el color elegido lo saca: el color es opcional.
          onChange={(c) => cart.setColor(orgId, line.id, c === line.color ? null : c)}
          options={colors}
        />
      )}

      <div className="mt-2.5 flex items-center gap-1">
        <Stepper value={line.qty} onChange={(q) => cart.setQty(orgId, line.id, q)} />
        <span className="flex-1" />
        {line.colors.length > 1 && (
          <button
            type="button"
            onClick={() => {
              haptic('soft')
              cart.split(orgId, line.id)
            }}
            aria-label="Pedirlo también en otro color"
            className="pressable flex h-11 items-center gap-1 rounded-full px-2.5 text-[14px] leading-none font-medium text-tint lg:h-8 lg:text-[13px]"
          >
            <Plus size={13} weight="bold" />
            <span className="max-[381px]:hidden">Otro color</span>
            <span aria-hidden className="min-[381px]:hidden">
              Color
            </span>
          </button>
        )}
        <IconButton
          label="Nota interna"
          tone={line.note ? 'tint' : 'muted'}
          className="size-11 lg:size-8"
          onClick={() => setNoting(true)}
        >
          <NotePencil size={19} />
        </IconButton>
        <IconButton
          label="Quitar del pedido"
          tone="muted"
          className="-mr-2 size-11 lg:size-8"
          onClick={() => {
            haptic('soft')
            cart.remove(orgId, line.id)
          }}
        >
          <Trash size={19} />
        </IconButton>
      </div>

      {(noting || line.note) && (
        <Input
          value={line.note}
          onChange={(e) => cart.setNote(orgId, line.id, e.target.value)}
          onBlur={() => setNoting(false)}
          autoFocus={noting}
          maxLength={120}
          placeholder="Nota interna (no se envía): para Juan"
          aria-label="Nota interna"
          className="mt-1.5 h-10 rounded-[12px] px-3 lg:h-8"
        />
      )}
    </li>
  )
})

// ── El pedido para un proveedor ──────────────────────────────────────────────

function GrupoPedido({
  orgId, supplierId, supplier, missing, lines, onDone,
}: {
  orgId: string
  supplierId: string
  supplier: SupplierBalance | undefined
  /** Los proveedores ya cargaron y este no está: se borró desde que se armó el pedido. */
  missing: boolean
  lines: CartLine[]
  onDone: () => void
}) {
  const invalidate = useInvalidate()
  const name = supplier?.name ?? 'Proveedor'
  const generated = useMemo(() => orderMessage(lines), [lines])
  // Lo que se edita a mano vale mientras el pedido no cambie: si se suma o se
  // saca algo, el mensaje se vuelve a armar (nunca sale uno desactualizado).
  const [custom, setCustom] = useState<{ base: string; text: string } | null>(null)
  const message = custom && custom.base === generated ? custom.text : generated
  const [busy, setBusy] = useState<'sent' | 'draft' | null>(null)

  async function guardar(status: 'sent' | 'draft') {
    if (busy || !message.trim()) return
    // WhatsApp se abre ya, dentro del toque: después de esperar a la base el navegador lo bloquearía.
    if (status === 'sent') abrirAfuera(waLink(supplier?.phone, message))
    setBusy(status)
    try {
      await saveOrder({ orgId, supplierId, status, message, lines })
      useCart.getState().removeSupplier(orgId, supplierId)
      void invalidate(qk.orders(orgId))
      haptic('success')
      if (status === 'sent') toast.success(`Pedido a ${name} enviado`, { description: 'Seguilo en la pestaña Pedidos.' })
      else toast.success('Borrador guardado', { description: 'Quedó en Pedidos para mandarlo después.' })
      onDone()
    } catch (err) {
      haptic('warning')
      toast.error('No se pudo guardar el pedido', { description: errorMessage(err) })
      setBusy(null)
    }
  }

  if (missing) {
    return (
      <section className="mt-6 first:mt-1">
        <Aviso tone="orange">
          {plural(orderUnits(lines), 'producto es', 'productos son')} de un proveedor que ya no existe: no se pueden pedir.
        </Aviso>
        <Button
          variant="gray"
          className="mt-2"
          onClick={() => {
            useCart.getState().removeSupplier(orgId, supplierId)
            onDone()
          }}
        >
          Quitar del pedido
        </Button>
      </section>
    )
  }

  return (
    <section className="mt-6 first:mt-1">
      <header className="mb-2 flex items-center gap-2.5 px-1">
        <Punto color={supplier?.color ?? 'gray'} className="size-2.5" />
        <h3 className="t-headline min-w-0 flex-1 truncate lg:text-[15px]">{name}</h3>
        <span className="nums shrink-0 font-rounded text-[17px] leading-[22px] font-semibold lg:text-[15px]">{usd(orderTotal(lines))}</span>
      </header>

      <Grupo>
        <ul className="rows">
          {lines.map((l) => (
            <LineaPedido key={l.id} line={l} orgId={orgId} supplierName={name} />
          ))}
        </ul>
      </Grupo>

      <div className="mt-3 mb-1.5 flex min-h-6 items-center justify-between gap-3 px-1">
        <span className="text-[13px] leading-[18px] font-medium text-ink-2 lg:text-[12px]">Mensaje</span>
        {message !== generated && (
          <button
            type="button"
            onClick={() => setCustom(null)}
            className="pressable -my-3.5 py-3.5 text-[13px] leading-[18px] font-medium text-tint lg:text-[12px]"
          >
            Volver al original
          </button>
        )}
      </div>
      <Textarea
        value={message}
        onChange={(e) => setCustom({ base: generated, text: e.target.value })}
        rows={Math.min(14, message.split('\n').length + 1)}
        aria-label={`Mensaje para ${name}`}
      />

      <div className="mt-3 space-y-2">
        <Button
          variant="wa"
          size="lg"
          block
          icon={<WhatsappLogo size={20} weight="fill" />}
          loading={busy === 'sent'}
          disabled={!!busy || !message.trim()}
          onClick={() => void guardar('sent')}
        >
          Enviar por WhatsApp
        </Button>
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="gray"
            icon={<Copy size={17} />}
            onClick={async () => {
              const ok = await copiar(message)
              haptic('tick')
              if (ok) toast.success('Mensaje copiado')
              else toast.error('No se pudo copiar')
            }}
          >
            Copiar
          </Button>
          <Button variant="gray" loading={busy === 'draft'} disabled={!!busy} onClick={() => void guardar('draft')}>
            Guardar borrador
          </Button>
        </div>
        <p className="px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
          {supplier?.phone
            ? `Se abre el chat con ${formatPhone(supplier.phone)} y el pedido queda guardado como enviado.`
            : `${name} no tiene WhatsApp cargado: vas a elegir el chat en WhatsApp.`}
        </p>
      </div>
    </section>
  )
}

// ── La hoja ──────────────────────────────────────────────────────────────────

export function ArmarPedido({
  open, onOpenChange, onIrAPrecios,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onIrAPrecios: () => void
}) {
  const { orgId } = useOrg()
  const lines = useCartLines(orgId)
  const suppliers = useSuppliers()
  const [vaciar, setVaciar] = useState(false)
  const groups = useMemo(() => {
    const map = new Map<string, CartLine[]>()
    for (const l of lines) {
      const group = map.get(l.supplierId)
      if (group) group.push(l)
      else map.set(l.supplierId, [l])
    }
    return [...map.entries()]
  }, [lines])
  const units = orderUnits(lines)

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={onOpenChange}
        title="Armar pedido"
        description={
          units > 0
            ? `${plural(units, 'producto', 'productos')} · ${usd(orderTotal(lines))}${groups.length > 1 ? ` · ${groups.length} proveedores` : ''}`
            : undefined
        }
        size="lg"
        tall
      >
        {lines.length === 0 ? (
          <Empty
            icon={<Package size={30} />}
            title="El pedido está vacío"
            text="En Precios, tocá el precio de un proveedor para sumar ese equipo. Después se lo mandás por WhatsApp desde acá."
            action={
              <Button
                variant="tinted"
                onClick={() => {
                  onOpenChange(false)
                  onIrAPrecios()
                }}
              >
                Ir a Precios
              </Button>
            }
          />
        ) : (
          <div className="pb-2">
            {groups.map(([supplierId, mine]) => (
              <GrupoPedido
                key={supplierId}
                orgId={orgId}
                supplierId={supplierId}
                supplier={suppliers.data?.find((s) => s.id === supplierId)}
                missing={!!suppliers.data && !suppliers.data.some((s) => s.id === supplierId)}
                lines={mine}
                // Al mandar el último, la hoja se cierra sola.
                onDone={() => {
                  if ((useCart.getState().byOrg[orgId] ?? []).length === 0) onOpenChange(false)
                }}
              />
            ))}
            <div className="mt-6 flex justify-center">
              <Button variant="plain" className="text-sys-red" onClick={() => setVaciar(true)}>
                Vaciar el pedido
              </Button>
            </div>
          </div>
        )}
      </Sheet>

      <Confirm
        open={vaciar}
        onOpenChange={setVaciar}
        title="¿Vaciar el pedido?"
        message="Se sacan todos los productos que sumaste. Los pedidos ya enviados no cambian."
        confirmLabel="Vaciar"
        destructive
        onConfirm={() => {
          useCart.getState().clear(orgId)
          setVaciar(false)
          onOpenChange(false)
        }}
      />
    </>
  )
}
