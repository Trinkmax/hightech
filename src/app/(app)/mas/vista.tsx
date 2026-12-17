'use client'

// Más: la quinta pestaña del celular. Quién sos y en qué organización estás, el
// dólar de hoy y las secciones que no entran en la barra de abajo.

import { useLayoutEffect, useState } from 'react'
import Link from 'next/link'
import { CalendarBlank, CaretRight, Check, Flask, GearSix, Plus, Truck, Wallet } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useNow } from '@/lib/app/now'
import { useOrg, useSession } from '@/lib/app/providers'
import { useFx } from '@/lib/data/core'
import { haptic } from '@/lib/haptics'
import { DEMO, supabase } from '@/lib/supabase/client'
import { cn, hora, num, pct } from '@/lib/utils'
import { ThemePicker, useThemeChoice } from '@/components/ajustes/apariencia'
import { fxModeLabel, fxName, quoteDayLabel, ROLE_LABEL } from '@/components/ajustes/labels'
import { Screen } from '@/components/shell/screen'
import { AnimatedNumber, Avatar } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { IconTile, Row, Section } from '@/components/ui/list'
import { Confirm } from '@/components/ui/sheet'

/** El dólar de hoy, en grande. Tocarlo lleva a configurarlo. */
function DollarCard() {
  const { org } = useOrg()
  const { data: fx, isPending } = useFx()
  const now = useNow(60_000)
  const rate = fx?.rate ?? null
  const kind = fx?.kind ?? org.settings.fx?.kind ?? 'blue'
  const mode = fx?.mode ?? org.settings.fx?.mode
  const delta = fx?.day_max && fx.prev_close ? ((fx.day_max - fx.prev_close) / fx.prev_close) * 100 : 0
  const when = quoteDayLabel(fx?.quote_day, now)

  return (
    <Link href="/ajustes?s=dolar" className="card pressable block p-4 outline-offset-2">
      <span className="flex items-center justify-between gap-3 text-[13px] leading-[18px] text-ink-2">
        <span className="min-w-0 truncate">
          {fxName(kind)} · {fxModeLabel(mode, fx?.quote_day, now)}
        </span>
        <CaretRight size={14} weight="bold" className="shrink-0 text-ink-3" />
      </span>
      <span className="mt-1 flex items-end justify-between gap-3">
        <span className="nums font-rounded text-[44px] leading-[48px] font-bold tracking-[-0.035em]">
          {isPending ? (
            <span aria-hidden className="skeleton inline-block h-9 w-40 align-middle" />
          ) : rate === null ? (
            <span className="text-ink-3">—</span>
          ) : (
            <AnimatedNumber intro value={rate} format={(v) => `$ ${rate % 1 ? num(v, true) : num(Math.round(v))}`} />
          )}
        </span>
        {delta !== 0 && (
          <span className={cn('nums mb-2 shrink-0 text-[15px] leading-5 font-semibold', delta > 0 ? 'text-sys-green' : 'text-sys-red')}>
            {pct(delta)}
          </span>
        )}
      </span>
      <span className="mt-1 block min-h-[18px] text-[13px] leading-[18px] text-ink-2">
        {isPending
          ? ''
          : rate === null
            ? 'Todavía no hay cotización. Tocá para configurarlo.'
            : mode === 'manual'
              ? 'Lo fijaste vos. Tocá para cambiarlo.'
              : `InfoDolar${when ? ` · ${when}` : ''}${fx?.last_at ? ` · ${hora(fx.last_at)} h` : ''}`}
      </span>
    </Link>
  )
}

export default function MasPage() {
  const { org, current, role, memberships, switchOrg } = useOrg()
  const { session } = useSession()
  const { theme, setTheme } = useThemeChoice()
  const [asking, setAsking] = useState(false)
  const [leaving, setLeaving] = useState(false)

  // La pantalla queda viva (escondida) al cambiar de pestaña: la confirmación no.
  useLayoutEffect(() => () => setAsking(false), [])

  const email = session?.user.email ?? null
  const name = current.display_name?.trim() || email?.split('@')[0] || 'Vos'
  const orgs = memberships ?? []

  const signOut = async () => {
    setAsking(false)
    setLeaving(true)
    try {
      await supabase.auth.signOut()
    } finally {
      setLeaving(false)
    }
  }

  const change = (id: string, orgName: string) => {
    haptic('tick')
    switchOrg(id)
    toast.success(`Ahora estás en ${orgName}`)
  }

  return (
    <Screen title="Más" narrow>
      <div className="stagger space-y-6 pt-2">
        {DEMO && (
          <div className="card p-4">
            <div className="flex items-start gap-3">
              <IconTile color="orange" size={36}>
                <Flask size={20} weight="fill" />
              </IconTile>
              <div className="min-w-0 flex-1">
                <p className="t-headline lg:text-[15px] lg:leading-5">Estás viendo datos de ejemplo</p>
                <p className="mt-0.5 text-[15px] leading-5 text-ink-2 lg:text-[13.5px]">Nada se guarda. Creá tu cuenta para usar fonOS con tu local.</p>
              </div>
            </div>
            <Button block className="mt-3.5" loading={leaving} onClick={() => void signOut()}>
              Crear mi cuenta
            </Button>
          </div>
        )}

        <div className="card flex items-center gap-3.5 p-4">
          <Avatar name={name} size={58} />
          <div className="min-w-0 flex-1">
            <p className="t-title3 truncate">{name}</p>
            <p className="truncate text-[15px] leading-5 text-ink-2 lg:text-[13.5px]">
              {org.name} · {ROLE_LABEL[role]}
            </p>
            {email && <p className="mt-px truncate text-[13px] leading-[18px] text-ink-3 lg:text-[12px]">{email}</p>}
          </div>
        </div>

        <DollarCard />

        <Section>
          <Row icon={<IconTile color="red"><CalendarBlank size={18} weight="fill" /></IconTile>} title="Agenda" subtitle="Turnos del local" href="/agenda" />
          <Row icon={<IconTile color="orange"><Truck size={18} weight="fill" /></IconTile>} title="Proveedores" href="/proveedores" />
          <Row icon={<IconTile color="green"><Wallet size={18} weight="fill" /></IconTile>} title="Finanzas" href="/finanzas" />
          <Row icon={<IconTile color="gray"><GearSix size={18} weight="fill" /></IconTile>} title="Ajustes" href="/ajustes" />
        </Section>

        {/* Cambiar de organización, si hay más de una; crear otra, siempre (menos en la demo). */}
        {(orgs.length > 1 || !DEMO) && (
          <Section title={orgs.length > 1 ? 'Organizaciones' : 'Organización'}>
            {orgs.length > 1 &&
              orgs.map((m) => {
                const here = m.org.id === org.id
                return (
                  <Row
                    key={m.org.id}
                    icon={<Avatar name={m.org.name} size={30} />}
                    title={m.org.name}
                    subtitle={ROLE_LABEL[m.role]}
                    right={here ? <Check size={18} weight="bold" className="shrink-0 text-tint" aria-label="Organización actual" /> : undefined}
                    chevron={false}
                    onClick={here ? undefined : () => change(m.org.id, m.org.name)}
                  />
                )
              })}
            {!DEMO && (
              <Row
                icon={
                  <span className="grid size-[30px] place-items-center rounded-[8px] bg-fill-3 text-tint">
                    <Plus size={16} weight="bold" />
                  </span>
                }
                title={<span className="font-medium text-tint">Nueva organización</span>}
                href="/bienvenida?nueva=1"
                chevron={false}
              />
            )}
          </Section>
        )}

        <Section title="Apariencia" plain>
          <ThemePicker theme={theme} setTheme={setTheme} />
        </Section>

        <Section>
          <Row
            destructive
            title={<span className="block text-center">{DEMO ? 'Salir de la demo' : 'Cerrar sesión'}</span>}
            chevron={false}
            disabled={leaving}
            onClick={() => setAsking(true)}
          />
        </Section>

        <p className="pb-2 text-center text-[12px] leading-4 text-ink-3">fonOS · versión 0.1</p>
      </div>

      <Confirm
        open={asking}
        onOpenChange={setAsking}
        title={DEMO ? '¿Salir de la demo?' : '¿Cerrar sesión?'}
        message={DEMO ? 'Los datos de ejemplo se pierden: no se guardaron en ningún lado.' : 'Para volver a entrar vas a necesitar tu mail y tu contraseña.'}
        confirmLabel={DEMO ? 'Salir' : 'Cerrar sesión'}
        destructive
        onConfirm={() => void signOut()}
      />
    </Screen>
  )
}
