'use client'

// Agenda: los turnos del local. En el celular, el día con la semana arriba (o
// una lista de lo que viene); en la compu, la semana entera. Se agenda tocando
// un hueco o con «+», y se mueve arrastrando (siempre con confirmación).

import { useCallback, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { CaretLeft, CaretRight, GearSix, Plus } from '@phosphor-icons/react'
import { useNow } from '@/lib/app/now'
import { openTool } from '@/lib/app/tools'
import { useAgendaConfig, useAppointments, useOrgTz } from '@/lib/data/agenda'
import { addDays, dayKey, DIAS, hhmm, longDay, MESES, serviceOf, wall, weekStart, zoned } from '@/lib/domain/agenda'
import type { Appointment } from '@/lib/db/types'
import { haptic } from '@/lib/haptics'
import { cn, plural } from '@/lib/utils'
import { Avatar } from '@/components/ui/bits'
import { Button, GlassButton } from '@/components/ui/button'
import { Segmented } from '@/components/ui/controls'
import { SkeletonRows } from '@/components/ui/list'
import { useIsDesktop } from '@/components/ui/sheet'
import { Screen } from '@/components/shell/screen'
import { Calendar, columnTemplate, WeekStrip } from '@/components/agenda/calendario'
import { ConfirmMove } from '@/components/agenda/confirmar'
import { personOf, ServiceTile, StatusPill, TurnoTicks } from '@/components/agenda/piezas'
import { TurnoDetalle } from '@/components/agenda/turno-detalle'
import { TexSays } from '@/components/tex/tex'

type View = 'dia' | 'semana' | 'lista'

function weekTitle(start: string): string {
  const end = addDays(start, 6)
  const [, m1, d1] = start.split('-').map(Number)
  const [, m2, d2] = end.split('-').map(Number)
  return m1 === m2 ? `Del ${d1} al ${d2} de ${MESES[m1 - 1]}` : `Del ${d1} de ${MESES[m1 - 1]} al ${d2} de ${MESES[m2 - 1]}`
}

export default function AgendaPage() {
  const desktop = useIsDesktop()
  const cfg = useAgendaConfig()
  const tz = useOrgTz()
  const now = useNow(60_000)
  const today = dayKey(now, tz)
  const [day, setDay] = useState(today)
  const [chosen, setChosen] = useState<View | null>(null)
  const view: View = chosen ?? (desktop ? 'semana' : 'dia')
  const [detail, setDetail] = useState<{ id: string; open: boolean } | null>(null)
  const [move, setMove] = useState<{ a: Appointment; to: number } | null>(null)
  const [hoverDay, setHoverDay] = useState<string | null>(null)
  const strip = useRef(new Map<string, HTMLButtonElement>())

  const week = weekStart(day)
  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(week, i)), [week])
  const from = view === 'lista' ? today : week
  const until = view === 'lista' ? addDays(today, 21) : addDays(week, 7)
  const { data: list = [], isPending } = useAppointments(new Date(zoned(from, '00:00', tz)).toISOString(), new Date(zoned(until, '00:00', tz)).toISOString())
  const live = useMemo(() => list.filter((a) => a.status !== 'cancelled'), [list])
  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const a of live) {
      const d = dayKey(Date.parse(a.starts_at), tz)
      m.set(d, (m.get(d) ?? 0) + 1)
    }
    return m
  }, [live, tz])
  const waiting = live.filter((a) => a.status === 'pending' && (!a.hold_until || Date.parse(a.hold_until) <= now || a.customer_confirmed_at))
  const ofDay = live.filter((a) => dayKey(Date.parse(a.starts_at), tz) === day)
  const selected = detail ? list.find((a) => a.id === detail.id) ?? null : null

  const open = (a: Appointment) => setDetail({ id: a.id, open: true })
  const onDrop = useCallback((a: Appointment, to: number) => setMove({ a, to }), [])
  const targets = useCallback(() => [...strip.current.entries()].map(([d, el]) => ({ day: d, rect: el.getBoundingClientRect() })), [])
  const shift = (n: number) => {
    haptic('soft')
    setDay((d) => addDays(d, n))
  }

  const subtitle = view === 'semana' ? weekTitle(week) : view === 'lista' ? 'Lo que viene' : longDay(day)
  const summary = (xs: Appointment[]) => {
    const confirmed = xs.filter((a) => a.customer_confirmed_at).length
    const pending = xs.filter((a) => a.status === 'pending').length
    return [plural(xs.length, 'turno', 'turnos'), confirmed ? `${confirmed} confirmaron` : null, pending ? `${pending} a confirmar` : null].filter(Boolean).join(' · ')
  }

  const empty = (
    <div className="py-6">
      <TexSays pose="soporte" size={84} align="center" action={<Button size="sm" icon={<Plus size={15} weight="bold" />} onClick={() => openTool({ kind: 'turno' })}>Agendar un turno</Button>}>
        {view === 'lista' ? 'No hay turnos para las próximas semanas.' : 'Día libre. Cuando agendes un turno desde un chat, aparece acá.'}
      </TexSays>
    </div>
  )

  return (
    <Screen
      title="Agenda"
      subtitle={subtitle}
      // En la compu el calendario llena la pantalla y scrollea adentro: la página no.
      bare={desktop && view !== 'lista'}
      trailing={
        <>
          {/* En la compu, las vistas y las flechas van en la misma barra que el título: no ocupan un renglón. */}
          {desktop && (
            <>
              <Segmented
                value={view}
                onChange={(v) => setChosen(v)}
                options={[{ value: 'dia', label: 'Día' }, { value: 'semana', label: 'Semana' }, { value: 'lista', label: 'Lista' }]}
                className="w-[264px]"
              />
              {view !== 'lista' && (
                <div className="flex items-center gap-1">
                  <button type="button" aria-label={view === 'semana' ? 'Semana anterior' : 'Día anterior'} onClick={() => shift(view === 'semana' ? -7 : -1)} className="pressable grid size-9 place-items-center rounded-full bg-fill-3 hoverable:hover:bg-fill-2"><CaretLeft size={15} weight="bold" /></button>
                  <button type="button" aria-label={view === 'semana' ? 'Semana siguiente' : 'Día siguiente'} onClick={() => shift(view === 'semana' ? 7 : 1)} className="pressable grid size-9 place-items-center rounded-full bg-fill-3 hoverable:hover:bg-fill-2"><CaretRight size={15} weight="bold" /></button>
                </div>
              )}
            </>
          )}
          {day !== today && (
            <button type="button" onClick={() => setDay(today)} className="glass pressable h-11 rounded-full px-4 text-[15px] font-semibold lg:h-9 lg:text-[13px]">Hoy</button>
          )}
          <Link href="/ajustes?s=agenda" aria-label="Ajustes de la agenda" className="glass-btn glass">
            <GearSix size={20} />
          </Link>
          <GlassButton label="Agendar un turno" tinted onClick={() => openTool({ kind: 'turno' })}>
            <Plus size={20} weight="bold" />
          </GlassButton>
        </>
      }
      toolbar={
        desktop ? undefined : (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Segmented value={view} onChange={(v) => setChosen(v)} options={[{ value: 'dia', label: 'Día' }, { value: 'lista', label: 'Próximos' }]} className="flex-1" />
              {view !== 'lista' && (
                <div className="flex shrink-0 items-center gap-1">
                  <button type="button" aria-label="Semana anterior" onClick={() => shift(-7)} className="pressable grid size-10 place-items-center rounded-full bg-fill-3"><CaretLeft size={16} weight="bold" /></button>
                  <button type="button" aria-label="Semana siguiente" onClick={() => shift(7)} className="pressable grid size-10 place-items-center rounded-full bg-fill-3"><CaretRight size={16} weight="bold" /></button>
                </div>
              )}
            </div>
            {view === 'dia' && <WeekStrip days={weekDays} selected={day} onSelect={setDay} counts={counts} hover={hoverDay} refs={strip} today={today} />}
          </div>
        )
      }
    >
      <div className={cn('space-y-4', desktop && view !== 'lista' ? 'pb-0' : 'pb-6')}>
        {waiting.length > 0 && (
          <button type="button" onClick={() => open(waiting[0])} className="card pressable flex w-full items-center gap-3 p-3.5 text-left">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--orange)_16%,transparent)] text-sys-orange">
              <span className="nums text-[17px] font-bold">{waiting.length}</span>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[16px] leading-5 font-semibold lg:text-[14px]">{waiting.length === 1 ? 'Un turno espera que lo confirmes' : `${waiting.length} turnos esperan que los confirmes`}</span>
              <span className="block truncate text-[13px] text-ink-2">{waiting.map((a) => `${personOf(a).split(' ')[0]} ${hhmm(Date.parse(a.starts_at), tz)}`).join(' · ')}</span>
            </span>
            <CaretRight size={14} weight="bold" className="text-ink-3" />
          </button>
        )}

        {view === 'lista' ? (
          isPending ? <div className="card"><SkeletonRows rows={5} /></div> : live.length === 0 ? empty : (
            <ListView items={live} onOpen={open} now={now} tz={tz} today={today} />
          )
        ) : (
          <>
            {view === 'dia' && (
              <p className="truncate px-1 text-[13px] leading-[18px] text-ink-2">
                {ofDay.length ? summary(ofDay) : cfg.hours[String(new Date(zoned(day, '12:00', tz)).getUTCDay())]?.open ? 'Sin turnos todavía' : 'Cerrado'}
              </p>
            )}
            <div className={cn('card relative overflow-hidden', isPending && 'opacity-60')}>
              <div className={cn('overflow-y-auto overscroll-contain', desktop ? (waiting.length ? 'h-[calc(100dvh-178px)]' : 'h-[calc(100dvh-94px)]') : 'h-[calc(100dvh-var(--tabbar-space)-var(--safe-top)-296px)] min-h-[360px]')}>
                {view === 'semana' && (
                  <div className="sticky top-0 z-30 grid border-b border-line bg-surface/95 px-2 py-1.5 backdrop-blur-md" style={{ gridTemplateColumns: `3.5rem ${columnTemplate(cfg, weekDays)}` }}>
                    <span />
                    {weekDays.map((d) => {
                      const w = wall(zoned(d, '12:00', tz), tz)
                      const isToday = d === today
                      const n = counts.get(d) ?? 0
                      const open = cfg.hours[String(w.dow)]?.open
                      return (
                        <button
                          key={d}
                          type="button"
                          onClick={() => { setDay(d); setChosen('dia') }}
                          title={n ? plural(n, 'turno', 'turnos') : open ? 'Sin turnos' : 'Cerrado'}
                          className="pressable flex h-9 min-w-0 items-center justify-center gap-1.5 rounded-[10px] px-1 hoverable:hover:bg-fill-4"
                        >
                          <span className={cn('text-[12.5px] font-medium capitalize', isToday ? 'text-sys-red' : 'text-ink-2', !open && 'hidden xl:inline')}>{DIAS[w.dow].slice(0, 3)}</span>
                          <span className={cn('nums grid h-7 min-w-7 shrink-0 place-items-center rounded-full px-1 font-rounded text-[15px] font-semibold', isToday && 'bg-sys-red text-white')}>{w.d}</span>
                          {n > 0 && open && <span className="nums grid h-[18px] min-w-[18px] shrink-0 place-items-center rounded-full bg-fill-3 px-1 text-[11px] font-semibold text-ink-2">{n}</span>}
                        </button>
                      )
                    })}
                  </div>
                )}
                <div className="px-1 py-3 lg:px-2">
                  <Calendar
                    days={view === 'semana' ? weekDays : [day]}
                    appointments={list}
                    onOpen={open}
                    onDrop={onDrop}
                    onEmpty={(at) => openTool({ kind: 'turno', at })}
                    dayTargets={view === 'dia' ? targets : undefined}
                    onDayHover={setHoverDay}
                    pxPerHour={desktop ? 92 : 96}
                  />
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      <TurnoDetalle key={selected?.id ?? 'nada'} a={selected} open={!!detail?.open && !!selected} onOpenChange={(o) => setDetail((d) => (d ? { ...d, open: o } : d))} />
      <ConfirmMove a={move?.a ?? null} to={move?.to ?? null} onOpenChange={(o) => { if (!o) setMove(null) }} />
    </Screen>
  )
}

function ListView({ items, onOpen, now, tz, today }: { items: Appointment[]; onOpen: (a: Appointment) => void; now: number; tz: string; today: string }) {
  const cfg = useAgendaConfig()
  const groups = new Map<string, Appointment[]>()
  for (const a of items) {
    const d = dayKey(Date.parse(a.starts_at), tz)
    groups.set(d, [...(groups.get(d) ?? []), a])
  }
  return (
    <div className="stagger space-y-5">
      {[...groups.entries()].map(([d, xs]) => (
        <section key={d}>
          <h2 className="mb-2 px-1 text-[15px] font-semibold lg:text-[13.5px]">{d === today ? 'Hoy' : d === addDays(today, 1) ? 'Mañana' : longDay(d)}</h2>
          <div className="card rows overflow-hidden">
            {xs.map((a) => {
              const svc = serviceOf(cfg, a.service)
              const s = Date.parse(a.starts_at)
              return (
                <button key={a.id} type="button" onClick={() => onOpen(a)} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-fill-4 hoverable:hover:bg-fill-4" style={{ '--row-inset': '72px' } as React.CSSProperties}>
                  <span className="nums w-11 shrink-0 text-[15px] font-semibold lg:text-[13.5px]">{hhmm(s, tz)}</span>
                  <ServiceTile service={svc} size={30} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate text-[16px] leading-5 font-medium lg:text-[14px]">{personOf(a)}</span>
                      <TurnoTicks a={a} className="text-ink-3" />
                    </span>
                    <span className="block truncate text-[13px] leading-[18px] text-ink-2">{a.product ?? svc.name}</span>
                  </span>
                  <StatusPill a={a} now={now} />
                  {a.contact && <Avatar name={personOf(a)} src={a.contact.avatar_url} size={30} className="hidden sm:inline-block" />}
                </button>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}
