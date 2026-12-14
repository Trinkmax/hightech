'use client'

// Ajustes → Automatizaciones → Seguimientos: qué hace el bot cuando alguien no
// contesta. Los toques se ven como el chat que va a recibir el cliente, y se
// edita tocando la burbuja. Lo que se elige acá se guarda en el momento, como
// en los Ajustes del iPhone; sólo el editor de un toque tiene «Guardar».

import { useRef, useState, type ReactNode } from 'react'
import { ChatsCircle, ChatTeardropText, Check, ClockCountdown, Eye, HandWaving, PencilSimple, Plus, Sparkle, type Icon } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useOrg } from '@/lib/app/providers'
import { DEFAULT_STEPS, GOAL_LABEL, MAX_STEPS, renderTemplate, templateValues, touchText, type FollowUpSettings, type TouchGoal, type TouchStep } from '@/lib/chats/followups'
import { useFollowUpConfig, useFollowUpStats } from '@/lib/data/followups'
import { findSecret, useChannels, useSecrets } from '@/lib/data/settings'
import { errorMessage } from '@/lib/supabase/client'
import { cn, num, plural, usd } from '@/lib/utils'
import { Segmented, Switch } from '@/components/ui/controls'
import { Field, Input, Select, Textarea } from '@/components/ui/field'
import { IconTile, Row, Stat } from '@/components/ui/list'
import { useIsDesktop } from '@/components/ui/sheet'
import { useEditor } from './forms'
import { BackButton, DeleteRow, Fields, Group, Labeled, Note, ReadOnlyNote, SaveButton, ToggleRow, Wrap } from './parts'

// ── Cada cuánto ──────────────────────────────────────────────────────────────
const HOURS = [1, 2, 3, 4, 6, 8, 12, 16, 18, 21, 24, 36, 48, 72, 96, 120, 168, 240, 336, 504, 720]
/** Cerca de las 24 h el horario ya puede empujar el toque afuera de lo que Meta permite. */
const NEAR_WINDOW = 18

function span(hours: number): string {
  return hours >= 24 && hours % 24 === 0 ? plural(hours / 24, 'día', 'días') : plural(hours, 'hora', 'horas')
}
const clock = (h: number) => (h === 24 ? 'Medianoche' : `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`)

// ── Qué dice ─────────────────────────────────────────────────────────────────
const GOALS: { goal: TouchGoal; icon: Icon; help: string }[] = [
  { goal: 'seen', icon: Eye, help: 'Corto y amable, con el producto que consultó.' },
  { goal: 'doubts', icon: ChatsCircle, help: 'Ofrece ayuda con el pago o lo que falte para decidir.' },
  { goal: 'goodbye', icon: HandWaving, help: 'Se despide y deja la puerta abierta.' },
  { goal: 'own', icon: ChatTeardropText, help: 'Siempre el mismo texto, escrito por vos.' },
]
const EXAMPLE = { firstName: 'Sofía', product: 'iPhone 17 Pro' }
const exampleOf = (s: Pick<TouchStep, 'goal' | 'text'>, seed: string) => touchText({ ...EXAMPLE, goal: s.goal, text: s.text, seed })

interface StepDraft {
  /** Posición en la lista; null = uno nuevo. */
  index: number | null
  hours: number
  goal: TouchGoal
  text: string
  later: 'phone' | 'template'
  name: string
  language: string
  body: string
}

const toDraft = (s: TouchStep, index: number | null): StepDraft => ({
  index, hours: s.hours, goal: s.goal, text: s.text ?? '', later: s.template ? 'template' : 'phone',
  name: s.template?.name ?? '', language: s.template?.language ?? 'es_AR', body: s.template?.body ?? '',
})
const toStep = (d: StepDraft): TouchStep => ({
  hours: d.hours,
  goal: d.goal,
  ...(d.goal === 'own' ? { text: d.text.trim() } : {}),
  ...(d.later === 'template' && d.hours >= NEAR_WINDOW ? { template: { name: d.name.trim(), language: d.language.trim(), body: d.body.trim() } } : {}),
})
/** Meta numera las variables: sólo se pueden completar el nombre y el producto. */
const unknownVars = (body: string) => [...body.matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)].some((m) => m[1] !== '1' && m[1] !== '2')

/** Una burbuja de ejemplo, con el mismo verde que sale en el chat. */
function Bubble({ children, muted, className }: { children: ReactNode; muted?: boolean; className?: string }) {
  return <span className={cn('wa-bubble wa-fill-out block w-fit !max-w-[88%] text-left whitespace-pre-line', muted && 'opacity-55', className)}>{children}</span>
}
function Chat({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('relative isolate overflow-hidden rounded-[22px] bg-[var(--wa-wallpaper-base)]', className)}>
      <div aria-hidden className="wa-wallpaper absolute inset-0 -z-10" />
      {children}
    </div>
  )
}

// ── Las vistas ───────────────────────────────────────────────────────────────
export interface FollowUpPane {
  id: string
  depth: number
  title: string
  leading: ReactNode
  footer?: ReactNode
  body: ReactNode
}

/** La fila de la lista y, adentro de la misma hoja, sus dos vistas (la pantalla y el editor de un toque). */
export function useFollowUpPanes({ start, onOpenChange }: { start: boolean; onOpenChange: (open: boolean) => void }) {
  const { org, isAdmin, updateSettings } = useOrg()
  const cfg = useFollowUpConfig()
  const channels = useChannels()
  const secrets = useSecrets()
  const stats = useFollowUpStats()
  const desktop = useIsDesktop()
  const [inside, setInside] = useState(start)
  const textRef = useRef<HTMLTextAreaElement>(null)

  const live = (channels.data ?? []).some((c) => c.status === 'connected')
  const aiOn = org.settings.ai?.enabled === true && !!findSecret(secrets.data, 'anthropic_api_key')

  const set = (patch: FollowUpSettings) => updateSettings({ followups: patch }).catch((err) => toast.error(errorMessage(err)))
  const toggle = (on: boolean) => {
    void set({ enabled: on })
    if (on) toast.success('Seguimientos prendidos', { description: 'Cuentan desde los mensajes que mandes a partir de ahora.' })
  }

  const editor = useEditor<StepDraft>({
    valid: (d) =>
      (d.goal !== 'own' || d.text.trim().length > 0) &&
      (d.later === 'phone' || d.hours < NEAR_WINDOW || (/^[a-z0-9_]+$/.test(d.name.trim()) && d.language.trim().length > 1 && d.body.trim().length > 0 && !unknownVars(d.body))),
    save: async (d) => {
      const steps = cfg.steps.filter((_, i) => i !== d.index)
      await updateSettings({ followups: { steps: [...steps, toStep(d)].sort((a, b) => a.hours - b.hours) } })
    },
    saved: 'Toque guardado',
    what: 'el toque',
    onOpenChange,
  })
  const d = editor.draft

  const add = () => {
    const last = cfg.steps.at(-1)?.hours ?? 0
    const hours = HOURS.find((h) => h > last) ?? 720
    editor.start(toDraft({ hours, goal: 'doubts' }, null), true)
  }
  const remove = () => {
    if (!d || d.index === null) return
    void set({ steps: cfg.steps.filter((_, i) => i !== d.index) })
    editor.stop()
  }
  const insert = (token: string) => {
    if (!d) return
    const el = textRef.current
    const [a, b] = el ? [el.selectionStart, el.selectionEnd] : [d.text.length, d.text.length]
    editor.patch({ text: d.text.slice(0, a) + token + d.text.slice(b) })
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(a + token.length, a + token.length)
    })
  }

  const s = stats.data
  const meta = !cfg.enabled
    ? 'Apagado'
    : s && s.people > 0
      ? `${plural(s.people, 'persona', 'personas')} en 30 días · ${num(s.replied)} ${s.replied === 1 ? 'volvió' : 'volvieron'} a escribir`
      : cfg.mode === 'auto' ? 'Salen solos' : 'Con tu visto bueno'

  const row = (
    <Group>
      <ToggleRow
        icon={<IconTile color="green"><ClockCountdown size={18} weight="fill" /></IconTile>}
        title="Seguimientos"
        subtitle="Si alguien no contesta, el bot le hace un toque."
        meta={meta}
        checked={cfg.enabled}
        onToggle={toggle}
        onOpen={() => setInside(true)}
        disabled={!isAdmin}
        toggleLabel="Activar los seguimientos"
      />
    </Group>
  )

  let pane: FollowUpPane | null = null
  if (inside && d) {
    const options = HOURS.includes(d.hours) ? HOURS : [...HOURS, d.hours].sort((a, b) => a - b)
    const example = exampleOf(d, 'ejemplo')
    pane = {
      id: 'toque',
      depth: 2,
      title: editor.isNew ? 'Nuevo toque' : `Toque ${(d.index ?? 0) + 1}`,
      leading: <BackButton onClick={editor.back} />,
      footer: <SaveButton form={editor.formId} busy={editor.busy} disabled={!editor.canSave} />,
      body: (
        <form id={editor.formId} onSubmit={editor.submit}>
          <Fields>
            <Field label="Cuándo" hint="Contando desde tu último mensaje, si no contestó.">
              <Select value={d.hours} onChange={(e) => editor.patch({ hours: Number(e.target.value) })}>
                {options.map((h) => <option key={h} value={h}>{span(h)} después</option>)}
              </Select>
            </Field>

            <Group title="Qué le dice">
              {GOALS.map(({ goal, icon: I, help }) => (
                <Row
                  key={goal}
                  icon={<I size={21} className={d.goal === goal ? 'text-tint' : 'text-ink-2'} />}
                  inset={50}
                  title={GOAL_LABEL[goal]}
                  subtitle={<Wrap>{help}</Wrap>}
                  onClick={() => editor.patch({ goal })}
                  chevron={false}
                  right={<Check size={18} weight="bold" className={cn('shrink-0 text-tint transition-opacity', d.goal !== goal && 'opacity-0')} />}
                />
              ))}
            </Group>

            {d.goal === 'own' && (
              <Labeled
                label="Tu mensaje"
                hint={
                  <span className="flex flex-wrap items-center gap-2 pt-0.5">
                    Se completan solos:
                    {['{nombre}', '{producto}'].map((t) => (
                      <button key={t} type="button" onClick={() => insert(t)} className="pressable h-8 rounded-full bg-fill-3 px-3 text-[13.5px] font-medium text-tint lg:h-6 lg:text-[12px]">{t}</button>
                    ))}
                  </span>
                }
              >
                <Textarea
                  ref={textRef}
                  rows={4}
                  maxLength={900}
                  aria-label="Tu mensaje"
                  value={d.text}
                  onChange={(e) => editor.patch({ text: e.target.value })}
                  placeholder="Hola {nombre}, ¿te guardo el {producto} para esta semana?"
                  autoFocus={desktop && !d.text}
                />
              </Labeled>
            )}

            {(d.goal !== 'own' || d.text.trim()) && (
              <Labeled label="Así le llega" hint={d.goal === 'own' ? undefined : aiOn ? 'Es un ejemplo: la IA lo escribe mirando cada charla.' : 'Sale con este texto. Con la IA prendida, cada uno se escribe mirando la charla.'}>
                <Chat className="flex justify-end px-3.5 py-4"><Bubble>{example}</Bubble></Chat>
              </Labeled>
            )}

            {d.hours >= NEAR_WINDOW && (
              <Labeled label="Si ya pasaron 24 horas">
                <Segmented
                  value={d.later}
                  onChange={(later) => editor.patch({ later })}
                  options={[{ value: 'phone', label: 'Desde tu teléfono' }, { value: 'template', label: 'Con plantilla' }]}
                />
                <p className="mt-2 px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
                  {d.later === 'phone'
                    ? 'Meta no deja escribir desde acá pasadas 24 horas del último mensaje del cliente. Te avisamos en Por responder y se abre tu WhatsApp con el texto listo: sale desde el número de ese teléfono.'
                    : 'En WhatsApp sale solo, con un texto que Meta haya aprobado antes. En Instagram no hay plantillas: se manda desde tu teléfono.'}
                </p>
              </Labeled>
            )}
            {d.later === 'template' && d.hours >= NEAR_WINDOW && (
              <>
                <div className="grid grid-cols-[1fr_7.5rem] gap-3">
                  <Field label="Nombre de la plantilla">
                    <Input
                      value={d.name}
                      onChange={(e) => editor.patch({ name: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_') })}
                      placeholder="seguimiento_1"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      autoComplete="off"
                    />
                  </Field>
                  <Field label="Idioma">
                    <Select value={d.language} onChange={(e) => editor.patch({ language: e.target.value })}>
                      {['es_AR', 'es', 'es_MX', 'es_ES', ...(['es_AR', 'es', 'es_MX', 'es_ES'].includes(d.language) ? [] : [d.language])].map((l) => <option key={l}>{l}</option>)}
                    </Select>
                  </Field>
                </div>
                <Field
                  label="Texto aprobado"
                  error={unknownVars(d.body) ? 'Sólo podemos completar {{1}} (el nombre) y {{2}} (el producto).' : undefined}
                  hint="Copialo igual que en el administrador de WhatsApp. {{1}} es el nombre y {{2}} el producto."
                >
                  <Textarea rows={3} maxLength={1024} value={d.body} onChange={(e) => editor.patch({ body: e.target.value })} placeholder="Hola {{1}}, ¿seguís buscando {{2}}?" />
                </Field>
                {d.body.trim() && !unknownVars(d.body) && (
                  <Chat className="flex justify-end px-3.5 py-4">
                    <Bubble>{renderTemplate(d.body.trim(), templateValues(d.body, EXAMPLE.firstName, EXAMPLE.product))}</Bubble>
                  </Chat>
                )}
              </>
            )}

            {d.index !== null && cfg.steps.length > 1 && <DeleteRow label="Quitar este toque" onClick={remove} />}
          </Fields>
        </form>
      ),
    }
  } else if (inside) {
    pane = {
      id: 'seguimientos',
      depth: 1,
      title: 'Seguimientos',
      leading: <BackButton onClick={() => setInside(false)} />,
      body: (
        <>
          {!isAdmin && <ReadOnlyNote />}
          <Fields locked={!isAdmin}>
            <Group footer="Se corta solo si la persona contesta o compra. No le escribe a quien dijo que no, ni por un reclamo.">
              <Row
                title="Seguimientos"
                subtitle={<Wrap>Si alguien no contesta, el bot le hace un toque.</Wrap>}
                right={<Switch checked={cfg.enabled} onChange={toggle} disabled={!isAdmin} label="Activar los seguimientos" />}
              />
            </Group>

            {!!s && s.people > 0 && (
              <section>
                <h3 className="t-section mb-2 px-4">Últimos 30 días</h3>
                <div className="grid grid-cols-3 gap-3 rounded-[22px] bg-surface-2 px-4 py-3.5">
                  <Stat label="Seguidos" value={num(s.people)} sub={plural(s.touches, 'toque', 'toques')} />
                  <Stat label="Volvieron" value={num(s.replied)} sub={`${Math.round((s.replied / s.people) * 100)} % escribió`} tone="green" />
                  <Stat label="Compraron" value={num(s.won)} sub={s.won_usd > 0 ? usd(Math.round(s.won_usd)) : 'Todavía ninguno'} />
                </div>
              </section>
            )}

            <Labeled label="Cómo salen">
              <Segmented
                value={cfg.mode}
                onChange={(mode) => void set({ mode })}
                options={[{ value: 'review', label: 'Con tu visto bueno' }, { value: 'auto', label: 'Solos' }]}
              />
              <p className="mt-2 px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
                {cfg.mode === 'review'
                  ? 'El bot escribe cada toque y te lo deja en Por responder. Sale cuando lo deslizás.'
                  : 'Salen sin que nadie los revise, dentro del horario de abajo. Los que Meta no deja mandar te aparecen en Por responder.'}
              </p>
            </Labeled>
            {cfg.mode === 'auto' && channels.isSuccess && !live && (
              <Note tone="warn" title="Todavía no hay ningún canal conectado">
                Hasta que conectes WhatsApp o Instagram en Ajustes → Canales, ningún toque sale solo: te aparecen en Por responder.
              </Note>
            )}

            <section>
              <h3 className="t-section mb-2 px-4">Los toques</h3>
              <Chat>
                <ol className="flex flex-col items-end gap-2 px-3.5 pt-4 pb-3.5">
                  <li className="flex w-full flex-col items-end">
                    <Bubble muted>¡Hola Sofía! El iPhone 17 Pro de 256 GB está USD 1.310. ¿Lo buscás en algún color?</Bubble>
                  </li>
                  {cfg.steps.map((step, i) => (
                    <li key={i} className="flex w-full flex-col items-end gap-2">
                      <span className="wa-date-chip self-center">Sin respuesta en {span(step.hours)}</span>
                      <button
                        type="button"
                        onClick={() => editor.start(toDraft(step, i))}
                        aria-label={`Editar el toque ${i + 1}: ${GOAL_LABEL[step.goal]}`}
                        className="pressable block max-w-[88%] rounded-[16px] text-left"
                      >
                        <Bubble className="!max-w-full">
                          <span className="mb-0.5 flex items-center gap-1.5 text-[12px] leading-4 font-semibold text-[var(--wa-accent-strong)]">
                            {step.goal === 'own' ? <ChatTeardropText size={13} weight="fill" /> : <Sparkle size={13} weight="fill" />}
                            <span className="min-w-0 flex-1">{GOAL_LABEL[step.goal]}</span>
                            {isAdmin && <PencilSimple size={13} weight="bold" className="ml-2 opacity-60" />}
                          </span>
                          {exampleOf(step, `paso${i}`)}
                          {step.hours >= 24 && (
                            <span className="mt-1 block text-[11.5px] leading-[15px] text-[var(--wa-meta-out)]">
                              {step.template ? `Plantilla «${step.template.name}»` : 'Pasaron 24 h: lo mandás desde tu teléfono'}
                            </span>
                          )}
                        </Bubble>
                      </button>
                    </li>
                  ))}
                  {isAdmin && cfg.steps.length < MAX_STEPS && (
                    <li className="flex w-full justify-center pt-1">
                      <button type="button" onClick={add} className="pressable flex h-9 items-center gap-1.5 rounded-full bg-[var(--wa-date-chip)] pr-4 pl-3 text-[14px] font-medium text-wa-accent shadow-[0_1px_0.5px_rgba(0,0,0,0.1)] lg:h-8 lg:text-[13px]">
                        <Plus size={14} weight="bold" /> Agregar un toque
                      </button>
                    </li>
                  )}
                </ol>
              </Chat>
              <p className="mt-2 px-4 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
                Las horas se cuentan desde tu último mensaje.{' '}
                {aiOn ? 'Los textos son ejemplos: la IA escribe cada uno mirando la charla.' : 'Salen con estos textos; con la IA prendida, cada uno se escribe mirando la charla.'}
                {isAdmin && org.settings.followups?.steps && JSON.stringify(cfg.steps) !== JSON.stringify(DEFAULT_STEPS) && (
                  <>
                    {' '}
                    <button type="button" onClick={() => void set({ steps: DEFAULT_STEPS })} className="pressable relative font-medium text-tint before:absolute before:-inset-x-2 before:-inset-y-3 before:content-['']">
                      Volver a los de fábrica
                    </button>
                  </>
                )}
              </p>
            </section>

            <section>
              <h3 className="t-section mb-2 px-4">A qué hora</h3>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Desde">
                  <Select value={cfg.from} onChange={(e) => { const from = Number(e.target.value); void set({ from, to: Math.max(cfg.to, from + 1) }) }}>
                    {Array.from({ length: 14 }, (_, i) => i + 8).map((h) => <option key={h} value={h}>{clock(h)}</option>)}
                    {(cfg.from < 8 || cfg.from > 21 || cfg.from % 1 > 0) && <option value={cfg.from}>{clock(cfg.from)}</option>}
                  </Select>
                </Field>
                <Field label="Hasta">
                  <Select value={cfg.to} onChange={(e) => void set({ to: Number(e.target.value) })}>
                    {Array.from({ length: 24 }, (_, i) => i + 1).filter((h) => h > cfg.from && h > 8).map((h) => <option key={h} value={h}>{clock(h)}</option>)}
                    {cfg.to % 1 > 0 && <option value={cfg.to}>{clock(cfg.to)}</option>}
                  </Select>
                </Field>
              </div>
              <Group className="mt-3">
                <Row title="También los domingos" right={<Switch checked={cfg.sundays} onChange={(sundays) => void set({ sundays })} disabled={!isAdmin} label="También los domingos" />} />
              </Group>
            </section>
          </Fields>
        </>
      ),
    }
  }

  return { row, pane, onSheetChange: editor.onSheetChange }
}
