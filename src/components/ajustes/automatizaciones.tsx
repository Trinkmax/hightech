'use client'

// Ajustes → Automatizaciones. Arriba, los seguimientos (seguimientos.tsx: qué
// hacer cuando alguien no contesta). Abajo, reglas del tipo «cuando llega un
// mensaje que dice X, hacé Y». Las corre el webhook de Meta, en orden, con cada mensaje de un
// cliente. Hoy el disparador es uno solo (llega un mensaje) y la acción también
// (responder, etiquetar o que responda la IA).

import { useState } from 'react'
import { ChatCircleDots, Lightning } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useNow } from '@/lib/app/now'
import { useOrg } from '@/lib/app/providers'
import { qk, useTags } from '@/lib/data/core'
import { findSecret, newId, useAutomations, useCrud, useSecrets } from '@/lib/data/settings'
import type { Automation, Platform, Tag } from '@/lib/db/types'
import { errorMessage } from '@/lib/supabase/client'
import { plural, timeAgo } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Segmented, Switch } from '@/components/ui/controls'
import { Field, Input, Select, Textarea } from '@/components/ui/field'
import { Empty, Row } from '@/components/ui/list'
import { Confirm, Sheet, useIsDesktop } from '@/components/ui/sheet'
import { useAction, useEditor } from './forms'
import {
  AddRow, BackButton, ChipInput, DeleteRow, Fields, Group, Labeled, ListSkeleton, LoadError, NAV_SHEET, Note, Pane, ReadOnlyNote,
  SaveButton, ToggleRow, Wrap, type SectionProps,
} from './parts'
import { useFollowUpPanes } from './seguimientos'

type ActionKind = 'reply' | 'tag' | 'ai_reply'
type Where = 'all' | Platform

interface Draft {
  id: string | null
  name: string
  description: string
  keywords: string[]
  only_first: boolean
  outside_hours: boolean
  platform: Where
  action: ActionKind
  body: string
  tag_id: string
}

const BLANK: Draft = {
  id: null, name: '', description: '', keywords: [], only_first: false, outside_hours: false, platform: 'all', action: 'reply',
  body: '', tag_id: '',
}

function toDraft(a: Automation): Draft {
  const t = a.trigger ?? {}
  const first = a.actions?.[0]
  return {
    id: a.id,
    name: a.name,
    description: a.description ?? '',
    keywords: Array.isArray(t.keywords) ? t.keywords.filter(Boolean) : [],
    only_first: t.only_first === true,
    outside_hours: t.outside_hours === true,
    platform: t.platform === 'whatsapp' || t.platform === 'instagram' ? t.platform : 'all',
    action: first?.type === 'tag' ? 'tag' : first?.type === 'ai_reply' ? 'ai_reply' : 'reply',
    body: first?.type === 'reply' ? first.body : '',
    tag_id: first?.type === 'tag' ? first.tag_id : '',
  }
}

function toFields(d: Draft): Pick<Automation, 'name' | 'description' | 'trigger' | 'actions'> {
  const trigger: Automation['trigger'] = { event: 'message_received' }
  if (d.platform !== 'all') trigger.platform = d.platform
  if (d.keywords.length) trigger.keywords = d.keywords
  if (d.only_first) trigger.only_first = true
  if (d.outside_hours) trigger.outside_hours = true
  const actions: Automation['actions'] =
    d.action === 'reply' ? [{ type: 'reply', body: d.body.trim() }] : d.action === 'tag' ? [{ type: 'tag', tag_id: d.tag_id }] : [{ type: 'ai_reply' }]
  return { name: d.name.trim(), description: d.description.trim() || null, trigger, actions }
}

/** La regla dicha en una frase: «Si escriben «canje» o «parte de pago»: pone la etiqueta «Plan canje».» */
function describe(a: Pick<Automation, 'trigger' | 'actions'>, tags: Tag[]): string {
  const t = a.trigger ?? {}
  // El servidor sólo corre las que se activan con un mensaje; guardarla desde acá la deja así.
  if (t.event !== 'message_received') return 'Todavía no corre: abrila y guardala para que se active con cada mensaje.'
  const words = (t.keywords ?? []).filter(Boolean)
  const when = words.length
    ? `Si escriben ${words.slice(0, 2).map((w) => `«${w}»`).join(' o ')}${words.length > 2 ? ` (o ${words.length - 2} más)` : ''}`
    : 'Con cada mensaje'
  const only = [
    t.only_first && 'sólo el primero del chat',
    t.outside_hours && 'fuera de horario',
    t.platform === 'whatsapp' && 'por WhatsApp',
    t.platform === 'instagram' && 'por Instagram',
  ].filter(Boolean)
  const first = a.actions?.[0]
  const then =
    first?.type === 'reply'
      ? 'responde con un mensaje'
      : first?.type === 'tag'
        ? `pone la etiqueta «${tags.find((g) => g.id === first.tag_id)?.name ?? 'que ya no existe'}»`
        : first?.type === 'ai_reply'
          ? 'responde la IA'
          : 'todavía no hace nada'
  return `${when}${only.length ? `, ${only.join(', ')}` : ''}: ${then}.`
}

/** ?s=seguimientos abre la misma hoja, ya adentro de los seguimientos. */
export function SeguimientosSheet(props: SectionProps) {
  return <AutomatizacionesSheet {...props} start="seguimientos" />
}

export function AutomatizacionesSheet({ open, onOpenChange, start }: SectionProps & { start?: 'seguimientos' }) {
  const { org, orgId, isAdmin } = useOrg()
  const automations = useAutomations()
  const tags = useTags()
  const secrets = useSecrets()
  const crud = useCrud<Automation>('automations', qk.automations)
  const desktop = useIsDesktop()
  const removing = useAction()
  const now = useNow(60_000)
  const [asking, setAsking] = useState(false)
  const list = automations.data ?? []
  const tagList = tags.data ?? []

  const editor = useEditor<Draft>({
    valid: (d) =>
      d.name.trim().length > 0 &&
      (d.action === 'reply' ? d.body.trim().length > 0 : d.action === 'tag' ? tagList.some((t) => t.id === d.tag_id) : true),
    save: async (d) => {
      const fields = toFields(d)
      if (d.id) await crud.update(d.id, fields)
      else await crud.create({ id: newId(), org_id: orgId, ...fields, is_active: true, runs_count: 0, last_run_at: null })
    },
    saved: 'Automatización guardada',
    what: 'la automatización',
    onOpenChange,
  })
  const d = editor.draft
  const followUps = useFollowUpPanes({ start: start === 'seguimientos', onOpenChange })
  const inner = d ? null : followUps.pane

  const toggle = (a: Automation, on: boolean) => {
    crud.update(a.id, { is_active: on }).catch((err) => toast.error(errorMessage(err)))
  }

  // «Responder con IA» necesita la IA prendida y con su clave.
  const aiOff = org.settings.ai?.enabled !== true
  const aiNoKey = !aiOff && secrets.isSuccess && !findSecret(secrets.data, 'anthropic_api_key')

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={inner ? followUps.onSheetChange : editor.onSheetChange}
        title={d ? (editor.isNew ? 'Nueva automatización' : 'Editar automatización') : inner?.title ?? 'Automatizaciones'}
        leading={d ? <BackButton onClick={editor.back} /> : inner?.leading}
        footer={d ? <SaveButton form={editor.formId} busy={editor.busy} disabled={!editor.canSave} /> : inner?.footer}
        size="lg"
        tall
        className={NAV_SHEET}
      >
        <Pane id={d ? 'regla' : inner?.id ?? 'lista'} depth={d ? 1 : inner?.depth ?? 0}>
          {inner ? (
            inner.body
          ) : d ? (
            <form id={editor.formId} onSubmit={editor.submit}>
              <Fields>
                <Field label="Nombre">
                  <Input
                    value={d.name}
                    onChange={(e) => editor.patch({ name: e.target.value })}
                    placeholder="Bienvenida fuera de horario"
                    maxLength={80}
                    autoComplete="off"
                    autoFocus={desktop && editor.isNew}
                  />
                </Field>
                <Field label="Descripción" optional hint="Si la dejás vacía, se describe sola.">
                  <Input
                    value={d.description}
                    onChange={(e) => editor.patch({ description: e.target.value })}
                    placeholder={describe(toFields(d), tagList)}
                    maxLength={160}
                    autoComplete="off"
                  />
                </Field>

                <Group title="Cuándo se activa">
                  <Row icon={<ChatCircleDots size={22} className="text-wa-accent" />} inset={50} title="Cuando llega un mensaje" subtitle="De un cliente, por WhatsApp o Instagram" />
                </Group>

                <Labeled
                  label="Sólo si el mensaje dice"
                  optional
                  hint="Escribí una palabra o frase y tocá Enter. Alcanza con que el mensaje tenga una. Sin palabras, vale cualquier mensaje."
                >
                  <ChipInput value={d.keywords} onChange={(keywords) => editor.patch({ keywords })} placeholder="precio, cuánto sale…" />
                </Labeled>

                <Group>
                  <Row
                    title={<Wrap>Sólo el primer mensaje de la conversación</Wrap>}
                    right={<Switch checked={d.only_first} onChange={(v) => editor.patch({ only_first: v })} label="Sólo el primer mensaje de la conversación" />}
                  />
                  <Row
                    title="Sólo fuera de horario"
                    subtitle="De 20 a 9 h y los domingos"
                    right={<Switch checked={d.outside_hours} onChange={(v) => editor.patch({ outside_hours: v })} label="Sólo fuera de horario" />}
                  />
                </Group>

                <Labeled label="Por dónde llega">
                  <Segmented<Where>
                    value={d.platform}
                    onChange={(platform) => editor.patch({ platform })}
                    options={[
                      { value: 'all', label: 'Todas' },
                      { value: 'whatsapp', label: 'WhatsApp' },
                      { value: 'instagram', label: 'Instagram' },
                    ]}
                  />
                </Labeled>

                <Labeled label="Qué hace">
                  <Segmented<ActionKind>
                    value={d.action}
                    onChange={(action) => editor.patch({ action })}
                    options={[
                      { value: 'reply', label: 'Responder' },
                      { value: 'tag', label: 'Etiquetar' },
                      {
                        value: 'ai_reply',
                        label: (
                          <>
                            <span className="sm:hidden">Con IA</span>
                            <span className="hidden sm:inline">Responder con IA</span>
                          </>
                        ),
                      },
                    ]}
                  />
                </Labeled>

                {d.action === 'reply' && (
                  <Field label="Mensaje" hint="No reemplaza tu respuesta: la persona sigue en Por responder. Si manda varios mensajes seguidos, no se le repite por 12 horas.">
                    <Textarea
                      value={d.body}
                      onChange={(e) => editor.patch({ body: e.target.value })}
                      rows={4}
                      maxLength={1000}
                      placeholder="¡Hola! 👋 Ahora estamos cerrados, pero mañana a las 10 te respondemos."
                    />
                  </Field>
                )}
                {d.action === 'tag' &&
                  (tagList.length === 0 && !tags.isPending ? (
                    <Note tone="warn">Todavía no hay etiquetas. Creá una en Ajustes → Etiquetas y volvé.</Note>
                  ) : (
                    <Field label="Etiqueta">
                      <Select value={d.tag_id} onChange={(e) => editor.patch({ tag_id: e.target.value })}>
                        <option value="" disabled>Elegí una etiqueta</option>
                        {tagList.map((t) => (
                          <option key={t.id} value={t.id}>{t.name}</option>
                        ))}
                      </Select>
                    </Field>
                  ))}
                {d.action === 'ai_reply' &&
                  (aiOff ? (
                    <Note tone="warn" title="La IA está apagada">
                      Prendela en Ajustes → Inteligencia artificial para que esta automatización responda.
                    </Note>
                  ) : aiNoKey ? (
                    <Note tone="warn" title="Falta la clave de Anthropic">
                      Cargala en Ajustes → Inteligencia artificial: sin ella la IA no puede responder.
                    </Note>
                  ) : (
                    <Note tone="info">
                      La IA escribe y manda la respuesta sola, con tus precios, tu stock y los datos del local. Nadie la revisa antes.
                    </Note>
                  ))}

                {d.id && <DeleteRow label="Eliminar automatización" onClick={() => setAsking(true)} />}
              </Fields>
            </form>
          ) : (
            <>
              {!isAdmin && <ReadOnlyNote />}
              {followUps.row}
              {automations.isPending ? (
                <ListSkeleton rows={3} />
              ) : automations.isError ? (
                <LoadError error={automations.error} onRetry={() => void automations.refetch()} />
              ) : list.length === 0 ? (
                <Empty
                  icon={<Lightning size={30} />}
                  title="Cuando llega un mensaje"
                  text="Hacé que fonOS salude cuando el local está cerrado, o que etiquete solo a quien pregunta por plan canje."
                  action={isAdmin ? <Button onClick={() => editor.start(BLANK, true)}>Crear automatización</Button> : undefined}
                />
              ) : (
              <Group title="Cuando llega un mensaje" footer="Se revisan en orden cada vez que un cliente manda un mensaje. Las apagadas no hacen nada.">
                {list.map((a) => (
                  <ToggleRow
                    key={a.id}
                    title={a.name}
                    subtitle={a.description?.trim() || describe(a, tagList)}
                    meta={a.runs_count > 0 ? `${plural(a.runs_count, 'vez', 'veces')} · última ${timeAgo(a.last_run_at, now) || 'hace un tiempo'}` : 'Todavía no se usó'}
                    checked={a.is_active}
                    onToggle={(on) => toggle(a, on)}
                    onOpen={isAdmin ? () => editor.start(toDraft(a)) : undefined}
                    disabled={!isAdmin}
                    toggleLabel={`Activar ${a.name}`}
                  />
                ))}
                {isAdmin && <AddRow label="Crear automatización" onClick={() => editor.start(BLANK, true)} />}
              </Group>
              )}
            </>
          )}
        </Pane>
      </Sheet>

      <Confirm
        open={asking}
        onOpenChange={setAsking}
        title={`¿Eliminar «${d?.name || 'la automatización'}»?`}
        message="Deja de correr. Los mensajes que ya mandó no cambian."
        confirmLabel="Eliminar"
        destructive
        loading={removing.busy}
        onConfirm={async () => {
          if (!d?.id) return
          const ok = await removing.run(() => crud.remove(d.id as string), 'Automatización eliminada')
          setAsking(false)
          if (ok) editor.stop()
        }}
      />
    </>
  )
}
