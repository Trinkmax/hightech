'use client'

// El seguimiento de un chat: la línea que avisa cuándo es el próximo toque, la
// hoja para hacerlo ahora y la sección de la ficha. El mazo de Por responder
// usa la misma hoja cuando un toque tiene que salir desde el teléfono.

import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import {
  ArrowsClockwise, CalendarBlank, CaretDown, Check, ClockCountdown, InstagramLogo, PaperPlaneRight, Pause, Play, Plus, Prohibit, WhatsappLogo,
} from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useNow } from '@/lib/app/now'
import { useOrg } from '@/lib/app/providers'
import { atLocal, GOAL_LABEL, type FollowUpConfig } from '@/lib/chats/followups'
import { laterAt, useFollowUp, useFollowUpActions, useFollowUpConfig, useTouchDrafts, type FollowUp } from '@/lib/data/followups'
import { useOffline } from '@/lib/data/settings'
import type { Conversation } from '@/lib/db/types'
import { haptic } from '@/lib/haptics'
import { cn, dateTime, daysAgo, hora, plural, waLink } from '@/lib/utils'
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/field'
import { Sheet } from '@/components/ui/sheet'
import { copiar } from '@/components/proveedores/comun'
import { avisarEnvio } from './piezas'

const DIA = new Intl.DateTimeFormat('es-AR', { weekday: 'short', day: 'numeric' })
const DIA_LARGO = new Intl.DateTimeFormat('es-AR', { weekday: 'long' })

/** Un momento que viene: «ahora», «hoy 18:30», «mañana 10:00», «lun 14 10:00». */
export function cuando(at: number, now: number): string {
  if (at - now < 5 * 60_000) return 'ahora'
  const days = -daysAgo(new Date(at), new Date(now))
  const day = days <= 0 ? 'hoy' : days === 1 ? 'mañana' : DIA.format(at).replace(/[.,]/g, '')
  return `${day} ${hora(new Date(at))}`
}

/** Mañana a la hora en que abre el local (o el primer día que abra). */
function tomorrowAt(cfg: FollowUpConfig, tz: string): number {
  const d = new Date()
  return laterAt(cfg, tz, 0, atLocal(d.getFullYear(), d.getMonth() + 1, d.getDate() + 1, cfg.from, tz))
}

/** Los horarios a un toque. */
function Cuando({ onPick }: { onPick: (at: number) => void }) {
  const { org } = useOrg()
  const cfg = useFollowUpConfig()
  const now = useNow(60_000)
  const soon = laterAt(cfg, org.timezone, 3, now)
  const morning = tomorrowAt(cfg, org.timezone)
  const options: [label: string, at: number][] = [
    // Si en 3 horas ya está cerrado, sería lo mismo que la mañana siguiente.
    ...(soon - now <= 3 * 3_600_000 ? [['En 3 horas', soon] as [string, number]] : []),
    [daysAgo(new Date(morning), new Date(now)) === -1 ? 'Mañana a la mañana' : `El ${DIA_LARGO.format(morning)} a la mañana`, morning],
    ['En 3 días', laterAt(cfg, org.timezone, 72, now)],
  ]
  return options.map(([label, at]) => (
    <MenuItem key={label} icon={<span className="nums text-[13px] lg:text-[12px]">{cuando(at, now)}</span>} onSelect={() => onPick(at)}>
      {label}
    </MenuItem>
  ))
}

// ── Hacer un toque ahora ─────────────────────────────────────────────────────
export function ToqueSheet({
  f, text, onOpenChange, onDone,
}: {
  f: FollowUp | null
  /** El texto ya elegido (viene del mazo); si falta, se pide acá. */
  text?: string
  onOpenChange: (open: boolean) => void
  onDone?: (f: FollowUp) => void
}) {
  // Lo que se muestra queda hasta que la hoja termina de irse.
  const [shown, setShown] = useState(f)
  if (f && f !== shown) setShown(f)
  return shown ? <Hoja key={`${shown.id}:${shown.step}`} f={shown} text={text} open={!!f} onOpenChange={onOpenChange} onDone={onDone} /> : null
}

function Hoja({ f, text, open, onOpenChange, onDone }: { f: FollowUp; text?: string; open: boolean; onOpenChange: (o: boolean) => void; onDone?: (f: FollowUp) => void }) {
  const { drafts, request } = useTouchDrafts()
  const { send, sentByPhone } = useFollowUpActions()
  const sinCanal = useOffline()
  const [own, setOwn] = useState<string | null>(text ?? null)
  const [busy, setBusy] = useState(false)
  const draft = drafts[f.id]
  const channel = f.now.channel
  const value = own ?? draft?.texto ?? ''
  const writing = own === null && draft?.estado !== 'listo'
  const instagram = f.chat.plataforma === 'instagram'

  useEffect(() => {
    if (text === undefined) void request(f)
    // Se pide una sola vez por toque.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const done = () => {
    haptic('success')
    onDone?.(f)
    onOpenChange(false)
  }
  const submit = async () => {
    if (busy || !value.trim()) return
    setBusy(true)
    const ok = await send(f, value.trim())
    setBusy(false)
    if (ok) {
      avisarEnvio(`Toque enviado a ${f.chat.nombrePila ?? f.chat.nombre}`, f.chat.plataforma, sinCanal(f.chat.plataforma))
      done()
    }
  }
  const link = instagram ? (f.chat.usuarioIg ? `https://ig.me/m/${f.chat.usuarioIg}` : null) : f.chat.telefono ? waLink(f.chat.telefono, value.trim()) : null

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Hacerle un toque"
      description={f.chat.nombre}
      footer={
        channel === 'manual' ? (
          link ? (
            <a
              href={link}
              target="_blank"
              rel="noopener noreferrer"
              aria-disabled={!value.trim()}
              onClick={(e) => {
                if (!value.trim()) return e.preventDefault()
                if (instagram) void copiar(value.trim()).then((ok) => ok && toast('Mensaje copiado', { description: 'Pegalo en el chat de Instagram.' }))
                void sentByPhone(f)
                done()
              }}
              className={cn('pressable flex h-[50px] w-full items-center justify-center gap-2 rounded-full bg-wa-accent text-[17px] font-semibold text-wa-on-accent lg:h-10 lg:text-[14.5px]', !value.trim() && 'opacity-40')}
            >
              {instagram ? <InstagramLogo size={20} weight="bold" /> : <WhatsappLogo size={20} weight="fill" />}
              {instagram ? 'Copiar y abrir Instagram' : 'Abrir WhatsApp con el mensaje'}
            </a>
          ) : (
            <p className="text-center text-[14px] text-ink-2">No tenemos su número ni su usuario para abrir el chat.</p>
          )
        ) : (
          <Button variant="wa" block size="lg" loading={busy} disabled={writing || !value.trim()} iconRight={<PaperPlaneRight size={18} weight="fill" />} onClick={() => void submit()}>
            Enviar toque
          </Button>
        )
      }
    >
      <div className="space-y-3 pb-2">
        {draft?.mejorNo && own === null && (
          <p className="rounded-[14px] bg-[color-mix(in_srgb,var(--orange)_13%,transparent)] px-3.5 py-2.5 text-[14px] leading-[19px] text-sys-orange lg:text-[13px]">
            La IA leyó la charla y recomienda no insistir: {draft.mejorNo}
          </p>
        )}
        <Textarea
          rows={5}
          value={writing ? '' : value}
          readOnly={channel === 'template'}
          onChange={(e) => setOwn(e.target.value)}
          placeholder={writing ? 'Escribiendo…' : 'Escribí el mensaje…'}
          aria-label="Mensaje"
        />
        <div className="flex items-start justify-between gap-3">
          <p className="px-1 text-[13px] leading-[18px] text-ink-2">
            {channel === 'manual'
              ? `Pasaron más de 24 horas desde su último mensaje, así que Meta no deja mandarlo desde acá. ${instagram ? 'Copiamos el texto y abrimos el chat para que lo pegues.' : 'Se abre tu WhatsApp con el texto listo.'}`
              : channel === 'template'
                ? 'Pasaron más de 24 horas: sale con la plantilla que aprobó Meta, sin cambios.'
                : 'Sale por el chat, como cualquier mensaje tuyo.'}
          </p>
          {channel !== 'template' && (
            <button
              type="button"
              disabled={writing}
              onClick={() => {
                setOwn(null)
                void request(f, { again: value || 'otra' })
              }}
              className="pressable flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-fill-3 px-3 text-[13.5px] font-medium text-wa-accent disabled:opacity-40"
            >
              <ArrowsClockwise size={14} weight="bold" /> Otro
            </button>
          )}
        </div>
      </div>
    </Sheet>
  )
}

// ── Las acciones, iguales en la línea del chat y en la ficha ─────────────────
function Acciones({ conversation, f, trigger, onNow, side }: { conversation: Conversation; f: FollowUp | null; trigger: ReactNode; onNow: () => void; side?: 'top' | 'bottom' }) {
  const { plan, setPaused, stop } = useFollowUpActions()
  const pick = (at: number) => void plan(conversation.id, at).then((ok) => { if (ok) toast(`Toque programado: ${cuando(at, Date.now())}`) })
  return (
    <Menu align="start" side={side} trigger={trigger}>
      {f?.status === 'active' && <MenuItem icon={<PaperPlaneRight size={17} />} onSelect={onNow}>Hacerlo ahora</MenuItem>}
      {f?.status === 'paused' && <MenuItem icon={<Play size={17} />} onSelect={() => void setPaused(f.id, false)}>Reanudar</MenuItem>}
      {f && <MenuSeparator />}
      <Cuando onPick={pick} />
      {f && <MenuSeparator />}
      {f?.status === 'active' && <MenuItem icon={<Pause size={17} />} onSelect={() => void setPaused(f.id, true)}>Pausar</MenuItem>}
      {f && <MenuItem destructive icon={<Prohibit size={17} />} onSelect={() => void stop(f.id)}>No seguir más</MenuItem>}
    </Menu>
  )
}

function resumen(f: FollowUp, now: number): string {
  if (f.status === 'paused') return 'Seguimiento en pausa'
  if (!f.plan) return `Ya le hicimos ${plural(f.touches, 'toque', 'toques')}`
  if (f.plan.due) return f.byHand ? 'Tiene un toque para mandar' : 'Le estamos por hacer un toque'
  return `Si no contesta, ${f.byHand ? 'te aviso' : 'le escribo'} ${cuando(f.plan.at, now)}`
}

/** La línea sobre el compositor: qué va a pasar si la persona no contesta. */
export function SeguimientoChip({ conversation }: { conversation: Conversation }) {
  const f = useFollowUp(conversation.id)
  const now = useNow(30_000)
  const [touch, setTouch] = useState<FollowUp | null>(null)
  if (!f && !touch) return null
  return (
    <>
      {f && (
        <div className="flex justify-center">
          <Acciones
            conversation={conversation}
            f={f}
            side="top"
            onNow={() => setTouch(f)}
            trigger={
              <button type="button" className="glass pressable flex h-8 max-w-full items-center gap-1.5 rounded-full pr-2.5 pl-2.5 text-[13px] font-medium text-ink animate-rise lg:h-7 lg:text-[12px]">
                <ClockCountdown size={15} weight="fill" className={cn('shrink-0', f.status === 'paused' ? 'text-ink-3' : 'text-wa-accent')} />
                <span className="truncate">{resumen(f, now)}</span>
                <CaretDown size={11} weight="bold" className="shrink-0 text-ink-3" />
              </button>
            }
          />
        </div>
      )}
      <ToqueSheet f={touch} onOpenChange={(o) => !o && setTouch(null)} />
    </>
  )
}

/** La sección de la ficha: los toques hechos, el que viene y qué se puede hacer. */
export function SeguimientoPanel({ conversation }: { conversation: Conversation }) {
  const f = useFollowUp(conversation.id)
  const cfg = useFollowUpConfig()
  const { setPaused } = useFollowUpActions()
  const now = useNow(60_000)
  const [touch, setTouch] = useState<FollowUp | null>(null)
  // Si la persona está esperando que le contesten, lo que falta es responderle.
  if (conversation.kind !== 'customer' || conversation.waiting_since || !conversation.last_inbound_at) return null

  return (
    <section className="mt-5">
      <h3 className="mb-2 flex items-baseline justify-between px-1 text-[13px] font-medium text-wa-text-2">
        Seguimiento
        {f?.plan && <span className="nums">Toque {f.plan.step + 1} de {Math.max(f.plan.total, f.plan.step + 1)}</span>}
      </h3>
      <div className="rounded-[18px] bg-wa-field p-3.5">
        {f ? (
          <>
            {f.touches > 0 && (
              <p className="flex items-center gap-2 pb-2 text-[13.5px] leading-[18px] text-wa-text-2 lg:text-[12.5px]">
                <Check size={15} weight="bold" className="shrink-0 text-wa-accent" />
                {plural(f.touches, 'toque hecho', 'toques hechos')} · {dateTime(f.last_touch_at)}
              </p>
            )}
            <p className="flex items-start gap-2 text-[15px] leading-5 font-medium lg:text-[13.5px]">
              <ClockCountdown size={17} weight="fill" className={cn('mt-px shrink-0', f.status === 'paused' ? 'text-wa-text-3' : 'text-wa-accent')} />
              <span>
                {resumen(f, now)}
                {f.plan && f.status === 'active' && <span className="block text-[13px] font-normal text-wa-text-2 lg:text-[12px]">{GOAL_LABEL[f.plan.goal]}</span>}
              </span>
            </p>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => (f.status === 'paused' ? void setPaused(f.id, false) : setTouch(f))}
                className="pressable flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-wa-accent text-[14px] font-semibold text-wa-on-accent lg:h-8 lg:text-[12.5px]"
              >
                {f.status === 'paused' ? <><Play size={15} weight="fill" /> Reanudar</> : <><PaperPlaneRight size={15} weight="fill" /> Hacerlo ahora</>}
              </button>
              <Acciones
                conversation={conversation}
                f={f}
                onNow={() => setTouch(f)}
                trigger={
                  <button type="button" className="pressable flex h-9 items-center justify-center gap-1.5 rounded-full bg-fill-3 px-4 text-[14px] font-medium lg:h-8 lg:text-[12.5px]">
                    <CalendarBlank size={15} weight="bold" /> Cambiar
                  </button>
                }
              />
            </div>
          </>
        ) : (
          <>
            <p className="text-[13.5px] leading-[18px] text-wa-text-2 lg:text-[12.5px]">
              {cfg.enabled ? (
                'Sin seguimiento. Cuando le contestes y no vuelva a escribir, se arma solo.'
              ) : (
                <>Los seguimientos están apagados. <Link href="/ajustes?s=seguimientos" className="font-medium text-wa-accent">Prenderlos</Link></>
              )}
            </p>
            <Acciones
              conversation={conversation}
              f={null}
              onNow={() => undefined}
              trigger={
                <button type="button" className="pressable mt-3 flex h-9 items-center gap-1.5 rounded-full bg-fill-3 px-4 text-[14px] font-medium lg:h-8 lg:text-[12.5px]">
                  <Plus size={14} weight="bold" /> Programar un toque
                </button>
              }
            />
          </>
        )}
      </div>
      <ToqueSheet f={touch} onOpenChange={(o) => !o && setTouch(null)} />
    </section>
  )
}
