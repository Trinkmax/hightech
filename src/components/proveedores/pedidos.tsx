'use client'

// La pestaña Pedidos: lo que se le pidió a cada proveedor y en qué quedó.
// Enviado → confirmó el proveedor → recibido. Al recibirlo, los equipos pasan
// al stock con su costo y su precio de venta.

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Package, WarningCircle, WhatsappLogo } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useOrg } from '@/lib/app/providers'
import { orderUnits, useCartLines } from '@/lib/app/order-cart'
import { useOrders, useSuppliers, type OrderWithItems } from '@/lib/data/business'
import { qk } from '@/lib/data/core'
import { isStocked, setOrderStatus, stockFromOrder, useInvalidate } from '@/lib/data/suppliers'
import type { PurchaseOrder, SupplierBalance } from '@/lib/db/types'
import { readDevice } from '@/lib/domain/photos'
import { haptic } from '@/lib/haptics'
import { errorMessage } from '@/lib/supabase/client'
import { cn, dateTime, dayKey, dayLabel, initials, plural, timeAgo, usd, waLink } from '@/lib/utils'
import { DeviceTile } from '@/components/equipos/device-photo'
import { Button, IconButton } from '@/components/ui/button'
import { Pill } from '@/components/ui/controls'
import { Empty, IconTile, Row, Section, SkeletonRows } from '@/components/ui/list'
import { Confirm, Sheet } from '@/components/ui/sheet'
import { abrirAfuera, Aviso, Bloque, capitalizar, copiar, ESTADO_PEDIDO, Grupo } from './comun'

const unidades = (order: OrderWithItems) => order.items.reduce((sum, i) => sum + i.qty, 0)

// ── La lista ─────────────────────────────────────────────────────────────────

function FilaPedido({
  order, supplier, onOpen,
}: {
  order: OrderWithItems
  supplier: SupplierBalance | undefined
  onOpen: (orderId: string) => void
}) {
  const estado = ESTADO_PEDIDO[order.status]
  return (
    <Row
      inset={64}
      icon={
        <IconTile color={supplier?.color ?? 'gray'} size={36}>
          <span className="font-rounded text-[14px] leading-none font-semibold">{initials(supplier?.name)}</span>
        </IconTile>
      }
      title={supplier?.name ?? 'Proveedor'}
      subtitle={`${plural(unidades(order), 'producto', 'productos')} · ${timeAgo(order.sent_at ?? order.created_at)}`}
      right={
        <span className="flex shrink-0 flex-col items-end gap-1 py-2">
          <span className="nums text-[16px] leading-5 font-semibold lg:text-[14px]">{usd(order.total_usd)}</span>
          <Pill color={estado.color}>{estado.label}</Pill>
        </span>
      }
      chevron
      onClick={() => onOpen(order.id)}
    />
  )
}

export function Pedidos({
  onOpen, onArmar, onIrAPrecios,
}: {
  onOpen: (orderId: string) => void
  onArmar: () => void
  onIrAPrecios: () => void
}) {
  const { orgId } = useOrg()
  const orders = useOrders()
  const suppliers = useSuppliers()
  const enArmado = orderUnits(useCartLines(orgId))
  const byId = useMemo(() => new Map((suppliers.data ?? []).map((s) => [s.id, s])), [suppliers.data])
  // Ya vienen del más nuevo al más viejo: sólo se cortan por día.
  const days = useMemo(() => {
    const out: { key: string; label: string; orders: OrderWithItems[] }[] = []
    for (const o of orders.data ?? []) {
      const key = dayKey(o.created_at)
      const last = out.at(-1)
      if (last && last.key === key) last.orders.push(o)
      else out.push({ key, label: dayLabel(o.created_at), orders: [o] })
    }
    return out
  }, [orders.data])

  if (orders.isPending) {
    return (
      <div className="card overflow-hidden lg:max-w-[760px]">
        <SkeletonRows rows={5} />
      </div>
    )
  }
  if (orders.error && !orders.data) {
    return (
      <Empty
        icon={<WarningCircle size={30} />}
        title="No pudimos traer los pedidos"
        text={errorMessage(orders.error)}
        action={
          <Button variant="gray" onClick={() => void orders.refetch()}>
            Probar de nuevo
          </Button>
        }
      />
    )
  }
  if (days.length === 0) {
    return (
      <Empty
        icon={<Package size={30} />}
        title="Todavía no hiciste pedidos"
        text="En Precios, tocá el precio de un proveedor para sumar equipos. Desde acá seguís qué te confirmaron y qué ya llegó."
        action={
          enArmado > 0 ? (
            <Button onClick={onArmar}>Ver el pedido que estás armando</Button>
          ) : (
            <Button variant="tinted" onClick={onIrAPrecios}>
              Ir a Precios
            </Button>
          )
        }
      />
    )
  }

  return (
    <div className="stagger space-y-6 lg:max-w-[760px]">
      {days.map((d) => (
        <Section key={d.key} title={d.label}>
          {d.orders.map((o) => (
            <FilaPedido key={o.id} order={o} supplier={byId.get(o.supplier_id)} onOpen={onOpen} />
          ))}
        </Section>
      ))}
    </div>
  )
}

// ── La hoja de un pedido ─────────────────────────────────────────────────────

const PASOS = ['Enviado', 'Confirmado', 'Recibido']

function Progreso({ status }: { status: PurchaseOrder['status'] }) {
  const at = status === 'sent' ? 0 : status === 'confirmed' ? 1 : status === 'received' ? 2 : -1
  return (
    <ol className="flex gap-2">
      {PASOS.map((label, i) => (
        <li key={label} className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className={cn('h-1 rounded-full transition-colors duration-300', i <= at ? 'bg-tint' : 'bg-fill-3')} />
          <span className={cn('truncate text-[12px] leading-4', i <= at ? 'font-medium text-ink' : 'text-ink-3')}>{label}</span>
        </li>
      ))}
    </ol>
  )
}

export function HojaPedido({
  orderId, open, onOpenChange,
}: {
  orderId: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { org, orgId } = useOrg()
  const qc = useQueryClient()
  const invalidate = useInvalidate()
  const orders = useOrders()
  const suppliers = useSuppliers()
  const [busy, setBusy] = useState<string | null>(null)
  const [cancelar, setCancelar] = useState(false)

  const order = orders.data?.find((o) => o.id === orderId) ?? null
  const supplier = order ? suppliers.data?.find((s) => s.id === order.supplier_id) : undefined
  const name = supplier?.name ?? 'el proveedor'
  const units = order ? unidades(order) : 0
  const stocked = order ? isStocked(order) : false

  async function pasarA(status: PurchaseOrder['status'], extra: { sent_at?: string } = {}) {
    if (!order || busy) return
    setBusy(status)
    const key = qk.orders(orgId)
    // Optimista: el estado cambia ya; si la base lo rechaza, vuelve atrás.
    await qc.cancelQueries({ queryKey: key })
    const before = qc.getQueryData<OrderWithItems[]>(key)
    qc.setQueryData<OrderWithItems[]>(key, (old) => old?.map((o) => (o.id === order.id ? { ...o, status, ...extra } : o)))
    try {
      await setOrderStatus(order.id, status, extra)
      haptic(status === 'cancelled' ? 'soft' : 'success')
      if (status === 'confirmed') toast.success(`${capitalizar(name)} confirmó el pedido`)
      else if (status === 'received') toast.success('Pedido recibido', { description: 'Podés cargar los equipos al stock.' })
      else if (status === 'cancelled') toast.success('Pedido cancelado')
      else if (status === 'sent') toast.success(`Pedido a ${name} enviado`)
    } catch (err) {
      qc.setQueryData(key, before)
      haptic('warning')
      toast.error('No se pudo actualizar el pedido', { description: errorMessage(err) })
    } finally {
      setBusy(null)
      void invalidate(key)
    }
  }

  async function cargarAlStock() {
    if (!order || busy) return
    setBusy('stock')
    try {
      const { devices, accessories } = await stockFromOrder({
        orgId,
        order,
        ownership: supplier?.default_ownership ?? 'consignment',
        pricing: org.settings.pricing,
      })
      void invalidate(qk.stock(orgId), qk.suppliers(orgId), qk.dashboard(orgId), qk.orders(orgId))
      haptic('success')
      const parts = [
        devices > 0 ? plural(devices, 'equipo', 'equipos') : null,
        accessories > 0 ? plural(accessories, 'accesorio', 'accesorios') : null,
      ].filter(Boolean)
      const loaded = devices + accessories === 1 ? 'cargado' : 'cargados'
      toast.success(`${parts.join(' y ')} ${loaded} al stock${devices > 0 ? ' — completá los IMEI en Stock' : ''}`)
    } catch (err) {
      haptic('warning')
      toast.error('No se pudieron cargar al stock', { description: errorMessage(err) })
    } finally {
      setBusy(null)
    }
  }

  function enviar() {
    if (!order) return
    // WhatsApp se abre dentro del toque (si no, el navegador lo bloquea).
    abrirAfuera(waLink(supplier?.phone, order.message_text ?? ''))
    void pasarA('sent', { sent_at: new Date().toISOString() })
  }

  const cancelable = order && (order.status === 'draft' || order.status === 'sent' || order.status === 'confirmed')
  const primary = !order ? null : order.status === 'draft' ? (
    <Button variant="wa" size="lg" block icon={<WhatsappLogo size={20} weight="fill" />} loading={busy === 'sent'} disabled={!!busy} onClick={enviar}>
      Enviar por WhatsApp
    </Button>
  ) : order.status === 'sent' ? (
    <Button size="lg" block loading={busy === 'confirmed'} disabled={!!busy} onClick={() => void pasarA('confirmed')}>
      Confirmó el proveedor
    </Button>
  ) : order.status === 'confirmed' ? (
    <Button size="lg" block icon={<Check size={18} weight="bold" />} loading={busy === 'received'} disabled={!!busy} onClick={() => void pasarA('received')}>
      Marcar recibido
    </Button>
  ) : order.status === 'received' && !stocked ? (
    <Button size="lg" block loading={busy === 'stock'} disabled={!!busy} onClick={() => void cargarAlStock()}>
      Cargar al stock
    </Button>
  ) : null

  return (
    <>
      <Sheet
        open={open && !!order}
        onOpenChange={onOpenChange}
        title={`Pedido a ${name}`}
        description={order ? `${dateTime(order.sent_at ?? order.created_at)} · ${plural(units, 'producto', 'productos')}` : undefined}
        footer={
          primary || cancelable ? (
            <div className="flex flex-col gap-1.5 lg:flex-row-reverse lg:items-center lg:gap-3">
              {primary && <div className="lg:min-w-0 lg:flex-1">{primary}</div>}
              {cancelable && (
                <Button variant="plain" className="text-sys-red" disabled={!!busy} onClick={() => setCancelar(true)}>
                  Cancelar pedido
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {order && (
          <div className="pb-2">
            <div className="mb-3 flex items-center gap-2">
              <Pill color={ESTADO_PEDIDO[order.status].color} dot>
                {ESTADO_PEDIDO[order.status].label}
              </Pill>
              <span className="text-[13px] leading-[18px] text-ink-2 lg:text-[12.5px]">
                {order.status === 'draft' ? 'Todavía no se lo mandaste' : `Actualizado ${timeAgo(order.updated_at)}`}
              </span>
            </div>
            {order.status === 'cancelled' ? (
              <Aviso tone="red">Este pedido se canceló: no entra al stock ni cuenta como pendiente.</Aviso>
            ) : (
              <Progreso status={order.status} />
            )}

            {order.status === 'received' &&
              (stocked ? (
                <Aviso tone="green" className="mt-4">
                  {order.notes}.{' '}
                  <Link href="/stock" className="font-semibold underline underline-offset-2">
                    Completá los IMEI en Stock
                  </Link>
                </Aviso>
              ) : (
                <Aviso tone="blue" className="mt-4">
                  <span className="font-semibold">¿Los cargamos al stock?</span> Entran {plural(units, 'unidad', 'unidades')} de {name}
                  {supplier?.default_ownership === 'own' ? ' como mercadería propia' : ' en consignación'}, con su costo y el precio de venta de
                  hoy. Después completás los IMEI.
                </Aviso>
              ))}

            <Bloque title="Productos">
              <Grupo>
                {order.items.map((i) => (
                  <div key={i.id} className="flex items-center gap-3 px-4 py-2.5" style={{ '--row-inset': '68px' } as React.CSSProperties}>
                    <span className="relative shrink-0">
                      <DeviceTile model={readDevice(i.title)?.model ?? i.title} color={i.color} size={42} />
                      {i.qty > 1 && <span className="nums absolute -top-1.5 -right-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-ink px-1 text-[11px] leading-none font-semibold text-canvas ring-2 ring-surface">{i.qty}</span>}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[16px] leading-[21px] lg:text-[14px] lg:leading-5">
                        {i.title}
                        {i.color ? ` ${capitalizar(i.color)}` : ''}
                      </p>
                      {i.note && <p className="mt-0.5 text-[13px] leading-[18px] text-ink-2 lg:text-[12.5px]">{i.note}</p>}
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="nums text-[16px] leading-[21px] font-semibold lg:text-[14px] lg:leading-5">{usd(i.qty * i.unit_price_usd)}</p>
                      {i.qty > 1 && <p className="nums text-[12px] leading-4 text-ink-2">{usd(i.unit_price_usd)} c/u</p>}
                    </div>
                  </div>
                ))}
                <div className="flex items-center justify-between gap-3 px-4 py-3">
                  <span className="text-[16px] leading-[21px] font-semibold lg:text-[14px]">Total</span>
                  <span className="nums font-rounded text-[20px] leading-[25px] font-semibold tracking-[-0.016em] lg:text-[17px]">{usd(order.total_usd)}</span>
                </div>
              </Grupo>
            </Bloque>

            {order.message_text && (
              <Bloque
                title="Mensaje"
                action={
                  <span className="-mr-1.5 flex items-center">
                    <IconButton
                      label="Copiar el mensaje"
                      className="size-11 lg:size-8"
                      onClick={async () => {
                        const ok = await copiar(order.message_text ?? '')
                        haptic('tick')
                        if (ok) toast.success('Mensaje copiado')
                        else toast.error('No se pudo copiar')
                      }}
                    >
                      <Copy size={19} />
                    </IconButton>
                    {order.status !== 'draft' && order.status !== 'cancelled' && (
                      <IconButton
                        label="Abrir en WhatsApp"
                        className="size-11 lg:size-8"
                        onClick={() => abrirAfuera(waLink(supplier?.phone, order.message_text ?? ''))}
                      >
                        <WhatsappLogo size={20} />
                      </IconButton>
                    )}
                  </span>
                }
              >
                <p className="rounded-[18px] bg-fill-4 px-4 py-3 text-[15px] leading-[21px] whitespace-pre-wrap lg:rounded-[14px] lg:text-[13.5px] lg:leading-[19px]">
                  {order.message_text}
                </p>
              </Bloque>
            )}
          </div>
        )}
      </Sheet>

      <Confirm
        open={cancelar}
        onOpenChange={setCancelar}
        title="¿Cancelar el pedido?"
        message={`Queda marcado como cancelado. Si ya se lo mandaste a ${name}, avisale por WhatsApp.`}
        confirmLabel="Sí, cancelarlo"
        cancelLabel="No, dejarlo"
        destructive
        loading={busy === 'cancelled'}
        onConfirm={() => {
          setCancelar(false)
          void pasarA('cancelled')
        }}
      />
    </>
  )
}
