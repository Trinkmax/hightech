'use client'

// Agendar un turno. Dos formas, como pidió el local:
//  · «Lo agendo yo»: el vendedor elige día y hora (se ve qué está libre) y, si
//    quiere, le llega al cliente por WhatsApp con botones para confirmar.
//  · «Que elija»: al cliente le llega la lista de horarios libres; toca uno,
//    lo confirma y aparece solo en la agenda.
// Abajo se ve el mensaje tal como le va a llegar.

import { useMemo, useState } from 'react'
import { CalendarCheck, ListBullets, PaperPlaneRight, User } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useNow } from '@/lib/app/now'
import { useOrg } from '@/lib/app/providers'
import type { Tool } from '@/lib/app/tools'
import { useAgendaActions, useAgendaConfig, useAppointments, useOrgTz, type NotifyResult } from '@/lib/data/agenda'
import {
  addDays, DIAS_CORTOS, dayKey, daySlots, freeSlots, serviceOf, slotTitle, TURNO_TEXT, wall, weekday, whenText, zoned, type AgendaConfig, type Slot,
} from '@/lib/domain/agenda'
import type { Appointment } from '@/lib/db/types'
import { haptic } from '@/lib/haptics'
import { cn, firstName, waLink } from '@/lib/utils'
import { Avatar } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Segmented, Switch } from '@/components/ui/controls'
import { Field, Input, Textarea } from '@/components/ui/field'
import { Confirm, Sheet } from '@/components/ui/sheet'
import { WaText } from '@/components/chats/piezas'
import { copiar } from '@/components/proveedores/comun'
import { ServiceIcon } from './piezas'

type TurnoTool = Extract<Tool, { kind: 'turno' }>

const DAYS = 21

/** Los próximos días con sus horarios y lo ocupado: lo comparten agendar y mover. */
export function useSlots(cfg: AgendaConfig, minutes: number, except?: string | null) {
  const tz = useOrgTz()
  const now = useNow(60_000)
  const today = dayKey(now, tz)
  const from = new Date(zoned(today, '00:00', tz)).toISOString()
  const to = new Date(zoned(addDays(today, DAYS + 1), '00:00', tz)).toISOString()
  const { data: busy = [], isPending } = useAppointments(from, to)
  const days = useMemo(() => Array.from({ length: DAYS }, (_, i) => {
    const day = addDays(today, i)
    const slots = daySlots(cfg, tz, day, busy, now, { minutes, except })
    return { day, slots, open: slots.length > 0, free: slots.filter((s) => s.free > 0 && !s.late).length }
  }), [cfg, tz, today, busy, now, minutes, except])
  return { days, busy, now, tz, loading: isPending }
}

/** El selector de día y hora: una tira de días y los horarios del día, con lo lleno tachado. */
export function SlotPicker({ cfg, minutes, value, onChange, except }: { cfg: AgendaConfig; minutes: number; value: number | null; onChange: (at: number) => void; except?: string | null }) {
  const { days, now, tz } = useSlots(cfg, minutes, except)
  const first = days.find((d) => d.free > 0)?.day ?? days[0]?.day
  const [picked, setPicked] = useState<string | null>(value ? dayKey(value, tz) : null)
  const day = picked ?? first
  const current = days.find((d) => d.day === day)
  const groups: [string, Slot[]][] = [
    ['Mañana', (current?.slots ?? []).filter((s) => toH(s) < 13)],
    ['Tarde', (current?.slots ?? []).filter((s) => toH(s) >= 13 && toH(s) < 19)],
    ['Noche', (current?.slots ?? []).filter((s) => toH(s) >= 19)],
  ]
  function toH(s: Slot) {
    return Number(s.label.slice(0, 2))
  }
  return (
    <div>
      <div className="no-scrollbar -mx-4 flex snap-x gap-1.5 overflow-x-auto px-4 pb-1 lg:-mx-6 lg:px-6">
        {days.map((d) => {
          const on = d.day === day
          const w = wall(zoned(d.day, '12:00', tz), tz)
          const total = d.slots.length
          return (
            <button
              key={d.day}
              type="button"
              disabled={!d.open}
              aria-pressed={on}
              onClick={() => { haptic('soft'); setPicked(d.day) }}
              className={cn(
                'pressable flex w-[58px] shrink-0 snap-start flex-col items-center rounded-[18px] pt-2 pb-2.5 transition-[background-color,color] duration-200 disabled:opacity-35',
                on ? 'bg-ink text-canvas' : 'bg-fill-4 text-ink hoverable:hover:bg-fill-3',
              )}
            >
              <span className={cn('text-[12px] leading-4 font-medium capitalize', on ? 'opacity-80' : 'text-ink-2')}>{d.day === dayKey(now, tz) ? 'Hoy' : DIAS_CORTOS[weekday(d.day)]}</span>
              <span className="nums font-rounded text-[22px] leading-7 font-semibold">{w.d}</span>
              <span className="mt-1 flex h-1 w-8 overflow-hidden rounded-full bg-[color-mix(in_srgb,currentColor_18%,transparent)]" aria-hidden>
                {total > 0 && <span className="h-full rounded-full" style={{ width: `${(d.free / total) * 100}%`, background: on ? 'var(--canvas)' : d.free / total > 0.3 ? 'var(--green)' : 'var(--orange)' }} />}
              </span>
            </button>
          )
        })}
      </div>
      <div className="mt-3 space-y-3">
        {current && !current.open && <p className="px-1 text-[14px] text-ink-2">Ese día el local está cerrado.</p>}
        {groups.map(([label, slots]) => slots.length > 0 && (
          <div key={label}>
            <p className="mb-1.5 px-1 text-[12.5px] leading-4 font-semibold text-ink-2">{label}</p>
            <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
              {slots.map((s) => {
                const on = value === s.at
                const full = s.free <= 0
                return (
                  <button
                    key={s.at}
                    type="button"
                    disabled={s.late && !on}
                    aria-pressed={on}
                    onClick={() => { haptic('tick'); onChange(s.at) }}
                    title={full ? 'Ocupado' : undefined}
                    className={cn(
                      'pressable nums relative h-11 rounded-[14px] text-[15px] font-semibold transition-[background-color,color,box-shadow] duration-150 disabled:opacity-30 lg:h-9 lg:text-[13.5px]',
                      on ? 'bg-tint text-on-tint shadow-[0_8px_18px_-8px_var(--tint)]' : full ? 'bg-fill-4 text-ink-3 line-through' : 'bg-fill-3 text-ink hoverable:hover:bg-fill-2',
                    )}
                  >
                    {s.label}
                    {!full && cfg.capacity > 1 && s.free < cfg.capacity && !on && <span className="absolute top-1 right-1.5 size-1.5 rounded-full bg-sys-orange" aria-hidden />}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Lo que pasó al avisar: si no salió solo, se ofrece mandarlo a mano. */
export function handleNotify(r: NotifyResult, phone: string | null | undefined, ok: string) {
  if (r.sent) return void toast.success(ok)
  if (r.manual && r.text) {
    const text = r.text
    toast(r.message ?? 'No se le pudo avisar solo', {
      description: 'Pasaron 24 h desde su último mensaje o el canal no está conectado.',
      duration: 9000,
      action: phone
        ? { label: 'Abrir WhatsApp', onClick: () => window.open(waLink(phone, text), '_blank') }
        : { label: 'Copiar', onClick: () => void copiar(text) },
    })
    return
  }
  toast.error(r.message ?? 'No se le pudo avisar.')
}

/** Cómo le llega: una burbuja de WhatsApp con sus botones. */
export function WaPreview({ text, buttons, list }: { text: string; buttons?: string[]; list?: { button: string; rows: { title: string; description?: string }[] } }) {
  return (
    <div className="relative overflow-hidden rounded-[22px] bg-[var(--wa-wallpaper-base)] px-3 py-4">
      <div aria-hidden className="wa-wallpaper absolute inset-0 opacity-70" />
      <div className="relative flex flex-col items-end">
        <div className="wa-bubble wa-bubble-out max-w-[88%] !pb-0">
          <p className="pb-2 whitespace-pre-wrap"><WaText text={text} links={false} /></p>
          {(buttons?.length || list) && (
            <div className="-mx-2.5 border-t border-[var(--wa-divider)]">
              {list ? (
                <p className="flex h-10 items-center justify-center gap-1.5 text-[15px] font-medium text-wa-tick"><ListBullets size={17} weight="bold" /> {list.button}</p>
              ) : (
                buttons!.map((b, i) => <p key={b} className={cn('flex h-10 items-center justify-center text-[15px] font-medium text-wa-tick', i > 0 && 'border-t border-[var(--wa-divider)]')}>{b}</p>)
              )}
            </div>
          )}
        </div>
        {list && (
          <ul className="mt-2 w-[88%] overflow-hidden rounded-[16px] bg-[var(--wa-in)] text-[var(--wa-bubble-text)] shadow-sm">
            {list.rows.slice(0, 10).map((r, i) => (
              <li key={i} className={cn('flex items-center justify-between gap-3 px-3.5 py-2', i > 0 && 'border-t border-[var(--wa-divider)]')}>
                <span className="min-w-0">
                  <span className="block text-[14.5px] leading-5 font-medium">{r.title}</span>
                  {r.description && <span className="block truncate text-[12px] leading-4 text-wa-text-2">{r.description}</span>}
                </span>
                <span aria-hidden className="size-4 shrink-0 rounded-full border-2 border-[var(--wa-text-3)]" />
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

export function TurnoSheet({ tool, open, onOpenChange }: { tool: TurnoTool; open: boolean; onOpenChange: (o: boolean) => void }) {
  const { org } = useOrg()
  const cfg = useAgendaConfig()
  const tz = useOrgTz()
  const now = useNow(60_000)
  const { book, notify, offer } = useAgendaActions()
  const hasChat = !!tool.conversationId
  const [mode, setMode] = useState<'yo' | 'elige'>('yo')
  const [service, setService] = useState(tool.service && cfg.services.some((s) => s.key === tool.service) ? tool.service : cfg.services[0]?.key ?? 'visita')
  const svc = serviceOf(cfg, service)
  const [at, setAt] = useState<number | null>(tool.at ?? null)
  const [name, setName] = useState(tool.name ?? '')
  const [phone, setPhone] = useState(tool.phone ?? '')
  const [product, setProduct] = useState(tool.product ?? '')
  const [notes, setNotes] = useState('')
  const [tell, setTell] = useState(hasChat)
  const [busy, setBusy] = useState(false)
  const [overbook, setOverbook] = useState(false)
  const { busy: taken } = useSlots(cfg, svc.minutes)

  const offered = useMemo(() => freeSlots(cfg, tz, taken, now, { minutes: svc.minutes }), [cfg, tz, taken, now, svc.minutes])
  const t = {
    firstName: firstName(tool.name ?? name), when: at ? whenText(at, tz, now) : 'el día que elijas', service: svc.name,
    org: org.name, address: org.settings.business?.address ?? null,
  }

  const save = async (force = false) => {
    if (!at || busy) return
    setBusy(true)
    const res = await book({
      startsAt: at, minutes: svc.minutes, service, contactId: tool.contactId ?? null, conversationId: tool.conversationId ?? null,
      customerName: tool.contactId ? null : name.trim() || null, customerPhone: tool.contactId ? null : phone.trim() || null,
      product: product.trim() || null, notes: notes.trim() || null,
    }, { force })
    if (!res.ok) {
      setBusy(false)
      if (res.busy) return setOverbook(true)
      return void toast.error(res.message)
    }
    haptic('success')
    setOverbook(false)
    onOpenChange(false)
    const label = `Turno agendado · ${slotTitle(at, tz, now)}`
    if (tell && hasChat) {
      const r = await notify((res.row as Appointment).id, 'booked')
      handleNotify(r, tool.phone, `${label} · le avisamos`)
    } else toast.success(label)
    setBusy(false)
  }

  const sendOffer = async () => {
    if (!tool.conversationId || busy) return
    setBusy(true)
    const r = await offer(tool.conversationId, service)
    setBusy(false)
    if (r.ok && r.sent) {
      haptic('success')
      toast.success('Le mandamos los horarios', { description: 'Cuando elija y confirme, aparece solo en la agenda.' })
      onOpenChange(false)
    } else handleNotify(r, tool.phone, '')
  }

  const footer = mode === 'elige' ? (
    <Button variant="wa" size="lg" block icon={<PaperPlaneRight size={19} weight="fill" />} loading={busy} disabled={offered.length === 0} onClick={() => void sendOffer()}>
      Mandarle {offered.length} horarios
    </Button>
  ) : (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[12px] leading-4 text-ink-2">{svc.name} · {svc.minutes} min</p>
        <p className="nums truncate text-[17px] leading-6 font-semibold">{at ? slotTitle(at, tz, now) : 'Elegí día y hora'}</p>
      </div>
      <Button size="lg" icon={<CalendarCheck size={19} weight="fill" />} loading={busy} disabled={!at || (!tool.contactId && !name.trim())} onClick={() => void save()}>
        Agendar
      </Button>
    </div>
  )

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Turno" description={tool.name ? `Para ${tool.name}` : 'Para pasar por el local'} size="lg" tall footer={footer}>
      <div className="space-y-5 pb-4">
        {hasChat && cfg.customerBooking !== 'off' && (
          <Segmented value={mode} onChange={setMode} options={[{ value: 'yo', label: 'Lo agendo yo' }, { value: 'elige', label: 'Que elija el cliente' }]} />
        )}

        {!tool.contactId && mode === 'yo' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nombre"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Quién viene" autoComplete="off" /></Field>
            <Field label="WhatsApp" optional><Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="351 555 1234" autoComplete="off" /></Field>
          </div>
        )}
        {tool.contactId && (
          <div className="flex items-center gap-3 rounded-[18px] bg-fill-4 p-3">
            {tool.name ? <Avatar name={tool.name} size={40} platform="whatsapp" /> : <User size={28} className="text-ink-2" />}
            <div className="min-w-0">
              <p className="truncate text-[16px] font-semibold lg:text-[14px]">{tool.name ?? 'Cliente'}</p>
              <p className="text-[13px] text-ink-2">{hasChat ? 'Le llega por su chat' : 'Sin chat: avisale a mano'}</p>
            </div>
          </div>
        )}

        <section>
          <p className="mb-2 px-1 text-[13px] leading-4 font-semibold text-ink-2">A qué viene</p>
          <div className="flex flex-wrap gap-1.5">
            {cfg.services.map((s) => {
              const on = s.key === service
              return (
                <button
                  key={s.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => { haptic('soft'); setService(s.key); setAt(null) }}
                  className={cn('pressable flex h-11 items-center gap-2 rounded-full pr-4 pl-3 text-[14.5px] font-semibold transition-[background-color,box-shadow] duration-200 lg:h-9 lg:text-[13px]', on ? 'bg-surface shadow-[0_0_0_2px_var(--svc)]' : 'bg-fill-3 text-ink-2')}
                  style={{ '--svc': `var(--${s.color})` } as React.CSSProperties}
                >
                  <ServiceIcon service={s} size={17} />
                  {s.name}
                  <span className="nums text-[12px] font-medium text-ink-3">{s.minutes}′</span>
                </button>
              )
            })}
          </div>
        </section>

        {mode === 'yo' ? (
          <>
            <section>
              <p className="mb-2 px-1 text-[13px] leading-4 font-semibold text-ink-2">Cuándo</p>
              <SlotPicker cfg={cfg} minutes={svc.minutes} value={at} onChange={setAt} />
            </section>
            <section className="space-y-3">
              <Field label="Qué viene a buscar" optional><Input value={product} onChange={(e) => setProduct(e.target.value)} placeholder="iPhone 17 Pro 256 GB, revisar la batería…" autoComplete="off" /></Field>
              <Field label="Nota" optional><Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Trae la caja, deja seña…" /></Field>
            </section>
            {hasChat && (
              <section className="space-y-3">
                <label className="flex items-center justify-between gap-3 px-1">
                  <span>
                    <span className="block text-[15px] font-medium lg:text-[13.5px]">Avisarle por WhatsApp</span>
                    <span className="block text-[12.5px] leading-4 text-ink-2">Con botones para que lo confirme{cfg.reminders.enabled ? '. Después le recordamos solos.' : '.'}</span>
                  </span>
                  <Switch checked={tell} onChange={setTell} label="Avisarle por WhatsApp" />
                </label>
                {tell && <WaPreview text={TURNO_TEXT.booked(t)} buttons={['Confirmo', 'Cambiar horario']} />}
              </section>
            )}
          </>
        ) : (
          <section className="space-y-3">
            <p className="px-1 text-[13.5px] leading-[18px] text-ink-2">
              Le llegan los próximos horarios libres. Toca uno, {cfg.customerBooking === 'approve' ? 'y queda a confirmar por vos.' : 'lo confirma y aparece solo en la agenda.'}
            </p>
            {offered.length ? (
              <WaPreview text={TURNO_TEXT.offer()} list={{ button: 'Ver horarios', rows: offered.map((s) => ({ title: slotTitle(s.at, tz, now), description: `${svc.name} · ${svc.minutes} min` })) }} />
            ) : (
              <p className="rounded-[18px] bg-fill-4 px-4 py-6 text-center text-[14px] text-ink-2">No quedan horarios libres en los próximos días.</p>
            )}
          </section>
        )}
      </div>

      <Confirm
        open={overbook}
        onOpenChange={setOverbook}
        title="Ese horario ya está ocupado"
        message="Si lo agendás igual, van a coincidir dos turnos."
        confirmLabel="Agendar igual"
        loading={busy}
        onConfirm={() => void save(true)}
      />
    </Sheet>
  )
}
