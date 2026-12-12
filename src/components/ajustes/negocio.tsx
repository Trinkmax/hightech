'use client'

// Ajustes → Organización: el nombre del local.

import { useOrg } from '@/lib/app/providers'
import { useSettingsActions } from '@/lib/data/settings'
import { Field, Input } from '@/components/ui/field'
import { Sheet, useIsDesktop } from '@/components/ui/sheet'
import { useSettingsForm } from './forms'
import { Fields, ReadOnlyNote, SaveButton, type SectionProps } from './parts'

export function NegocioSheet({ open, onOpenChange }: SectionProps) {
  const { org, isAdmin } = useOrg()
  const { renameOrg } = useSettingsActions()
  const desktop = useIsDesktop()

  const form = useSettingsForm({
    initial: () => ({ name: org.name }),
    valid: (d) => {
      const name = d.name.trim()
      return name.length >= 2 && name.length <= 80 && name !== org.name
    },
    save: (d) => renameOrg(d.name.trim()),
    saved: 'Nombre actualizado',
    what: 'el nombre',
    canEdit: isAdmin,
    onOpenChange,
  })
  const tooShort = form.dirty && form.draft.name.trim().length < 2

  return (
    <Sheet
      open={open}
      onOpenChange={form.onSheetChange}
      title="Organización"
      size="sm"
      footer={isAdmin ? <SaveButton form={form.formId} busy={form.busy} disabled={!form.canSave} /> : undefined}
    >
      <form id={form.formId} onSubmit={form.submit} className="pt-1 pb-4">
        <Fields locked={!isAdmin}>
          {!isAdmin && <ReadOnlyNote />}
          <Field
            label="Nombre del local"
            error={tooShort ? 'Tiene que tener al menos 2 letras.' : undefined}
            hint="Así lo ve tu equipo, y así lo nombra la IA cuando les responde a tus clientes."
          >
            <Input
              value={form.draft.name}
              onChange={(e) => form.patch({ name: e.target.value })}
              placeholder="HighTech"
              maxLength={80}
              autoComplete="organization"
              autoCapitalize="words"
              enterKeyHint="done"
              autoFocus={desktop && isAdmin}
            />
          </Field>
        </Fields>
      </form>
    </Sheet>
  )
}
