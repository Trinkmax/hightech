'use client'

// Ajustes → Turnos y recordatorios. El horario de atención se ve como una
// semana dibujada (una franja por día), los servicios con su color y su
// duración, qué pasa cuando el cliente elige un horario, los recordatorios
// automáticos y el enlace para ver los turnos en el calendario de Apple.

import { useState } from 'react'
import { CalendarPlus, Check, Copy, Plus, Trash, X } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useOrg } from '@/lib/app/providers'
import { feedUrls, useCalendarFeedActions, useCalendarFeeds } from '@/lib/data/agenda'
import {
  agendaConfig, DEFAULT_SERVICES, DIAS, fromMin, toMin, type AgendaSettings, type CustomerBooking, type DayHours, type ServiceDef,
} from '@/lib/domain/agenda'
import { haptic } from '@/lib/haptics'
import { cn, timeAgo } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Segmented, Stepper, Switch } from '@/components/ui/controls'
import { Field, Input, Select, Textarea } from '@/components/ui/field'
import { Row } from '@/components/ui/list'
import { Sheet } from '@/components/ui/sheet'
import { ServiceIcon, ServiceTile } from '@/components/agenda/piezas'
import { copiar } from '@/components/proveedores/comun'
import { useSettingsForm } from './forms'
import { Fields, Group, Labeled, Note, ReadOnlyNote, SaveButton, Wrap, type SectionProps } from './parts'

const ORDER = ['1', '2', '3', '4', '5', '6', '0']
const COLORS = ['green', 'blue', 'orange', 'pink', 'purple', 'teal', 'indigo', 'red']
const ICONS = ['bag', 'device', 'swap', 'wrench', 'star']
const TEMPLATE_EXAMPLE = 'Hola {{1}}! Te recordamos tu turno en {{2}} el {{3}} a las {{4}}. ¿Nos confirmás?'

interface Draft {
  hours: Record<string, DayHours>
  slot: number
  capacity: number
  services: ServiceDef[]
  customer_booking: CustomerBooking
  auto_offer: boolean
  days_ahead: number
  reminders: boolean
  day_before: boolean
  hours_before: number
  tpl_name: string
  tpl_lang: string
  tpl_body: string
}

/** La franja de un día sobre las 24 horas: se entiende de un vistazo cuándo abre. */
function DayBar({ day }: { day: DayHours }) {
  return (
    <span aria-hidden className="relative block h-2 w-full overflow-hidden rounded-full bg-fill-3">
      {day.open && day.ranges.map((r) => (
        <span key={r.from} className="absolute inset-y-0 rounded-full bg-sys-green" style={{ left: `${(toMin(r.from) / 1440) * 100}%`, width: `${((toMin(r.to) - toMin(r.from)) / 1440) * 100}%` }} />
      ))}
    </span>
  )
}

function TimeSelect({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const options = Array.from({ length: 48 }, (_, i) => fromMin(i * 30))
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} className="!h-10 !pr-8 !pl-3 lg:!h-8">
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
    </Select>
  )
}

function CalendarSync() {
  const { data: feeds = [], isPending } = useCalendarFeeds()
  const { create, revoke } = useCalendarFeedActions()
  const [link, setLink] = useState<{ https: string; webcal: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const make = async () => {
    setBusy(true)
    try {
      const token = await create('Calendario de Apple')
      setLink(feedUrls(token))
      haptic('success')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo crear el enlace.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Group
      title="Calendario de Apple"
      footer="Los turnos aparecen solos en el Calendario del iPhone y de la Mac (y en cualquier calendario que acepte enlaces). Se actualiza cada 15 minutos. El enlace es privado: si se comparte por error, desactivalo."
    >
      <div className="space-y-3 px-4 py-3.5">
        {link ? (
          <>
            <p className="text-[15px] leading-5 font-semibold lg:text-[13.5px]">Listo. Tocá para suscribirte:</p>
            <a href={link.webcal} className="pressable flex h-12 items-center justify-center gap-2 rounded-full bg-tint text-[16px] font-semibold text-on-tint lg:h-10 lg:text-[14px]">
              <CalendarPlus size={19} weight="fill" /> Abrir en Calendario
            </a>
            <button type="button" onClick={() => void copiar(link.https).then((ok) => ok && toast.success('Enlace copiado'))} className="pressable flex w-full items-center gap-2 rounded-[14px] bg-fill-3 px-3 py-2.5 text-left">
              <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-ink-2">{link.https}</span>
              <Copy size={16} className="shrink-0 text-ink-2" />
            </button>
            <p className="text-[12.5px] leading-[17px] text-ink-2">Este enlace se muestra una sola vez. En la Mac: Calendario → Archivo → Nueva suscripción, y pegalo.</p>
          </>
        ) : (
          <Button variant="tinted" block icon={<CalendarPlus size={18} weight="fill" />} loading={busy} onClick={() => void make()}>
            Ver los turnos en mi calendario
          </Button>
        )}
      </div>
      {!isPending && feeds.map((f) => (
        <Row
          key={f.id}
          title={f.label ?? 'Calendario'}
          subtitle={`Termina en …${f.hint ?? ''}${f.last_used_at ? ` · se actualizó ${timeAgo(f.last_used_at)}` : ' · todavía no se usó'}`}
          right={
            <button type="button" onClick={() => void revoke(f.id).then(() => toast.success('Enlace desactivado')).catch((e) => toast.error(e.message))} className="pressable rounded-full px-2 py-1 text-[14px] font-medium text-sys-red lg:text-[13px]">
              Desactivar
            </button>
          }
        />
      ))}
    </Group>
  )
}

export function AgendaSheet({ open, onOpenChange }: SectionProps) {
  const { org, isAdmin, updateSettings } = useOrg()
  const form = useSettingsForm<Draft>({
    initial: () => {
      const c = agendaConfig(org.settings.agenda)
      return {
        hours: c.hours, slot: c.slot, capacity: c.capacity, services: c.services, customer_booking: c.customerBooking,
        auto_offer: c.autoOffer, days_ahead: c.daysAhead, reminders: c.reminders.enabled, day_before: c.reminders.dayBefore,
        hours_before: c.reminders.hoursBefore, tpl_name: c.reminders.template?.name ?? '', tpl_lang: c.reminders.template?.language ?? 'es_AR',
        tpl_body: c.reminders.template?.body ?? '',
      }
    },
    valid: (d) => d.services.every((s) => s.name.trim()) && Object.values(d.hours).every((h) => h.ranges.every((r) => toMin(r.from) < toMin(r.to))),
    save: async (d) => {
      const agenda: AgendaSettings = {
        enabled: true, hours: d.hours, slot: d.slot, capacity: d.capacity,
        services: d.services.map((s) => ({ ...s, name: s.name.trim() })), customer_booking: d.customer_booking, auto_offer: d.auto_offer,
        days_ahead: d.days_ahead,
        reminders: {
          enabled: d.reminders, day_before: d.day_before, hours_before: d.hours_before,
          template: d.tpl_name.trim() ? { name: d.tpl_name.trim(), language: d.tpl_lang.trim() || 'es_AR', body: d.tpl_body.trim() } : null,
        },
      }
      await updateSettings({ agenda })
    },
    saved: 'Turnos actualizados',
    what: 'los turnos',
    canEdit: isAdmin,
    onOpenChange,
  })
  const d = form.draft
  const setDay = (k: string, day: DayHours) => form.patch({ hours: { ...d.hours, [k]: day } })
  const setService = (i: number, p: Partial<ServiceDef>) => form.patch({ services: d.services.map((s, j) => (j === i ? { ...s, ...p } : s)) })
  const [styling, setStyling] = useState<string | null>(null)

  return (
    <Sheet
      open={open}
      onOpenChange={form.onSheetChange}
      title="Turnos y recordatorios"
      size="lg"
      tall
      footer={isAdmin ? <SaveButton form={form.formId} busy={form.busy} disabled={!form.canSave} /> : undefined}
    >
      <form id={form.formId} onSubmit={form.submit} className="pt-1 pb-4">
        <Fields locked={!isAdmin}>
          {!isAdmin && <ReadOnlyNote />}

          <Group title="Horario de atención" footer="Los clientes sólo pueden elegir dentro de este horario. Vos podés agendar fuera si hace falta.">
            {ORDER.map((k) => {
              const day = d.hours[k]
              return (
                // En la compu, un renglón por día; en el celular, los horarios bajan a un segundo renglón.
                <div key={k} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 lg:py-2">
                  <span className="w-[86px] shrink-0 text-[16px] capitalize lg:w-[76px] lg:text-[14px]">{DIAS[Number(k)]}</span>
                  {day.open ? (
                    <div className="order-last flex w-full flex-wrap items-center gap-2 sm:order-none sm:w-auto">
                      {day.ranges.map((r, i) => (
                        <span key={i} className="flex items-center gap-1.5">
                          <TimeSelect value={r.from} label="Abre" onChange={(v) => setDay(k, { ...day, ranges: day.ranges.map((x, j) => (j === i ? { ...x, from: v } : x)) })} />
                          <span className="text-ink-3">a</span>
                          <TimeSelect value={r.to} label="Cierra" onChange={(v) => setDay(k, { ...day, ranges: day.ranges.map((x, j) => (j === i ? { ...x, to: v } : x)) })} />
                          {day.ranges.length > 1 && (
                            <button type="button" aria-label="Quitar el horario" onClick={() => setDay(k, { ...day, ranges: day.ranges.filter((_, j) => j !== i) })} className="pressable grid size-8 place-items-center rounded-full text-ink-3 hoverable:hover:bg-fill-4"><X size={14} weight="bold" /></button>
                          )}
                        </span>
                      ))}
                      {day.ranges.length < 2 && (
                        <button
                          type="button"
                          title="Agregar un horario cortado (por ejemplo, de 16 a 20)"
                          onClick={() => setDay(k, { ...day, ranges: [...day.ranges, { from: '16:00', to: '20:00' }].sort((a, b) => toMin(a.from) - toMin(b.from)) })}
                          className="pressable h-8 rounded-full bg-fill-3 px-3 text-[13px] font-medium text-tint"
                        >
                          + Cortado
                        </button>
                      )}
                    </div>
                  ) : (
                    <span className="text-[15px] text-ink-3 lg:text-[13.5px]">Cerrado</span>
                  )}
                  <span className="min-w-[48px] flex-1"><DayBar day={day} /></span>
                  <Switch
                    checked={day.open}
                    label={`Abre el ${DIAS[Number(k)]}`}
                    onChange={(on) => setDay(k, on ? { open: true, ranges: day.ranges.length ? day.ranges : [{ from: '10:00', to: '20:00' }] } : { ...day, open: false })}
                  />
                </div>
              )
            })}
          </Group>

          <div className="grid gap-5 sm:grid-cols-2">
            <Labeled label="Un turno cada" hint="Así se arma la grilla de horarios.">
              <Segmented value={String(d.slot)} onChange={(v) => form.patch({ slot: Number(v) })} options={['15', '20', '30', '60'].map((v) => ({ value: v, label: `${v}′` }))} />
            </Labeled>
            <Labeled label="Turnos a la misma hora" hint="Cuántas personas pueden atender a la vez.">
              <Stepper value={d.capacity} onChange={(capacity) => form.patch({ capacity })} min={1} max={10} className="w-fit" />
            </Labeled>
          </div>

          <Group title="Servicios" footer="Lo que viene a hacer cada cliente: se ve con su color en la agenda.">
            {d.services.map((s, i) => (
              <div key={s.key} className="space-y-2 px-4 py-2.5 lg:py-2">
                <div className="flex items-center gap-2">
                  {/* Tocar el ícono abre el color y el dibujo (casi nunca se cambian: no ocupan lugar). */}
                  <button
                    type="button"
                    aria-label={`Color e ícono de ${s.name}`}
                    aria-expanded={styling === s.key}
                    onClick={() => setStyling((k) => (k === s.key ? null : s.key))}
                    className="pressable shrink-0 rounded-[10px] outline-offset-2"
                  >
                    <ServiceTile service={s} size={32} />
                  </button>
                  <Input value={s.name} onChange={(e) => setService(i, { name: e.target.value })} className="!h-10 flex-1 lg:!h-8" maxLength={40} aria-label="Nombre del servicio" />
                  <Stepper value={s.minutes} onChange={(m) => setService(i, { minutes: m })} min={5} max={240} className="shrink-0" />
                  <span className="w-8 shrink-0 text-[12.5px] text-ink-2">min</span>
                  {d.services.length > 1 && (
                    <button type="button" aria-label={`Quitar ${s.name}`} onClick={() => form.patch({ services: d.services.filter((_, j) => j !== i) })} className="pressable grid size-9 shrink-0 place-items-center rounded-full text-ink-3 hoverable:hover:bg-fill-4"><Trash size={16} /></button>
                  )}
                </div>
                {styling === s.key && (
                <div className="flex flex-wrap items-center gap-1.5 pl-10 animate-pop">
                  {COLORS.map((c) => (
                    <button key={c} type="button" aria-label={`Color ${c}`} aria-pressed={s.color === c} onClick={() => setService(i, { color: c })} className={cn('pressable grid size-6 place-items-center rounded-full', s.color === c && 'ring-2 ring-ink ring-offset-2 ring-offset-surface-2')} style={{ background: `var(--${c})` }}>
                      {s.color === c && <Check size={11} weight="bold" className="text-white" />}
                    </button>
                  ))}
                  <span className="mx-1 h-4 w-px bg-line" />
                  {ICONS.map((ic) => (
                    <button key={ic} type="button" aria-label={`Ícono ${ic}`} aria-pressed={s.icon === ic} onClick={() => setService(i, { icon: ic })} className={cn('pressable grid size-8 place-items-center rounded-full', s.icon === ic ? 'bg-fill-2' : 'hoverable:hover:bg-fill-4')}>
                      <ServiceIcon service={{ icon: ic, color: s.icon === ic ? s.color : 'gray' }} size={15} />
                    </button>
                  ))}
                </div>
                )}
              </div>
            ))}
            {d.services.length < 8 && (
              <button
                type="button"
                onClick={() => form.patch({ services: [...d.services, { key: `s${Date.now().toString(36)}`, name: 'Nuevo servicio', minutes: d.slot, color: COLORS[d.services.length % COLORS.length], icon: 'star' }] })}
                className="flex min-h-12 w-full items-center gap-2 px-4 text-left text-[16px] font-medium text-tint lg:min-h-10 lg:text-[14px]"
              >
                <Plus size={16} weight="bold" /> Agregar un servicio
              </button>
            )}
          </Group>
          {d.services.length === 0 && <Button variant="gray" onClick={() => form.patch({ services: DEFAULT_SERVICES })}>Usar los de fábrica</Button>}

          <Labeled label="Cuando el cliente elige un horario por WhatsApp">
            <Segmented<CustomerBooking>
              value={d.customer_booking}
              onChange={(customer_booking) => form.patch({ customer_booking })}
              options={[{ value: 'confirm', label: 'Lo confirma él' }, { value: 'approve', label: 'Lo aprobás vos' }, { value: 'off', label: 'No elige' }]}
            />
          </Labeled>
          <p className="-mt-3 px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
            {d.customer_booking === 'confirm' && 'Le llega la lista de horarios libres; toca uno, lo confirma y aparece solo en la agenda.'}
            {d.customer_booking === 'approve' && 'Elige y confirma, pero el turno queda «a confirmar» hasta que alguien del local lo aprueba.'}
            {d.customer_booking === 'off' && 'Sólo el local agenda: al cliente le llega el turno con botones para confirmarlo.'}
          </p>
          {d.customer_booking !== 'off' && (
            <Group>
              <Row
                title={<Wrap>Ofrecer horarios solo cuando piden turno</Wrap>}
                subtitle={<Wrap>Si escriben «quiero un turno», les llega la lista sin esperar a nadie</Wrap>}
                right={<Switch checked={d.auto_offer} onChange={(auto_offer) => form.patch({ auto_offer })} label="Ofrecer horarios solo" />}
              />
              <Row title="Días para adelante" right={<Stepper value={d.days_ahead} onChange={(days_ahead) => form.patch({ days_ahead })} min={1} max={30} />} />
            </Group>
          )}

          <Group title="Recordatorios" footer="Salen por el chat del cliente con botones para confirmar o cambiar el horario. Nunca de noche (entre las 21 y las 9).">
            <Row title="Recordar los turnos" right={<Switch checked={d.reminders} onChange={(reminders) => form.patch({ reminders })} label="Recordar los turnos" />} />
            {d.reminders && (
              <>
                <Row title="Un día antes" right={<Switch checked={d.day_before} onChange={(day_before) => form.patch({ day_before })} label="Un día antes" />} />
                <Row
                  title="Unas horas antes"
                  right={
                    <Select value={String(d.hours_before)} onChange={(e) => form.patch({ hours_before: Number(e.target.value) })} className="!h-9 w-[128px] lg:!h-8">
                      <option value="0">No</option>
                      {[1, 2, 3, 4].map((h) => <option key={h} value={h}>{h} {h === 1 ? 'hora' : 'horas'}</option>)}
                    </Select>
                  }
                />
              </>
            )}
          </Group>

          {d.reminders && (
            <div className="space-y-3">
              <Note title="Para recordar después de 24 horas">
                WhatsApp sólo deja escribir libre hasta 24 h después del último mensaje del cliente. Para los turnos agendados con más tiempo, creá en Meta una plantilla de «Utilidad» con botones «Confirmo» y «Cambiar horario», y cargala acá. Sin plantilla, ese recordatorio queda para mandar a mano.
              </Note>
              <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
                <Field label="Nombre de la plantilla" optional><Input value={d.tpl_name} onChange={(e) => form.patch({ tpl_name: e.target.value })} placeholder="recordatorio_turno" autoComplete="off" /></Field>
                <Field label="Idioma"><Input value={d.tpl_lang} onChange={(e) => form.patch({ tpl_lang: e.target.value })} placeholder="es_AR" autoComplete="off" /></Field>
              </div>
              {d.tpl_name.trim() && (
                <Field label="Texto aprobado" hint="{{1}} nombre · {{2}} local · {{3}} día · {{4}} hora">
                  <Textarea rows={3} value={d.tpl_body} onChange={(e) => form.patch({ tpl_body: e.target.value })} placeholder={TEMPLATE_EXAMPLE} />
                </Field>
              )}
              {!d.tpl_name.trim() && (
                <button type="button" onClick={() => void copiar(TEMPLATE_EXAMPLE).then((ok) => ok && toast.success('Texto copiado'))} className="pressable flex w-full items-center gap-2 rounded-[14px] bg-fill-3 px-3.5 py-3 text-left text-[13.5px] leading-[18px] text-ink-2">
                  <span className="min-w-0 flex-1">Texto sugerido: «{TEMPLATE_EXAMPLE}»</span>
                  <Copy size={16} className="shrink-0" />
                </button>
              )}
            </div>
          )}
        </Fields>

        <div className="mt-5"><CalendarSync /></div>
      </form>
    </Sheet>
  )
}
