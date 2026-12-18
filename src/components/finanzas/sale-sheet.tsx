'use client'

// El detalle de una venta: qué se llevó el cliente, cómo pagó y a qué cuenta
// entró cada cobro. Desde acá se manda el comprobante por WhatsApp y, si hubo
// un error, el dueño la anula (la base devuelve el stock y revierte la plata).

import { useState, type ReactNode } from 'react'
import { Check, Copy, Prohibit, WhatsappLogo } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { TitleTile } from '@/components/equipos/device-photo'
import { Button } from '@/components/ui/button'
import { Pill } from '@/components/ui/controls'
import { Input } from '@/components/ui/field'
import { IconTile, Row, Section, SkeletonRows } from '@/components/ui/list'
import { Confirm, Sheet } from '@/components/ui/sheet'
import { ButtonLink, copyText, Group, TONE_TEXT, useFlash, useLatest } from '@/components/stock/shared'
import { pctPlain } from '@/components/stock/parts'
import { useOrg } from '@/lib/app/providers'
import { useSales, type SaleFull } from '@/lib/data/business'
import { useAccounts } from '@/lib/data/core'
import { useContact, useFinanceActions, useSale } from '@/lib/data/stock-finance'
import type { AccountBalance, SalePayment } from '@/lib/db/types'
import { margin } from '@/lib/domain/pricing'
import { haptic } from '@/lib/haptics'
import { errorMessage } from '@/lib/supabase/client'
import { ars, cn, dateTime, formatPhone, money, num, usd, waLink } from '@/lib/utils'
import { METHOD, receiptText, signed } from './finance-lib'

function PaymentRow({ payment: p, account }: { payment: SalePayment; account: AccountBalance | undefined }) {
  const method = METHOD[p.method] ?? METHOD.other
  const IconCmp = method.icon
  const detail = [
    account ? method.label : null,
    p.installments > 1 ? `${p.installments} cuotas` : null,
    p.surcharge_pct > 0 ? `recargo ${num(p.surcharge_pct)} %` : null,
    p.reference,
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <Row
      icon={
        <IconTile color={account?.color ?? 'gray'}>
          <IconCmp size={17} weight="fill" />
        </IconTile>
      }
      title={account?.name ?? method.label}
      subtitle={detail || undefined}
      right={
        <span className="shrink-0 text-right">
          <span className="nums block text-[16px] leading-[21px] font-semibold lg:text-[14px] lg:leading-5">{money(p.amount, p.currency)}</span>
          {/* En pesos (o con recargo) lo cobrado no es lo que cancela: se muestra cuánto cubrió de la venta. */}
          {(p.currency !== 'USD' || p.surcharge_pct > 0) && (
            <span className="nums block text-[12px] leading-4 text-ink-2">cubre {usd(p.amount_usd)}</span>
          )}
        </span>
      }
    />
  )
}

function Body({
  sale: s, accounts, isAdmin, phone, children,
}: {
  sale: SaleFull
  accounts: AccountBalance[]
  isAdmin: boolean
  phone: string | null
  /** Al final, con el mismo espaciado (la fila de anular). */
  children?: ReactNode
}) {
  const voided = s.status === 'voided'
  const m = margin(s.total_usd, s.cost_usd)
  return (
    <div className="space-y-5 pt-1 pb-3">
      {voided && (
        <div className="rounded-[18px] bg-[color-mix(in_srgb,var(--red)_12%,transparent)] px-4 py-3 lg:rounded-[14px]">
          <p className={cn('flex items-center gap-1.5 text-[15px] leading-5 font-semibold lg:text-[13.5px]', TONE_TEXT.red)}>
            <Prohibit size={17} weight="bold" />
            Venta anulada{s.voided_at ? ` · ${dateTime(s.voided_at)}` : ''}
          </p>
          <p className="mt-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
            El stock volvió al local y los cobros se descontaron de las cuentas. Queda en el historial para que se sepa qué pasó.
          </p>
        </div>
      )}

      <Section plain title="Productos">
        <Group>
          {s.items.map((i) => (
            <div key={i.id} className="flex items-center gap-3 px-3 py-2.5 lg:py-2" style={{ '--row-inset': '66px' } as React.CSSProperties}>
              <TitleTile title={i.title} size={42} />
              <div className="min-w-0 flex-1">
                <p className="text-[16px] leading-[21px] lg:text-[14px] lg:leading-5">{i.title}</p>
                {(i.imei || i.qty > 1 || i.discount_usd > 0) && (
                  <p className="nums mt-0.5 text-[13px] leading-[18px] text-ink-2 lg:text-[12px] lg:leading-4">
                    {[
                      i.imei ? `IMEI ${i.imei}` : null,
                      i.qty > 1 ? `${i.qty} × ${usd(i.unit_price_usd)}` : null,
                      i.discount_usd > 0 ? `descuento ${usd(i.discount_usd)}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
              </div>
              <p className="nums shrink-0 text-[16px] leading-[21px] font-semibold lg:text-[14px] lg:leading-5">{usd(i.total_usd)}</p>
            </div>
          ))}
          {s.discount_usd > 0 && <Row title="Subtotal" value={usd(s.subtotal_usd)} />}
          {s.discount_usd > 0 && <Row title="Descuento" subtitle={s.discount_reason ?? undefined} value={`−${usd(s.discount_usd)}`} />}
          <Row
            title={<span className="font-semibold">Total</span>}
            right={
              <span className={cn('nums shrink-0 font-rounded text-[20px] leading-[25px] font-semibold tracking-[-0.016em] lg:text-[17px]', voided && 'text-ink-3 line-through')}>
                {usd(s.total_usd)}
              </span>
            }
          />
          {s.fx_rate > 0 && <Row title="En pesos" subtitle={`Dólar de la venta: $ ${num(s.fx_rate)}`} value={ars(s.total_ars)} />}
        </Group>
      </Section>

      {s.payments.length > 0 && (
        <Section plain title={voided ? 'Cobros (revertidos)' : 'Cobros'}>
          <Group>
            {s.payments.map((p) => (
              <PaymentRow key={p.id} payment={p} account={accounts.find((a) => a.id === p.account_id)} />
            ))}
          </Group>
        </Section>
      )}

      {/* Costo y ganancia: sólo dueño y administradores (y una venta anulada no dejó nada). */}
      {isAdmin && !voided && (
        <Section plain title="Resultado">
          <Group>
            <Row title="Costo" value={usd(s.cost_usd)} />
            <Row
              title="Ganancia"
              right={
                <span className="nums shrink-0 text-[17px] leading-[22px] lg:text-[14px] lg:leading-5">
                  <span className={cn('font-semibold', s.profit_usd < 0 ? TONE_TEXT.red : TONE_TEXT.green)}>{signed(s.profit_usd, 'USD')}</span>
                  {s.total_usd > 0 && <span className="ml-1.5 text-ink-3">{pctPlain(m.pct)}</span>}
                </span>
              }
            />
          </Group>
        </Section>
      )}

      <Group>
        <Row title="Cliente" subtitle={phone ? formatPhone(phone) : undefined} value={s.customer_name || 'Consumidor final'} />
        <Row title="Vendió" value={s.seller_name || '—'} />
        <Row title="Fecha" value={dateTime(s.occurred_at)} />
      </Group>

      {s.notes && (
        <div className="px-1">
          <p className="text-[13px] leading-[18px] font-medium text-ink-2 lg:text-[12px]">Notas</p>
          <p className="mt-1 text-[15px] leading-5 whitespace-pre-wrap lg:text-[13.5px]">{s.notes}</p>
        </div>
      )}

      {children}
    </div>
  )
}

export function SaleSheet({ saleId, open, onOpenChange }: { saleId: string | null; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { org, isAdmin } = useOrg()
  const sales = useSales()
  const listed = saleId ? sales.data?.find((x) => x.id === saleId) : undefined
  // Si se llega desde un movimiento viejo, la venta puede no estar entre las últimas: se busca sola.
  const lone = useSale(saleId, !listed && !sales.isPending)
  const sale = useLatest(saleId ? listed ?? lone.data ?? null : null)
  const { data: accounts } = useAccounts()
  const { data: contact } = useContact(sale?.contact_id)
  const actions = useFinanceActions()
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState('')
  const [voiding, setVoiding] = useState(false)
  const [copied, flash] = useFlash(1800)

  if (!sale) {
    const missing = !!saleId && !listed && !lone.isPending
    return (
      <Sheet open={open} onOpenChange={onOpenChange} title="Venta">
        {missing ? (
          <p className="py-10 text-center text-[15px] leading-5 text-ink-2">No encontramos esa venta.</p>
        ) : (
          <SkeletonRows rows={4} avatar={false} />
        )}
      </Sheet>
    )
  }

  const voided = sale.status === 'voided'
  const phone = contact?.phone ?? contact?.wa_id ?? null
  const receipt = receiptText(sale, { name: org.name, warranty: org.settings.business?.warranty }, (id) => accounts?.find((a) => a.id === id)?.name)

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={onOpenChange}
        tall
        title={
          <span className="flex items-center gap-2">
            Venta #{sale.number}
            {voided && <Pill color="red">Anulada</Pill>}
          </span>
        }
        description={`${sale.customer_name || 'Consumidor final'} · ${dateTime(sale.occurred_at)}`}
        footer={
          voided ? undefined : (
            <div className="flex gap-2">
              <ButtonLink
                external
                variant="wa"
                size="lg"
                className="min-w-0 flex-1 px-4"
                href={waLink(phone ?? '', receipt)}
                icon={<WhatsappLogo size={21} weight="fill" />}
              >
                Compartir comprobante
              </ButtonLink>
              <Button
                variant="gray"
                size="lg"
                aria-label="Copiar el comprobante"
                title="Copiar el comprobante"
                className="w-[52px] px-0 lg:w-11 lg:px-0"
                onClick={async () => {
                  if (!(await copyText(receipt))) return toast.error('No se pudo copiar')
                  haptic('tick')
                  flash()
                  toast.success('Comprobante copiado', { description: 'Pegalo en el chat del cliente.' })
                }}
              >
                {copied ? <Check size={20} weight="bold" /> : <Copy size={20} />}
              </Button>
            </div>
          )
        }
      >
        <Body sale={sale} accounts={accounts ?? []} isAdmin={isAdmin} phone={phone}>
          {isAdmin && !voided && (
            <Group>
              <Row
                icon={
                  <IconTile color="red">
                    <Prohibit size={17} weight="bold" />
                  </IconTile>
                }
                title="Anular venta"
                subtitle="Devuelve el stock y revierte la plata"
                destructive
                chevron={false}
                onClick={() => {
                  setReason('')
                  setAsking(true)
                }}
              />
            </Group>
          )}
        </Body>
      </Sheet>

      <Confirm
        open={asking}
        onOpenChange={setAsking}
        title={`¿Anular la venta #${sale.number}?`}
        message={
          <>
            <p>
              Se deshace entera: los equipos vuelven al stock, los cobros se descuentan de sus cuentas y al proveedor se le resta lo que se le debía por esta venta.
            </p>
            <Input
              aria-label="Motivo de la anulación"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Motivo (opcional)"
              autoComplete="off"
              className="mt-3 h-11 text-left lg:h-9"
            />
          </>
        }
        confirmLabel="Anular"
        destructive
        loading={voiding}
        onConfirm={async () => {
          setVoiding(true)
          try {
            await actions.voidSale(sale.id, reason)
            haptic('success')
            toast.success(`Venta #${sale.number} anulada`, { description: 'Volvió el stock y se revirtieron los cobros.' })
            setAsking(false)
          } catch (err) {
            haptic('warning')
            toast.error(errorMessage(err))
          } finally {
            setVoiding(false)
          }
        }}
      />
    </>
  )
}
