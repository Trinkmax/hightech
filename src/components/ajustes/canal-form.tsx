'use client'

// Los campos de un canal (un número de WhatsApp o una cuenta de Instagram).
// Los nombres son los que usa Meta en su panel, con la traducción al lado, para
// que se pueda copiar y pegar sin adivinar cuál es cuál.

import { useNow } from '@/lib/app/now'
import type { Channel, Platform } from '@/lib/db/types'
import { timeAgo } from '@/lib/utils'
import { Pill } from '@/components/ui/controls'
import { Field, Input } from '@/components/ui/field'
import { Note, SecretField } from './parts'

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

export function CanalForm({
  draft: d, patch, channel, autoFocus, onTokenRemoved,
}: {
  draft: ChannelDraft
  patch: (p: Partial<ChannelDraft>) => void
  /** El canal ya guardado (para mostrar cómo está). */
  channel: Channel | null
  autoFocus?: boolean
  /** Sin token el canal deja de estar conectado. */
  onTokenRemoved: () => unknown
}) {
  const now = useNow(60_000)
  const wa = d.platform === 'whatsapp'
  const needsId = !!d.token.trim() && !d.external_id.trim()
  const idError = needsId ? 'Hace falta para guardar el token.' : undefined

  return (
    <>
      {channel && (
        <div className="flex items-start gap-3 rounded-[22px] bg-surface-2 px-4 py-3.5">
          <StatusPill status={channel.status} />
          <p className="min-w-0 flex-1 text-[14px] leading-[19px] text-ink-2 lg:text-[13px] lg:leading-[18px]">
            {channel.status === 'error'
              ? 'Meta rechazó el último intento. Revisá el token y los identificadores.'
              : channel.status === 'connected'
                ? channel.last_event_at
                  ? `Funcionando: el último mensaje llegó ${timeAgo(channel.last_event_at, now)}.`
                  : 'Token guardado. Se termina de confirmar cuando llegue el primer mensaje.'
                : 'Falta el token de acceso para empezar a recibir mensajes.'}
          </p>
        </div>
      )}
      {channel?.status === 'error' && channel.last_error && (
        <Note tone="warn" title="Lo que dijo Meta">
          <span className="break-words">{channel.last_error}</span>
        </Note>
      )}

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
