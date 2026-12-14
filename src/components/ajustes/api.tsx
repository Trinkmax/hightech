'use client'

// Ajustes → Claves de API. Una clave deja que otro sistema le mande datos a
// fonOS (un puente de WhatsApp que lee los grupos de los proveedores, una
// planilla, lo que sea). La clave completa se ve UNA sola vez, al crearla: en
// la base queda sólo su huella, así que acá nunca se guarda ni se vuelve a
// mostrar.

import { useId, useState, type FormEvent } from 'react'
import { Copy, Key } from '@phosphor-icons/react'
import { useNow } from '@/lib/app/now'
import { useOrg } from '@/lib/app/providers'
import { qk } from '@/lib/data/core'
import { useApiKeys, useCrud, useSettingsActions } from '@/lib/data/settings'
import type { ApiKey } from '@/lib/db/types'
import { FUNCTIONS_URL } from '@/lib/supabase/client'
import { timeAgo } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/field'
import { Empty, Row } from '@/components/ui/list'
import { Confirm, Sheet, useIsDesktop } from '@/components/ui/sheet'
import { EXIT_MS, useAction } from './forms'
import {
  AddRow, BackButton, copyText, CopyBox, Fields, Group, ListSkeleton, LoadError, NAV_SHEET, Note, Pane, ReadOnlyNote, SaveButton,
  type SectionProps,
} from './parts'

type View = 'lista' | 'nueva' | 'creada'

const ABOUT =
  'Una clave deja que otro sistema le mande datos a fonOS: por ejemplo, un puente de WhatsApp que lee las comunidades y los grupos de tus proveedores y carga sus listas solo (la primera de cada uno te preguntamos de quién es). Esos puentes no son oficiales y WhatsApp puede suspender el número que los usa: usá una línea aparte, nunca la del local.'

const EXAMPLES: { title: string; code: string }[] = [
  {
    title: 'Mandar la lista de un proveedor',
    code: `POST ${FUNCTIONS_URL}/fonos-ingest/price-list
Authorization: Bearer <clave>
Content-Type: application/json

{ "supplier_name": "Tecno Import", "text": "…" }`,
  },
  {
    title: 'Mandar un mensaje de una comunidad, un grupo o una difusión',
    code: `POST ${FUNCTIONS_URL}/fonos-ingest/message
Authorization: Bearer <clave>
Content-Type: application/json

{ "chat_id": "…", "text": "…" }`,
  },
]

export function ApiSheet({ open, onOpenChange }: SectionProps) {
  const { isAdmin } = useOrg()
  const keys = useApiKeys(isAdmin)
  const crud = useCrud<ApiKey>('api_keys', qk.apiKeys)
  const { createApiKey } = useSettingsActions()
  const creating = useAction()
  const revoking = useAction()
  const desktop = useIsDesktop()
  const now = useNow(60_000)
  const formId = useId()
  const [view, setView] = useState<View>('lista')
  const [name, setName] = useState('')
  // La clave recién creada: vive sólo mientras se muestra.
  const [fresh, setFresh] = useState<string | null>(null)
  const [revoke, setRevoke] = useState<ApiKey | null>(null)

  const active = (keys.data ?? []).filter((k) => !k.revoked_at)
  const valid = name.trim().length >= 2

  const create = async (e: FormEvent) => {
    e.preventDefault()
    if (!valid) return
    await creating.run(async () => {
      setFresh(await createApiKey(name.trim()))
      setName('')
      setView('creada')
    })
  }

  const done = () => {
    setFresh(null)
    setView('lista')
  }

  // Al cerrar la hoja la clave se suelta (cuando ya terminó de salir, para que no parpadee).
  const close = (next: boolean) => {
    if (!next && fresh) setTimeout(done, EXIT_MS)
    onOpenChange(next)
  }

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={close}
        title={view === 'nueva' ? 'Nueva clave' : view === 'creada' ? 'Tu clave nueva' : 'Claves de API'}
        leading={view === 'nueva' ? <BackButton onClick={() => setView('lista')} /> : undefined}
        footer={
          view === 'nueva' ? (
            <SaveButton form={formId} busy={creating.busy} disabled={!valid}>Crear clave</SaveButton>
          ) : view === 'creada' ? (
            <Button variant="gray" size="lg" block onClick={done}>Listo, ya la guardé</Button>
          ) : undefined
        }
        size="lg"
        tall
        className={NAV_SHEET}
      >
        <Pane id={view} depth={view === 'lista' ? 0 : view === 'nueva' ? 1 : 2}>
          {view === 'creada' && fresh ? (
            <>
              <Note tone="warn" title="Guardala ahora">
                Es la única vez que la vas a ver entera. Si la perdés, revocala y creá otra.
              </Note>
              <div className="rounded-[22px] bg-surface-2 p-4">
                <p className="t-section">Clave</p>
                <code className="mt-2 block font-mono text-[16px] leading-[24px] break-all text-ink select-all lg:text-[14px] lg:leading-[21px]">{fresh}</code>
              </div>
              <Button size="lg" block icon={<Copy size={19} weight="bold" />} onClick={() => void copyText(fresh, 'Clave copiada')}>
                Copiar clave
              </Button>
              <p className="px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
                Pegala en el sistema que quieras conectar, en el encabezado <span className="font-mono">Authorization: Bearer</span>.
              </p>
            </>
          ) : view === 'nueva' ? (
            <form id={formId} onSubmit={create}>
              <Fields>
                <Field label="¿Para qué la vas a usar?" hint="Un nombre para reconocerla después: así sabés cuál revocar.">
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Puente de WhatsApp de proveedores"
                    maxLength={60}
                    autoComplete="off"
                    enterKeyHint="done"
                    autoFocus={desktop}
                  />
                </Field>
              </Fields>
            </form>
          ) : (
            <>
              <p className="px-1 text-[15px] leading-[21px] text-ink-2 lg:text-[13.5px] lg:leading-[19px]">{ABOUT}</p>

              {!isAdmin ? (
                <ReadOnlyNote>Sólo el dueño o un administrador puede ver y crear claves.</ReadOnlyNote>
              ) : keys.isPending ? (
                <ListSkeleton rows={2} />
              ) : keys.isError ? (
                <LoadError error={keys.error} onRetry={() => void keys.refetch()} />
              ) : active.length === 0 ? (
                <Empty
                  className="py-8"
                  icon={<Key size={30} />}
                  title="Todavía no hay claves"
                  text="Creá una cuando quieras conectar otro sistema. La podés revocar cuando quieras."
                  action={<Button onClick={() => setView('nueva')}>Nueva clave</Button>}
                />
              ) : (
                <Group footer="Si una clave se filtró o ya no la usás, revocala: deja de funcionar al instante.">
                  {active.map((k) => (
                    <Row
                      key={k.id}
                      title={k.name}
                      subtitle={
                        <>
                          <span className="font-mono">{k.prefix}…</span> · {k.last_used_at ? `usada ${timeAgo(k.last_used_at, now)}` : 'sin usar todavía'}
                        </>
                      }
                      right={
                        <button
                          type="button"
                          onClick={() => setRevoke(k)}
                          className="pressable -mr-2 flex h-11 shrink-0 items-center rounded-full px-2 text-[15px] font-medium text-sys-red lg:h-8 lg:text-[13px]"
                        >
                          Revocar
                        </button>
                      }
                    />
                  ))}
                  <AddRow label="Nueva clave" onClick={() => setView('nueva')} />
                </Group>
              )}

              {isAdmin && (
                <section>
                  <h3 className="t-section mb-2 px-4">Cómo se usa</h3>
                  <div className="space-y-3">
                    {EXAMPLES.map((ex) => (
                      <div key={ex.title}>
                        <p className="mb-1.5 px-1 text-[13px] leading-[18px] font-medium text-ink-2 lg:text-[12px]">{ex.title}</p>
                        <CopyBox value={ex.code} label={`Copiar: ${ex.title.toLowerCase()}`} copied="Ejemplo copiado" pre />
                      </div>
                    ))}
                  </div>
                  <p className="mt-2 px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
                    Reemplazá <span className="font-mono">&lt;clave&gt;</span> por tu clave. Si el proveedor del nombre no existe, se crea solo.
                  </p>
                </section>
              )}
            </>
          )}
        </Pane>
      </Sheet>

      <Confirm
        open={!!revoke}
        onOpenChange={(v) => {
          if (!v) setRevoke(null)
        }}
        title={`¿Revocar «${revoke?.name ?? 'la clave'}»?`}
        message="Lo que la esté usando deja de funcionar al instante. No se puede deshacer."
        confirmLabel="Revocar"
        destructive
        loading={revoking.busy}
        onConfirm={async () => {
          if (!revoke) return
          await revoking.run(() => crud.update(revoke.id, { revoked_at: new Date().toISOString() }), 'Clave revocada')
          setRevoke(null)
        }}
      />
    </>
  )
}
