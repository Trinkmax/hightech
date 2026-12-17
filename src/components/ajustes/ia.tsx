'use client'

// Ajustes → Inteligencia artificial. La IA redacta respuestas con los precios,
// el stock y los datos del local; por defecto sólo SUGIERE (una persona revisa
// y manda). Cada organización usa su propia clave de Anthropic: el uso se cobra
// en esa cuenta, no en fonOS.

import { useOrg } from '@/lib/app/providers'
import { findSecret, useSecrets, useSettingsActions } from '@/lib/data/settings'
import type { AiSettings } from '@/lib/db/types'
import { Segmented, Switch } from '@/components/ui/controls'
import { Field, Select, Textarea } from '@/components/ui/field'
import { Row } from '@/components/ui/list'
import { Sheet } from '@/components/ui/sheet'
import { TexSays } from '@/components/tex/tex'
import { useSettingsForm } from './forms'
import { AI_MODEL_CHAT, AI_MODEL_PARSE, AI_MODELS, AI_TONES, ANTHROPIC_KEYS_URL } from './labels'
import { Fields, Group, Labeled, Note, ReadOnlyNote, SaveButton, SecretField, Wrap, type SectionProps } from './parts'

const KEY_NAME = 'anthropic_api_key'

type Mode = NonNullable<AiSettings['mode']>

interface Draft {
  enabled: boolean
  mode: Mode
  tone: string
  instructions: string
  auto_tag: boolean
  model: string
  model_parse: string
  /** La clave que se está pegando. Lo guardado nunca vuelve del servidor. */
  key: string
}

const keyProblem = (key: string) => {
  const k = key.trim()
  return k && !k.startsWith('sk-ant-') ? 'Las claves de Anthropic empiezan con «sk-ant-». Fijate que sea la correcta.' : undefined
}

function ModelSelect({ value, onChange, recommended }: { value: string; onChange: (v: string) => void; recommended: string }) {
  // Un modelo guardado que no está en la lista se conserva tal cual.
  const options = AI_MODELS.some((m) => m.value === value) ? AI_MODELS : [...AI_MODELS, { value, label: value }]
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((m) => (
        <option key={m.value} value={m.value}>
          {m.label}{m.value === recommended ? ' (recomendado)' : ''}
        </option>
      ))}
    </Select>
  )
}

export function IaSheet({ open, onOpenChange }: SectionProps) {
  const { org, isAdmin, updateSettings } = useOrg()
  const secrets = useSecrets()
  const { saveSecret } = useSettingsActions()

  const form = useSettingsForm<Draft>({
    initial: () => {
      const ai = org.settings.ai ?? {}
      return {
        enabled: ai.enabled === true,
        mode: ai.mode === 'auto' ? 'auto' : 'suggest',
        tone: ai.tone?.trim() || 'cercano',
        instructions: ai.instructions ?? '',
        // La IA etiqueta salvo que se lo apaguen (así lo toma el servidor).
        auto_tag: ai.auto_tag !== false,
        model: ai.model || AI_MODEL_CHAT,
        model_parse: ai.model_parse || AI_MODEL_PARSE,
        key: '',
      }
    },
    valid: (d) => !keyProblem(d.key),
    save: async (d, { rebase }) => {
      await updateSettings({
        ai: {
          enabled: d.enabled, mode: d.mode, tone: d.tone, instructions: d.instructions.trim(), auto_tag: d.auto_tag,
          model: d.model, model_parse: d.model_parse,
        },
      })
      const key = d.key.trim()
      if (key) {
        try {
          await saveSecret(KEY_NAME, key)
        } finally {
          // Se guarde o no, la clave no queda en pantalla. Los ajustes ya entraron.
          rebase({ ...d, key: '' })
        }
      }
    },
    saved: 'Inteligencia artificial actualizada',
    what: 'la inteligencia artificial',
    canEdit: isAdmin,
    onOpenChange,
  })
  const d = form.draft
  const hasKey = !!findSecret(secrets.data, KEY_NAME)
  const missingKey = d.enabled && secrets.isSuccess && !hasKey && !d.key.trim()
  const tones = AI_TONES.some((t) => t.value === d.tone) ? AI_TONES : [...AI_TONES, { value: d.tone, label: d.tone }]

  return (
    <Sheet
      open={open}
      onOpenChange={form.onSheetChange}
      title="Tex · Inteligencia artificial"
      tall
      footer={isAdmin ? <SaveButton form={form.formId} busy={form.busy} disabled={!form.canSave} /> : undefined}
    >
      <form id={form.formId} onSubmit={form.submit} className="pt-1 pb-4">
        <Fields locked={!isAdmin}>
          {!isAdmin && <ReadOnlyNote />}

          <TexSays pose="soporte" size={70}>
            <span className="font-semibold">Soy Tex, el asistente de studiOS.</span> Leo tus precios y tus cuotas del día, te dejo las respuestas escritas, ordeno los chats y te ayudo a tasar, presupuestar y agendar. Vos decidís qué sale.
          </TexSays>

          <Group footer={d.enabled ? undefined : 'Apagada, fonOS no redacta respuestas ni etiqueta chats. Todo lo demás sigue igual.'}>
            <Row
              title={<Wrap>Usar inteligencia artificial</Wrap>}
              subtitle={<Wrap>Redacta respuestas con tus precios y ordena los chats</Wrap>}
              right={<Switch checked={d.enabled} onChange={(v) => form.patch({ enabled: v })} label="Usar inteligencia artificial" />}
            />
          </Group>

          <SecretField
            label="Clave de Anthropic"
            name={KEY_NAME}
            value={d.key}
            onChange={(key) => form.patch({ key })}
            placeholder="sk-ant-…"
            disabled={!isAdmin}
            error={keyProblem(d.key)}
            help={
              <>
                Es la clave de tu propia cuenta de Anthropic, los creadores de Claude. El uso de la IA se cobra ahí, no en fonOS.{' '}
                <a href={ANTHROPIC_KEYS_URL} target="_blank" rel="noopener noreferrer" className="font-medium text-tint">
                  Crear una clave
                </a>
              </>
            }
          />
          {missingKey && (
            <Note tone="warn" title="Falta la clave">
              Sin ella la IA no puede responder. Pegala arriba y guardá.
            </Note>
          )}

          {d.enabled && (
            <>
              <Labeled
                label="Cómo responde"
                hint={d.mode === 'suggest' ? 'La IA te deja la respuesta escrita. Una persona la revisa, la corrige si hace falta y la manda.' : undefined}
              >
                <Segmented<Mode>
                  value={d.mode}
                  onChange={(mode) => form.patch({ mode })}
                  options={[
                    { value: 'suggest', label: 'Sugiere respuestas' },
                    { value: 'auto', label: 'Responde sola' },
                  ]}
                />
              </Labeled>
              {d.mode === 'auto' && (
                <Note tone="warn" title="Les contesta sola a tus clientes">
                  Nadie revisa el mensaje antes de que salga. Usalo recién cuando ya confíes en cómo responde.
                </Note>
              )}

              <Field label="Tono">
                <Select value={d.tone} onChange={(e) => form.patch({ tone: e.target.value })}>
                  {tones.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </Select>
              </Field>

              <Field label="Indicaciones para la IA" optional hint="Lo que siempre tiene que hacer o evitar. Los precios y el stock salen siempre de tus datos.">
                <Textarea
                  value={d.instructions}
                  onChange={(e) => form.patch({ instructions: e.target.value })}
                  rows={4}
                  maxLength={2000}
                  placeholder="Siempre ofrecé retiro en el local…"
                />
              </Field>

              <Group>
                <Row
                  title={<Wrap>Etiquetar conversaciones automáticamente</Wrap>}
                  subtitle={<Wrap>Marca cada chat por tema: precio, canje, cuotas…</Wrap>}
                  right={<Switch checked={d.auto_tag} onChange={(v) => form.patch({ auto_tag: v })} label="Etiquetar conversaciones automáticamente" />}
                />
              </Group>

              <div>
                <p className="t-section mb-2 px-1">Modelo</p>
                <div className="grid gap-5 lg:grid-cols-2 lg:gap-3">
                  <Field label="Para responder">
                    <ModelSelect value={d.model} onChange={(model) => form.patch({ model })} recommended={AI_MODEL_CHAT} />
                  </Field>
                  <Field label="Para leer listas de precios">
                    <ModelSelect value={d.model_parse} onChange={(model_parse) => form.patch({ model_parse })} recommended={AI_MODEL_PARSE} />
                  </Field>
                </div>
                <p className="mt-2 px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
                  Cada respuesta consume crédito de tu cuenta de Anthropic. Si querés gastar menos, elegí un modelo más económico.
                </p>
              </div>
            </>
          )}
        </Fields>
      </form>
    </Sheet>
  )
}
