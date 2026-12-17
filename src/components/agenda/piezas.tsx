'use client'

// Piezas de la agenda: el ícono de cada servicio, las tildes de confirmación
// (las mismas de WhatsApp: agendado, avisado, confirmado) y cómo se nombra a
// quien viene.

import type { CSSProperties } from 'react'
import { ArrowsLeftRight, Bag, Check, DeviceMobile, Star, Wrench, type Icon } from '@phosphor-icons/react'
import type { ServiceDef } from '@/lib/domain/agenda'
import type { Appointment } from '@/lib/db/types'
import { cn } from '@/lib/utils'

const ICONS: Record<string, Icon> = { bag: Bag, device: DeviceMobile, swap: ArrowsLeftRight, wrench: Wrench, star: Star }

export function ServiceIcon({ service, size = 16, className }: { service: Pick<ServiceDef, 'icon' | 'color'>; size?: number; className?: string }) {
  const I = ICONS[service.icon ?? 'star'] ?? Star
  return <I size={size} weight="fill" className={className} style={{ color: `var(--${service.color})` }} />
}

/** El cuadradito de color del servicio (como los íconos de Ajustes de iOS). */
export function ServiceTile({ service, size = 34 }: { service: Pick<ServiceDef, 'icon' | 'color'>; size?: number }) {
  const I = ICONS[service.icon ?? 'star'] ?? Star
  return (
    <span
      className="grid shrink-0 place-items-center text-white"
      style={{ width: size, height: size, borderRadius: size * 0.3, background: `linear-gradient(180deg, color-mix(in srgb, var(--${service.color}) 80%, white), var(--${service.color}))` }}
    >
      <I size={size * 0.54} weight="fill" />
    </span>
  )
}

export function personOf(a: Appointment): string {
  return a.contact?.name?.trim() || a.customer_name?.trim() || (a.contact?.ig_username ? `@${a.contact.ig_username}` : '') || a.contact?.phone || a.customer_phone || 'Sin nombre'
}

export type Confirmation = 'agendado' | 'avisado' | 'confirmo' | 'pendiente'

export function confirmationOf(a: Appointment): Confirmation {
  if (a.status === 'pending') return 'pendiente'
  if (a.customer_confirmed_at) return 'confirmo'
  if (a.notified_at) return 'avisado'
  return 'agendado'
}

export const CONFIRMATION_TEXT: Record<Confirmation, string> = {
  agendado: 'Agendado, sin avisar',
  avisado: 'Le avisamos',
  confirmo: 'Confirmó',
  pendiente: 'A confirmar',
}

/** Las tildes de WhatsApp aplicadas al turno: una (agendado), dos (avisado), dos azules (confirmó). */
export function TurnoTicks({ a, className, style }: { a: Appointment; className?: string; style?: CSSProperties }) {
  const c = confirmationOf(a)
  if (c === 'pendiente') return <span className={cn('inline-block size-2 shrink-0 rounded-full bg-sys-orange', className)} aria-label="A confirmar" />
  const double = c !== 'agendado'
  return (
    <svg viewBox="0 0 18 12" width="17" height="11" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-label={CONFIRMATION_TEXT[c]} className={cn('shrink-0', className, c === 'confirmo' && 'text-wa-tick')} style={style}>
      {double ? (
        <>
          <path d="M1.2 6.6l3.1 3.2L10.9 2" />
          <path d="M7.6 9.2l.6.6L15 2" />
        </>
      ) : (
        <path d="M3 6.6l3.1 3.2L12.7 2" />
      )}
    </svg>
  )
}

/** El estado en palabras, con su color. */
export function StatusPill({ a, now }: { a: Appointment; now: number }) {
  const s = a.status
  const past = Date.parse(a.ends_at) < now
  const [label, color] =
    s === 'done' ? ['Vino', 'green'] : s === 'no_show' ? ['No vino', 'red'] : s === 'cancelled' ? ['Cancelado', 'gray'] : s === 'pending' ? ['A confirmar', 'orange']
      : past ? ['¿Vino?', 'yellow'] : a.customer_confirmed_at ? ['Confirmó', 'blue'] : a.notified_at ? ['Avisado', 'gray'] : ['Agendado', 'gray']
  return (
    <span
      className="inline-flex h-[22px] items-center gap-1 rounded-full px-2 text-[12px] leading-none font-semibold lg:h-5 lg:text-[11px]"
      style={{ background: `color-mix(in srgb, var(--${color}) 16%, transparent)`, color: `color-mix(in srgb, var(--${color}) 82%, var(--ink))` }}
    >
      {s === 'done' && <Check size={11} weight="bold" />}
      {label}
    </span>
  )
}
