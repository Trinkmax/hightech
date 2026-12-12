'use client'

// Ajustes → Equipo: quiénes entran a la organización y con qué rol. El dueño
// puede pasar a alguien de vendedor a administrador (y al revés). Invitar
// gente todavía no existe: se dice, y no se simula.

import { useState } from 'react'
import { UsersThree } from '@phosphor-icons/react'
import { useMembers, useOrg, useSession } from '@/lib/app/providers'
import { useSettingsActions } from '@/lib/data/settings'
import type { Membership, Role } from '@/lib/db/types'
import { Avatar } from '@/components/ui/bits'
import { Segmented } from '@/components/ui/controls'
import { Empty, Row } from '@/components/ui/list'
import { Sheet } from '@/components/ui/sheet'
import { useAction } from './forms'
import { ROLE_LABEL } from './labels'
import { BackButton, Group, Labeled, ListSkeleton, LoadError, NAV_SHEET, Note, Pane, Short, type SectionProps } from './parts'

const ORDER: Record<Role, number> = { owner: 0, admin: 1, seller: 2 }

const ROLE_HELP: Record<Role, string> = {
  owner: 'Creó la organización. Puede todo, y es el único que cambia roles.',
  admin: 'Cambia el dólar, los precios, los canales y el resto de los ajustes. También puede anular ventas.',
  seller: 'Chatea, vende y carga stock. Ve los ajustes, pero no los cambia.',
}

function memberName(m: Membership): string {
  return m.display_name?.trim() || m.email?.split('@')[0] || 'Sin nombre'
}

export function EquipoSheet({ open, onOpenChange }: SectionProps) {
  const { role } = useOrg()
  const { session } = useSession()
  const members = useMembers()
  const { setMemberRole } = useSettingsActions()
  const { busy, run } = useAction()
  const [selected, setSelected] = useState<string | null>(null)

  const isOwner = role === 'owner'
  const me = session?.user.id
  const list = (members.data ?? []).slice().sort((a, b) => ORDER[a.role] - ORDER[b.role] || a.created_at.localeCompare(b.created_at))
  const member = list.find((m) => m.user_id === selected) ?? null

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={member ? memberName(member) : 'Equipo'}
      leading={member ? <BackButton onClick={() => setSelected(null)} /> : undefined}
      tall
      className={NAV_SHEET}
    >
      <Pane id={member ? 'persona' : 'lista'} depth={member ? 1 : 0}>
        {member ? (
          <>
            <div className="flex flex-col items-center pt-2 text-center">
              <Avatar name={memberName(member)} size={76} />
              <p className="t-title2 mt-3">{memberName(member)}</p>
              {member.email && <p className="mt-0.5 text-[15px] leading-5 text-ink-2 lg:text-[13.5px]">{member.email}</p>}
            </div>
            <Labeled label="Rol" hint={ROLE_HELP[member.role]}>
              <Segmented<Role>
                value={member.role}
                onChange={(next) => {
                  if (busy) return
                  void run(() => setMemberRole(member.user_id, next), `Rol de ${memberName(member)}: ${ROLE_LABEL[next]}`)
                }}
                options={[
                  { value: 'admin', label: ROLE_LABEL.admin },
                  { value: 'seller', label: ROLE_LABEL.seller },
                ]}
              />
            </Labeled>
          </>
        ) : members.isPending ? (
          <ListSkeleton rows={3} />
        ) : members.isError ? (
          <LoadError error={members.error} onRetry={() => void members.refetch()} />
        ) : list.length === 0 ? (
          <Empty icon={<UsersThree size={30} />} title="Todavía no hay nadie" text="Acá vas a ver a las personas que entran a tu organización." />
        ) : (
          <>
            {!isOwner && <Note tone="lock">Sólo el dueño puede cambiar los roles.</Note>}
            <Group footer="Pronto vas a poder invitar personas a tu equipo desde acá.">
              {list.map((m) => {
                // El dueño cambia el rol de los demás; el suyo no se toca.
                const editable = isOwner && m.role !== 'owner'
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
            </Group>
          </>
        )}
      </Pane>
    </Sheet>
  )
}
