'use client'

// La ficha de una unidad de stock: el precio se cambia ahí mismo (se guarda al
// salir del campo), se ve cuánto deja, de quién es, y desde acá se vende, se
// reserva, se manda a servicio o se le devuelve al proveedor.

import { useState } from 'react'
import {
  ArrowUUpLeft, BookmarkSimple, Check, CheckCircle, Copy, Headphones, Package, Storefront, Trash, Wrench,
} from '@phosphor-icons/react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Pill, Stepper } from '@/components/ui/controls'
import { Field, Input, MoneyInput, Textarea } from '@/components/ui/field'
import { IconTile, Row, Section, Stat } from '@/components/ui/list'
import { Confirm, Sheet } from '@/components/ui/sheet'
import { DevicePhoto, stageBackground, stageTone } from '@/components/equipos/device-photo'
import { useNow } from '@/lib/app/now'
import { useOrg } from '@/lib/app/providers'
import { useStock, useSuppliers } from '@/lib/data/business'
import { useFxRate } from '@/lib/data/core'
import { useContact, useStockActions, type StockChanges } from '@/lib/data/stock-finance'
import type { StockItem } from '@/lib/db/types'
import type { DeviceCategory } from '@/lib/domain/devices'
import { margin, usdToArs } from '@/lib/domain/pricing'
import { haptic } from '@/lib/haptics'
import { errorMessage } from '@/lib/supabase/client'
import { ars, dateTime, firstName, plural, usd } from '@/lib/utils'
import { Age, Battery, pctPlain, SupplierTag } from './parts'
import { ButtonLink, copyText, Group, Saved, useFlash, useLatest } from './shared'
import { CONDITION_LABEL, OWNERSHIP_META, STATUS_META } from './stock-lib'

/** Sale del campo (el «intro» del teclado vale como «listo»). */
const blurActive = () => (document.activeElement as HTMLElement | null)?.blur()

// ── Precio: se edita en el lugar y se guarda al salir ────────────────────────
function PriceBlock({ item, onSave }: { item: StockItem; onSave: (price: number) => Promise<boolean> }) {
  const fx = useFxRate()
  // null = sin tocar: se muestra el precio guardado (y sigue los cambios que lleguen de afuera).
  const [draft, setDraft] = useState<number | null>(null)
  const [saved, flash] = useFlash()
  const price = draft ?? item.price_usd
  const m = margin(price, item.cost_usd)

  const commit = async () => {
    if (draft === null) return
    const next = draft
    // Vacío o igual: queda como estaba.
    if (next <= 0 || next === item.price_usd) return setDraft(null)
    // El borrador se suelta recién cuando el guardado terminó (y sólo si no siguió escribiendo).
    const done = await onSave(next)
    setDraft((d) => (d === next ? null : d))
    if (done) flash()
  }

  return (
    <div className="rounded-[22px] bg-fill-4 p-3 lg:rounded-[16px]">
      <div className="mb-1.5 flex items-baseline justify-between gap-2 px-1 text-[13px] leading-[18px] font-medium text-ink-2 lg:text-[12px]">
        <span>Precio de venta</span>
        <Saved show={saved} />
      </div>
      <div onBlur={commit}>
        <MoneyInput big value={price} onChange={setDraft} onEnter={blurActive} />
      </div>
      <p className="nums mt-2 px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
        {fx > 0 ? (
          <>
            En pesos <span className="font-semibold text-ink">{ars(usdToArs(price, fx))}</span> · dólar de hoy a {ars(fx)}
          </>
        ) : (
          'Todavía no hay cotización del dólar para pasarlo a pesos.'
        )}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-3 border-t border-line px-1 pt-3">
        <Stat label="Costo" value={usd(item.cost_usd)} />
        <Stat
          label="Margen"
          value={usd(m.usd)}
          sub={price > 0 ? `${pctPlain(m.pct)} del precio` : undefined}
          tone={m.usd > 0 ? 'green' : m.usd < 0 ? 'red' : undefined}
        />
      </div>
    </div>
  )
}

// ── IMEI: un toque lo copia; si falta, se carga ──────────────────────────────
function ImeiRow({ item, taken, onSave }: { item: StockItem; taken: (imei: string) => boolean; onSave: (imei: string) => Promise<boolean> }) {
  const [copied, flash] = useFlash(1500)
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')

  if (item.imei) {
    const imei = item.imei
    return (
      <Row
        title="IMEI"
        value={<span className="font-mono text-[15px] tracking-[-0.01em] lg:text-[13px]">{imei}</span>}
        right={
          copied ? (
            <Check size={18} weight="bold" className="shrink-0 text-sys-green" />
          ) : (
            <Copy size={18} className="shrink-0 text-ink-3" />
          )
        }
        onClick={async () => {
          if (!(await copyText(imei))) return toast.error('No se pudo copiar')
          haptic('tick')
          flash()
          toast.success('IMEI copiado')
        }}
      />
    )
  }

  if (!editing) {
    return <Row title="IMEI" value={<span className="text-tint">Agregar</span>} chevron={false} onClick={() => setEditing(true)} />
  }

  const duplicate = text.length === 15 && taken(text)
  const save = async () => {
    if (text.length !== 15 || duplicate) return
    if (await onSave(text)) setEditing(false)
  }
  return (
    <div className="px-4 py-2.5">
      <div className="flex items-center gap-2">
        <Input
          autoFocus
          inputMode="numeric"
          autoComplete="off"
          maxLength={15}
          placeholder="IMEI (15 dígitos)"
          value={text}
          onChange={(e) => setText(e.target.value.replace(/\D/g, ''))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void save()
          }}
          className="h-11 flex-1 bg-surface font-mono lg:h-9"
        />
        <Button size="md" disabled={text.length !== 15 || duplicate} onClick={save}>
          Guardar
        </Button>
      </div>
      {duplicate && <p className="mt-1.5 px-1 text-[13px] leading-[18px] text-sys-red">Ese IMEI ya está en tu stock.</p>}
    </div>
  )
}

function Notes({ item, onSave }: { item: StockItem; onSave: (notes: string | null) => Promise<boolean> }) {
  const [draft, setDraft] = useState<string | null>(null)
  const [saved, flash] = useFlash()
  return (
    <Field
      label={
        <>
          Notas
          <span className="ml-auto">
            <Saved show={saved} />
          </span>
        </>
      }
    >
      <Textarea
        rows={2}
        value={draft ?? item.notes ?? ''}
        placeholder="Detalles del equipo, qué trae la caja, para quién lo guardás…"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={async () => {
          if (draft === null) return
          const typed = draft
          const next = typed.trim() || null
          if (next === (item.notes ?? null)) return setDraft(null)
          const done = await onSave(next)
          setDraft((d) => (d === typed ? null : d))
          if (done) flash()
        }}
      />
    </Field>
  )
}

export function StockDetailSheet({
  id, open, onOpenChange,
}: {
  id: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { isAdmin } = useOrg()
  const { data: stock } = useStock()
  const { data: suppliers } = useSuppliers()
  const actions = useStockActions()
  // Si la unidad sale de la lista (se devolvió, se borró), la hoja la sigue mostrando mientras se cierra.
  const item = useLatest(id ? stock?.find((s) => s.id === id) : null)
  const { data: holder } = useContact(item?.status === 'reserved' ? item.reserved_for : null)
  const [ask, setAsk] = useState<'return' | 'delete' | null>(null)
  const [busy, setBusy] = useState(false)
  const now = useNow(60_000)

  if (!item) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange} title="Stock">
        <span />
      </Sheet>
    )
  }

  const device = item.kind === 'device'
  const supplier = suppliers?.find((s) => s.id === item.supplier_id)
  const own = OWNERSHIP_META[item.ownership]
  const status = STATUS_META[item.status]
  const reserved = item.status === 'reserved'
  const canSell = device ? item.status !== 'service' : item.qty > 0
  const canService = device && item.status !== 'service'
  // Devolver es sólo para lo que es del proveedor; borrar, sólo para dueño y administradores.
  const canReturn = item.ownership === 'consignment'

  /** Cambio optimista: la pantalla ya cambió; acá sólo se avisa si la base dijo que no. */
  const save = async (changes: StockChanges): Promise<boolean> => {
    try {
      await actions.update(item.id, changes)
      return true
    } catch (err) {
      haptic('warning')
      toast.error(errorMessage(err))
      return false
    }
  }

  const leave = async (run: () => Promise<void>, done: string) => {
    setBusy(true)
    try {
      await run()
      setAsk(null)
      onOpenChange(false)
      haptic('success')
      toast.success(done)
    } catch (err) {
      haptic('warning')
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const pills = (
    <>
      <Pill color={own.color}>{own.label}</Pill>
      {status && (
        <Pill color={status.color}>
          {status.label}
          {reserved && holder?.name ? ` para ${firstName(holder.name) ?? holder.name}` : ''}
        </Pill>
      )}
    </>
  )

  const footer =
    device && item.status === 'service' ? (
      <Button
        block
        size="lg"
        icon={<CheckCircle size={20} weight="fill" />}
        onClick={() => {
          haptic('tick')
          void save({ status: 'available' })
        }}
      >
        Volvió del servicio
      </Button>
    ) : (
      <div className="flex gap-2">
        {device && (
          <Button
            variant="gray"
            size="lg"
            icon={<BookmarkSimple size={19} weight={reserved ? 'fill' : 'regular'} />}
            onClick={() => {
              haptic('tick')
              void save(reserved ? { status: 'available', reserved_for: null } : { status: 'reserved' })
            }}
          >
            {reserved ? 'Liberar' : 'Reservar'}
          </Button>
        )}
        {canSell ? (
          <ButtonLink
            href={`/vender?item=${item.id}`}
            size="lg"
            className="flex-1"
            icon={<Storefront size={20} weight="fill" />}
            // Next deja esta pantalla montada al navegar: la hoja se cierra antes de irse.
            onClick={() => onOpenChange(false)}
          >
            Vender
          </ButtonLink>
        ) : (
          <Button size="lg" className="flex-1" disabled>
            Sin stock
          </Button>
        )}
      </div>
    )

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={onOpenChange}
        size="md"
        leading={
          device ? undefined : (
            <span className="grid size-[30px] shrink-0 place-items-center rounded-[9px] bg-fill-3 text-ink-2">
              {item.category === 'airpods' ? <Headphones size={18} /> : <Package size={18} />}
            </span>
          )
        }
        title={device ? item.model ?? item.title : item.title}
        description={
          device
            ? [item.storage, item.color, CONDITION_LABEL[item.condition]].filter(Boolean).join(' · ')
            : `Accesorio · ${plural(item.qty, 'unidad', 'unidades')}`
        }
        footer={footer}
      >
        {/* key: al abrir otra unidad, los campos a medio editar no se arrastran. */}
        <div key={item.id} className="space-y-5 pt-1 pb-2">
          {device ? (
            // El equipo, en su color: de un vistazo se sabe que es ése y no otro.
            <div className="relative overflow-hidden rounded-[22px] lg:rounded-[18px]" style={{ background: stageBackground(stageTone(item.model ?? item.title, item.color)) }}>
              <DevicePhoto
                model={item.model ?? item.title} color={item.color} category={item.category as DeviceCategory} view="duo" h={196} eager
                className="mx-auto mt-5 mb-[-22px] h-[196px] w-auto max-w-[80%] object-contain"
              />
              <div className="absolute inset-x-3 top-3 flex items-start justify-between gap-2">
                <div className="flex flex-col items-start gap-1.5">{pills}</div>
                {!!item.battery_health && item.condition !== 'new' && (
                  <span className="rounded-full bg-surface px-2.5 py-1 text-[13px] shadow-[0_1px_5px_rgba(0,0,0,0.14)]"><Battery pct={item.battery_health} /></span>
                )}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">{pills}</div>
          )}

          <PriceBlock item={item} onSave={(price_usd) => save({ price_usd })} />

          <Section plain footer={own.hint}>
            <Group>
              {device && (
                <ImeiRow
                  item={item}
                  taken={(imei) => !!stock?.some((s) => s.imei === imei && s.id !== item.id)}
                  onSave={(imei) => save({ imei })}
                />
              )}
              {!device && (
                <Row
                  title="Cantidad"
                  right={
                    <Stepper
                      value={item.qty}
                      min={0}
                      max={999}
                      onChange={(q) => void actions.setQty(item.id, q, (err) => toast.error(errorMessage(err)))}
                    />
                  }
                />
              )}
              <Row title="Proveedor" value={supplier ? <SupplierTag supplier={supplier} /> : 'Sin proveedor'} />
              <Row title="Ingresó" subtitle={dateTime(item.received_at)} value={<Age since={item.received_at} now={now} />} />
            </Group>
          </Section>

          <Notes item={item} onSave={(notes) => save({ notes })} />

          {(canService || canReturn || isAdmin) && (
            <Group>
              {canService && (
                <Row
                  icon={
                    <IconTile color="purple">
                      <Wrench size={17} weight="fill" />
                    </IconTile>
                  }
                  title="Enviar a servicio"
                  chevron={false}
                  onClick={() => {
                    haptic('tick')
                    void save({ status: 'service', reserved_for: null })
                  }}
                />
              )}
              {canReturn && (
                <Row
                  icon={
                    <IconTile color="orange">
                      <ArrowUUpLeft size={17} weight="bold" />
                    </IconTile>
                  }
                  title="Devolver al proveedor"
                  chevron={false}
                  onClick={() => setAsk('return')}
                />
              )}
              {isAdmin && (
                <Row
                  icon={
                    <IconTile color="red">
                      <Trash size={17} weight="fill" />
                    </IconTile>
                  }
                  title="Eliminar del stock"
                  destructive
                  chevron={false}
                  onClick={() => setAsk('delete')}
                />
              )}
            </Group>
          )}
        </div>
      </Sheet>

      <Confirm
        open={ask === 'return'}
        onOpenChange={(o) => !o && setAsk(null)}
        title="¿Devolverlo al proveedor?"
        message={
          <>
            «{item.title}» sale de tu stock{supplier ? ` y vuelve a ${supplier.name}` : ''}. Como no se vendió, no le debés nada.
          </>
        }
        confirmLabel="Devolver"
        loading={busy}
        onConfirm={() =>
          leave(
            () => actions.update(item.id, { status: 'returned', reserved_for: null }),
            supplier ? `Devuelto a ${supplier.name}` : 'Devuelto al proveedor',
          )
        }
      />
      <Confirm
        open={ask === 'delete'}
        onOpenChange={(o) => !o && setAsk(null)}
        title="¿Eliminar del stock?"
        message={<>Se borra «{item.title}» y no queda registro. Usalo sólo si lo cargaste por error.</>}
        confirmLabel="Eliminar"
        destructive
        loading={busy}
        onConfirm={() => leave(() => actions.remove(item.id), 'Eliminado del stock')}
      />
    </>
  )
}
