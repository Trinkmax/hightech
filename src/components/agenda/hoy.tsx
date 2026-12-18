'use client'

// «Hoy en el local», en Inicio: la jornada como una línea (de la apertura al
// cierre) con cada turno en su lugar y la marca de ahora, y debajo quién viene,
// con el próximo destacado.

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import { CalendarPlus, CaretRight } from '@phosphor-icons/react'
import { useNow } from '@/lib/app/now'
import { openTool } from '@/lib/app/tools'
import { useAgendaConfig, useAppointments, useOrgTz } from '@/lib/data/agenda'
import { addDays, dayKey, hhmm, serviceOf, toMin, wall, weekday, zoned } from '@/lib/domain/agenda'
import { devicesInText } from '@/lib/domain/photos'
import { cn } from '@/lib/utils'
import { DeviceTile } from '@/components/equipos/device-photo'
import { Avatar } from '@/components/ui/bits'
import { Section } from '@/components/ui/list'
import { personOf, TurnoTicks } from './piezas'

/** «en 25 min» · «en 1 h 20» · «en 6 h»: corto, para que entre entero. */
function inMinutes(ms: number, now: number): string {
  const m = Math.round((ms - now) / 60_000)
  if (m <= 0) return 'ahora'
  if (m < 60) return `en ${m} min`
  const h = Math.floor(m / 60)
  return h >= 2 || m % 60 === 0 ? `en ${h} h` : `en ${h} h ${m % 60}`
}

export function HoyCard() {
  const cfg = useAgendaConfig()
  const tz = useOrgTz()
  const now = useNow(60_000)
  const today = dayKey(now, tz)
  const { data = [], isPending } = useAppointments(new Date(zoned(today, '00:00', tz)).toISOString(), new Date(zoned(addDays(today, 1), '00:00', tz)).toISOString())
  const list = data.filter((a) => a.status !== 'cancelled').sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
  const hours = cfg.hours[String(weekday(today))]
  const open = hours?.open ? toMin(hours.ranges[0].from) : 10 * 60
  const close = hours?.open ? toMin(hours.ranges.at(-1)!.to) : 20 * 60
  const span = Math.max(60, close - open)
  const w = wall(now, tz)
  const nowPct = ((w.hh * 60 + w.mm - open) / span) * 100
  const next = list.find((a) => Date.parse(a.ends_at) > now && (a.status === 'confirmed' || a.status === 'pending'))

  // La tira se abre en el que viene: lo que ya pasó queda a la izquierda.
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = strip.current
    const card = el?.querySelector('[data-next]')
    if (el && card) el.scrollLeft += card.getBoundingClientRect().left - el.getBoundingClientRect().left - 16
  }, [next?.id])

  return (
    <Section
      title="Hoy en el local"
      plain
      action={<Link href="/agenda" className="flex items-center gap-0.5 text-[15px] text-tint lg:text-[13px]">Agenda <CaretRight size={13} weight="bold" /></Link>}
    >
      <div className="card p-4 lg:p-5">
        {/* La jornada. */}
        <div className="relative mt-1 mb-2 h-7" aria-hidden>
          <span className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-fill-3" />
          {list.map((a) => {
            const s = wall(Date.parse(a.starts_at), tz)
            const e = wall(Date.parse(a.ends_at), tz)
            const left = ((s.hh * 60 + s.mm - open) / span) * 100
            const width = ((e.hh * 60 + e.mm - (s.hh * 60 + s.mm)) / span) * 100
            const svc = serviceOf(cfg, a.service)
            const past = Date.parse(a.ends_at) < now
            return (
              <span
                key={a.id}
                className="absolute top-1/2 h-4 -translate-y-1/2 rounded-full"
                style={{ left: `${Math.max(0, left)}%`, width: `max(10px, ${width}%)`, background: `var(--${svc.color})`, opacity: past || a.status === 'no_show' ? 0.35 : 1 }}
              />
            )
          })}
          {nowPct >= 0 && nowPct <= 100 && (
            <span className="absolute top-0 bottom-0 w-[2px] rounded-full bg-sys-red" style={{ left: `${nowPct}%` }}>
              <span className="absolute -top-1 -left-[3px] size-2 rounded-full bg-sys-red" />
            </span>
          )}
        </div>
        <div className="nums flex justify-between text-[11px] leading-[14px] text-ink-3">
          <span>{hours?.open ? hours.ranges[0].from : '—'}</span>
          <span>{hours?.open ? hours.ranges.at(-1)!.to : 'Cerrado'}</span>
        </div>

        {isPending ? (
          <div className="mt-3 flex gap-2"><span className="skeleton h-16 w-40" /><span className="skeleton h-16 w-40" /></div>
        ) : list.length === 0 ? (
          <div className="mt-3 flex items-center gap-3">
            <p className="min-w-0 flex-1 text-[15px] leading-5 text-ink-2 lg:text-[13.5px]">{hours?.open ? 'Sin turnos para hoy.' : 'Hoy el local está cerrado.'}</p>
            <button type="button" onClick={() => openTool({ kind: 'turno' })} className="pressable flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-fill-3 px-3.5 text-[14px] font-semibold text-tint lg:h-8 lg:text-[13px]">
              <CalendarPlus size={16} weight="bold" /> Agendar
            </button>
          </div>
        ) : (
          <div ref={strip} className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 lg:-mx-5 lg:px-5">
            {list.map((a) => {
              const isNext = a.id === next?.id
              const svc = serviceOf(cfg, a.service)
              const done = a.status === 'done' || a.status === 'no_show' || Date.parse(a.ends_at) < now
              const { takes } = devicesInText(a.product)
              return (
                <Link
                  key={a.id}
                  href="/agenda"
                  data-next={isNext || undefined}
                  className={cn(
                    'pressable flex w-[200px] shrink-0 items-center gap-2.5 rounded-[18px] p-2.5 pr-3',
                    isNext ? 'bg-[color-mix(in_srgb,var(--tint)_12%,var(--surface))] shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--tint)_45%,transparent)]' : 'bg-fill-4',
                    done && 'opacity-55',
                  )}
                >
                  <span className="relative shrink-0">
                    <Avatar name={personOf(a)} src={a.contact?.avatar_url} size={40} />
                    {/* Por qué viene, sin leer: el equipo que retira o que quiere ver. */}
                    {takes && <span className="absolute -right-2 -bottom-2 rounded-[6px] ring-2 ring-surface"><DeviceTile model={takes.model} color={takes.color} cover size={21} /></span>}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1 text-[12.5px] leading-4 font-semibold">
                      <span className="size-1.5 shrink-0 rounded-full" style={{ background: `var(--${svc.color})` }} />
                      <span className="nums">{hhmm(Date.parse(a.starts_at), tz)}</span>
                      {isNext && <span className="truncate font-medium text-tint">· {inMinutes(Date.parse(a.starts_at), now)}</span>}
                    </span>
                    <span className={cn('mt-0.5 flex items-center gap-1 text-[14.5px] leading-[18px] font-semibold lg:text-[13.5px]', a.status === 'no_show' && 'line-through decoration-1')}>
                      <span className="truncate">{personOf(a).split(' ')[0]}</span>
                      {!done && <TurnoTicks a={a} className="text-ink-3" />}
                    </span>
                    <span className="block truncate text-[12px] leading-4 text-ink-2">{a.product ?? svc.name}</span>
                  </span>
                </Link>
              )
            })}
          </div>
        )}
      </div>
    </Section>
  )
}
