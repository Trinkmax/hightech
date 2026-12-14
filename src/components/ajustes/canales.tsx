'use client'

// Ajustes → WhatsApp e Instagram. Cada organización conecta SU app de Meta:
// los canales (un número, una cuenta), los datos de la app (secreto, token de
// verificación y la URL del webhook) y una guía corta de cómo se hace.
//
// Los tokens y secretos se guardan cifrados del lado de la base y nunca
// vuelven: acá sólo se ve la pista («•••• 4f2a»).

import { useId, useState, type FormEvent } from 'react'
import { ChatsCircle, InstagramLogo, Plugs, Plus, WhatsappLogo } from '@phosphor-icons/react'
import { useOrg } from '@/lib/app/providers'
import { qk } from '@/lib/data/core'
import { findSecret, newId, useChannels, useCrud, useSecrets, useSettingsActions, type ChannelReport } from '@/lib/data/settings'
import type { Channel, Platform } from '@/lib/db/types'
import { FUNCTIONS_URL } from '@/lib/supabase/client'
import { Empty, IconTile, Row } from '@/components/ui/list'
import { Confirm, Sheet, useIsDesktop } from '@/components/ui/sheet'
import { CanalForm, channelValid, StatusPill, type ChannelDraft } from './canal-form'
import { EXIT_MS, useAction, useEditor } from './forms'
import { META_BLANK, MetaApp, type MetaDraft } from './meta-app'
import { MetaGuia } from './meta-guia'
import {
  AddRow, BackButton, DeleteRow, Fields, Group, ListSkeleton, LoadError, NAV_SHEET, Note, Pane, ReadOnlyNote, SaveButton, type SectionProps,
} from './parts'

const PLATFORM_NAME: Record<Platform, string> = { whatsapp: 'WhatsApp', instagram: 'Instagram' }

function PlatformTile({ platform }: { platform: Platform }) {
  return platform === 'whatsapp' ? (
    <IconTile color="green"><WhatsappLogo size={19} weight="fill" /></IconTile>
  ) : (
    <IconTile color="pink"><InstagramLogo size={19} weight="bold" /></IconTile>
  )
}

function PlusTile() {
  return (
    <span className="grid size-[30px] place-items-center rounded-[8px] bg-fill-3 text-tint">
      <Plus size={16} weight="bold" />
    </span>
  )
}

const toDraft = (c: Channel): ChannelDraft => ({
  id: c.id, platform: c.platform, name: c.name, external_id: c.external_id ?? '', display_id: c.display_id ?? '',
  waba_id: c.waba_id ?? '', graph_version: c.graph_version || 'v24.0', token: '',
})

export function CanalesSheet({ open, onOpenChange }: SectionProps) {
  const { orgId, isAdmin } = useOrg()
  const channels = useChannels()
  const secrets = useSecrets()
  const crud = useCrud<Channel>('channels', qk.channels)
  const { saveSecret, connectChannel } = useSettingsActions()
  const desktop = useIsDesktop()
  const removing = useAction()
  const savingMeta = useAction()
  const metaFormId = useId()
  const [meta, setMeta] = useState<MetaDraft | null>(null)
  const [asking, setAsking] = useState(false)
  // Lo que dio la última prueba contra Meta, y de qué canal.
  const [tested, setTested] = useState<{ id: string; report: ChannelReport } | null>(null)
  const list = channels.data ?? []

  const test = async (id: string, pin?: string) => {
    setTested(null)
    const report = await connectChannel(id, pin)
    setTested({ id, report })
    return report
  }

  const editor = useEditor<ChannelDraft>({
    valid: channelValid,
    save: async (d, { rebase }) => {
      const fields = {
        name: d.name.trim(),
        external_id: d.external_id.trim() || null,
        display_id: d.display_id.trim() || null,
        waba_id: d.platform === 'whatsapp' ? d.waba_id.trim() || null : null,
        graph_version: d.graph_version.trim(),
      }
      let id = d.id
      try {
        if (id) await crud.update(id, fields)
        else {
          id = newId()
          await crud.create({ id, org_id: orgId, platform: d.platform, ...fields, status: 'disconnected', last_event_at: null, last_error: null, on_phone: false, history_status: null, history_progress: 0, history_at: null })
          // La fila ya existe: si lo que sigue falla, reintentar no crea otro canal.
          rebase({ ...d, id })
        }
      } catch (err) {
        // El identificador es único en todo fonOS (así el webhook sabe de quién es cada mensaje).
        if ((err as { code?: string } | null)?.code === '23505') {
          throw new Error('Ese identificador ya está conectado en fonOS, en esta organización o en otra.')
        }
        throw err
      }
      const token = d.token.trim()
      if (token) {
        try {
          await saveSecret(`channel:${id}:token`, token)
        } catch (err) {
          // No se guardó: tampoco queda dando vueltas en pantalla.
          rebase({ ...d, id, token: '' })
          throw err
        }
        await crud.update(id, { status: 'connected', last_error: null })
      } else {
        const before = list.find((c) => c.id === id)
        const same = before && before.external_id === fields.external_id && before.waba_id === fields.waba_id && before.graph_version === fields.graph_version
        if (same || !findSecret(secrets.data, `channel:${id}:token`)) return
      }
      // Cambió la clave o el número: se prueba contra Meta, que además es lo que
      // activa los avisos de mensajes nuevos.
      const report = await test(id)
      if (!report.ok) {
        rebase({ ...d, id, token: '' })
        throw new Error(report.message ?? 'Meta no aceptó la conexión.')
      }
    },
    saved: 'Canal guardado',
    what: 'el canal',
    onOpenChange,
  })
  const d = editor.draft
  const editing = d?.id ? (list.find((c) => c.id === d.id) ?? null) : null

  const add = (platform: Platform) =>
    editor.start(
      {
        id: null, platform, name: list.some((c) => c.platform === platform) ? '' : `${PLATFORM_NAME[platform]} del local`,
        external_id: '', display_id: '', waba_id: '', graph_version: 'v24.0', token: '',
      },
      true,
    )

  const metaReady = !!findSecret(secrets.data, 'meta_app_secret') && !!findSecret(secrets.data, 'meta_verify_token')
  const metaTyped = !!meta && (meta.secret.trim().length > 0 || meta.verify.trim().length > 0)

  const saveMeta = async (e: FormEvent) => {
    e.preventDefault()
    if (!meta || !metaTyped) return
    const ok = await savingMeta.run(async () => {
      if (meta.verify.trim()) await saveSecret('meta_verify_token', meta.verify.trim())
      if (meta.secret.trim()) await saveSecret('meta_app_secret', meta.secret.trim())
    }, 'Datos de la app guardados')
    // Salga bien o mal, lo escrito no se queda en pantalla.
    setMeta(ok ? null : META_BLANK)
  }

  const view = d ? 'canal' : meta ? 'meta' : 'lista'
  const close = (next: boolean) => {
    if (!next) setTimeout(() => setMeta(null), EXIT_MS)
    editor.onSheetChange(next)
  }

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={close}
        title={
          d
            ? editor.isNew ? `Conectar ${PLATFORM_NAME[d.platform]}` : (editing?.name ?? d.name)
            : meta ? 'App de Meta' : 'WhatsApp e Instagram'
        }
        leading={d ? <BackButton onClick={editor.back} /> : meta ? <BackButton onClick={() => setMeta(null)} /> : undefined}
        footer={
          d ? (
            <SaveButton form={editor.formId} busy={editor.busy} disabled={!editor.canSave} />
          ) : meta ? (
            <SaveButton form={metaFormId} busy={savingMeta.busy} disabled={!metaTyped} />
          ) : undefined
        }
        size="lg"
        tall
        className={NAV_SHEET}
      >
        <Pane id={view} depth={view === 'lista' ? 0 : 1}>
          {d ? (
            <form id={editor.formId} onSubmit={editor.submit}>
              <Fields>
                <CanalForm
                  draft={d}
                  patch={editor.patch}
                  channel={editing}
                  hasToken={!!d.id && !!findSecret(secrets.data, `channel:${d.id}:token`)}
                  report={tested && tested.id === d.id ? tested.report : null}
                  onTest={(pin) => test(d.id!, pin)}
                  autoFocus={desktop && editor.isNew}
                  onTokenRemoved={() => (d.id ? crud.update(d.id, { status: 'disconnected' }) : undefined)}
                />
                {d.id && <DeleteRow label="Quitar canal" onClick={() => setAsking(true)} />}
              </Fields>
            </form>
          ) : meta ? (
            <form id={metaFormId} onSubmit={saveMeta}>
              <Fields>
                <MetaApp draft={meta} patch={(p) => setMeta((m) => (m ? { ...m, ...p } : m))} webhookUrl={`${FUNCTIONS_URL}/fonos-meta-webhook/${orgId}`} />
              </Fields>
            </form>
          ) : channels.isPending ? (
            <ListSkeleton rows={2} />
          ) : channels.isError ? (
            <LoadError error={channels.error} onRetry={() => void channels.refetch()} />
          ) : (
            <>
              {!isAdmin && <ReadOnlyNote />}

              {list.length === 0 && !isAdmin ? (
                <Empty icon={<ChatsCircle size={30} />} title="Todavía no hay canales" text="Cuando el dueño conecte WhatsApp o Instagram, los vas a ver acá." />
              ) : (
                <Group
                  title="Canales"
                  footer={
                    list.length === 0
                      ? 'Conectá el WhatsApp o el Instagram del local para recibir y responder los mensajes desde fonOS.'
                      : 'Los mensajes de estos canales llegan a Chats.'
                  }
                >
                  {list.map((c) => (
                    <Row
                      key={c.id}
                      icon={<PlatformTile platform={c.platform} />}
                      title={c.name}
                      subtitle={
                        c.status === 'error' && c.last_error
                          ? c.last_error
                          : c.display_id || (c.external_id ? `ID ${c.external_id}` : 'Faltan los datos de Meta')
                      }
                      // Sin flechita: con la pastilla de estado no entra el nombre entero en el celular.
                      right={<StatusPill status={c.status} />}
                      onClick={isAdmin ? () => editor.start(toDraft(c)) : undefined}
                    />
                  ))}
                  {isAdmin && <AddRow icon={<PlusTile />} label="Agregar WhatsApp" onClick={() => add('whatsapp')} />}
                  {isAdmin && <AddRow icon={<PlusTile />} label="Agregar Instagram" onClick={() => add('instagram')} />}
                </Group>
              )}

              {isAdmin && (
                <Group title="Tu app de Meta" footer="El secreto, el token de verificación y la URL del webhook. Valen para todos los canales.">
                  <Row
                    icon={<IconTile color="blue"><Plugs size={18} weight="fill" /></IconTile>}
                    title="App de Meta"
                    value={secrets.isPending ? undefined : metaReady ? 'Lista' : 'Falta completar'}
                    onClick={() => setMeta(META_BLANK)}
                  />
                </Group>
              )}

              {isAdmin && !channels.isPending && !list.some((c) => c.platform === 'whatsapp' && c.external_id) && (
                <Note title="Tu número sigue en el celular">
                  Podés usarlo a la vez en fonOS y en WhatsApp Business, con sus chats y sus grupos: no borres la cuenta. Al conectarlo, Meta desactiva las listas de
                  difusión de ese celular y hay que volver a vincular WhatsApp Web.
                </Note>
              )}

              {isAdmin && <MetaGuia />}
            </>
          )}
        </Pane>
      </Sheet>

      <Confirm
        open={asking}
        onOpenChange={setAsking}
        title={`¿Quitar «${editing?.name ?? 'el canal'}»?`}
        message="fonOS deja de recibir y de mandar mensajes por este canal. Las conversaciones que ya tenés no se borran."
        confirmLabel="Quitar"
        destructive
        loading={removing.busy}
        onConfirm={async () => {
          const id = d?.id
          if (!id) return
          const ok = await removing.run(async () => {
            // El token se va con el canal. Si no se puede borrar, no frena lo demás.
            await saveSecret(`channel:${id}:token`, '').catch(() => undefined)
            await crud.remove(id)
          }, 'Canal quitado')
          setAsking(false)
          if (ok) editor.stop()
        }}
      />
    </>
  )
}
