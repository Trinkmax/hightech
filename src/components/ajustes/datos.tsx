'use client'

// Ajustes → Datos: borrar los datos de ejemplo con los que se probó el sistema
// (sólo el dueño) y cerrar sesión. Las dos cosas se confirman antes.
//
// La advertencia dice exactamente lo que hace fonos.clear_org_data: además de
// chats, stock, ventas y proveedores, se lleva promos, automatizaciones y
// canales (los de ejemplo vienen así) y deja las cuentas en cero.

import { useState } from 'react'
import { useOrg, useSession } from '@/lib/app/providers'
import { useSettingsActions } from '@/lib/data/settings'
import { haptic } from '@/lib/haptics'
import { DEMO, supabase } from '@/lib/supabase/client'
import { Row } from '@/components/ui/list'
import { Confirm, Sheet } from '@/components/ui/sheet'
import { useAction } from './forms'
import { Group, type SectionProps } from './parts'

export function DatosSheet({ open, onOpenChange }: SectionProps) {
  const { org, role } = useOrg()
  const { session } = useSession()
  const { clearOrgData } = useSettingsActions()
  const clearing = useAction()
  const [asking, setAsking] = useState<'borrar' | 'salir' | null>(null)
  const isOwner = role === 'owner'

  const signOut = async () => {
    setAsking(null)
    // Primero se cierra la hoja: salir desmonta toda la app.
    onOpenChange(false)
    await supabase.auth.signOut()
  }

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange} title="Datos" size="sm">
        <div className="space-y-6 pt-1 pb-2">
          <Group
            title="Datos de ejemplo"
            footer={
              isOwner
                ? 'Para cuando termines de probar y quieras arrancar con lo tuyo. Se conservan las cuotas, las etiquetas, las respuestas rápidas y los ajustes.'
                : 'Sólo el dueño puede borrar los datos de ejemplo.'
            }
          >
            <Row
              destructive
              title="Borrar los datos de ejemplo"
              disabled={!isOwner}
              chevron={false}
              onClick={() => {
                haptic('warning')
                setAsking('borrar')
              }}
            />
          </Group>

          <Group title="Sesión" footer={session?.user.email ? `Entraste como ${session.user.email}.` : undefined}>
            <Row destructive title={DEMO ? 'Salir de la demo' : 'Cerrar sesión'} chevron={false} onClick={() => setAsking('salir')} />
          </Group>
        </div>
      </Sheet>

      <Confirm
        open={asking === 'borrar'}
        onOpenChange={(v) => {
          if (!v) setAsking(null)
        }}
        title="¿Borrar los datos de ejemplo?"
        message={
          <>
            Se borran de <b className="font-semibold text-ink">{org.name}</b> los chats y contactos, el stock, las ventas, los proveedores con
            sus listas, los movimientos, las promos, las automatizaciones y los canales conectados. Las cuentas quedan en cero. Se
            conservan las cuotas, las etiquetas, las respuestas rápidas y los ajustes. No se puede deshacer.
          </>
        }
        confirmLabel="Borrar"
        destructive
        loading={clearing.busy}
        onConfirm={async () => {
          const ok = await clearing.run(() => clearOrgData(), 'Listo: los datos de ejemplo se borraron')
          setAsking(null)
          if (ok) onOpenChange(false)
        }}
      />

      <Confirm
        open={asking === 'salir'}
        onOpenChange={(v) => {
          if (!v) setAsking(null)
        }}
        title={DEMO ? '¿Salir de la demo?' : '¿Cerrar sesión?'}
        message={DEMO ? 'Los datos de ejemplo se pierden: no se guardaron en ningún lado.' : 'Para volver a entrar vas a necesitar tu mail y tu contraseña.'}
        confirmLabel={DEMO ? 'Salir' : 'Cerrar sesión'}
        destructive
        onConfirm={() => void signOut()}
      />
    </>
  )
}
