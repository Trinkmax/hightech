'use client'

// Ajustes → Respuestas rápidas: los mensajes que se repiten todo el día. En un
// chat se insertan escribiendo «/» y el atajo.

import { useState } from 'react'
import { ChatTeardropText } from '@phosphor-icons/react'
import { useOrg } from '@/lib/app/providers'
import { qk, useQuickReplies } from '@/lib/data/core'
import { newId, useCrud } from '@/lib/data/settings'
import type { QuickReply } from '@/lib/db/types'
import { fold } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Field, Input, Textarea } from '@/components/ui/field'
import { Empty, Row } from '@/components/ui/list'
import { Confirm, Sheet, useIsDesktop } from '@/components/ui/sheet'
import { useAction, useEditor } from './forms'
import {
  AddRow, BackButton, DeleteRow, Fields, Group, ListSkeleton, LoadError, NAV_SHEET, Pane, ReadOnlyNote, SaveButton, type SectionProps,
} from './parts'

interface Draft {
  id: string | null
  title: string
  shortcut: string
  body: string
}

/** «/Hola Qué tal» → «hola-que-tal»: sin barra, espacios ni acentos, para que se tipee rápido. */
const cleanShortcut = (text: string) => fold(text).replace(/^\/+/, '').replace(/\s+/g, '-').replace(/[^a-z0-9_-]/g, '').slice(0, 24)

export function RespuestasSheet({ open, onOpenChange }: SectionProps) {
  const { orgId, isAdmin } = useOrg()
  const replies = useQuickReplies()
  const crud = useCrud<QuickReply>('quick_replies', qk.quickReplies)
  const desktop = useIsDesktop()
  const removing = useAction()
  const [asking, setAsking] = useState(false)
  const list = replies.data ?? []

  const taken = (d: Draft) => !!d.shortcut && list.some((r) => r.id !== d.id && r.shortcut === d.shortcut)
  const editor = useEditor<Draft>({
    valid: (d) => d.title.trim().length > 0 && d.body.trim().length > 0 && !taken(d),
    save: async (d) => {
      const row = { title: d.title.trim(), shortcut: d.shortcut || null, body: d.body.trim() }
      if (d.id) await crud.update(d.id, row)
      else {
        const sort = Math.max(0, ...list.map((r) => r.sort)) + 1
        await crud.create({ id: newId(), org_id: orgId, ...row, sort })
      }
    },
    saved: 'Respuesta guardada',
    what: 'la respuesta',
    onOpenChange,
  })
  const d = editor.draft
  const add = () => editor.start({ id: null, title: '', shortcut: '', body: '' }, true)

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={editor.onSheetChange}
        title={d ? (editor.isNew ? 'Nueva respuesta' : 'Editar respuesta') : 'Respuestas rápidas'}
        leading={d ? <BackButton onClick={editor.back} /> : undefined}
        footer={d ? <SaveButton form={editor.formId} busy={editor.busy} disabled={!editor.canSave} /> : undefined}
        tall
        className={NAV_SHEET}
      >
        <Pane id={d ? 'respuesta' : 'lista'} depth={d ? 1 : 0}>
          {d ? (
            <form id={editor.formId} onSubmit={editor.submit}>
              <Fields>
                <Field label="Título" hint="Para encontrarla: no se le manda al cliente.">
                  <Input
                    value={d.title}
                    onChange={(e) => editor.patch({ title: e.target.value })}
                    placeholder="Formas de pago"
                    maxLength={60}
                    autoComplete="off"
                    autoFocus={desktop && editor.isNew}
                  />
                </Field>
                <Field
                  label="Atajo"
                  optional
                  error={taken(d) ? 'Ya hay otra respuesta con ese atajo.' : undefined}
                  hint={d.shortcut ? `En el chat, escribí /${d.shortcut} para usarla.` : 'Una palabra corta para insertarla desde el chat.'}
                >
                  <span className="relative block">
                    <span aria-hidden className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 font-medium text-ink-2 lg:left-3">/</span>
                    <Input
                      value={d.shortcut}
                      onChange={(e) => editor.patch({ shortcut: cleanShortcut(e.target.value) })}
                      placeholder="pago"
                      autoComplete="off"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      className="pl-7 lg:pl-6"
                    />
                  </span>
                </Field>
                <Field label="Mensaje">
                  <Textarea
                    value={d.body}
                    onChange={(e) => editor.patch({ body: e.target.value })}
                    rows={5}
                    maxLength={1000}
                    placeholder="Podés pagar en efectivo (dólares o pesos al cambio del día), por transferencia o con tarjeta en cuotas."
                  />
                </Field>
                {d.id && <DeleteRow label="Eliminar respuesta" onClick={() => setAsking(true)} />}
              </Fields>
            </form>
          ) : replies.isPending ? (
            <ListSkeleton />
          ) : replies.isError ? (
            <LoadError error={replies.error} onRetry={() => void replies.refetch()} />
          ) : list.length === 0 ? (
            <Empty
              icon={<ChatTeardropText size={30} />}
              title="Todavía no hay respuestas"
              text="Guardá lo que contestás todos los días (horarios, formas de pago, garantía) y mandalo con dos toques."
              action={isAdmin ? <Button onClick={add}>Crear respuesta</Button> : undefined}
            />
          ) : (
            <>
              {!isAdmin && <ReadOnlyNote />}
              <Group footer="En un chat, escribí «/» y el atajo para usarla sin tipear todo de nuevo.">
                {list.map((r) => (
                  <Row
                    key={r.id}
                    title={r.title}
                    subtitle={r.body}
                    // El atajo largo se corta él, no el título.
                    value={r.shortcut ? <span className="inline-block max-w-[104px] truncate align-bottom sm:max-w-none">/{r.shortcut}</span> : undefined}
                    chevron={isAdmin}
                    onClick={isAdmin ? () => editor.start({ id: r.id, title: r.title, shortcut: r.shortcut ?? '', body: r.body }) : undefined}
                  />
                ))}
                {isAdmin && <AddRow label="Crear respuesta" onClick={add} />}
              </Group>
            </>
          )}
        </Pane>
      </Sheet>

      <Confirm
        open={asking}
        onOpenChange={setAsking}
        title={`¿Eliminar «${d?.title || 'la respuesta'}»?`}
        message="Los mensajes que ya mandaste con ella no cambian."
        confirmLabel="Eliminar"
        destructive
        loading={removing.busy}
        onConfirm={async () => {
          if (!d?.id) return
          const ok = await removing.run(() => crud.remove(d.id as string), 'Respuesta eliminada')
          setAsking(false)
          if (ok) editor.stop()
        }}
      />
    </>
  )
}
