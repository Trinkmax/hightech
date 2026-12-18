'use client'

// La ficha de un turno: quién viene, a qué, cuándo, cómo va la confirmación
// (agendado → avisado → confirmó → recordatorios) y lo que se puede hacer:
// marcar si vino, moverlo, recordarle ya, agregarlo al calendario o cancelarlo.

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  ArrowRight, ArrowsDownUp, BellRinging, CalendarPlus, ChatCircleText, Check, CheckCircle, Prohibit, ShoppingBag, WarningCircle, WhatsappLogo, X,
} from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useNow } from '@/lib/app/now'
import { useOrg } from '@/lib/app/providers'
import { useAgendaActions, useAgendaConfig, useOrgTz } from '@/lib/data/agenda'
import { hhmm, longDay, dayKey, serviceOf, toIcs } from '@/lib/domain/agenda'
import { devicesInText } from '@/lib/domain/photos'
import type { Appointment } from '@/lib/db/types'
import { haptic } from '@/lib/haptics'
import { errorMessage } from '@/lib/supabase/client'
import { cn, formatPhone, timeAgo, waLink } from '@/lib/utils'
import { Avatar } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/controls'
import { Textarea } from '@/components/ui/field'
import { Confirm, Sheet } from '@/components/ui/sheet'
import { DeviceTile } from '@/components/equipos/device-photo'
import { TexFace } from '@/components/tex/tex'
import { ConfirmMove } from './confirmar'
import { personOf, ServiceTile, StatusPill } from './piezas'
import { handleNotify, SlotPicker } from './turno-sheet'

/** Baja el turno como un archivo de calendario (el iPhone y la Mac lo abren en Calendario). */
export function downloadIcs(a: Appointment, org: string, address: string | null | undefined, service: string) {
  const ics = toIcs(`Turnos · ${org}`, [{
    uid: `${a.id}@fonos`, start: Date.parse(a.starts_at), end: Date.parse(a.ends_at), title: `${personOf(a)} · ${service}`,
    description: [a.product, a.notes, a.contact?.phone ?? a.customer_phone].filter(Boolean).join('\n'), location: address ?? null,
    status: a.status === 'cancelled' ? 'CANCELLED' : a.status === 'pending' ? 'TENTATIVE' : 'CONFIRMED',
  }], { alarmMinutes: 15 })
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `turno-${personOf(a).split(' ')[0].toLowerCase()}.ics`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 4000)
}

function Step({ done, label, at, now, tone }: { done: boolean; label: string; at?: string | null; now: number; tone?: 'blue' | 'orange' }) {
  return (
    <li className="relative flex items-center gap-3 py-1.5 pl-1">
      <span
        className={cn('relative z-10 grid size-6 shrink-0 place-items-center rounded-full', done ? 'text-white' : 'bg-fill-3 text-ink-3')}
        style={done ? { background: `var(--${tone ?? 'green'})` } : undefined}
      >
        {done ? <Check size={13} weight="bold" /> : <span className="size-1.5 rounded-full bg-current" />}
      </span>
      <span className={cn('min-w-0 flex-1 text-[15px] leading-5 lg:text-[13.5px]', !done && 'text-ink-2')}>{label}</span>
      {at && <span className="shrink-0 text-[12.5px] text-ink-2">{timeAgo(at, now)}</span>}
    </li>
  )
}

export function TurnoDetalle({ a, open, onOpenChange }: { a: Appointment | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter()
  const { org } = useOrg()
  const cfg = useAgendaConfig()
  const tz = useOrgTz()
  const now = useNow(30_000)
  const { setStatus, update, notify } = useAgendaActions()
  const [moving, setMoving] = useState(false)
  const [moveTo, setMoveTo] = useState<number | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [tellCancel, setTellCancel] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [notes, setNotes] = useState<string | null>(null)

  if (!a) return <Sheet open={false} onOpenChange={onOpenChange} title="Turno">{null}</Sheet>
  const svc = serviceOf(cfg, a.service)
  const start = Date.parse(a.starts_at)
  const end = Date.parse(a.ends_at)
  const name = personOf(a)
  const phone = a.contact?.phone ?? a.customer_phone
  const { takes, gives } = devicesInText(a.product)
  const live = a.status === 'confirmed' || a.status === 'pending'
  const started = start <= now

  const act = async (key: string, run: () => Promise<void>) => {
    setBusy(key)
    try {
      await run()
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const mark = (status: 'done' | 'no_show') => act(status, async () => {
    await setStatus(a, status)
    haptic(status === 'done' ? 'success' : 'warning')
    toast.success(status === 'done' ? `${name.split(' ')[0]} vino` : 'Anotado: no vino')
  })

  const approve = () => act('approve', async () => {
    await setStatus(a, 'confirmed')
    haptic('success')
    if (a.conversation_id) handleNotify(await notify(a.id, 'confirmed'), phone, 'Turno confirmado · le avisamos')
    else toast.success('Turno confirmado')
  })

  const cancel = () => act('cancel', async () => {
    await setStatus(a, 'cancelled')
    setCancelling(false)
    if (tellCancel && a.conversation_id) handleNotify(await notify(a.id, 'cancelled'), phone, 'Turno cancelado · le avisamos')
    else toast.success('Turno cancelado')
    onOpenChange(false)
  })

  const remind = () => act('remind', async () => {
    handleNotify(await notify(a.id, 'remind'), phone, 'Recordatorio enviado')
  })

  const footer = live ? (
    a.status === 'pending' ? (
      <Button block size="lg" icon={<CheckCircle size={19} weight="fill" />} loading={busy === 'approve'} onClick={() => void approve()}>Confirmar el turno</Button>
    ) : started ? (
      <div className="grid grid-cols-2 gap-2">
        <Button variant="danger" size="lg" icon={<X size={18} weight="bold" />} loading={busy === 'no_show'} onClick={() => void mark('no_show')}>No vino</Button>
        <Button size="lg" icon={<Check size={18} weight="bold" />} loading={busy === 'done'} onClick={() => void mark('done')}>Vino</Button>
      </div>
    ) : (
      <div className="grid grid-cols-2 gap-2">
        <Button variant="gray" size="lg" icon={<ArrowsDownUp size={18} weight="bold" />} onClick={() => setMoving((v) => !v)}>Mover</Button>
        <Button variant="gray" size="lg" icon={<BellRinging size={18} weight="fill" />} loading={busy === 'remind'} disabled={!a.conversation_id} onClick={() => void remind()}>Recordarle</Button>
      </div>
    )
  ) : undefined

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={svc.name} description={`${longDay(dayKey(start, tz))} · ${hhmm(start, tz)} a ${hhmm(end, tz)}`} size="md" leading={<ServiceTile service={svc} />} footer={footer}>
      <div className="space-y-4 pb-3">
        <div className="flex items-center gap-3 rounded-[20px] bg-fill-4 p-3">
          <Avatar name={name} src={a.contact?.avatar_url} size={46} />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[17px] leading-[22px] font-semibold lg:text-[15px]">{name}</p>
            <div className="mt-0.5 flex items-center gap-2">
              <StatusPill a={a} now={now} />
              {phone && <span className="truncate text-[13px] text-ink-2">{formatPhone(phone)}</span>}
            </div>
          </div>
          {a.conversation_id ? (
            <Button variant="tinted" size="sm" icon={<ChatCircleText size={16} weight="fill" />} onClick={() => { onOpenChange(false); router.push(`/chats?c=${a.conversation_id}`) }}>Chat</Button>
          ) : phone ? (
            <a href={waLink(phone)} target="_blank" rel="noreferrer" className="pressable inline-flex h-8 items-center gap-1.5 rounded-full bg-fill-3 px-3.5 text-[14px] font-semibold"><WhatsappLogo size={16} weight="fill" /> Abrir</a>
          ) : null}
        </div>

        {a.product && (
          <div className="flex items-center gap-3 px-1">
            {(takes || gives) && (
              <span className="flex shrink-0 items-center gap-1.5">
                {gives && <DeviceTile model={gives} cover size={takes ? 40 : 56} className={takes ? 'opacity-85' : undefined} />}
                {gives && takes && <ArrowRight size={14} weight="bold" className="text-ink-3" />}
                {takes && <DeviceTile model={takes.model} color={takes.color} cover size={56} />}
              </span>
            )}
            <p className="min-w-0 text-[15px] leading-5 lg:text-[13.5px]">{a.product}</p>
          </div>
        )}

        {moving && live && (
          <div className="rounded-[20px] bg-fill-4 p-3 animate-pop">
            <p className="mb-2 px-1 text-[13px] font-semibold text-ink-2">¿A cuándo lo pasamos?</p>
            <SlotPicker cfg={cfg} minutes={Math.round((end - start) / 60_000)} value={null} onChange={setMoveTo} except={a.id} />
          </div>
        )}

        <section>
          <p className="mb-1 px-1 text-[13px] font-semibold text-ink-2">Cómo va</p>
          <ol className="relative before:absolute before:top-4 before:bottom-4 before:left-[16px] before:w-px before:bg-line-strong">
            <Step done label={a.source === 'customer' ? 'Lo eligió el cliente por WhatsApp' : a.source === 'ai' ? 'Lo agendó Tex' : 'Lo agendaste'} at={a.created_at} now={now} />
            {a.source !== 'customer' && <Step done={!!a.notified_at} label={a.notified_at ? 'Le avisamos por WhatsApp' : 'Todavía no le avisamos'} at={a.notified_at} now={now} />}
            <Step done={!!a.customer_confirmed_at} tone="blue" label={a.customer_confirmed_at ? 'Confirmó que viene' : a.status === 'pending' ? 'Falta que lo confirmes' : 'Todavía no confirmó'} at={a.customer_confirmed_at} now={now} />
            {cfg.reminders.enabled && cfg.reminders.dayBefore && <Step done={!!a.reminded_day_at} label={a.reminded_day_at ? 'Recordatorio del día anterior' : 'Recordatorio el día anterior'} at={a.reminded_day_at} now={now} />}
            {cfg.reminders.enabled && cfg.reminders.hoursBefore > 0 && <Step done={!!a.reminded_hours_at} label={a.reminded_hours_at ? `Recordatorio ${cfg.reminders.hoursBefore} h antes` : `Recordatorio ${cfg.reminders.hoursBefore} h antes`} at={a.reminded_hours_at} now={now} />}
          </ol>
          {a.reminder_note && (
            <p className="mt-2 flex items-start gap-2 rounded-[14px] bg-[color-mix(in_srgb,var(--orange)_12%,transparent)] px-3 py-2 text-[13px] leading-[18px] text-sys-orange">
              <WarningCircle size={16} weight="fill" className="mt-px shrink-0" /> {a.reminder_note}
            </p>
          )}
          {a.source === 'customer' && a.status === 'pending' && a.hold_until && Date.parse(a.hold_until) > now && (
            <p className="mt-2 flex items-center gap-2 px-1 text-[13px] text-ink-2"><TexFace size={14} /> Le guardamos el horario hasta las {hhmm(Date.parse(a.hold_until), tz)}.</p>
          )}
        </section>

        <section>
          <p className="mb-1.5 px-1 text-[13px] font-semibold text-ink-2">Nota</p>
          <Textarea
            rows={2}
            value={notes ?? a.notes ?? ''}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() => { if (notes !== null && notes !== (a.notes ?? '')) void update(a, { notes: notes.trim() || null }).catch((err) => toast.error(errorMessage(err))) }}
            placeholder="Trae la caja, deja seña…"
          />
        </section>

        <div className="card rows overflow-hidden !bg-fill-4">
          {a.contact_id && (
            <button type="button" onClick={() => { onOpenChange(false); router.push(`/vender?cliente=${a.contact_id}${a.conversation_id ? `&chat=${a.conversation_id}` : ''}`) }} className="flex min-h-12 w-full items-center gap-3 px-4 text-left text-[15px] active:bg-fill-3 hoverable:hover:bg-fill-3 lg:min-h-10 lg:text-[13.5px]">
              <ShoppingBag size={18} className="text-ink-2" /> Venderle
            </button>
          )}
          <button type="button" onClick={() => downloadIcs(a, org.name, org.settings.business?.address, svc.name)} className="flex min-h-12 w-full items-center gap-3 px-4 text-left text-[15px] active:bg-fill-3 hoverable:hover:bg-fill-3 lg:min-h-10 lg:text-[13.5px]">
            <CalendarPlus size={18} className="text-ink-2" /> Agregar a mi calendario
          </button>
          {live && (
            <button type="button" onClick={() => setCancelling(true)} className="flex min-h-12 w-full items-center gap-3 px-4 text-left text-[15px] text-sys-red active:bg-fill-3 hoverable:hover:bg-fill-3 lg:min-h-10 lg:text-[13.5px]">
              <Prohibit size={18} /> Cancelar el turno
            </button>
          )}
        </div>
      </div>

      <ConfirmMove a={moveTo !== null ? a : null} to={moveTo} onOpenChange={(o) => { if (!o) setMoveTo(null) }} onDone={(moved) => { if (moved) setMoving(false) }} />
      <Confirm
        open={cancelling}
        onOpenChange={setCancelling}
        title={`¿Cancelar el turno de ${name.split(' ')[0]}?`}
        message={a.conversation_id ? (
          <label className="mt-2 flex items-center justify-between gap-3 rounded-[14px] bg-fill-4 px-3 py-2 text-left">
            <span className="text-[13.5px] font-medium text-ink">Avisarle por WhatsApp</span>
            <Switch checked={tellCancel} onChange={setTellCancel} label="Avisarle por WhatsApp" />
          </label>
        ) : 'Se libera el horario.'}
        confirmLabel="Cancelar turno"
        cancelLabel="Volver"
        destructive
        loading={busy === 'cancel'}
        onConfirm={() => void cancel()}
      />
    </Sheet>
  )
}
