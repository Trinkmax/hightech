'use client'

// El marco de la app: portero de sesión, barra lateral de vidrio en la compu,
// barra inferior con lente en el celular y el puente de tiempo real.

import { Suspense, use, useEffect, type ReactNode } from 'react'
import { browser } from 'react-dom'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  CalendarBlank, CaretUpDown, ChatsCircle, Check, DeviceMobile, GearSix, House, Moon, Plus, SignOut, SquaresFour, Storefront, Sun,
  Truck, Wallet, type Icon,
} from '@phosphor-icons/react'
import { useOrg, useOrgState, useSession, useTheme } from '@/lib/app/providers'
import { useNow } from '@/lib/app/now'
import { quoteDayLabel } from '@/components/ajustes/labels'
import { useShell } from '@/lib/app/shell-store'
import { useFx, useInboxCounts, useRealtimeBridge } from '@/lib/data/core'
import { supabase } from '@/lib/supabase/client'
import { cn, num } from '@/lib/utils'
import { Avatar, Logo, Menu, MenuItem, MenuLabel, MenuSeparator, Wordmark } from '@/components/ui/bits'
import { ToolsHost } from '@/components/herramientas/host'
import { TabBar, type TabDef } from './tab-bar'

const WA_TINT = 'var(--wa-accent-strong)'

interface NavItem {
  key: string
  href: string
  label: string
  icon: Icon
  tint?: string
  group: 'main' | 'business' | 'system'
}

const NAV: NavItem[] = [
  { key: 'inicio', href: '/inicio', label: 'Inicio', icon: House, group: 'main' },
  { key: 'chats', href: '/chats', label: 'Chats', icon: ChatsCircle, tint: WA_TINT, group: 'main' },
  { key: 'agenda', href: '/agenda', label: 'Agenda', icon: CalendarBlank, group: 'main' },
  { key: 'vender', href: '/vender', label: 'Vender', icon: Storefront, group: 'main' },
  { key: 'stock', href: '/stock', label: 'Stock', icon: DeviceMobile, group: 'business' },
  { key: 'proveedores', href: '/proveedores', label: 'Proveedores', icon: Truck, group: 'business' },
  { key: 'finanzas', href: '/finanzas', label: 'Finanzas', icon: Wallet, group: 'business' },
  { key: 'ajustes', href: '/ajustes', label: 'Ajustes', icon: GearSix, group: 'system' },
]

/** En el celular entran cinco: lo demás vive en «Más». */
const MOBILE_KEYS = ['inicio', 'chats', 'vender', 'stock'] as const

export function Splash() {
  return (
    <div className="fixed inset-0 grid place-items-center bg-canvas">
      <div className="animate-fade">
        <Wordmark className="h-9 animate-[pulse-dot_2.2s_ease-in-out_infinite]" />
      </div>
    </div>
  )
}

function DollarChip() {
  const { data: fx } = useFx()
  const { org } = useOrg()
  const rate = fx?.rate
  const delta = fx?.day_max && fx.prev_close ? ((fx.day_max - fx.prev_close) / fx.prev_close) * 100 : 0
  // Un sábado o un feriado la última cotización es de otro día: se dice cuál.
  const when = quoteDayLabel(fx?.quote_day, useNow(60_000)) || 'hoy'
  return (
    <Link
      href="/ajustes?s=dolar"
      className="pressable block rounded-[18px] bg-fill-4 px-3.5 py-3 hoverable:hover:bg-fill-3"
    >
      <span className="flex items-center justify-between text-[11.5px] leading-4 text-ink-2">
        <span className="truncate">Dólar {fx?.kind ?? org.settings.fx?.kind ?? 'blue'} · {fx?.mode === 'manual' ? 'manual' : fx?.mode === 'ultimo' ? 'último' : `máx. ${when === 'hoy' || when === 'ayer' ? 'de' : 'del'} ${when}`}</span>
        {delta !== 0 && (
          <span className={cn('nums font-semibold', delta > 0 ? 'text-sys-green' : 'text-sys-red')}>
            {delta > 0 ? '+' : '−'}{Math.abs(delta).toLocaleString('es-AR', { maximumFractionDigits: 1 })}%
          </span>
        )}
      </span>
      <span className="nums mt-0.5 block font-rounded text-[22px] leading-7 font-semibold tracking-[-0.02em]">
        {rate ? `$ ${num(rate)}` : '—'}
      </span>
    </Link>
  )
}

function Sidebar({ active }: { active: string | null }) {
  const { org, memberships, switchOrg, current } = useOrg()
  const { session } = useSession()
  const { theme, setTheme } = useTheme()
  const { unread, waiting } = useInboxCounts()
  const router = useRouter()
  const name = current.display_name || session?.user.email?.split('@')[0] || 'Vos'

  const item = (n: NavItem) => {
    const on = active === n.key
    const IconCmp = n.icon
    const badge = n.key === 'chats' ? waiting || unread : 0
    return (
      <Link
        key={n.key}
        href={n.href}
        aria-current={on ? 'page' : undefined}
        className={cn(
          'group flex h-9 items-center gap-2.5 rounded-[12px] px-2.5 text-[14px] leading-none outline-offset-[-2px] transition-colors duration-150',
          on ? 'bg-fill-3 font-semibold text-ink' : 'font-medium text-ink-2 hoverable:hover:bg-fill-4 hoverable:hover:text-ink',
        )}
        style={on ? ({ '--tint': n.tint ?? undefined } as React.CSSProperties) : undefined}
      >
        <IconCmp size={20} weight={on ? 'fill' : 'regular'} className={cn('shrink-0 transition-colors', on && 'text-tint')} />
        <span className="min-w-0 flex-1 truncate">{n.label}</span>
        {badge > 0 && (
          <span className="nums rounded-full bg-wa-accent px-1.5 py-[3px] text-[11px] leading-none font-semibold text-wa-on-accent">
            {badge > 99 ? '99+' : badge}
          </span>
        )}
      </Link>
    )
  }

  return (
    <aside className="glass fixed inset-y-3 left-3 z-30 hidden w-[244px] flex-col rounded-[26px] p-3 lg:flex">
      <Menu
        align="start"
        trigger={
          <button
            type="button"
            className="pressable flex w-full items-center gap-2.5 rounded-[14px] p-1.5 text-left hoverable:hover:bg-fill-4"
          >
            <Logo size={34} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] leading-[18px] font-semibold">{org.name}</span>
              <Wordmark className="mt-[3px] h-[9px] text-ink-2" />
            </span>
            <CaretUpDown size={14} weight="bold" className="shrink-0 text-ink-3" />
          </button>
        }
      >
        <MenuLabel>Organizaciones</MenuLabel>
        {(memberships ?? []).map((m) => (
          <MenuItem
            key={m.org.id}
            checked={m.org.id === org.id}
            icon={m.org.id === org.id ? <Check size={16} weight="bold" /> : undefined}
            onSelect={() => switchOrg(m.org.id)}
          >
            {m.org.name}
          </MenuItem>
        ))}
        <MenuSeparator />
        <MenuItem icon={<Plus size={16} weight="bold" />} onSelect={() => router.push('/bienvenida?nueva=1')}>
          Nueva organización
        </MenuItem>
      </Menu>

      <nav className="mt-4 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
        {NAV.filter((n) => n.group === 'main').map(item)}
        <p className="mt-4 mb-1 px-2.5 text-[11.5px] leading-4 font-medium text-ink-3">Negocio</p>
        {NAV.filter((n) => n.group === 'business').map(item)}
        <span className="flex-1" />
        {NAV.filter((n) => n.group === 'system').map(item)}
      </nav>

      <div className="mt-3 space-y-2">
        <DollarChip />
        <Menu
          side="top"
          align="start"
          trigger={
            <button
              type="button"
              className="pressable flex w-full items-center gap-2.5 rounded-[14px] p-1.5 text-left hoverable:hover:bg-fill-4"
            >
              <Avatar name={name} size={32} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] leading-[17px] font-semibold">{name}</span>
                <span className="block truncate text-[11.5px] leading-4 text-ink-2">
                  {current.role === 'owner' ? 'Dueño' : current.role === 'admin' ? 'Administrador' : 'Vendedor'}
                </span>
              </span>
              <CaretUpDown size={14} weight="bold" className="shrink-0 text-ink-3" />
            </button>
          }
        >
          <MenuLabel>Apariencia</MenuLabel>
          <MenuItem checked={theme === 'system'} icon={theme === 'system' ? <Check size={16} weight="bold" /> : undefined} onSelect={() => setTheme('system')}>
            Automática
          </MenuItem>
          <MenuItem checked={theme === 'light'} icon={<Sun size={16} />} onSelect={() => setTheme('light')}>
            Clara
          </MenuItem>
          <MenuItem checked={theme === 'dark'} icon={<Moon size={16} />} onSelect={() => setTheme('dark')}>
            Oscura
          </MenuItem>
          <MenuSeparator />
          <MenuItem destructive icon={<SignOut size={16} />} onSelect={() => void supabase.auth.signOut()}>
            Cerrar sesión
          </MenuItem>
        </Menu>
      </div>
    </aside>
  )
}

function Inside({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const hidden = useShell((s) => s.tabBarHidden > 0)
  const { unread, waiting } = useInboxCounts()
  useRealtimeBridge()

  const segment = pathname.split('/')[1] || 'inicio'
  const activeNav = NAV.find((n) => n.key === segment)?.key ?? null
  const mobileActive = (MOBILE_KEYS as readonly string[]).includes(segment) ? segment : 'mas'

  const tabs: TabDef[] = [
    ...NAV.filter((n) => (MOBILE_KEYS as readonly string[]).includes(n.key)).map((n) => ({
      key: n.key,
      href: n.href,
      label: n.label,
      icon: n.icon,
      tint: n.tint,
      badge: n.key === 'chats' ? waiting || unread : undefined,
      badgeTone: 'green' as const,
    })),
    { key: 'mas', href: '/mas', label: 'Más', icon: SquaresFour },
  ]

  // Las otras pestañas quedan precargadas: cambiar de sección es instantáneo.
  useEffect(() => {
    for (const n of NAV) router.prefetch(n.href)
    router.prefetch('/mas')
  }, [router])

  return (
    <>
      <Sidebar active={activeNav} />
      <div className="min-h-dvh lg:pl-[var(--sidebar-w)]">{children}</div>
      <TabBar tabs={tabs} activeKey={mobileActive} hidden={hidden} onSelect={(t) => router.push(t.href)} />
      <ToolsHost />
    </>
  )
}

// La app se arma en el navegador (la sesión vive en el dispositivo). En el
// prerender, use(browser()) suspende hasta el <Suspense>: el HTML estático es
// la portada, y Next sabe que el contenido existe y llega después.
function Gate({ children }: { children: ReactNode }) {
  use(browser('fonOS se arma en el navegador: la sesión vive en el dispositivo.'))
  const router = useRouter()
  const { session, ready } = useSession()
  const { memberships, org } = useOrgState()

  useEffect(() => {
    if (!ready) return
    if (!session) router.replace('/login')
    else if (memberships && memberships.length === 0) router.replace('/bienvenida')
  }, [ready, session, memberships, router])

  if (!ready || !session || !org) return <Splash />
  return <Inside>{children}</Inside>
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<Splash />}>
      <Gate>{children}</Gate>
    </Suspense>
  )
}
