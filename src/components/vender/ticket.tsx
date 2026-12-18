'use client'

// El ticket: cliente, renglones, descuento, total en dólares y pesos, y el
// cobro repartido entre cuentas (efectivo, transferencia, tarjeta en cuotas,
// equipo en parte de pago). Un toque en una cuenta cobra todo lo que falta ahí.

import { useMemo, useState } from 'react'
import {
  ArrowsLeftRight, CaretRight, CheckCircle, Copy, CreditCard, Percent, Plus, Receipt, Scales, Tag as TagIcon, Trash, User, WhatsappLogo, X,
} from '@phosphor-icons/react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useOrg } from '@/lib/app/providers'
import { openTool } from '@/lib/app/tools'
import { useContacts } from '@/lib/data/business'
import { qk, useAccounts, useFxRate, usePlans, usePromos } from '@/lib/data/core'
import type { AccountBalance } from '@/lib/db/types'
import type { DeviceCategory } from '@/lib/domain/devices'
import { quoteDetail } from '@/lib/domain/quote-auto'
import { haptic } from '@/lib/haptics'
import { computeTotals, payUsd, usePos, type Pay, type Totals } from '@/lib/pos/store'
import { errorMessage, supabase } from '@/lib/supabase/client'
import { ars, cn, fold, formatPhone, matches, money, num, usd, waLink } from '@/lib/utils'
import { AnimatedNumber, Avatar } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Segmented, Stepper } from '@/components/ui/controls'
import { Field, Input, MoneyInput, SearchField, Select } from '@/components/ui/field'
import { Sheet } from '@/components/ui/sheet'
import { DeviceTile, PhoneFan } from '@/components/equipos/device-photo'

const uid = () => crypto.randomUUID()
const METHOD_OF: Record<AccountBalance['kind'], Pay['method']> = { cash: 'cash', bank: 'transfer', wallet: 'transfer', crypto: 'crypto' }

export interface SaleDone {
  number: number
  totalUsd: number
  totalArs: number
  profitUsd: number
  receipt: string
  phone: string
  customer: string
  /** Los equipos que se llevó, para mostrarlos en la pantalla de «venta hecha». */
  devices: { key: string; model: string; color: string | null; category: string }[]
}

function receiptText(org: string, n: number, t: Totals, s: ReturnType<typeof usePos.getState>, accounts: AccountBalance[], warranty?: string): string {
  const lines = [`*${org}* · Comprobante #${n}`, new Date().toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short', hour12: false }), '']
  for (const l of s.lines) {
    lines.push(`• ${l.qty > 1 ? `${l.qty} × ` : ''}${l.title}${l.imei ? ` (IMEI …${l.imei.slice(-5)})` : ''} — USD ${num(l.qty * l.unitPrice)}`)
  }
  if (t.discount > 0) lines.push(`Descuento${s.discount.reason ? ` (${s.discount.reason})` : ''}: −USD ${num(t.discount)}`)
  lines.push('', `*Total: USD ${num(t.total)}*${t.fx > 0 ? ` ($ ${num(t.totalArs)} al dólar $ ${num(t.fx)})` : ''}`)
  const pagos = [
    ...s.pays.map((p) => {
      const a = accounts.find((x) => x.id === p.accountId)
      return `${a?.name ?? 'Cuenta'} ${money(p.amount, a?.currency ?? 'USD')}${p.installments > 1 ? ` en ${p.installments} cuotas` : ''}`
    }),
    ...s.tradeIns.map((x) => `${x.title} en parte de pago USD ${num(x.valueUsd)}`),
  ]
  if (pagos.length) lines.push(`Pagado: ${pagos.join(' · ')}`)
  if (warranty) lines.push('', warranty)
  lines.push('', '¡Gracias por tu compra! 🙌')
  return lines.join('\n')
}

// ── Hojas ────────────────────────────────────────────────────────────────────
function CustomerSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { customer, setCustomer } = usePos()
  const { data: contacts = [] } = useContacts()
  const [q, setQ] = useState('')
  const found = useMemo(() => contacts.filter((c) => matches(`${c.name ?? ''} ${c.phone ?? ''} ${c.ig_username ?? ''}`, q)).slice(0, 30), [contacts, q])
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Cliente" tall flush footer={<Button block size="lg" onClick={() => onOpenChange(false)}>Listo</Button>}>
      <div className="space-y-3 px-4 lg:px-6">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Nombre"><Input value={customer.name} onChange={(e) => setCustomer({ name: e.target.value, contactId: null })} placeholder="Juan Pérez" autoComplete="off" /></Field>
          <Field label="WhatsApp" optional><Input value={customer.phone} onChange={(e) => setCustomer({ phone: e.target.value, contactId: null })} placeholder="351 555 1234" inputMode="tel" autoComplete="off" /></Field>
        </div>
        <SearchField value={q} onChange={setQ} placeholder="Buscar entre tus contactos" />
      </div>
      <div className="rows mt-2 pb-2">
        {found.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => { setCustomer({ contactId: c.id, name: c.name ?? '', phone: c.phone ?? '' }); onOpenChange(false) }}
            className="flex w-full items-center gap-3 px-5 py-2 text-left active:bg-fill-4 hoverable:hover:bg-fill-4"
            style={{ '--row-inset': '68px' } as React.CSSProperties}
          >
            <Avatar name={c.name ?? c.phone ?? '?'} size={38} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[16px] font-medium lg:text-[14px]">{c.name ?? 'Sin nombre'}</span>
              <span className="block truncate text-[13px] text-ink-2">{c.phone ? formatPhone(c.phone) : c.ig_username ? `@${c.ig_username}` : ''}</span>
            </span>
            {customer.contactId === c.id && <CheckCircle size={22} weight="fill" className="text-sys-green" />}
          </button>
        ))}
      </div>
    </Sheet>
  )
}

function DiscountSheet({ open, onOpenChange, subtotal }: { open: boolean; onOpenChange: (o: boolean) => void; subtotal: number }) {
  const { discount, setDiscount } = usePos()
  const { data: promos = [] } = usePromos()
  const active = promos.filter((p) => p.is_active)
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Descuento"
      footer={
        <div className="flex gap-2">
          {discount.value > 0 && <Button variant="gray" block onClick={() => { setDiscount({ value: 0, reason: '', promoId: null }); onOpenChange(false) }}>Quitar</Button>}
          <Button block onClick={() => onOpenChange(false)}>Aplicar</Button>
        </div>
      }
    >
      <div className="space-y-4 pb-2">
        {active.length > 0 && (
          <div>
            <p className="mb-2 px-1 text-[13px] font-medium text-ink-2">Promos vigentes</p>
            <div className="space-y-2">
              {active.map((p) => {
                const on = discount.promoId === p.id
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => { haptic('soft'); setDiscount({ promoId: p.id, mode: p.kind === 'percent' ? 'pct' : 'usd', value: p.value, reason: p.name }) }}
                    className={cn('pressable flex w-full items-center gap-3 rounded-[16px] p-3 text-left transition-colors', on ? 'bg-[color-mix(in_srgb,var(--tint)_14%,transparent)] ring-1 ring-tint' : 'bg-fill-4')}
                  >
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--orange)_18%,transparent)] text-sys-orange"><TagIcon size={20} weight="fill" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[16px] font-semibold lg:text-[14px]">{p.name}</span>
                      {p.description && <span className="block text-[13px] leading-[17px] text-ink-2">{p.description}</span>}
                    </span>
                    <span className="nums shrink-0 text-[16px] font-semibold text-sys-orange lg:text-[14px]">−{p.kind === 'percent' ? `${num(p.value)} %` : `USD ${num(p.value)}`}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
        <div>
          <p className="mb-2 px-1 text-[13px] font-medium text-ink-2">A mano</p>
          <div className="flex gap-2">
            <Segmented className="w-[132px] shrink-0 !h-12 lg:!h-9" value={discount.mode} onChange={(m) => setDiscount({ mode: m, promoId: null })} options={[{ value: 'usd', label: 'USD' }, { value: 'pct', label: '%' }]} />
            <MoneyInput className="flex-1" currency={discount.mode === 'pct' ? '%' : 'USD'} value={discount.value} onChange={(v) => setDiscount({ value: discount.mode === 'pct' ? Math.min(100, v) : v, promoId: null })} />
          </div>
          {discount.value > 0 && (
            <p className="mt-2 px-1 text-[13px] text-ink-2">
              Rebaja {usd(discount.mode === 'pct' ? (subtotal * discount.value) / 100 : discount.value, true)} sobre {usd(subtotal)}
            </p>
          )}
        </div>
        <Field label="Motivo" optional>
          <Input value={discount.reason} onChange={(e) => setDiscount({ reason: e.target.value })} placeholder="Cliente frecuente, efectivo…" />
        </Field>
      </div>
    </Sheet>
  )
}

function CardSheet({ open, onOpenChange, remaining, fx, accounts }: { open: boolean; onOpenChange: (o: boolean) => void; remaining: number; fx: number; accounts: AccountBalance[] }) {
  const { data: plans = [] } = usePlans()
  const addPay = usePos((s) => s.addPay)
  const active = plans.filter((p) => p.is_active)
  const receivers = accounts.filter((a) => a.currency === 'ARS' && a.kind !== 'cash')
  const [planId, setPlanId] = useState<string | null>(null)
  const [accountId, setAccountId] = useState<string>('')
  const plan = active.find((p) => p.id === planId) ?? active[0]
  const account = receivers.find((a) => a.id === accountId) ?? receivers.find((a) => a.id === plan?.account_id) ?? receivers[0]
  const amount = plan ? Math.round((remaining * fx * (1 + plan.surcharge_pct / 100)) / 100) * 100 : 0
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Tarjeta"
      description={`Faltan cobrar ${usd(remaining)}`}
      footer={
        <Button
          block
          size="lg"
          disabled={!plan || !account || amount <= 0}
          onClick={() => {
            if (!plan || !account) return
            addPay({ key: uid(), accountId: account.id, method: 'card', amount, surchargePct: plan.surcharge_pct, installments: plan.installments, planId: plan.id })
            haptic('tick')
            onOpenChange(false)
          }}
        >
          Cobrar {ars(amount)}
        </Button>
      }
    >
      <div className="space-y-4 pb-2">
        {fx <= 0 ? (
          <p className="rounded-[14px] bg-[color-mix(in_srgb,var(--orange)_14%,transparent)] px-3.5 py-3 text-[14px] text-sys-orange">Falta la cotización del dólar para cobrar en pesos. Cargala en el ticket.</p>
        ) : (
          <div className="space-y-2">
            {active.map((p) => {
              const total = Math.round((remaining * fx * (1 + p.surcharge_pct / 100)) / 100) * 100
              const on = plan?.id === p.id
              return (
                <button key={p.id} type="button" onClick={() => { haptic('soft'); setPlanId(p.id) }} className={cn('pressable flex w-full items-center gap-3 rounded-[16px] p-3.5 text-left transition-colors', on ? 'bg-[color-mix(in_srgb,var(--tint)_14%,transparent)] ring-1 ring-tint' : 'bg-fill-4')}>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[16px] font-semibold lg:text-[14px]">{p.name}</span>
                    <span className="block text-[13px] text-ink-2">{p.surcharge_pct > 0 ? `Recargo ${num(p.surcharge_pct)} %` : 'Sin recargo'} · total {ars(total)}</span>
                  </span>
                  <span className="nums shrink-0 text-right">
                    <span className="block font-rounded text-[18px] font-semibold lg:text-[16px]">{ars(Math.round(total / p.installments / 100) * 100)}</span>
                    <span className="block text-[12px] text-ink-2">{p.installments > 1 ? `por cuota × ${p.installments}` : 'un pago'}</span>
                  </span>
                </button>
              )
            })}
          </div>
        )}
        <Field label="Entra a la cuenta">
          <Select value={account?.id ?? ''} onChange={(e) => setAccountId(e.target.value)}>
            {receivers.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </Select>
        </Field>
      </div>
    </Sheet>
  )
}

function TradeInSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const addTradeIn = usePos((s) => s.addTradeIn)
  const [f, setF] = useState({ model: '', storage: '', color: '', battery: '', imei: '', value: 0, resale: 0 })
  const ok = f.model.trim().length > 2 && f.value > 0
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((s) => ({ ...s, [k]: e.target.value }))
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Equipo en parte de pago"
      description="Entra a tu stock como usado propio y descuenta del total."
      footer={
        <Button
          block
          size="lg"
          disabled={!ok}
          onClick={() => {
            const title = [f.model.trim(), f.storage.trim(), f.color.trim()].filter(Boolean).join(' ')
            addTradeIn({ key: uid(), title, model: f.model.trim(), storage: f.storage.trim(), color: f.color.trim(), battery: f.battery ? Number(f.battery) : null, imei: f.imei.replace(/\D/g, ''), valueUsd: f.value, resaleUsd: f.resale || f.value })
            setF({ model: '', storage: '', color: '', battery: '', imei: '', value: 0, resale: 0 })
            haptic('tick')
            onOpenChange(false)
          }}
        >
          Tomarlo por {usd(f.value)}
        </Button>
      }
    >
      <div className="space-y-3 pb-2">
        <button
          type="button"
          onClick={() => {
            onOpenChange(false)
            haptic('tick')
            // La calculadora suma el equipo al ticket al terminar («Usar en esta venta»).
            setTimeout(() => openTool({ kind: 'tasar', forSale: true }), 120)
          }}
          className="pressable flex w-full items-center gap-3 rounded-[18px] bg-[color-mix(in_srgb,var(--teal)_12%,transparent)] p-3 text-left"
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-[12px] bg-sys-teal text-white"><Scales size={20} weight="fill" /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15.5px] font-semibold lg:text-[14px]">Tasarlo con la calculadora</span>
            <span className="block text-[13px] leading-[17px] text-ink-2 lg:text-[12px]">Pantalla, batería y detalles: te da el precio justo</span>
          </span>
          <CaretRight size={16} weight="bold" className="shrink-0 text-ink-3" />
        </button>
        <Field label="Modelo"><Input value={f.model} onChange={set('model')} placeholder="iPhone 13" /></Field>
        <div className="grid grid-cols-3 gap-2">
          <Field label="Capacidad"><Input value={f.storage} onChange={set('storage')} placeholder="128GB" /></Field>
          <Field label="Color"><Input value={f.color} onChange={set('color')} placeholder="Negro" /></Field>
          <Field label="Batería %"><Input value={f.battery} onChange={set('battery')} placeholder="87" inputMode="numeric" /></Field>
        </div>
        <Field label="IMEI" optional><Input value={f.imei} onChange={set('imei')} placeholder="15 dígitos" inputMode="numeric" /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Se lo tomás en"><MoneyInput value={f.value} onChange={(v) => setF((s) => ({ ...s, value: v }))} /></Field>
          <Field label="Lo vas a vender en" hint={f.resale > f.value && f.value > 0 ? `Ganás ${usd(f.resale - f.value)}` : undefined}><MoneyInput value={f.resale} onChange={(v) => setF((s) => ({ ...s, resale: v }))} /></Field>
        </div>
      </div>
    </Sheet>
  )
}

// ── El ticket ────────────────────────────────────────────────────────────────
/** En el presupuesto el color va aparte: si se cambia, el nombre no puede seguir diciendo el de antes. */
const withoutColor = (title: string, color: string | null) =>
  color && fold(title).endsWith(` ${fold(color)}`) ? title.slice(0, -color.length).trim() : title

/** El ticket vacío: los equipos esperando. */
const ESPERA = [
  { key: '1', model: 'iPhone 17', color: 'Lavanda' }, { key: '2', model: 'iPhone 17 Pro', color: 'Naranja cósmico' }, { key: '3', model: 'iPhone Air', color: 'Azul cielo' },
]

export function Ticket({ onDone, className }: { onDone: (d: SaleDone) => void; className?: string }) {
  const { org, orgId, isAdmin } = useOrg()
  const qc = useQueryClient()
  const state = usePos()
  const { data: accounts = [] } = useAccounts()
  const fxToday = useFxRate()
  const [sheet, setSheet] = useState<null | 'cliente' | 'descuento' | 'tarjeta' | 'canje'>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [editFx, setEditFx] = useState(false)

  const active = useMemo(() => accounts.filter((a) => a.is_active), [accounts])
  const t = useMemo(() => computeTotals(state, fxToday, active), [state, fxToday, active])
  const settled = Math.abs(t.remaining) < 0.5
  const change = t.remaining < -0.5 ? -t.remaining : 0

  const payHere = (a: AccountBalance) => {
    if (t.remaining <= 0.5) return
    if (a.currency === 'ARS' && t.fx <= 0) {
      setEditFx(true)
      return toast('Cargá el dólar de esta venta para cobrar en pesos')
    }
    haptic('tick')
    state.addPay({
      key: uid(), accountId: a.id, method: METHOD_OF[a.kind],
      amount: a.currency === 'ARS' ? Math.round(t.remaining * t.fx) : Math.round(t.remaining * 100) / 100,
      surchargePct: 0, installments: 1, planId: null,
    })
  }

  async function charge() {
    if (saving || state.lines.length === 0) return
    if (t.remaining > 0.5) return void toast.error(`Faltan cobrar ${usd(t.remaining)}`)
    setSaving(true)
    try {
      const payload = {
        org_id: orgId,
        contact_id: state.customer.contactId,
        customer_name: state.customer.name.trim() || null,
        customer_phone: state.customer.contactId ? null : state.customer.phone.replace(/\D/g, '') || null,
        conversation_id: state.conversationId,
        fx_rate: t.fx,
        discount_usd: t.discount,
        discount_reason: state.discount.reason.trim() || null,
        promo_id: state.discount.promoId,
        notes: state.notes.trim() || null,
        items: state.lines.map((l) =>
          l.stockId
            ? { stock_item_id: l.stockId, title: l.title, qty: l.qty, unit_price_usd: l.unitPrice }
            : { title: l.title, qty: l.qty, unit_price_usd: l.unitPrice, unit_cost_usd: l.costUsd, supplier_id: l.supplierId }),
        payments: [
          ...state.pays.map((p) => {
            const a = active.find((x) => x.id === p.accountId)
            return {
              account_id: p.accountId, method: p.method, currency: a?.currency ?? 'USD', amount: p.amount, fx_rate: t.fx,
              surcharge_pct: p.surchargePct, installments: p.installments, plan_id: p.planId,
              amount_usd: Math.round(payUsd(p, a?.currency ?? 'USD', t.fx) * 100) / 100,
            }
          }),
          ...state.tradeIns.map((x) => ({
            method: 'trade_in', amount_usd: x.valueUsd,
            trade_in: { title: x.title, model: x.model, storage: x.storage, color: x.color, battery_health: x.battery, imei: x.imei || null, price_usd: x.resaleUsd },
          })),
        ],
      }
      const { data, error } = await supabase.rpc('create_sale', { p: payload })
      if (error) throw error
      const res = data as { number: number; total_usd: number; total_ars: number; profit_usd: number }
      const done: SaleDone = {
        number: res.number, totalUsd: Number(res.total_usd), totalArs: Number(res.total_ars), profitUsd: Number(res.profit_usd),
        receipt: receiptText(org.name, res.number, t, usePos.getState(), active, org.settings.business?.warranty),
        phone: state.customer.phone, customer: state.customer.name,
        devices: state.lines.filter((l) => l.kind !== 'accessory').map((l) => ({ key: l.key, model: l.model ?? l.title, color: l.color, category: l.category })),
      }
      haptic('success')
      for (const k of [qk.stock, qk.sales, qk.accounts, qk.movements, qk.suppliers, qk.dashboard, qk.contacts, qk.conversations]) {
        void qc.invalidateQueries({ queryKey: k(orgId) })
      }
      state.reset()
      onDone(done)
    } catch (err) {
      haptic('warning')
      toast.error(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  if (state.lines.length === 0) {
    return (
      <div className={cn('flex h-full flex-col items-center justify-center px-8 text-center', className)}>
        <PhoneFan h={132} items={ESPERA} active="2" className="max-w-[240px]" />
        <p className="t-title3 mt-5">Empezá una venta</p>
        <p className="mt-1 max-w-[26ch] text-[15px] leading-5 text-ink-2 lg:text-[13.5px]">Tocá un equipo del stock o algo «a pedido» para sumarlo al ticket.</p>
      </div>
    )
  }

  return (
    <div className={cn('flex h-full min-h-0 flex-col', className)}>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pt-1 pb-4 lg:px-5">
        {/* Cliente */}
        <button type="button" onClick={() => setSheet('cliente')} className="pressable flex w-full items-center gap-3 rounded-[18px] bg-fill-4 p-3 text-left">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-fill-3 text-ink-2">
            {state.customer.name ? <Avatar name={state.customer.name} size={40} /> : <User size={20} weight="fill" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[16px] font-semibold lg:text-[14px]">{state.customer.name || 'Agregar cliente'}</span>
            <span className="block truncate text-[13px] text-ink-2">{state.customer.phone ? formatPhone(state.customer.phone) || state.customer.phone : 'Para el comprobante y su historial'}</span>
          </span>
        </button>

        {/* Renglones */}
        <ul className="card rows overflow-hidden">
          {state.lines.map((l) => (
            <li key={l.key} className="flex animate-fade items-center gap-3 px-3.5 py-2.5" style={{ '--row-inset': '66px' } as React.CSSProperties}>
              <DeviceTile model={l.model ?? l.title} color={l.color} category={l.category as DeviceCategory} size={40} />
              <span className="min-w-0 flex-1">
                <span className="block text-[15.5px] leading-5 font-medium lg:text-[14px]">{l.title}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12.5px] leading-4 text-ink-2">
                  {l.imei && <span className="font-mono">••• {l.imei.slice(-5)}</span>}
                  {l.kind === 'pedido' && <span className="text-sys-orange">A pedido</span>}
                  {l.unitPrice !== l.listPrice && <span className="line-through">USD {num(l.listPrice)}</span>}
                </span>
              </span>
              {l.maxQty > 1 && <Stepper value={l.qty} max={l.maxQty} onChange={(q) => state.setQty(l.key, q)} />}
              {editing === l.key ? (
                <MoneyInput className="w-[124px]" value={l.unitPrice} autoFocus onChange={(v) => state.setPrice(l.key, v)} onEnter={() => setEditing(null)} />
              ) : (
                <button type="button" onClick={() => setEditing(l.key)} className="nums pressable shrink-0 rounded-full px-1 text-right text-[16px] font-semibold lg:text-[14.5px]" title="Cambiar el precio">
                  {usd(l.qty * l.unitPrice)}
                </button>
              )}
              <button type="button" aria-label="Quitar" onClick={() => state.removeLine(l.key)} className="pressable -mr-1 grid size-8 shrink-0 place-items-center rounded-full text-ink-3 hoverable:hover:text-sys-red"><X size={15} weight="bold" /></button>
            </li>
          ))}
        </ul>
        {editing && <button type="button" onClick={() => setEditing(null)} className="mx-auto block text-[13px] font-medium text-tint">Listo con el precio</button>}
        {/* Lo mismo, como imagen para mandar: antes de cobrar, el cliente suele pedir «pasámelo». */}
        <button
          type="button"
          onClick={() => {
            haptic('tick')
            openTool({
              kind: 'presupuesto',
              contactId: state.customer.contactId,
              conversationId: state.conversationId,
              name: state.customer.name || null,
              draft: {
                mode: 'total',
                items: state.lines.map((l) => ({
                  key: l.key, title: withoutColor(l.title, l.color), category: l.category, model: l.model ?? l.title, color: l.color, condition: l.condition, qty: l.qty,
                  unitUsd: l.unitPrice, detail: l.kind === 'accessory' ? null : quoteDetail({ color: l.color, condition: l.condition }),
                })),
                tradeIn: state.tradeIns[0] ? { title: state.tradeIns[0].title, valueUsd: state.tradeIns.reduce((a, x) => a + x.valueUsd, 0), model: state.tradeIns[0].model, color: state.tradeIns[0].color } : null,
                discountUsd: t.discount,
              },
            })
          }}
          className="pressable mx-auto flex items-center gap-1.5 text-[14px] font-semibold text-tint lg:text-[13px]"
        >
          <Receipt size={15} weight="bold" /> Pasarlo como presupuesto
        </button>

        {/* Totales */}
        <div className="card overflow-hidden px-4 py-3">
          <div className="flex items-center justify-between text-[15px] text-ink-2 lg:text-[13.5px]">
            <span>Subtotal</span><span className="nums">{usd(t.subtotal)}</span>
          </div>
          <button type="button" onClick={() => setSheet('descuento')} className="pressable mt-1.5 flex w-full items-center justify-between text-[15px] lg:text-[13.5px]">
            <span className="flex items-center gap-1.5 text-tint"><Percent size={15} weight="bold" /> {t.discount > 0 ? state.discount.reason || 'Descuento' : 'Agregar descuento o promo'}</span>
            {t.discount > 0 && <span className="nums font-medium text-sys-orange">−{usd(t.discount, true)}</span>}
          </button>
          <div className="mt-3 flex items-end justify-between border-t border-line pt-3">
            <span className="text-[15px] font-medium lg:text-[13.5px]">Total</span>
            <span className="text-right">
              <AnimatedNumber value={t.total} format={(n) => `USD ${num(Math.round(n))}`} className="block font-rounded text-[30px] leading-8 font-semibold tracking-[-0.02em] lg:text-[26px]" />
              {t.fx > 0 && <span className="nums block text-[13.5px] text-ink-2">{ars(t.totalArs)}</span>}
            </span>
          </div>
          <div className="mt-2 flex items-center justify-between text-[12.5px] text-ink-2">
            {editFx ? (
              <span className="flex items-center gap-2">Dólar de esta venta <MoneyInput className="!h-8 w-[120px]" currency="ARS" value={t.fx} autoFocus onChange={(v) => state.setFx(v || null)} onEnter={() => setEditFx(false)} /></span>
            ) : (
              <button type="button" onClick={() => setEditFx(true)} className="nums underline decoration-dotted underline-offset-2">
                {t.fx > 0 ? `Dólar $ ${num(t.fx)}${state.fxOverride ? ' (a mano)' : ''}` : 'Cargar el dólar de esta venta'}
              </button>
            )}
            {isAdmin && <span className="nums text-sys-green">Ganás {usd(t.profit)}</span>}
          </div>
        </div>

        {/* Cobro */}
        <div>
          <p className="mb-2 flex items-baseline justify-between px-1">
            <span className="text-[13px] font-medium text-ink-2">¿Cómo paga?</span>
            <span className={cn('nums text-[13px] font-semibold', settled ? 'text-sys-green' : change ? 'text-sys-blue' : 'text-sys-orange')}>
              {settled ? 'Cobrado ✓' : change ? `Vuelto ${usd(change, true)}${t.fx > 0 ? ` · ${ars(Math.round(change * t.fx))}` : ''}` : `Faltan ${usd(t.remaining)}`}
            </span>
          </p>

          {(state.pays.length > 0 || state.tradeIns.length > 0) && (
            <ul className="card rows mb-2 overflow-hidden">
              {state.pays.map((p) => {
                const a = active.find((x) => x.id === p.accountId)
                const cur = a?.currency ?? 'USD'
                return (
                  <li key={p.key} className="flex items-center gap-2.5 px-3.5 py-2.5">
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: `var(--${a?.color ?? 'gray'})` }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium lg:text-[13.5px]">{a?.name ?? 'Cuenta'}{p.method === 'card' ? ` · ${p.installments > 1 ? `${p.installments} cuotas` : 'tarjeta'}` : ''}</span>
                      {(cur === 'ARS' || p.surchargePct > 0) && (
                        <span className="nums block text-[12px] text-ink-2">
                          = {usd(payUsd(p, cur, t.fx), true)}{p.surchargePct > 0 ? ` · recargo ${num(p.surchargePct)} %` : ''}
                        </span>
                      )}
                      {a?.alias && p.method === 'transfer' && (
                        <button type="button" onClick={() => { void navigator.clipboard?.writeText(a.alias!); toast('Alias copiado', { description: a.alias! }) }} className="mt-0.5 flex items-center gap-1 text-[12px] font-medium text-tint">
                          <Copy size={12} weight="bold" /> {a.alias}
                        </button>
                      )}
                    </span>
                    <MoneyInput className="w-[136px] !h-10 lg:!h-8" currency={cur} value={p.amount} onChange={(v) => state.setPayAmount(p.key, v)} />
                    <button type="button" aria-label="Quitar cobro" onClick={() => state.removePay(p.key)} className="pressable -mr-1 grid size-8 shrink-0 place-items-center rounded-full text-ink-3"><Trash size={15} /></button>
                  </li>
                )
              })}
              {state.tradeIns.map((x) => (
                <li key={x.key} className="flex items-center gap-2.5 px-3.5 py-2.5">
                  <span className="relative shrink-0">
                    <DeviceTile model={x.model || x.title} color={x.color} size={36} />
                    <span className="absolute -right-1 -bottom-1 grid size-[18px] place-items-center rounded-full bg-sys-purple text-white ring-2 ring-surface"><ArrowsLeftRight size={10} weight="bold" /></span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium lg:text-[13.5px]">{x.title}</span>
                    <span className="block text-[12px] text-ink-2">En parte de pago{x.battery ? ` · batería ${x.battery}%` : ''}</span>
                  </span>
                  <span className="nums shrink-0 text-[15px] font-semibold lg:text-[13.5px]">{usd(x.valueUsd)}</span>
                  <button type="button" aria-label="Quitar" onClick={() => state.removeTradeIn(x.key)} className="pressable -mr-1 grid size-8 shrink-0 place-items-center rounded-full text-ink-3"><Trash size={15} /></button>
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap gap-2">
            {active.map((a) => (
              <button
                key={a.id}
                type="button"
                disabled={t.remaining <= 0.5}
                onClick={() => payHere(a)}
                className="pressable flex h-10 items-center gap-2 rounded-full bg-fill-3 px-3.5 text-[14.5px] font-medium disabled:opacity-40 lg:h-8 lg:text-[13px]"
              >
                <span className="size-2 rounded-full" style={{ background: `var(--${a.color})` }} />
                {a.name}
              </button>
            ))}
            <button type="button" disabled={t.remaining <= 0.5} onClick={() => setSheet('tarjeta')} className="pressable flex h-10 items-center gap-1.5 rounded-full bg-fill-3 px-3.5 text-[14.5px] font-medium disabled:opacity-40 lg:h-8 lg:text-[13px]">
              <CreditCard size={16} weight="fill" className="text-sys-indigo" /> Tarjeta en cuotas
            </button>
            <button type="button" onClick={() => setSheet('canje')} className="pressable flex h-10 items-center gap-1.5 rounded-full bg-fill-3 px-3.5 text-[14.5px] font-medium lg:h-8 lg:text-[13px]">
              <Plus size={14} weight="bold" className="text-sys-purple" /> Parte de pago
            </button>
          </div>
        </div>
      </div>

      <div className="shrink-0 border-t border-line px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] lg:px-5 lg:pb-4">
        <Button block size="lg" loading={saving} disabled={t.remaining > 0.5} onClick={charge} variant={t.remaining > 0.5 ? 'gray' : 'filled'}>
          {t.remaining > 0.5 ? `Faltan cobrar ${usd(t.remaining)}` : `Cobrar ${usd(t.total)}`}
        </Button>
      </div>

      <CustomerSheet open={sheet === 'cliente'} onOpenChange={(o) => !o && setSheet(null)} />
      <DiscountSheet open={sheet === 'descuento'} onOpenChange={(o) => !o && setSheet(null)} subtotal={t.subtotal} />
      <CardSheet open={sheet === 'tarjeta'} onOpenChange={(o) => !o && setSheet(null)} remaining={Math.max(0, t.remaining)} fx={t.fx} accounts={active} />
      <TradeInSheet open={sheet === 'canje'} onOpenChange={(o) => !o && setSheet(null)} />
    </div>
  )
}

/** La pantalla de «venta hecha»: lo que se llevó, el número, el total y el comprobante para mandar. */
export function SaleSuccess({ done, onNew }: { done: SaleDone; onNew: () => void }) {
  const { isAdmin } = useOrg()
  const digits = done.phone.replace(/\D/g, '')
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
      {done.devices.length > 0 ? (
        <div className="relative w-full max-w-[280px] animate-pop">
          <PhoneFan h={176} eager items={done.devices.slice(0, 5).map((d) => ({ ...d, category: d.category as DeviceCategory, label: d.model }))} active={done.devices[Math.floor((Math.min(5, done.devices.length) - 1) / 2)].key} />
          <span className="absolute -bottom-5 left-1/2 z-30 grid size-12 -translate-x-1/2 place-items-center rounded-full bg-surface text-sys-green shadow-[0_6px_18px_-4px_rgba(0,0,0,0.35)]">
            <CheckCircle size={44} weight="fill" />
          </span>
        </div>
      ) : (
        <span className="grid size-24 place-items-center rounded-full bg-[color-mix(in_srgb,var(--green)_16%,transparent)] text-sys-green animate-pop">
          <CheckCircle size={58} weight="fill" />
        </span>
      )}
      <p className={cn('t-title1 animate-rise', done.devices.length > 0 ? 'mt-8' : 'mt-5')}>Venta #{done.number}</p>
      <p className="nums mt-1 font-rounded text-[22px] font-semibold animate-rise">{usd(done.totalUsd)}{done.totalArs > 0 && <span className="text-ink-2"> · {ars(done.totalArs)}</span>}</p>
      {isAdmin && <p className="nums mt-1 text-[15px] text-sys-green animate-rise">Ganancia {usd(done.profitUsd)}</p>}
      <div className="mt-7 flex w-full max-w-[320px] flex-col gap-2 animate-rise">
        <a
          href={waLink(digits, done.receipt)}
          target="_blank"
          rel="noreferrer"
          className="pressable inline-flex h-[52px] items-center justify-center gap-2 rounded-full bg-wa-accent text-[17px] font-semibold text-wa-on-accent lg:h-11 lg:text-[15px]"
        >
          <WhatsappLogo size={20} weight="fill" /> Enviar comprobante
        </a>
        <Button variant="gray" size="lg" icon={<Copy size={17} />} onClick={() => { void navigator.clipboard?.writeText(done.receipt); toast('Comprobante copiado') }}>Copiar comprobante</Button>
        <Button variant="plain" size="lg" onClick={onNew}>Nueva venta</Button>
      </div>
    </div>
  )
}
