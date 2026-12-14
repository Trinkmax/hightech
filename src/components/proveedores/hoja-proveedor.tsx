'use client'

// La hoja de un proveedor: cuánto se le debe (y rendirle), de dónde llegan sus
// listas, qué equipos suyos hay en el local, su cuenta corriente y el historial
// de listas que mandó.

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  Archive, ArrowDownLeft, ArrowsClockwise, ArrowSquareOut, ArrowUpRight, ArrowUUpLeft, CaretDown, ClipboardText, Copy,
  PencilSimple, Plugs, ShoppingBag, Table, Trash, WhatsappLogo,
} from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useOrg } from '@/lib/app/providers'
import { usePriceLists, useSources, useStock, useSupplierLedger, useSuppliers } from '@/lib/data/business'
import { qk, useConversations } from '@/lib/data/core'
import {
  addSource, isSheetUrl, markSupplierChat, removeSource, sourceStatus, syncSheet, updateSource, updateSupplier, useInvalidate,
} from '@/lib/data/suppliers'
import type { PriceList, SupplierBalance, SupplierLedgerRow, SupplierSource } from '@/lib/db/types'
import { haptic } from '@/lib/haptics'
import { errorMessage } from '@/lib/supabase/client'
import { cn, dateTime, dayKey, dayLabel, daysAgo, formatPhone, hora, plural, timeAgo, usd, waLink } from '@/lib/utils'
import { Button, IconButton } from '@/components/ui/button'
import { Segmented, Switch } from '@/components/ui/controls'
import { Field, Input, Select } from '@/components/ui/field'
import { IconTile, Row, SkeletonRows } from '@/components/ui/list'
import { Confirm, Sheet } from '@/components/ui/sheet'
import { abrirAfuera, Aviso, Bloque, copiar, Grupo, tinta } from './comun'
import { Ficha } from './lista-proveedores'

const TEXTO = 'px-1 text-[14px] leading-[19px] text-ink-2 lg:text-[13px] lg:leading-[18px]'

/** Si una parte de la hoja no se pudo traer, se dice (no se confunde con «no hay nada»). */
function NoSePudo({ error }: { error: unknown }) {
  return (
    <p className={TEXTO} style={tinta('red')}>
      {errorMessage(error, 'No pudimos traer esto. Probá de nuevo en un rato.')}
    </p>
  )
}
const cents = (n: number) => Math.round(n * 100) / 100

// ── Saldo ────────────────────────────────────────────────────────────────────

function Saldo({
  supplier: s, lastSettlement, onRendir,
}: {
  supplier: SupplierBalance
  lastSettlement: SupplierLedgerRow | undefined
  onRendir: () => void
}) {
  const owes = s.balance_usd > 0.5
  const favor = s.balance_usd < -0.5
  return (
    <div className="rounded-[22px] bg-fill-4 p-4 lg:rounded-[16px]">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">{favor ? 'Saldo a tu favor' : 'Saldo a rendir'}</p>
          <p
            className="nums mt-0.5 truncate font-rounded text-[32px] leading-[38px] font-semibold tracking-[-0.022em] lg:text-[28px] lg:leading-[34px]"
            style={owes ? undefined : tinta(favor ? 'blue' : 'green')}
          >
            {owes || favor ? usd(Math.abs(s.balance_usd)) : 'Al día'}
          </p>
        </div>
        <Button variant={owes ? 'filled' : 'gray'} onClick={onRendir}>
          {owes ? 'Rendir' : 'Pagar a cuenta'}
        </Button>
      </div>
      <p className="mt-1.5 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
        {lastSettlement
          ? `Última rendición ${timeAgo(lastSettlement.occurred_at)} · ${usd(Math.abs(lastSettlement.amount_usd))}`
          : owes
            ? 'Todavía no le rendiste nada.'
            : s.default_ownership === 'own'
              ? 'Le comprás la mercadería: vender lo suyo no genera deuda con él.'
              : 'Cuando vendas un equipo suyo en consignación, lo que le debés aparece acá.'}
      </p>
    </div>
  )
}

// ── De dónde llegan sus listas ───────────────────────────────────────────────

const FUENTE: Record<SupplierSource['kind'], { label: string; color: string; icon: ReactNode }> = {
  whatsapp: { label: 'Chat de WhatsApp', color: 'green', icon: <WhatsappLogo size={17} weight="fill" /> },
  sheet: { label: 'Planilla de Google', color: 'mint', icon: <Table size={17} weight="fill" /> },
  api: { label: 'Gateway o API', color: 'indigo', icon: <Plugs size={17} weight="fill" /> },
  manual: { label: 'Carga manual', color: 'gray', icon: <ClipboardText size={17} weight="fill" /> },
}

function FilaFuente({
  source: src, syncing, onToggle, onSync, onRemove,
}: {
  source: SupplierSource
  syncing: boolean
  onToggle: (value: boolean) => void
  onSync: () => void
  onRemove: () => void
}) {
  const meta = FUENTE[src.kind]
  const status = sourceStatus(src)
  const subtitle =
    src.kind === 'whatsapp'
      ? src.auto_parse
        ? status ? `Última lista leída: ${status.text}` : 'Sus mensajes se leen como listas apenas llegan'
        : 'Lectura automática apagada'
      : src.kind === 'sheet'
        ? status?.failed
          ? status.text
          : [status?.text, src.last_sync_at ? `sincronizada ${timeAgo(src.last_sync_at)}` : 'todavía sin sincronizar'].filter(Boolean).join(' · ')
        : src.kind === 'api'
          ? status?.text ?? 'Las listas entran por la API con una clave de la organización'
          : 'Las cargás vos pegando el texto'
  return (
    <div className="px-4 py-3">
      <div className="flex items-center gap-3">
        <IconTile color={meta.color}>{meta.icon}</IconTile>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[16px] leading-[21px] font-medium lg:text-[14px] lg:leading-5">{src.label || meta.label}</p>
          <p
            className="text-[13px] leading-[18px] text-ink-2 lg:text-[12.5px] lg:leading-[17px]"
            style={status?.failed ? tinta('orange') : undefined}
          >
            {subtitle}
          </p>
        </div>
        {src.kind === 'whatsapp' && <Switch checked={src.auto_parse} onChange={onToggle} label="Leer sus listas automáticamente" />}
        <IconButton label="Quitar esta fuente" tone="muted" className="-mr-2 size-11 lg:size-8" onClick={onRemove}>
          <Trash size={18} />
        </IconButton>
      </div>
      {src.kind === 'sheet' && (
        // Compactos para que entren los dos en un renglón del celular.
        <div className="mt-2.5 flex flex-wrap gap-2 pl-[42px]">
          <Button
            variant="tinted"
            size="sm"
            className="h-11 lg:h-7"
            loading={syncing}
            icon={<ArrowsClockwise size={15} weight="bold" />}
            onClick={onSync}
          >
            Sincronizar ahora
          </Button>
          {src.sheet_url && (
            <Button
              variant="gray"
              size="sm"
              className="h-11 lg:h-7"
              icon={<ArrowSquareOut size={15} weight="bold" />}
              onClick={() => abrirAfuera(src.sheet_url as string)}
            >
              Abrir
            </Button>
          )}
        </div>
      )}
      {src.kind === 'api' && src.external_ref && (
        <p className="mt-1.5 pl-[42px] font-mono text-[12.5px] leading-[17px] break-all text-ink-2 select-all">{src.external_ref}</p>
      )}
    </div>
  )
}

/** Elegir cuál de los chats de WhatsApp es el del proveedor. */
function ElegirChat({
  supplier, taken, value, onChange, onComunidades,
}: {
  onComunidades: () => void
  supplier: SupplierBalance
  taken: Set<string>
  value: string
  onChange: (conversationId: string, label: string) => void
}) {
  const conversations = useConversations()
  const options = useMemo(() => {
    const digits = (supplier.phone ?? '').replace(/\D/g, '').slice(-8)
    return (conversations.data ?? [])
      .filter((c) => c.platform === 'whatsapp' && !taken.has(c.id))
      .map((c) => ({
        id: c.id,
        label: c.title || c.contact?.name || formatPhone(c.contact?.phone) || 'Chat sin nombre',
        // El chat que ya está marcado como suyo, o el de su mismo número.
        own: c.supplier_id === supplier.id || (digits.length === 8 && (c.contact?.wa_id ?? '').endsWith(digits)),
        related: c.kind !== 'customer',
      }))
      .sort((a, b) => Number(b.own) - Number(a.own) || Number(b.related) - Number(a.related))
      .slice(0, 80)
  }, [conversations.data, supplier.id, supplier.phone, taken])

  // Si hay un chat que claramente es el suyo, viene elegido.
  const best = options.find((o) => o.own)
  useEffect(() => {
    if (!value && best) onChange(best.id, best.label)
  }, [value, best, onChange])

  if (conversations.isPending) return <div aria-hidden className="skeleton h-12 lg:h-9" />
  if (options.length === 0) {
    return (
      <p className={TEXTO}>
        Todavía no hay un chat de WhatsApp para elegir. Cuando {supplier.name} le escriba al número del local, va a aparecer acá.
      </p>
    )
  }
  return (
    <Field
      hint={
        <>
          Lo que te escriba directo a ese chat se lee como lista de precios, y deja de contar como un cliente esperando. Si las pasa por una comunidad o un grupo,{' '}
          <button type="button" onClick={onComunidades} className="font-medium text-tint">reenvialas al local</button>.
        </>
      }
    >
      <Select
        value={value}
        onChange={(e) => onChange(e.target.value, options.find((o) => o.id === e.target.value)?.label ?? '')}
        aria-label="Chat de WhatsApp"
      >
        <option value="" disabled>
          Elegí el chat
        </option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </Select>
    </Field>
  )
}

type NuevaClase = 'sheet' | 'whatsapp' | 'api'

function NuevaFuente({
  supplier, taken, onClose, onComunidades,
}: {
  onComunidades: () => void
  supplier: SupplierBalance
  taken: Set<string>
  onClose: () => void
}) {
  const { orgId } = useOrg()
  const invalidate = useInvalidate()
  const [kind, setKind] = useState<NuevaClase>('sheet')
  const [url, setUrl] = useState('')
  const [ref, setRef] = useState('')
  const [chat, setChat] = useState({ id: '', label: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ready = kind === 'sheet' ? url.trim().length > 0 : kind === 'api' ? ref.trim().length > 0 : chat.id.length > 0

  async function agregar(e: React.FormEvent) {
    e.preventDefault()
    if (!ready || busy) return
    if (kind === 'sheet' && !isSheetUrl(url)) {
      setError('Ese link no es de una planilla de Google. Copialo desde «Compartir» en la planilla.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      if (kind === 'sheet') {
        const created = await addSource({ orgId, supplierId: supplier.id, kind: 'sheet', sheet_url: url.trim(), label: 'Planilla de Google' })
        // Se lee enseguida: si el link no es público, mejor saberlo ya.
        const result = await syncSheet(created.id)
        void invalidate(qk.sources(orgId), qk.offers(orgId), qk.lists(orgId), qk.suppliers(orgId))
        if (!result.ok) {
          toast.message('La planilla quedó conectada, pero no se pudo leer', { description: result.message ?? undefined })
        } else {
          haptic('success')
          toast.success(
            result.items !== null ? `Planilla conectada · ${plural(result.items, 'producto', 'productos')}` : 'Planilla conectada',
            { description: result.items === null ? 'La vamos a leer en unos minutos.' : undefined },
          )
        }
      } else if (kind === 'whatsapp') {
        await addSource({ orgId, supplierId: supplier.id, kind: 'whatsapp', conversation_id: chat.id, label: chat.label || undefined })
        await markSupplierChat(chat.id, supplier.id)
        void invalidate(qk.sources(orgId), qk.conversations(orgId), qk.pending(orgId))
        haptic('success')
        toast.success('Chat conectado', { description: `Las listas que mande ${supplier.name} se leen solas.` })
      } else {
        await addSource({ orgId, supplierId: supplier.id, kind: 'api', external_ref: ref.trim(), label: 'Gateway de WhatsApp' })
        void invalidate(qk.sources(orgId))
        haptic('success')
        toast.success('Gateway conectado')
      }
      onClose()
    } catch (err) {
      haptic('warning')
      setError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={agregar} className="mt-3 space-y-3 rounded-[18px] bg-fill-4 p-3.5 lg:rounded-[14px]">
      <Segmented<NuevaClase>
        value={kind}
        onChange={(k) => {
          setKind(k)
          setError(null)
        }}
        options={[
          { value: 'sheet', label: 'Planilla' },
          { value: 'whatsapp', label: 'WhatsApp' },
          { value: 'api', label: 'Gateway' },
        ]}
      />
      {kind === 'sheet' && (
        <Field hint="Compartila como «Cualquier persona con el enlace». Se vuelve a leer sola cada media hora.">
          <Input
            type="url"
            inputMode="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://docs.google.com/spreadsheets/d/…"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-label="Link de la planilla"
          />
        </Field>
      )}
      {kind === 'whatsapp' && (
        <ElegirChat supplier={supplier} taken={taken} value={chat.id} onChange={(id, label) => setChat({ id, label })} onComunidades={onComunidades} />
      )}
      {kind === 'api' && (
        <Field hint="El identificador del grupo o la difusión que manda tu gateway (Evolution, WAHA…). La clave de API se crea en Ajustes.">
          <Input
            value={ref}
            onChange={(e) => setRef(e.target.value)}
            placeholder="120363041234567890@g.us"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            aria-label="Identificador del chat en el gateway"
          />
        </Field>
      )}
      {kind === 'api' && (
        <Aviso>
          Estos puentes no son oficiales: WhatsApp puede suspender el número que los usa. Usá una línea aparte, nunca la del local.
        </Aviso>
      )}
      {error && <Aviso tone="red">{error}</Aviso>}
      <div className="flex justify-end gap-2">
        <Button variant="gray" onClick={onClose} disabled={busy}>
          Cancelar
        </Button>
        <Button type="submit" loading={busy} disabled={!ready}>
          Conectar
        </Button>
      </div>
    </form>
  )
}

function Fuentes({ supplier, onComunidades }: { supplier: SupplierBalance; onComunidades: () => void }) {
  const { orgId } = useOrg()
  const qc = useQueryClient()
  const invalidate = useInvalidate()
  const sources = useSources()
  const mine = useMemo(() => (sources.data ?? []).filter((x) => x.supplier_id === supplier.id), [sources.data, supplier.id])
  // Un chat no puede ser la fuente de dos proveedores.
  const taken = useMemo(
    () => new Set((sources.data ?? []).map((x) => x.conversation_id).filter((x): x is string => !!x)),
    [sources.data],
  )
  const [adding, setAdding] = useState(false)
  const [quitar, setQuitar] = useState<SupplierSource | null>(null)
  const [syncing, setSyncing] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)

  async function alternar(src: SupplierSource, value: boolean) {
    const key = qk.sources(orgId)
    // Optimista: el interruptor responde al toque; si la base no lo toma, vuelve.
    qc.setQueryData<SupplierSource[]>(key, (old) => old?.map((x) => (x.id === src.id ? { ...x, auto_parse: value } : x)))
    try {
      await updateSource(src.id, { auto_parse: value })
    } catch (err) {
      qc.setQueryData<SupplierSource[]>(key, (old) => old?.map((x) => (x.id === src.id ? { ...x, auto_parse: !value } : x)))
      haptic('warning')
      toast.error('No se pudo cambiar', { description: errorMessage(err) })
    }
  }

  async function sincronizar(src: SupplierSource) {
    if (syncing) return
    setSyncing(src.id)
    const result = await syncSheet(src.id)
    setSyncing(null)
    void invalidate(qk.sources(orgId), qk.offers(orgId), qk.lists(orgId), qk.suppliers(orgId))
    if (!result.ok) {
      haptic('warning')
      toast.error('No se pudo sincronizar', { description: result.message ?? undefined })
    } else if (result.unchanged) {
      toast.message('La planilla no cambió', { description: 'Los precios ya estaban al día.' })
    } else {
      haptic('success')
      toast.success(
        result.items !== null ? `Planilla sincronizada · ${plural(result.items, 'producto', 'productos')}` : 'Planilla sincronizada',
        { description: result.items === null ? result.message ?? 'La vamos a leer en unos minutos.' : undefined },
      )
    }
  }

  async function quitarFuente() {
    if (!quitar || removing) return
    setRemoving(true)
    try {
      await removeSource(quitar.id)
      await invalidate(qk.sources(orgId))
      toast.success('Fuente quitada')
      setQuitar(null)
    } catch (err) {
      haptic('warning')
      toast.error('No se pudo quitar', { description: errorMessage(err) })
    } finally {
      setRemoving(false)
    }
  }

  return (
    <Bloque
      title="De dónde llegan sus listas"
      action={
        !adding && (
          <Button variant="plain" size="sm" className="-mr-2 h-11 lg:h-7" onClick={() => setAdding(true)}>
            Agregar
          </Button>
        )
      }
    >
      {sources.isPending ? (
        <Grupo>
          <SkeletonRows rows={2} avatar={false} />
        </Grupo>
      ) : sources.error && !sources.data ? (
        <NoSePudo error={sources.error} />
      ) : mine.length > 0 ? (
        <Grupo>
          {mine.map((src) => (
            <FilaFuente
              key={src.id}
              source={src}
              syncing={syncing === src.id}
              onToggle={(v) => void alternar(src, v)}
              onSync={() => void sincronizar(src)}
              onRemove={() => setQuitar(src)}
            />
          ))}
        </Grupo>
      ) : (
        !adding && (
          <p className={TEXTO}>
            Por ahora sus listas las cargás a mano. Conectá una planilla de Google o su chat de WhatsApp y se leen solas.
          </p>
        )
      )}

      {adding && <NuevaFuente supplier={supplier} taken={taken} onClose={() => setAdding(false)} onComunidades={onComunidades} />}

      <Confirm
        open={!!quitar}
        onOpenChange={(o) => !o && setQuitar(null)}
        title="¿Quitar esta fuente?"
        message="Las listas que ya llegaron se conservan. Las nuevas dejan de leerse solas desde ahí."
        confirmLabel="Quitar"
        destructive
        loading={removing}
        onConfirm={() => void quitarFuente()}
      />
    </Bloque>
  )
}

// ── Equipos suyos en el local ────────────────────────────────────────────────

function EnElLocal({ supplier }: { supplier: SupplierBalance }) {
  const stock = useStock()
  const [all, setAll] = useState(false)
  const units = useMemo(
    () => (stock.data ?? []).filter((x) => x.supplier_id === supplier.id && x.ownership === 'consignment'),
    [stock.data, supplier.id],
  )
  const total = units.reduce((sum, x) => sum + x.cost_usd * x.qty, 0)
  const count = units.reduce((sum, x) => sum + x.qty, 0)
  const shown = all ? units : units.slice(0, 6)
  return (
    <Bloque
      title="En el local"
      action={
        count > 0 && (
          <span className="nums shrink-0 text-[13px] leading-[18px] text-ink-2 lg:text-[12.5px]">
            {plural(count, 'equipo', 'equipos')} · {usd(total)}
          </span>
        )
      }
    >
      {stock.isPending ? (
        <Grupo>
          <SkeletonRows rows={3} avatar={false} />
        </Grupo>
      ) : stock.error && !stock.data ? (
        <NoSePudo error={stock.error} />
      ) : units.length === 0 ? (
        <p className={TEXTO}>No tenés equipos suyos en el local.</p>
      ) : (
        <>
          <Grupo>
            {shown.map((x) => {
              const days = x.received_at ? daysAgo(x.received_at) : 0
              return (
                <div key={x.id} className="flex items-center gap-3 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[16px] leading-[21px] lg:text-[14px] lg:leading-5">
                      {x.title}
                      {x.qty > 1 ? ` × ${x.qty}` : ''}
                    </p>
                    {/* Un equipo que lleva semanas sin venderse conviene devolverlo o bajarlo. */}
                    <p className="text-[13px] leading-[18px] text-ink-2 lg:text-[12.5px]" style={days >= 21 ? tinta('orange') : undefined}>
                      {days <= 0 ? 'Llegó hoy' : days === 1 ? '1 día en el local' : `${days} días en el local`}
                      {x.status === 'reserved' ? ' · reservado' : x.status === 'service' ? ' · en servicio técnico' : ''}
                    </p>
                  </div>
                  <span className="nums shrink-0 text-[16px] leading-[21px] font-semibold lg:text-[14px]">{usd(x.cost_usd * x.qty)}</span>
                </div>
              )
            })}
          </Grupo>
          {units.length > shown.length && (
            <Button variant="plain" className="mt-1" onClick={() => setAll(true)}>
              Ver los {units.length}
            </Button>
          )}
        </>
      )}
    </Bloque>
  )
}

// ── Cuenta corriente ─────────────────────────────────────────────────────────

const MOVIMIENTO: Record<SupplierLedgerRow['kind'], { label: string; icon: ReactNode }> = {
  consignment_sale: { label: 'Venta en consignación', icon: <ArrowUpRight size={15} weight="bold" /> },
  purchase: { label: 'Compra', icon: <ShoppingBag size={15} weight="bold" /> },
  settlement: { label: 'Rendición', icon: <ArrowDownLeft size={15} weight="bold" /> },
  return: { label: 'Devolución', icon: <ArrowUUpLeft size={15} weight="bold" /> },
  adjustment: { label: 'Ajuste', icon: <ArrowsClockwise size={15} weight="bold" /> },
}

/** Cuántos movimientos trae useSupplierLedger como máximo. */
const LEDGER_LIMIT = 300

function CuentaCorriente({
  supplier, rows, loading, error,
}: {
  supplier: SupplierBalance
  rows: SupplierLedgerRow[]
  loading: boolean
  error: unknown
}) {
  const [all, setAll] = useState(false)
  // El saldo después de cada movimiento: se parte del saldo de hoy y se va
  // deshaciendo hacia atrás (los movimientos vienen del más nuevo al más viejo).
  const days = useMemo(() => {
    const complete = rows.length < LEDGER_LIMIT
    let running = complete ? cents(rows.reduce((sum, r) => sum + r.amount_usd, 0)) : cents(supplier.balance_usd)
    const out: { key: string; label: string; rows: { row: SupplierLedgerRow; after: number }[] }[] = []
    for (const row of all ? rows : rows.slice(0, 10)) {
      const entry = { row, after: running }
      running = cents(running - row.amount_usd)
      const key = dayKey(row.occurred_at)
      const last = out.at(-1)
      if (last && last.key === key) last.rows.push(entry)
      else out.push({ key, label: dayLabel(row.occurred_at), rows: [entry] })
    }
    return out
  }, [rows, all, supplier.balance_usd])

  return (
    <Bloque title="Cuenta corriente">
      {loading ? (
        <Grupo>
          <SkeletonRows rows={4} avatar={false} />
        </Grupo>
      ) : error ? (
        <NoSePudo error={error} />
      ) : rows.length === 0 ? (
        <p className={TEXTO}>Sin movimientos todavía. Cada venta de un equipo suyo en consignación suma acá lo que le debés.</p>
      ) : (
        <>
          {days.map((d) => (
            <div key={d.key} className="mt-3 first:mt-0">
              <p className="mb-1 px-1 text-[12.5px] leading-4 font-medium text-ink-3">{d.label}</p>
              <Grupo>
                {d.rows.map(({ row, after }) => {
                  const meta = MOVIMIENTO[row.kind]
                  const pays = row.amount_usd < 0
                  return (
                    <div key={row.id} className="flex items-center gap-3 px-4 py-2.5" style={{ '--row-inset': '60px' } as React.CSSProperties}>
                      <span
                        className={cn('grid size-8 shrink-0 place-items-center rounded-full', pays ? '' : 'bg-fill-3 text-ink-2')}
                        style={pays ? { background: 'color-mix(in srgb, var(--green) 16%, transparent)', ...tinta('green') } : undefined}
                      >
                        {meta.icon}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[15px] leading-5 lg:text-[13.5px] lg:leading-[18px]">{row.description || meta.label}</p>
                        <p className="nums text-[12.5px] leading-4 text-ink-2 lg:text-[12px]">
                          {hora(row.occurred_at)} · saldo {usd(after)}
                        </p>
                      </div>
                      <span
                        className="nums shrink-0 text-[16px] leading-[21px] font-semibold lg:text-[14px]"
                        style={pays ? tinta('green') : undefined}
                      >
                        {row.amount_usd > 0 ? '+' : ''}
                        {usd(row.amount_usd)}
                      </span>
                    </div>
                  )
                })}
              </Grupo>
            </div>
          ))}
          {!all && rows.length > 10 && (
            <Button variant="plain" className="mt-1" onClick={() => setAll(true)}>
              Ver los {rows.length} movimientos
            </Button>
          )}
        </>
      )}
    </Bloque>
  )
}

// ── Historial de listas ──────────────────────────────────────────────────────

const ORIGEN: Record<PriceList['origin'], { label: string; icon: ReactNode }> = {
  whatsapp: { label: 'por WhatsApp', icon: <WhatsappLogo size={16} weight="fill" /> },
  sheet: { label: 'de la planilla', icon: <Table size={16} weight="fill" /> },
  manual: { label: 'pegada a mano', icon: <ClipboardText size={16} weight="fill" /> },
  api: { label: 'por la API', icon: <Plugs size={16} weight="fill" /> },
}

function HistorialListas({ supplier, onCargar }: { supplier: SupplierBalance; onCargar: () => void }) {
  const lists = usePriceLists()
  const [abierta, setAbierta] = useState<string | null>(null)
  const [all, setAll] = useState(false)
  const mine = useMemo(() => (lists.data ?? []).filter((l) => l.supplier_id === supplier.id), [lists.data, supplier.id])
  const shown = all ? mine : mine.slice(0, 5)
  return (
    <Bloque
      title="Listas que mandó"
      action={
        <Button variant="plain" size="sm" className="-mr-2 h-11 lg:h-7" onClick={onCargar}>
          Cargar lista
        </Button>
      }
    >
      {lists.isPending ? (
        <Grupo>
          <SkeletonRows rows={3} avatar={false} />
        </Grupo>
      ) : lists.error && !lists.data ? (
        <NoSePudo error={lists.error} />
      ) : mine.length === 0 ? (
        <p className={TEXTO}>Todavía no cargaste ninguna lista suya.</p>
      ) : (
        <>
          <Grupo>
            {shown.map((l) => {
              const open = abierta === l.id
              const origin = ORIGEN[l.origin] ?? ORIGEN.manual
              const failed = l.status === 'failed'
              return (
                <div key={l.id} style={{ '--row-inset': '60px' } as React.CSSProperties}>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setAbierta(open ? null : l.id)}
                    className="flex min-h-[52px] w-full items-center gap-3 px-4 py-2 text-left transition-colors duration-150 active:bg-fill-4 hoverable:hover:bg-fill-4 lg:min-h-[44px]"
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-full bg-fill-3 text-ink-2">{origin.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] leading-5 lg:text-[13.5px] lg:leading-[18px]">{dateTime(l.received_at)}</span>
                      <span className="block truncate text-[12.5px] leading-4 text-ink-2 lg:text-[12px]" style={failed ? tinta('red') : undefined}>
                        {failed
                          ? l.error || 'No se pudo leer'
                          : `${plural(l.items_count, 'producto', 'productos')} · ${origin.label}${l.parser === 'ai' ? ' · leída con IA' : ''}`}
                      </span>
                    </span>
                    <CaretDown
                      size={14}
                      weight="bold"
                      className={cn('shrink-0 text-ink-3 transition-transform duration-200 ease-[var(--ease-out)]', open && 'rotate-180')}
                    />
                  </button>
                  {open && (
                    <div className="animate-fade px-4 pb-3">
                      <pre className="max-h-72 overflow-auto overscroll-contain rounded-[12px] bg-surface p-3 font-sans text-[13px] leading-[18px] break-words whitespace-pre-wrap text-ink-2 select-text">
                        {l.raw_text || 'Esta lista no guardó el texto original.'}
                      </pre>
                      {l.raw_text && (
                        <Button
                          variant="plain"
                          size="sm"
                          className="mt-1 -ml-2 h-11 lg:h-7"
                          icon={<Copy size={14} weight="bold" />}
                          onClick={async () => {
                            const ok = await copiar(l.raw_text ?? '')
                            haptic('tick')
                            if (ok) toast.success('Lista copiada')
                            else toast.error('No se pudo copiar')
                          }}
                        >
                          Copiar el texto
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </Grupo>
          {mine.length > shown.length && (
            <Button variant="plain" className="mt-1" onClick={() => setAll(true)}>
              Ver las {mine.length}
            </Button>
          )}
        </>
      )}
    </Bloque>
  )
}

// ── La hoja ──────────────────────────────────────────────────────────────────

function Contenido({
  supplier: s, onRendir, onEditar, onCargar, onComunidades, onClose,
}: {
  supplier: SupplierBalance
  onRendir: (supplierId: string) => void
  onEditar: (supplier: SupplierBalance) => void
  onCargar: (supplierId: string) => void
  onComunidades: () => void
  onClose: () => void
}) {
  const { orgId } = useOrg()
  const invalidate = useInvalidate()
  const ledger = useSupplierLedger(s.id)
  const [archivar, setArchivar] = useState(false)
  const [busy, setBusy] = useState(false)
  const rows = ledger.data ?? []

  async function activar(active: boolean) {
    if (busy) return
    setBusy(true)
    try {
      await updateSupplier(s.id, { is_active: active })
      await invalidate(qk.suppliers(orgId))
      haptic('success')
      toast.success(active ? `${s.name} volvió a tus proveedores` : `${s.name} quedó archivado`)
      setArchivar(false)
      if (!active) onClose()
    } catch (err) {
      haptic('warning')
      toast.error('No se pudo guardar', { description: errorMessage(err) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="pb-2">
      {!s.is_active && (
        <Aviso tone="orange" className="mb-3">
          Está archivado: no aparece en Precios ni en los pedidos.
        </Aviso>
      )}

      <Saldo supplier={s} lastSettlement={rows.find((r) => r.kind === 'settlement')} onRendir={() => onRendir(s.id)} />

      <Grupo className="mt-3">
        {s.phone ? (
          <Row
            icon={
              <IconTile color="green">
                <WhatsappLogo size={18} weight="fill" />
              </IconTile>
            }
            title={formatPhone(s.phone)}
            subtitle="Abrir su chat en WhatsApp"
            onClick={() => abrirAfuera(waLink(s.phone))}
          />
        ) : (
          <Row
            icon={
              <IconTile color="gray">
                <WhatsappLogo size={18} weight="fill" />
              </IconTile>
            }
            title="Agregar su WhatsApp"
            subtitle="Para mandarle los pedidos con un toque"
            onClick={() => onEditar(s)}
          />
        )}
        {s.notes && <p className="px-4 py-3 text-[15px] leading-5 whitespace-pre-wrap text-ink-2 lg:text-[13.5px] lg:leading-[19px]">{s.notes}</p>}
      </Grupo>

      <Fuentes supplier={s} onComunidades={onComunidades} />
      <EnElLocal supplier={s} />
      <CuentaCorriente supplier={s} rows={rows} loading={ledger.isPending} error={ledger.data ? null : ledger.error} />
      <HistorialListas supplier={s} onCargar={() => onCargar(s.id)} />

      <div className="mt-8 grid grid-cols-2 gap-2">
        <Button variant="gray" icon={<PencilSimple size={17} />} onClick={() => onEditar(s)}>
          Editar
        </Button>
        {s.is_active ? (
          <Button variant="danger" icon={<Archive size={17} />} onClick={() => setArchivar(true)}>
            Archivar
          </Button>
        ) : (
          <Button variant="tinted" loading={busy} onClick={() => void activar(true)}>
            Reactivar
          </Button>
        )}
      </div>

      <Confirm
        open={archivar}
        onOpenChange={setArchivar}
        title={`¿Archivar a ${s.name}?`}
        message={
          <>
            Deja de aparecer en Precios y en los pedidos. Su cuenta corriente y su historial se conservan, y lo podés reactivar cuando quieras.
            {s.balance_usd > 0.5 && <> Todavía le debés {usd(s.balance_usd)}.</>}
          </>
        }
        confirmLabel="Archivar"
        destructive
        loading={busy}
        onConfirm={() => void activar(false)}
      />
    </div>
  )
}

export function HojaProveedor({
  supplierId, open, onOpenChange, onRendir, onEditar, onCargar, onComunidades,
}: {
  supplierId: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onRendir: (supplierId: string) => void
  onEditar: (supplier: SupplierBalance) => void
  onCargar: (supplierId: string) => void
  onComunidades: () => void
}) {
  const suppliers = useSuppliers()
  const supplier = suppliers.data?.find((s) => s.id === supplierId) ?? null
  const today = !!supplier?.last_list_at && daysAgo(supplier.last_list_at) === 0
  return (
    <Sheet
      open={open && !!supplier}
      onOpenChange={onOpenChange}
      title={supplier?.name ?? 'Proveedor'}
      description={
        supplier
          ? `${supplier.default_ownership === 'own' ? 'Compra directa' : 'En consignación'} · ${
              today ? `lista de hoy ${hora(supplier.last_list_at)}` : 'sin lista hoy'
            }`
          : undefined
      }
      leading={supplier ? <Ficha supplier={supplier} size={38} /> : undefined}
      size="lg"
      tall
    >
      {supplier && (
        <Contenido
          supplier={supplier}
          onRendir={onRendir}
          onEditar={onEditar}
          onCargar={onCargar}
          onComunidades={onComunidades}
          onClose={() => onOpenChange(false)}
        />
      )}
    </Sheet>
  )
}
