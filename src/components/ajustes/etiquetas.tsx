'use client'

// Ajustes → Etiquetas: los rótulos de color de las conversaciones. Las que
// vienen de fábrica tienen una clave interna (slug) con la que la IA las
// reconoce y las pone sola; se les puede cambiar el nombre y el color.

import { useState } from 'react'
import { Check, Sparkle, Tag as TagIcon } from '@phosphor-icons/react'
import { useOrg } from '@/lib/app/providers'
import { qk, useTags } from '@/lib/data/core'
import { newId, useAutomations, useCrud } from '@/lib/data/settings'
import type { SysColor, Tag } from '@/lib/db/types'
import { haptic } from '@/lib/haptics'
import { fold } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Pill } from '@/components/ui/controls'
import { Field, Input } from '@/components/ui/field'
import { Empty, Row } from '@/components/ui/list'
import { Confirm, Sheet, useIsDesktop } from '@/components/ui/sheet'
import { useAction, useEditor } from './forms'
import { SYS_COLORS } from './labels'
import {
  AddRow, BackButton, DeleteRow, Fields, Group, Labeled, ListSkeleton, LoadError, NAV_SHEET, Note, Pane, ReadOnlyNote, SaveButton,
  type SectionProps,
} from './parts'

interface Draft {
  id: string | null
  name: string
  color: SysColor
  slug: string | null
}

function Dot({ color }: { color: string }) {
  return (
    <span className="grid size-[30px] place-items-center">
      <span className="size-3.5 rounded-full" style={{ background: `var(--${color})` }} />
    </span>
  )
}

function Swatches({ value, onChange }: { value: SysColor; onChange: (c: SysColor) => void }) {
  return (
    <div role="radiogroup" aria-label="Color" className="grid grid-cols-7 justify-items-center gap-y-1">
      {SYS_COLORS.map((c) => {
        const on = c.value === value
        return (
          <button
            key={c.value}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={c.label}
            title={c.label}
            onClick={() => {
              if (!on) haptic('soft')
              onChange(c.value)
            }}
            className="pressable grid size-11 place-items-center rounded-full"
          >
            <span
              className="grid size-8 place-items-center rounded-full text-white transition-shadow duration-200 ease-[var(--ease-out)]"
              style={{
                background: `var(--${c.value})`,
                // El aro del elegido: un anillo del mismo color, separado por el fondo de la hoja.
                boxShadow: on ? `0 0 0 2.5px var(--surface), 0 0 0 5px var(--${c.value})` : undefined,
              }}
            >
              {on && <Check size={15} weight="bold" className="animate-pop" />}
            </span>
          </button>
        )
      })}
    </div>
  )
}

export function EtiquetasSheet({ open, onOpenChange }: SectionProps) {
  const { orgId, isAdmin } = useOrg()
  const tags = useTags()
  const automations = useAutomations()
  const crud = useCrud<Tag>('tags', qk.tags)
  const desktop = useIsDesktop()
  const removing = useAction()
  const [asking, setAsking] = useState(false)
  const list = tags.data ?? []

  const taken = (d: Draft) => list.some((t) => t.id !== d.id && fold(t.name.trim()) === fold(d.name.trim()))
  const editor = useEditor<Draft>({
    valid: (d) => d.name.trim().length > 0 && !taken(d),
    save: async (d) => {
      const name = d.name.trim()
      if (d.id) await crud.update(d.id, { name, color: d.color })
      else {
        const sort = Math.max(0, ...list.map((t) => t.sort)) + 1
        await crud.create({ id: newId(), org_id: orgId, name, color: d.color, slug: null, sort })
      }
    },
    saved: 'Etiqueta guardada',
    what: 'la etiqueta',
    onOpenChange,
  })
  const d = editor.draft

  const add = () => {
    // Arranca con un color que todavía no se usó, si queda alguno.
    const free = SYS_COLORS.find((c) => !list.some((t) => t.color === c.value))
    editor.start({ id: null, name: '', color: free?.value ?? 'blue', slug: null }, true)
  }

  // Si una automatización la usa, se avisa antes de borrarla.
  const usedBy = d?.id
    ? (automations.data ?? []).filter((a) => (a.actions ?? []).some((x) => x.type === 'tag' && x.tag_id === d.id)).map((a) => a.name)
    : []

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={editor.onSheetChange}
        title={d ? (editor.isNew ? 'Nueva etiqueta' : 'Editar etiqueta') : 'Etiquetas'}
        leading={d ? <BackButton onClick={editor.back} /> : undefined}
        footer={d ? <SaveButton form={editor.formId} busy={editor.busy} disabled={!editor.canSave} /> : undefined}
        tall
        className={NAV_SHEET}
      >
        <Pane id={d ? 'etiqueta' : 'lista'} depth={d ? 1 : 0}>
          {d ? (
            <form id={editor.formId} onSubmit={editor.submit}>
              <Fields>
                {/* Tal cual se ve en un chat: mismo tamaño, mismo color. */}
                <div className="flex min-h-[68px] items-center justify-center rounded-[22px] bg-surface-2 px-4">
                  <Pill color={d.color} dot className="max-w-full">
                    <span className="truncate">{d.name.trim() || 'Así se va a ver'}</span>
                  </Pill>
                </div>
                <Field label="Nombre" error={d.name.trim() && taken(d) ? 'Ya hay una etiqueta con ese nombre.' : undefined}>
                  <Input
                    value={d.name}
                    onChange={(e) => editor.patch({ name: e.target.value })}
                    placeholder="Cliente frecuente"
                    maxLength={40}
                    autoComplete="off"
                    enterKeyHint="done"
                    autoFocus={desktop && editor.isNew}
                  />
                </Field>
                <Labeled label="Color">
                  <Swatches value={d.color} onChange={(color) => editor.patch({ color })} />
                </Labeled>
                {d.slug && (
                  <Note tone="info">
                    La IA pone esta etiqueta sola cuando reconoce el tema. Podés cambiarle el nombre y el color sin que deje de hacerlo.
                  </Note>
                )}
                {d.id && <DeleteRow label="Eliminar etiqueta" onClick={() => setAsking(true)} />}
              </Fields>
            </form>
          ) : tags.isPending ? (
            <ListSkeleton rows={5} />
          ) : tags.isError ? (
            <LoadError error={tags.error} onRetry={() => void tags.refetch()} />
          ) : list.length === 0 ? (
            <Empty
              icon={<TagIcon size={30} />}
              title="Todavía no hay etiquetas"
              text="Sirven para ordenar los chats: quién quiere comprar, quién pidió precio, a quién hay que volver a escribirle."
              action={isAdmin ? <Button onClick={add}>Crear etiqueta</Button> : undefined}
            />
          ) : (
            <>
              {!isAdmin && <ReadOnlyNote />}
              <Group
                footer={
                  <>
                    <Sparkle size={12} weight="fill" className="mr-1 inline align-[-1px] text-sys-purple" />
                    Las marcadas las pone la IA sola cuando reconoce de qué trata la conversación. Las demás las ponés vos desde el chat.
                  </>
                }
              >
                {list.map((t) => (
                  <Row
                    key={t.id}
                    icon={<Dot color={t.color} />}
                    title={t.name}
                    right={t.slug ? <Sparkle size={16} weight="fill" className="shrink-0 text-sys-purple" aria-label="La pone la IA" /> : undefined}
                    chevron={isAdmin}
                    onClick={isAdmin ? () => editor.start({ id: t.id, name: t.name, color: t.color, slug: t.slug }) : undefined}
                  />
                ))}
                {isAdmin && <AddRow label="Crear etiqueta" onClick={add} icon={<span className="size-[30px]" />} />}
              </Group>
            </>
          )}
        </Pane>
      </Sheet>

      <Confirm
        open={asking}
        onOpenChange={setAsking}
        title={`¿Eliminar «${d?.name || 'la etiqueta'}»?`}
        message={
          <>
            Se quita de todas las conversaciones que la tienen.
            {d?.slug && ' La IA la usa para clasificar: va a dejar de hacerlo.'}
            {usedBy.length > 0 && ` La usa la automatización «${usedBy[0]}»${usedBy.length > 1 ? ` y ${usedBy.length - 1} más` : ''}: va a dejar de etiquetar.`}
          </>
        }
        confirmLabel="Eliminar"
        destructive
        loading={removing.busy}
        onConfirm={async () => {
          if (!d?.id) return
          const ok = await removing.run(() => crud.remove(d.id as string), 'Etiqueta eliminada')
          setAsking(false)
          if (ok) editor.stop()
        }}
      />
    </>
  )
}
