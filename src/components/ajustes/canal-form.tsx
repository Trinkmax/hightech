'use client'

// Los campos de un canal (un número de WhatsApp o una cuenta de Instagram).
// Los nombres son los que usa Meta en su panel, con la traducción al lado, para
// que se pueda copiar y pegar sin adivinar cuál es cuál.

import { useState } from 'react'
import { CheckCircle, Warning, XCircle } from '@phosphor-icons/react'
import { useNow } from '@/lib/app/now'
import type { ChannelReport } from '@/lib/data/settings'
import type { Channel, Platform } from '@/lib/db/types'
import { timeAgo } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Pill } from '@/components/ui/controls'
import { Field, Input } from '@/components/ui/field'
import { useAction } from './forms'
import { SecretField } from './parts'

export interface ChannelDraft {
  id: string | null
  platform: Platform
  name: string
  external_id: string
  display_id: string
  waba_id: string
  graph_version: string
  /** Lo que se está pegando ahora. Lo guardado nunca vuelve del servidor. */
  token: string
}

const GRAPH_VERSION = /^v\d{1,2}\.\d{1,2}$/

export function channelValid(d: ChannelDraft): boolean {
  return (
    d.name.trim().length > 0 &&
    GRAPH_VERSION.test(d.graph_version.trim()) &&
    // Un token sin el identificador no sirve: Meta no sabría a qué número corresponde.
    (!d.token.trim() || d.external_id.trim().length > 0)
  )
}

export function StatusPill({ status }: { status: Channel['status'] }) {
  if (status === 'connected') return <Pill color="green" dot>Conectado</Pill>
  if (status === 'error') return <Pill color="red" dot>Error</Pill>
  return <Pill>Sin conectar</Pill>
}

const noSpaces = (v: string) => v.replace(/\s/g, '')

const CHECK_ICON = {
  ok: [CheckCircle, 'text-sys-green'],
  warn: [Warning, 'text-sys-orange'],
  error: [XCircle, 'text-sys-red'],
} as const

/**
 * Cómo está el canal, y un botón para probarlo contra Meta punto por punto. Si
 * al número le falta registrarse en la API, el PIN se pide acá mismo.
 */
function ChannelHealth({
  channel, hasToken, report, onTest,
}: {
  channel: Channel
  hasToken: boolean
  report: ChannelReport | null
  onTest: (pin?: string) => Promise<unknown>
}) {
  const now = useNow(60_000)
  const testing = useAction()
  const registering = useAction()
  const [pin, setPin] = useState('')
  const needsPin = !!report?.checks.some((c) => c.key === 'registro' && c.state === 'error')

  const register = () => {
    if (pin.length !== 6) return
    // Salga bien o mal, el PIN no queda en pantalla.
    void registering.run(() => onTest(pin)).then(() => setPin(''))
  }

  return (
    <div className="rounded-[22px] bg-surface-2 px-4 py-3.5">
      <div className="flex items-start gap-3">
        <StatusPill status={channel.status} />
        <p className="min-w-0 flex-1 text-[14px] leading-[19px] text-ink-2 lg:text-[13px] lg:leading-[18px]">
          {channel.status === 'error'
            ? (channel.last_error ?? 'Meta rechazó el último intento. Probá la conexión para ver qué falta.')
            : channel.status === 'connected'
              ? channel.history_status === 'running'
                ? `Trayendo los chats del celular: ${channel.history_progress} %. Dejá WhatsApp Business abierto hasta que termine.`
                : channel.last_event_at
                ? `Funcionando: el último mensaje llegó ${timeAgo(channel.last_event_at, now)}.`
                : 'Se termina de confirmar cuando llegue el primer mensaje.'
              : 'Falta el token de acceso para empezar a recibir mensajes.'}
        </p>
      </div>
      {report && (
        <ul className="mt-3 space-y-2 border-t border-line pt-3" aria-live="polite">
          {report.checks.map((c, i) => {
            const [Icon, color] = CHECK_ICON[c.state]
            return (
              <li key={c.key + c.text} className="flex animate-rise gap-2 text-[14px] leading-[19px] lg:text-[13px] lg:leading-[18px]" style={{ animationDelay: `${i * 60}ms` }}>
                <Icon size={18} weight="fill" className={`mt-px shrink-0 ${color}`} />
                <span className="min-w-0 break-words">{c.text}</span>
              </li>
            )
          })}
        </ul>
      )}
      {needsPin && (
        <div className="mt-3.5 space-y-2.5 rounded-[16px] bg-fill-4 p-3.5">
          <Field label="PIN de 6 números" hint="Elegilo vos y anotalo: Meta lo pide si alguna vez hay que volver a registrar este número.">
            <Input
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              onKeyDown={(e) => {
                // Está dentro del formulario del canal: Enter registra, no guarda.
                if (e.key !== 'Enter') return
                e.preventDefault()
                register()
              }}
              placeholder="••••••"
              inputMode="numeric"
              autoComplete="off"
              className="nums font-mono tracking-[0.3em]"
            />
          </Field>
          <Button type="button" block loading={registering.busy} disabled={pin.length !== 6 || testing.busy} onClick={register}>
            Registrar el número
          </Button>
        </div>
      )}
      {hasToken && (
        <Button
          type="button"
          variant="gray"
          block
          className="mt-3.5"
          loading={testing.busy}
          disabled={registering.busy}
          onClick={() => void testing.run(() => onTest())}
        >
          Probar conexión
        </Button>
      )}
    </div>
  )
}

export function CanalForm({
  draft: d, patch, channel, hasToken, report, autoFocus, onTest, onTokenRemoved,
}: {
  draft: ChannelDraft
  patch: (p: Partial<ChannelDraft>) => void
  /** El canal ya guardado (para mostrar cómo está). */
  channel: Channel | null
  hasToken: boolean
  /** La última prueba contra Meta, si se hizo en esta visita. */
  report: ChannelReport | null
  autoFocus?: boolean
  onTest: (pin?: string) => Promise<unknown>
  /** Sin token el canal deja de estar conectado. */
  onTokenRemoved: () => unknown
}) {
  const wa = d.platform === 'whatsapp'
  const needsId = !!d.token.trim() && !d.external_id.trim()
  const idError = needsId ? 'Hace falta para guardar el token.' : undefined

  return (
    <>
      {channel && <ChannelHealth channel={channel} hasToken={hasToken} report={report} onTest={onTest} />}

      <Field label="Nombre" hint="Para reconocerlo en fonOS.">
        <Input
          value={d.name}
          onChange={(e) => patch({ name: e.target.value })}
          placeholder={wa ? 'WhatsApp del local' : 'Instagram del local'}
          maxLength={60}
          autoComplete="off"
          autoFocus={autoFocus}
        />
      </Field>

      {wa ? (
        <>
          <Field label="Identificador del número (Phone number ID)" error={idError} hint="Un número largo que te da Meta. No es el teléfono.">
            <Input
              value={d.external_id}
              onChange={(e) => patch({ external_id: noSpaces(e.target.value) })}
              placeholder="123456789012345"
              inputMode="numeric"
              autoComplete="off"
              className="nums font-mono"
            />
          </Field>
          <Field label="Número visible" optional>
            <Input
              value={d.display_id}
              onChange={(e) => patch({ display_id: e.target.value })}
              placeholder="+54 9 351 555-0100"
              type="tel"
              inputMode="tel"
              autoComplete="off"
              maxLength={40}
            />
          </Field>
          <Field label="ID de la cuenta de WhatsApp Business (WABA ID)" optional>
            <Input
              value={d.waba_id}
              onChange={(e) => patch({ waba_id: noSpaces(e.target.value) })}
              placeholder="109876543210987"
              inputMode="numeric"
              autoComplete="off"
              className="nums font-mono"
            />
          </Field>
        </>
      ) : (
        <>
          <Field label="ID de la cuenta de Instagram" error={idError} hint="El número de tu cuenta profesional que muestra Meta. No es el @usuario.">
            <Input
              value={d.external_id}
              onChange={(e) => patch({ external_id: noSpaces(e.target.value) })}
              placeholder="17841400000000000"
              inputMode="numeric"
              autoComplete="off"
              className="nums font-mono"
            />
          </Field>
          <Field label="Usuario" optional>
            <Input
              value={d.display_id}
              onChange={(e) => patch({ display_id: noSpaces(e.target.value) })}
              placeholder="@tulocal"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              maxLength={40}
            />
          </Field>
        </>
      )}

      <SecretField
        label="Token de acceso"
        name={`channel:${d.id ?? 'nuevo'}:token`}
        value={d.token}
        onChange={(token) => patch({ token })}
        onRemoved={onTokenRemoved}
        help="Usá un token permanente (de un usuario del sistema). Los de prueba vencen a las 24 horas."
      />

      <Field
        label="Versión de Graph"
        error={GRAPH_VERSION.test(d.graph_version.trim()) ? undefined : 'Tiene que ser como «v24.0».'}
        hint="Dejala como está, salvo que Meta te pida otra."
      >
        <Input
          value={d.graph_version}
          onChange={(e) => patch({ graph_version: noSpaces(e.target.value) })}
          placeholder="v24.0"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          className="nums font-mono"
        />
      </Field>
    </>
  )
}
