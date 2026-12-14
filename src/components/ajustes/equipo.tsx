'use client'

// Ajustes → Equipo: quiénes entran a la organización y con qué rol. No se
// mandan invitaciones: la persona crea su cuenta en fonOS y acá se la suma por
// su mail. Las reglas las cuida la base (add_member y guard_memberships); la
// pantalla sólo muestra lo que cada uno puede hacer:
//  · El dueño suma, saca y cambia roles.
//  · Un administrador suma y saca vendedores.

import { useId, useState, type FormEvent } from 'react'
import { UserPlus, UsersThree } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useMembers, useOrg, useSession } from '@/lib/app/providers'
import { useSettingsActions } from '@/lib/data/settings'
import type { Membership, Role } from '@/lib/db/types'
import { haptic } from '@/lib/haptics'
import { errorMessage } from '@/lib/supabase/client'
import { Avatar } from '@/components/ui/bits'
import { Segmented } from '@/components/ui/controls'
import { Field, Input } from '@/components/ui/field'
import { Empty, Row } from '@/components/ui/list'
import { Confirm, Sheet, useIsDesktop } from '@/components/ui/sheet'
import { useAction } from './forms'
import { ROLE_LABEL } from './labels'
import {
  BackButton, CopyBox, DeleteRow, Fields, Group, Labeled, ListSkeleton, LoadError, NAV_SHEET, Note, Pane, SaveButton, Short,
  type SectionProps,
} from './parts'

const ORDER: Record<Role, number> = { owner: 0, admin: 1, seller: 2 }

const ROLE_HELP: Record<Role, string> = {
  owner: 'Creó la organización. Puede todo, y es el único que cambia roles.',
  admin: 'Cambia el dólar, los precios, los canales y el resto de los ajustes. También puede anular ventas y sumar vendedores.',
  seller: 'Chatea, vende y carga stock. Ve los ajustes, pero no los cambia.',
}

const ROLE_OPTIONS: { value: Role; label: string }[] = [
  { value: 'admin', label: ROLE_LABEL.admin },
  { value: 'seller', label: ROLE_LABEL.seller },
]

const MAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

function memberName(m: Pick<Membership, 'display_name' | 'email'>): string {
  return m.display_name?.trim() || m.email?.split('@')[0] || 'Sin nombre'
}

/** El formulario para sumar a alguien. El error queda escrito abajo del mail: dice qué hacer y un aviso se iría antes. */
function AddPerson({ formId, canAdmin, busy, onBusy, onMail, onDone }: {
  formId: string
  /** Sólo el dueño suma administradores. */
  canAdmin: boolean
  busy: boolean
  onBusy: (busy: boolean) => void
  onMail: (valid: boolean) => void
  onDone: () => void
}) {
  const { addMember } = useSettingsActions()
  const desktop = useIsDesktop()
  const [mail, setMail] = useState('')
  const [role, setRole] = useState<Role>('seller')
  const [problem, setProblem] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !MAIL.test(mail.trim())) return
    setProblem(null)
    onBusy(true)
    try {
      const added = await addMember(mail.trim(), role)
      haptic('success')
      toast.success(`${memberName(added)} ya es parte del equipo`)
      onDone()
    } catch (err) {
      haptic('warning')
      setProblem(errorMessage(err))
    } finally {
      onBusy(false)
    }
  }

  return (
    <form id={formId} onSubmit={submit}>
      <Fields>
        <Field label="Su mail" error={problem} hint="El mismo con el que entra a fonOS.">
          <Input
            type="email"
            inputMode="email"
            autoCapitalize="none"
            autoComplete="off"
            enterKeyHint="done"
            placeholder="vendedor@tulocal.com"
            value={mail}
            onChange={(e) => {
              setMail(e.target.value)
              setProblem(null)
              onMail(MAIL.test(e.target.value.trim()))
            }}
            autoFocus={desktop}
          />
        </Field>
        {canAdmin ? (
          <Labeled label="Rol" hint={ROLE_HELP[role]}>
            <Segmented<Role> value={role} onChange={setRole} options={ROLE_OPTIONS} />
          </Labeled>
        ) : (
          <Note tone="lock">Entra como vendedor. Sólo el dueño puede sumar administradores.</Note>
        )}
        <Labeled
          label="¿Todavía no tiene cuenta?"
          hint="Mandale este link para que toque «Crear cuenta». No tiene que crear un local: cuando termine, la sumás acá con su mail."
        >
          <CopyBox value={`${window.location.origin}/login`} label="Copiar el link" copied="Link copiado" />
        </Labeled>
      </Fields>
    </form>
  )
}

export function EquipoSheet({ open, onOpenChange }: SectionProps) {
  const { role, isAdmin } = useOrg()
  const { session } = useSession()
  const members = useMembers()
  const { setMemberRole, removeMember } = useSettingsActions()
  const { busy, run } = useAction()
  const removing = useAction()
  const formId = useId()
  const [selected, setSelected] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [sending, setSending] = useState(false)
  const [mailOk, setMailOk] = useState(false)
  const [asking, setAsking] = useState(false)

  const isOwner = role === 'owner'
  const me = session?.user.id
  const list = (members.data ?? []).slice().sort((a, b) => ORDER[a.role] - ORDER[b.role] || a.created_at.localeCompare(b.created_at))
  const member = list.find((m) => m.user_id === selected) ?? null

  const startAdding = () => {
    setMailOk(false)
    setAdding(true)
  }

  return (
    <>
      <Sheet
        open={open}
        onOpenChange={onOpenChange}
        title={adding ? 'Sumar a alguien' : member ? memberName(member) : 'Equipo'}
        leading={adding || member ? <BackButton onClick={() => (adding ? setAdding(false) : setSelected(null))} /> : undefined}
        footer={adding ? <SaveButton form={formId} busy={sending} disabled={!mailOk}>Sumar al equipo</SaveButton> : undefined}
        tall
        className={NAV_SHEET}
      >
        <Pane id={adding ? 'sumar' : member ? 'persona' : 'lista'} depth={adding || member ? 1 : 0}>
          {adding ? (
            <AddPerson
              formId={formId}
              canAdmin={isOwner}
              busy={sending}
              onBusy={setSending}
              onMail={setMailOk}
              onDone={() => setAdding(false)}
            />
          ) : member ? (
            <>
              <div className="flex flex-col items-center pt-2 text-center">
                <Avatar name={memberName(member)} size={76} />
                <p className="t-title2 mt-3">{memberName(member)}</p>
                {member.email && <p className="mt-0.5 text-[15px] leading-5 text-ink-2 lg:text-[13.5px]">{member.email}</p>}
              </div>
              {isOwner && (
                <Labeled label="Rol" hint={ROLE_HELP[member.role]}>
                  <Segmented<Role>
                    value={member.role}
                    onChange={(next) => {
                      if (busy) return
                      void run(() => setMemberRole(member.user_id, next), `Rol de ${memberName(member)}: ${ROLE_LABEL[next]}`)
                    }}
                    options={ROLE_OPTIONS}
                  />
                </Labeled>
              )}
              <DeleteRow label="Sacar del equipo" onClick={() => setAsking(true)} />
            </>
          ) : members.isPending ? (
            <ListSkeleton rows={3} />
          ) : members.isError ? (
            <LoadError error={members.error} onRetry={() => void members.refetch()} />
          ) : list.length === 0 ? (
            <Empty icon={<UsersThree size={30} />} title="Todavía no hay nadie" text="Acá vas a ver a las personas que entran a tu organización." />
          ) : (
            <>
              {!isOwner && (
                <Note tone="lock">
                  {isAdmin ? 'Podés sumar y sacar vendedores. Los roles los cambia el dueño.' : 'Sólo el dueño o un administrador puede sumar gente.'}
                </Note>
              )}
              <Group footer={isAdmin ? 'Cada persona entra con su propia cuenta: así se sabe quién vendió y quién contestó cada chat.' : undefined}>
                {list.map((m) => {
                  // Al dueño no se lo toca desde acá, y un administrador sólo maneja vendedores.
                  const editable = m.user_id !== me && (isOwner ? m.role !== 'owner' : isAdmin && m.role === 'seller')
                  return (
                    <Row
                      key={m.user_id}
                      icon={<Avatar name={memberName(m)} size={38} />}
                      inset={66}
                      title={
                        <>
                          {memberName(m)}
                          {m.user_id === me && <span className="text-ink-3"> · vos</span>}
                        </>
                      }
                      subtitle={m.email ?? undefined}
                      value={<Short mobile={m.role === 'admin' ? 'Admin' : ROLE_LABEL[m.role]}>{ROLE_LABEL[m.role]}</Short>}
                      onClick={editable ? () => setSelected(m.user_id) : undefined}
                    />
                  )
                })}
                {isAdmin && (
                  // Como AddRow, pero alineada con las fotos, que son más anchas que un ícono.
                  <Row
                    icon={<span className="grid h-[30px] w-[38px] place-items-center text-tint"><UserPlus size={22} weight="bold" /></span>}
                    inset={66}
                    title={<span className="font-medium text-tint">Sumar a alguien</span>}
                    onClick={startAdding}
                    chevron={false}
                  />
                )}
              </Group>
            </>
          )}
        </Pane>
      </Sheet>

      <Confirm
        open={asking}
        onOpenChange={setAsking}
        title={`¿Sacar a ${member ? memberName(member) : 'esta persona'}?`}
        message="Deja de ver los chats, el stock y las ventas. Lo que ya vendió y contestó queda guardado."
        confirmLabel="Sacar"
        destructive
        loading={removing.busy}
        onConfirm={async () => {
          if (!member) return
          const ok = await removing.run(() => removeMember(member.user_id), `${memberName(member)} ya no es parte del equipo`)
          setAsking(false)
          if (ok) setSelected(null)
        }}
      />
    </>
  )
}
