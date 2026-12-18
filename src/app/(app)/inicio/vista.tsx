'use client'

// Inicio: lo que el dueño necesita saber al abrir la app. El dólar del día,
// cuánto se vendió, quién espera respuesta y cómo está el negocio (stock, plata,
// deuda con proveedores).

import { useMemo } from 'react'
import Link from 'next/link'
import {
  ArrowRight, ArrowUpRight, CalendarBlank, CaretRight, ChatsCircle, ClipboardText, ClockCountdown, Handshake, Lightning, Plus, Storefront, TrendDown, TrendUp,
} from '@phosphor-icons/react'
import { useOrg, useSession } from '@/lib/app/providers'
import { minutosEsperando, tonoDeEspera, ultimaFraseDelCliente } from '@/lib/chats/pending'
import { useSoldTitles, useStock, useSuppliers } from '@/lib/data/business'
import { usePending } from '@/lib/data/chats'
import { useDashboard, useFx, useFxDaily } from '@/lib/data/core'
import { useFollowUps } from '@/lib/data/followups'
import type { DeviceCategory } from '@/lib/domain/devices'
import { DEMO } from '@/lib/supabase/client'
import { ars, cn, dateTime, firstName, money, num, plaza, plural, timeAgo, usd } from '@/lib/utils'
import { fxModeLabel } from '@/components/ajustes/labels'
import { AnimatedNumber, Avatar } from '@/components/ui/bits'
import { Bars, Sparkline, SplitBar } from '@/components/ui/charts'
import { Section } from '@/components/ui/list'
import { HoyCard } from '@/components/agenda/hoy'
import { PhoneFan, SoldTile } from '@/components/equipos/device-photo'
import { Podio } from '@/components/equipos/podio'
import { Screen } from '@/components/shell/screen'

const DIA = new Intl.DateTimeFormat('es-AR', { weekday: 'long', day: 'numeric', month: 'long' })
const DIA_CORTO = new Intl.DateTimeFormat('es-AR', { day: 'numeric', month: 'short' })
const MES = new Intl.DateTimeFormat('es-AR', { month: 'long' })

function saludo(): string {
  const h = new Date().getHours()
  return h < 6 ? 'Buenas noches' : h < 13 ? 'Buen día' : h < 20 ? 'Buenas tardes' : 'Buenas noches'
}

function QuickAction({ href, icon, label, color, badge }: { href: string; icon: React.ReactNode; label: string; color: string; badge?: number }) {
  return (
    <Link href={href} className="pressable group flex min-w-0 flex-1 flex-col items-center gap-2 rounded-[20px] bg-surface px-2 py-3.5 text-center lg:flex-row lg:gap-3 lg:px-4 lg:text-left">
      <span className="relative grid size-11 shrink-0 place-items-center rounded-full text-white lg:size-10" style={{ background: `linear-gradient(160deg, color-mix(in srgb, var(--${color}) 78%, white), var(--${color}))` }}>
        {icon}
        {!!badge && (
          <span className="nums absolute -top-1 -right-1 grid h-[19px] min-w-[19px] place-items-center rounded-full bg-sys-red px-1 text-[11px] leading-none font-semibold text-white ring-2 ring-surface">{badge > 99 ? '99+' : badge}</span>
        )}
      </span>
      <span className="w-full truncate text-[12.5px] leading-4 font-medium lg:text-[14px]">{label}</span>
    </Link>
  )
}

const capitalize = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)

export default function InicioPage() {
  const { org, current, isAdmin } = useOrg()
  const { session } = useSession()
  const { data: dash } = useDashboard()
  const { data: fx } = useFx()
  const { data: fxDaily = [] } = useFxDaily(14)
  const { pilas, now } = usePending()
  const { ready: touches } = useFollowUps()
  const { data: suppliers = [] } = useSuppliers()
  const { data: stock } = useStock()
  const { data: sold, isPending: soldPending } = useSoldTitles((dash?.recent ?? []).map((s) => s.id))
  // Los cuatro equipos más caros que hay (de modelos distintos), para verlos en la tarjeta de stock.
  const shelf = useMemo(() => {
    const seen = new Set<string>()
    return (stock ?? [])
      .filter((s) => s.kind === 'device' && s.category === 'iphone' && s.status !== 'service')
      .sort((a, b) => b.price_usd - a.price_usd)
      .filter((s) => !seen.has(s.model ?? s.title) && seen.add(s.model ?? s.title))
      .slice(0, 4)
      .map((s) => ({ key: s.id, model: s.model ?? s.title, color: s.color, category: s.category as DeviceCategory }))
  }, [stock])

  const name = firstName(current.display_name) ?? firstName(session?.user.email?.split('@')[0]) ?? ''
  const waiting = pilas.paraResponder
  const debt = suppliers.filter((s) => s.balance_usd > 0.5).sort((a, b) => b.balance_usd - a.balance_usd)
  const totalDebt = debt.reduce((a, s) => a + s.balance_usd, 0)
  const rate = fx?.rate ?? 0
  const fxDelta = fx?.day_max && fx.prev_close ? fx.day_max - fx.prev_close : 0

  const series = useMemo(
    () =>
      (dash?.series ?? []).map((p) => ({
        label: DIA_CORTO.format(new Date(`${p.d}T12:00:00`)).replace('.', ''),
        value: Number(p.total),
        note: p.n === 1 ? '1 venta' : `${p.n} ventas`,
      })),
    [dash?.series],
  )
  const fxSeries = useMemo(
    () => fxDaily.map((d) => ({ label: DIA_CORTO.format(new Date(`${d.day}T12:00:00`)).replace('.', ''), value: Number(d.max_sell ?? 0) })).filter((d) => d.value > 0),
    [fxDaily],
  )
  const cash = dash?.cash ?? []
  const cashUsd = cash.reduce((a, c) => a + (c.currency === 'ARS' ? (rate > 0 ? Number(c.balance) / rate : 0) : Number(c.balance)), 0)

  return (
    <Screen title={name ? `${saludo()}, ${name}` : saludo()} subtitle={`${DIA.format(new Date()).replace(/^./, (c) => c.toUpperCase())} · ${org.name}`}>
      <div aria-hidden className="aurora !fixed !h-[420px] lg:!left-[var(--sidebar-w)]" />

      <div className="stagger relative space-y-4 lg:space-y-5">
        {DEMO && (
          <p className="rounded-[16px] bg-[color-mix(in_srgb,var(--orange)_14%,transparent)] px-4 py-2.5 text-[13.5px] leading-[18px] text-sys-orange">
            Estás viendo datos de ejemplo: probá todo tranquilo, nada se guarda.
          </p>
        )}

        {/* Dólar y ventas de hoy */}
        <div className="grid gap-3 lg:grid-cols-2 lg:gap-4">
          <Link href="/ajustes?s=dolar" className="glass pressable block rounded-[26px] p-5" style={{ '--chart-surface': 'transparent' } as React.CSSProperties}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[13px] leading-[18px] font-medium text-ink-2">
                  Dólar {fx?.kind ?? 'blue'}{fx?.region && fx.region !== 'nacional' ? ` · ${plaza(fx.region)}` : ''}
                </p>
                <p className="mt-1 font-rounded text-[44px] leading-[46px] font-semibold tracking-[-0.03em] lg:text-[40px]">
                  {rate > 0 ? <AnimatedNumber value={rate} intro format={(n) => `$ ${num(Math.round(n))}`} /> : '—'}
                </p>
                <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[12.5px] leading-4 text-ink-2">
                  {fxDelta !== 0 && (
                    <span className={cn('nums inline-flex items-center gap-1 font-semibold', fxDelta > 0 ? 'text-sys-green' : 'text-sys-red')}>
                      {fxDelta > 0 ? <TrendUp size={13} weight="bold" /> : <TrendDown size={13} weight="bold" />}
                      {fxDelta > 0 ? '+' : '−'}$ {num(Math.abs(fxDelta))}
                    </span>
                  )}
                  <span>
                    {fx?.mode === 'manual' ? 'Cargado a mano' : fx?.mode === 'ultimo' ? 'Último valor' : capitalize(fxModeLabel(fx?.mode, fx?.quote_day, now))}
                    {fx?.last_at ? ` · InfoDolar ${timeAgo(fx.last_at, now)}` : ''}
                  </span>
                </p>
              </div>
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-fill-3 text-ink-2"><ArrowUpRight size={17} weight="bold" /></span>
            </div>
            <Sparkline data={fxSeries} format={(n) => `$ ${num(n)}`} height={56} className="mt-3" />
          </Link>

          <div className="card p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[13px] leading-[18px] font-medium text-ink-2">Ventas de hoy</p>
                <p className="mt-1 font-rounded text-[44px] leading-[46px] font-semibold tracking-[-0.03em] lg:text-[40px]">
                  <AnimatedNumber value={dash?.today.total_usd ?? 0} intro format={(n) => `USD ${num(Math.round(n))}`} />
                </p>
                <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[12.5px] leading-4 text-ink-2">
                  <span className="nums">{dash?.today.count === 1 ? '1 venta' : `${dash?.today.count ?? 0} ventas`}</span>
                  {isAdmin && <span className="nums font-semibold text-sys-green">Ganancia {usd(dash?.today.profit_usd ?? 0)}</span>}
                </p>
              </div>
              <Link href="/vender" aria-label="Nueva venta" className="pressable grid size-9 shrink-0 place-items-center rounded-full bg-tint text-on-tint"><Plus size={17} weight="bold" /></Link>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-3">
              <div className="min-w-0">
                <p className="text-[12px] leading-4 text-ink-2">Ayer</p>
                <p className="nums truncate font-rounded text-[18px] leading-6 font-semibold">{usd(dash?.yesterday.total_usd ?? 0)}</p>
              </div>
              <div className="min-w-0">
                <p className="text-[12px] leading-4 text-ink-2">Promedio por día · 14 días</p>
                <p className="nums truncate font-rounded text-[18px] leading-6 font-semibold">{usd(Math.round(series.length ? series.reduce((a, p) => a + p.value, 0) / series.length : 0))}</p>
              </div>
            </div>
          </div>
        </div>

        {/* Accesos */}
        <div className="flex gap-2.5 lg:gap-4">
          <QuickAction href="/vender" icon={<Storefront size={22} weight="fill" />} label="Vender" color="blue" />
          <QuickAction href="/chats?v=responder" icon={<Lightning size={22} weight="fill" />} label="Responder" color="green" badge={waiting.length + touches.length} />
          <QuickAction href="/proveedores" icon={<ClipboardText size={22} weight="fill" />} label="Precios" color="orange" />
          <QuickAction href="/agenda" icon={<CalendarBlank size={22} weight="fill" />} label="Agenda" color="red" />
        </div>

        <HoyCard />

        <div className="grid gap-4 lg:grid-cols-2 lg:gap-5">
          {/* Te están esperando */}
          <Section
            title="Te están esperando"
            action={waiting.length > 0 ? <Link href="/chats?v=responder" className="flex items-center gap-0.5 text-[15px] text-tint lg:text-[13px]">Responder <CaretRight size={13} weight="bold" /></Link> : undefined}
          >
            {waiting.length === 0 ? (
              <div className="flex items-center gap-3 px-4 py-4">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--green)_16%,transparent)] text-sys-green"><ChatsCircle size={21} weight="fill" /></span>
                <p className="text-[15px] leading-5 text-ink-2 lg:text-[13.5px]">Nadie espera respuesta. Cuando un cliente escriba, lo vas a ver acá.</p>
              </div>
            ) : (
              waiting.slice(0, 4).map((p) => {
                const min = minutosEsperando(p, now)
                const tone = tonoDeEspera(min)
                return (
                  <Link key={p.id} href={`/chats?c=${p.id}`} className="flex items-center gap-3 px-4 py-2.5 transition-colors active:bg-fill-4 hoverable:hover:bg-fill-4" style={{ '--row-inset': '72px' } as React.CSSProperties}>
                    <Avatar name={p.nombre} src={p.avatarUrl} size={44} platform={p.plataforma} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2">
                        <span className="min-w-0 flex-1 truncate text-[16px] font-semibold lg:text-[14px]">{p.nombre}</span>
                        <span className={cn('nums shrink-0 text-[12.5px] font-medium', tone === 'green' ? 'text-sys-green' : tone === 'orange' ? 'text-sys-orange' : 'text-sys-red')}>{timeAgo(p.esperandoDesde, now)}</span>
                      </span>
                      <span className="block truncate text-[14px] leading-[19px] text-ink-2 lg:text-[12.5px]">{ultimaFraseDelCliente(p) ?? 'Mandó un mensaje'}</span>
                    </span>
                  </Link>
                )
              })
            )}
            {touches.length > 0 && (
              <Link href="/chats?v=responder" className="flex items-center gap-3 px-4 py-3 transition-colors active:bg-fill-4 hoverable:hover:bg-fill-4" style={{ '--row-inset': '72px' } as React.CSSProperties}>
                <span className="grid size-11 shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--green)_16%,transparent)] text-sys-green"><ClockCountdown size={23} weight="fill" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[16px] font-semibold lg:text-[14px]">{plural(touches.length, 'toque', 'toques')} para mandar</span>
                  <span className="block truncate text-[14px] leading-[19px] text-ink-2 lg:text-[12.5px]">
                    {touches.slice(0, 2).map((f) => f.chat.nombrePila ?? f.chat.nombre).join(', ')}{touches.length > 2 ? ` y ${num(touches.length - 2)} más` : ''} no {touches.length === 1 ? 'contestó' : 'contestaron'}
                  </span>
                </span>
                <CaretRight size={14} weight="bold" className="shrink-0 text-ink-3" />
              </Link>
            )}
          </Section>

          {/* El mes */}
          <Section title={MES.format(new Date()).replace(/^./, (c) => c.toUpperCase())} plain>
            <div className="card p-5">
              <div className="grid grid-cols-3 gap-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 truncate text-[12.5px] text-ink-2">Vendido</p>
                  <p className="nums mt-0.5 truncate font-rounded text-[22px] leading-7 font-semibold tracking-[-0.02em]">{usd(dash?.month.total_usd ?? 0)}</p>
                </div>
                {isAdmin && (
                  <div className="min-w-0">
                    <p className="truncate text-[12.5px] text-ink-2">Ganancia</p>
                    <p className="nums mt-0.5 truncate font-rounded text-[22px] leading-7 font-semibold tracking-[-0.02em] text-sys-green">{usd(dash?.month.profit_usd ?? 0)}</p>
                  </div>
                )}
                <div className="min-w-0">
                  <p className="truncate text-[12.5px] text-ink-2">Ventas</p>
                  <p className="nums mt-0.5 truncate font-rounded text-[22px] leading-7 font-semibold tracking-[-0.02em]">{dash?.month.count ?? 0}</p>
                </div>
              </div>
              <p className="mt-4 mb-2 text-[12.5px] text-ink-2">Ventas por día · últimos 14 días</p>
              <Bars data={series} format={(n) => usd(n)} />
            </div>
          </Section>
        </div>

        <div className="grid gap-4 lg:grid-cols-3 lg:gap-5">
          {/* Stock */}
          <Section title="Stock" plain action={<Link href="/stock" className="flex items-center gap-0.5 text-[15px] text-tint lg:text-[13px]">Ver <CaretRight size={13} weight="bold" /></Link>}>
            <div className="card p-5">
              <div className="flex items-end justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-rounded text-[30px] leading-8 font-semibold tracking-[-0.02em]"><AnimatedNumber value={dash?.stock.units ?? 0} /> <span className="font-sans text-[15px] font-normal tracking-normal text-ink-2">equipos</span></p>
                  <p className="nums mt-1 text-[13px] text-ink-2">Valor de venta {usd(dash?.stock.price_usd ?? 0)}</p>
                </div>
                {shelf.length > 1 && <PhoneFan h={62} items={shelf} className="-mt-1 max-w-[132px] shrink-0" />}
              </div>
              <SplitBar
                className="mt-4"
                parts={[
                  { label: 'En consignación', value: dash?.stock.consigned_units ?? 0, color: 'blue' },
                  { label: 'Propios', value: dash?.stock.own_units ?? 0, color: 'orange' },
                ]}
              />
            </div>
          </Section>

          {/* Proveedores */}
          <Section title="A rendir" plain action={<Link href="/proveedores?v=proveedores" className="flex items-center gap-0.5 text-[15px] text-tint lg:text-[13px]">Ver <CaretRight size={13} weight="bold" /></Link>}>
            <div className="card p-5">
              <p className="font-rounded text-[30px] leading-8 font-semibold tracking-[-0.02em]"><AnimatedNumber value={totalDebt} format={(n) => `USD ${num(Math.round(n))}`} /></p>
              <p className="mt-1 flex items-center gap-1.5 text-[13px] text-ink-2"><Handshake size={15} weight="fill" /> Lo vendido en consignación, sin rendir</p>
              <ul className="mt-3 space-y-2">
                {debt.slice(0, 3).map((s) => (
                  <li key={s.id} className="flex items-center gap-2 text-[14.5px] lg:text-[13px]">
                    <span className="size-2.5 shrink-0 rounded-full" style={{ background: `var(--${s.color})` }} />
                    <span className="min-w-0 flex-1 truncate">{s.name}</span>
                    <span className="nums font-medium">{usd(s.balance_usd)}</span>
                  </li>
                ))}
                {debt.length === 0 && <li className="text-[14px] text-sys-green">Estás al día con todos.</li>}
              </ul>
            </div>
          </Section>

          {/* Plata */}
          <Section title="En caja" plain action={<Link href="/finanzas" className="flex items-center gap-0.5 text-[15px] text-tint lg:text-[13px]">Ver <CaretRight size={13} weight="bold" /></Link>}>
            <div className="card p-5">
              <p className="font-rounded text-[30px] leading-8 font-semibold tracking-[-0.02em]"><AnimatedNumber value={cashUsd} format={(n) => `USD ${num(Math.round(n))}`} /></p>
              <p className="mt-1 text-[13px] text-ink-2">Todo junto, al dólar de hoy</p>
              <ul className="mt-3 space-y-2">
                {cash.map((c) => (
                  <li key={c.currency} className="flex items-center justify-between text-[14.5px] lg:text-[13px]">
                    <span className="text-ink-2">{c.currency === 'ARS' ? 'Pesos' : c.currency === 'USD' ? 'Dólares' : c.currency}</span>
                    <span className="nums font-medium">{money(Number(c.balance), c.currency)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </Section>
        </div>

        <div className="grid gap-4 lg:grid-cols-2 lg:gap-5">
          <Section title="Últimas ventas" action={<Link href="/finanzas?v=ventas" className="flex items-center gap-0.5 text-[15px] text-tint lg:text-[13px]">Todas <CaretRight size={13} weight="bold" /></Link>}>
            {(dash?.recent ?? []).length === 0 ? (
              <p className="px-4 py-4 text-[15px] text-ink-2 lg:text-[13.5px]">Todavía no hay ventas. <Link href="/vender" className="text-tint">Hacé la primera <ArrowRight size={13} weight="bold" className="inline" /></Link></p>
            ) : (
              (dash?.recent ?? []).map((s) => (
                <div key={s.id} className="flex items-center gap-3 px-4 py-2.5">
                  {soldPending ? <span className="skeleton size-[42px] shrink-0 rounded-[11px]" /> : <SoldTile titles={sold?.[s.id] ?? []} size={42} />}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15.5px] font-medium lg:text-[14px]"><span className="nums font-normal text-ink-2">#{s.number}</span> {s.customer_name || 'Consumidor final'}</span>
                    <span className="block truncate text-[12.5px] text-ink-2">{dateTime(s.occurred_at)}{s.seller_name ? ` · ${s.seller_name}` : ''}</span>
                  </span>
                  <span className="nums shrink-0 text-right">
                    <span className="block text-[15.5px] font-semibold lg:text-[14px]">{usd(Number(s.total_usd))}</span>
                    {isAdmin && <span className="block text-[12px] text-sys-green">+{num(Number(s.profit_usd))}</span>}
                  </span>
                </div>
              ))
            )}
          </Section>

          <Section title="Lo que más sale este mes">
            {(dash?.top ?? []).length === 0 ? (
              <p className="px-4 py-4 text-[15px] text-ink-2 lg:text-[13.5px]">Acá vas a ver tus productos más vendidos.</p>
            ) : (
              <Podio items={dash!.top} />
            )}
          </Section>
        </div>

        {rate > 0 && <p className="pb-2 text-center text-[12px] text-ink-3">$ 1.000.000 = {usd(1_000_000 / rate, true)} · USD 100 = {ars(100 * rate)}</p>}
      </div>
    </Screen>
  )
}
