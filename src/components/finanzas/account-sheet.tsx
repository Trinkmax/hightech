'use client'

// La hoja de una cuenta: cuánto hay, los datos para que un cliente transfiera
// (un toque los copia listos para pegar en el chat), su historial, y desde ahí
// editarla o ajustar el saldo cuando la caja no coincide. Editar y ajustar son
// «páginas» de la misma hoja, con su flecha para volver.

import { useLayoutEffect, useRef, useState } from 'react'
import { CaretLeft, Check, Copy, PencilSimple, SlidersHorizontal } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { Button, IconButton } from '@/components/ui/button'
import { Field, Input, MoneyInput } from '@/components/ui/field'
import { IconTile, Row, Section, SkeletonRows } from '@/components/ui/list'
import { Sheet, useIsDesktop } from '@/components/ui/sheet'
import { copyText, Group, TONE_TEXT, useFlash, useLatest } from '@/components/stock/shared'
import { useOrg } from '@/lib/app/providers'
import { useAccounts, useFxRate } from '@/lib/data/core'
import { useAccountMovements, useFinanceActions } from '@/lib/data/stock-finance'
import type { AccountBalance } from '@/lib/db/types'
import { haptic } from '@/lib/haptics'
import { errorMessage } from '@/lib/supabase/client'
import { ars, cn, money, plural, usd } from '@/lib/utils'
import { accountError, AccountFields, draftOf, useSaveAccount, type AccountDraft } from './account-form'
import { ACCOUNT_KIND, toUsd, transferLabels, transferText } from './finance-lib'
import { AccountTile, Amount, MovementRow } from './parts'

/** Un dato para transferir: tocarlo copia sólo ese valor. */
function CopyRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const [copied, flash] = useFlash(1500)
  return (
    <Row
      title={label}
      value={<span className={cn('text-ink', mono && 'font-mono text-[14px] tracking-[-0.02em] lg:text-[12.5px]')}>{value}</span>}
      right={
        copied ? (
          <Check size={18} weight="bold" className="shrink-0 text-sys-green" />
        ) : (
          <Copy size={18} className="shrink-0 text-ink-3" />
        )
      }
      onClick={async () => {
        if (!(await copyText(value))) return toast.error('No se pudo copiar')
        haptic('tick')
        flash()
        toast.success(`${label} copiado`, { description: value })
      }}
    />
  )
}

function History({ account, onSeeAll }: { account: AccountBalance; onSeeAll: () => void }) {
  const history = useAccountMovements(account.id, 30)
  const rows = history.data ?? []
  return (
    <Section
      plain
      title="Últimos movimientos"
      action={
        account.movements_count > 0 ? (
          <button type="button" onClick={onSeeAll} className="pressable -my-3.5 py-3.5 text-[15px] leading-none font-medium text-tint lg:text-[13px]">
            Ver en Movimientos
          </button>
        ) : undefined
      }
    >
      {history.isPending ? (
        <Group>
          <SkeletonRows rows={3} />
        </Group>
      ) : rows.length === 0 ? (
        <p className="rounded-[18px] bg-fill-4 px-4 py-5 text-center text-[14px] leading-5 text-ink-2 lg:rounded-[14px] lg:text-[13px]">
          Todavía no se movió plata en esta cuenta.
        </p>
      ) : (
        <>
          <Group>
            {rows.map((m) => (
              <MovementRow key={m.id} movement={m} account={account} standalone />
            ))}
          </Group>
          {account.movements_count > rows.length && (
            <p className="mt-2 px-4 text-[13px] leading-[18px] text-ink-2 lg:px-1 lg:text-[12px]">
              Son los últimos {rows.length} de {plural(account.movements_count, 'movimiento', 'movimientos')}.
            </p>
          )}
        </>
      )}
    </Section>
  )
}

/** La pantalla monta esta hoja con una `key` por apertura: siempre arranca en el detalle. */
export function AccountSheet({
  accountId, open, onOpenChange, onSeeAll,
}: {
  accountId: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Ir a Movimientos con esta cuenta filtrada. */
  onSeeAll: (accountId: string) => void
}) {
  const desktop = useIsDesktop()
  const { isAdmin } = useOrg()
  const { data: accounts } = useAccounts()
  const fx = useFxRate()
  const actions = useFinanceActions()
  const account = useLatest(accountId ? accounts?.find((a) => a.id === accountId) : null)
  const [page, setPage] = useState<'detail' | 'edit' | 'adjust'>('detail')
  const [draft, setDraft] = useState<AccountDraft | null>(null)
  const [tried, setTried] = useState(false)
  const [real, setReal] = useState(0)
  const [reason, setReason] = useState('')
  const [adjusting, setAdjusting] = useState(false)
  const [copied, flash] = useFlash(1800)
  const { save, saving } = useSaveAccount()
  // Cada «página» de la hoja arranca desde arriba (comparten el mismo scroll).
  const top = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    top.current?.parentElement?.scrollTo(0, 0)
  }, [page])

  if (!account) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange} title="Cuenta">
        <span />
      </Sheet>
    )
  }

  const kind = ACCOUNT_KIND[account.kind] ?? ACCOUNT_KIND.cash
  const labels = transferLabels(account.kind)
  const text = transferText(account)
  const inUsd = account.currency === 'ARS' ? toUsd(account.balance, 'ARS', fx) : null
  const back = (
    <IconButton label="Volver" tone="ink" className="-ml-2" onClick={() => setPage('detail')}>
      <CaretLeft size={20} weight="bold" />
    </IconButton>
  )

  // ── Editar ─────────────────────────────────────────────────────────────────
  if (page === 'edit' && draft) {
    const error = accountError(draft)
    return (
      <Sheet
        open={open}
        onOpenChange={onOpenChange}
        tall
        leading={back}
        title="Editar cuenta"
        footer={
          <>
            {tried && error && (
              <p role="alert" className="mb-2.5 text-center text-[13px] leading-[18px] text-sys-red">
                {error}
              </p>
            )}
            <Button
              block
              size="lg"
              loading={saving}
              onClick={async () => {
                setTried(true)
                if (error) return haptic('warning')
                if (await save(account.id, draft)) setPage('detail')
              }}
            >
              Guardar cambios
            </Button>
          </>
        }
      >
        <div ref={top}>
          <AccountFields
            d={draft}
            patch={(changes) => setDraft((prev) => (prev ? { ...prev, ...changes } : prev))}
            lockCurrency={account.movements_count > 0}
          />
        </div>
      </Sheet>
    )
  }

  // ── Ajustar saldo ──────────────────────────────────────────────────────────
  if (page === 'adjust') {
    const diff = Math.round((real - account.balance) * 100) / 100
    return (
      <Sheet
        open={open}
        onOpenChange={onOpenChange}
        tall
        leading={back}
        title="Ajustar saldo"
        description={account.name}
        footer={
          <Button
            block
            size="lg"
            loading={adjusting}
            disabled={diff === 0}
            onClick={async () => {
              setAdjusting(true)
              try {
                await actions.addMovement({
                  accountId: account.id,
                  amount: diff,
                  amountUsd: toUsd(diff, account.currency, fx),
                  fxRate: fx > 0 ? fx : null,
                  kind: 'adjustment',
                  description: reason.trim() || 'Ajuste de saldo',
                })
                haptic('success')
                toast.success('Saldo ajustado', { description: `${account.name} quedó en ${money(real, account.currency)}` })
                setPage('detail')
              } catch (err) {
                haptic('warning')
                toast.error(errorMessage(err))
              } finally {
                setAdjusting(false)
              }
            }}
          >
            {diff === 0 ? 'El saldo ya coincide' : 'Anotar el ajuste'}
          </Button>
        }
      >
        <div ref={top} className="space-y-5 pt-1 pb-2">
          <p className="px-1 text-[15px] leading-5 text-ink-2 lg:text-[13.5px]">
            Contá la plata que hay de verdad y poné el número. La diferencia queda anotada como un movimiento: el historial no se toca.
          </p>
          <Field label="Cuánto hay en realidad">
            <MoneyInput big value={real} onChange={setReal} currency={account.currency} autoFocus={desktop} />
          </Field>
          <Group>
            <Row title="Saldo según fonOS" value={money(account.balance, account.currency)} />
            <Row
              title="Diferencia"
              value={diff === 0 ? 'Ninguna' : <Amount value={diff} currency={account.currency} className="font-semibold" />}
            />
          </Group>
          <Field label="Motivo" optional>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Arqueo de caja, comisión del banco…" autoComplete="off" />
          </Field>
        </div>
      </Sheet>
    )
  }

  // ── Detalle ────────────────────────────────────────────────────────────────
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      tall
      leading={<AccountTile account={account} size={32} />}
      title={account.name}
      description={`${kind.label} · ${account.currency}${account.is_active ? '' : ' · Inactiva'}`}
      footer={
        text ? (
          <Button
            block
            size="lg"
            icon={copied ? <Check size={19} weight="bold" /> : <Copy size={19} />}
            onClick={async () => {
              if (!(await copyText(text))) return toast.error('No se pudo copiar')
              haptic('success')
              flash()
              toast.success('Datos copiados', { description: text })
            }}
          >
            {copied ? 'Copiado' : 'Copiar datos para transferir'}
          </Button>
        ) : undefined
      }
    >
      <div ref={top} className="space-y-6 pt-1 pb-3">
        <div className="px-1">
          <p className="text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">Saldo</p>
          <p
            className={cn(
              'nums mt-0.5 font-rounded text-[40px] leading-[46px] font-bold tracking-[-0.025em] lg:text-[36px] lg:leading-[42px]',
              account.balance < 0 && TONE_TEXT.red,
            )}
          >
            {money(account.balance, account.currency)}
          </p>
          {inUsd !== null && (
            <p className="nums mt-0.5 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
              ≈ {usd(Math.round(inUsd))} al dólar de hoy ({ars(fx)})
            </p>
          )}
        </div>

        {text && (
          <Section plain title="Para transferir" footer="Tocá un dato para copiar sólo ese, o el botón de abajo para copiarlos todos juntos.">
            <Group>
              {account.alias && <CopyRow label={labels.alias} value={account.alias} mono={account.kind === 'crypto'} />}
              {account.cbu && <CopyRow label={labels.cbu} value={account.cbu} mono />}
              {account.holder && <CopyRow label="Titular" value={account.holder} />}
            </Group>
          </Section>
        )}

        <Group>
          <Row
            icon={
              <IconTile color="gray">
                <SlidersHorizontal size={17} weight="bold" />
              </IconTile>
            }
            title="Ajustar saldo"
            subtitle="Cuando la plata que hay no coincide"
            onClick={() => {
              // MoneyInput no escribe negativos: un saldo en rojo arranca en cero.
              setReal(Math.max(0, Math.round(account.balance * 100) / 100))
              setReason('')
              setPage('adjust')
            }}
          />
          {isAdmin && (
            <Row
              icon={
                <IconTile color="blue">
                  <PencilSimple size={17} weight="fill" />
                </IconTile>
              }
              title="Editar cuenta"
              subtitle="Nombre, color, alias y saldo inicial"
              onClick={() => {
                setDraft(draftOf(account))
                setTried(false)
                setPage('edit')
              }}
            />
          )}
        </Group>

        <History
          account={account}
          onSeeAll={() => {
            onOpenChange(false)
            onSeeAll(account.id)
          }}
        />
      </div>
    </Sheet>
  )
}
