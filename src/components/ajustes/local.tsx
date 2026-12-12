'use client'

// Ajustes → Datos del local: lo que un cliente pregunta siempre (dónde están,
// cuándo abren, cómo se paga). La IA responde con esto, así que se escribe como
// se lo dirías a un cliente.

import { useOrg } from '@/lib/app/providers'
import type { BusinessSettings } from '@/lib/db/types'
import { Field, Input, Textarea } from '@/components/ui/field'
import { Sheet } from '@/components/ui/sheet'
import { useSettingsForm } from './forms'
import { Fields, ReadOnlyNote, SaveButton, type SectionProps } from './parts'

type Key = keyof BusinessSettings
type Draft = Record<Key, string>

const KEYS: Key[] = ['address', 'hours', 'shipping', 'warranty', 'payment', 'notes', 'phone', 'instagram']

/** Los que un cliente pregunta casi siempre: son los que cuentan para «Completo». */
export const LOCAL_MAIN: Key[] = ['address', 'hours', 'shipping', 'warranty', 'payment']

export function LocalSheet({ open, onOpenChange }: SectionProps) {
  const { org, isAdmin, updateSettings } = useOrg()

  const form = useSettingsForm<Draft>({
    initial: () => {
      const b = org.settings.business ?? {}
      return Object.fromEntries(KEYS.map((k) => [k, b[k] ?? ''])) as Draft
    },
    save: (d) =>
      updateSettings({ business: Object.fromEntries(KEYS.map((k) => [k, d[k].trim()])) as BusinessSettings }),
    saved: 'Datos del local guardados',
    what: 'los datos del local',
    canEdit: isAdmin,
    onOpenChange,
  })
  const d = form.draft
  const set = (k: Key) => (e: { target: { value: string } }) => form.patch({ [k]: e.target.value } as Partial<Draft>)

  return (
    <Sheet
      open={open}
      onOpenChange={form.onSheetChange}
      title="Datos del local"
      description="La IA usa estos datos para responderles a tus clientes."
      tall
      footer={isAdmin ? <SaveButton form={form.formId} busy={form.busy} disabled={!form.canSave} /> : undefined}
    >
      <form id={form.formId} onSubmit={form.submit} className="pt-1 pb-4">
        <Fields locked={!isAdmin}>
          {!isAdmin && <ReadOnlyNote />}
          <Field label="Dirección">
            <Input value={d.address} onChange={set('address')} placeholder="Av. Colón 1234, local 5, Córdoba" autoComplete="street-address" maxLength={200} />
          </Field>
          <Field label="Horarios">
            <Input value={d.hours} onChange={set('hours')} placeholder="Lunes a sábado de 10 a 20 h" autoComplete="off" maxLength={200} />
          </Field>
          <Field label="Envíos">
            <Textarea value={d.shipping} onChange={set('shipping')} rows={2} placeholder="Retiro en el local o envío a todo el país." maxLength={600} />
          </Field>
          <Field label="Garantía">
            <Textarea value={d.warranty} onChange={set('warranty')} rows={2} placeholder="Sellados: 1 año de garantía oficial Apple. Usados: 3 meses con nosotros." maxLength={600} />
          </Field>
          <Field label="Formas de pago">
            <Textarea value={d.payment} onChange={set('payment')} rows={2} placeholder="Efectivo en dólares o pesos, transferencia y tarjeta en cuotas." maxLength={600} />
          </Field>
          <Field label="Otros datos" optional hint="Lo que quieras que sepan: estacionamiento, reservas con seña, si toman equipos en parte de pago…">
            <Textarea value={d.notes} onChange={set('notes')} rows={3} maxLength={600} />
          </Field>
          <div className="grid gap-5 lg:grid-cols-2 lg:gap-3">
            <Field label="Teléfono" optional>
              <Input value={d.phone} onChange={set('phone')} placeholder="+54 9 351 555-0100" type="tel" inputMode="tel" autoComplete="tel" maxLength={40} />
            </Field>
            <Field label="Instagram" optional>
              <Input value={d.instagram} onChange={set('instagram')} placeholder="@tulocal" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={60} />
            </Field>
          </div>
        </Fields>
      </form>
    </Sheet>
  )
}
