'use client'

// Los proveedores de toda la app:
// - Caché de datos (TanStack Query) persistida en IndexedDB: al reabrir, la app
//   muestra lo último que vio y refresca por detrás, como una app nativa.
// - Sesión de Supabase y organización activa (multi-organización).

import {
  createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode,
} from 'react'
import { create } from 'zustand'
import type { Session } from '@supabase/supabase-js'
import { QueryClient, useQuery, useQueryClient } from '@tanstack/react-query'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister'
import { del, get, set } from 'idb-keyval'
import { Toaster } from 'sonner'
import { DEMO, supabase } from '@/lib/supabase/client'
import type { Membership, Org, OrgSettings, Role } from '@/lib/db/types'
import { THEME_KEY } from './theme'

// ── Caché ────────────────────────────────────────────────────────────────────
const CACHE_KEY = 'fonos-cache-v1'
let browserClient: QueryClient | undefined

function makeClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 20_000,
        gcTime: 1000 * 60 * 60 * 24,
        retry: 1,
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
      },
      mutations: { retry: 0 },
    },
  })
}

function getClient() {
  if (typeof window === 'undefined') return makeClient()
  browserClient ??= makeClient()
  return browserClient
}

const persister = createAsyncStoragePersister({
  storage:
    // El demo vive en memoria: si guardara, pisaría la caché de la cuenta real.
    typeof window === 'undefined' || typeof indexedDB === 'undefined' || DEMO
      ? undefined
      : {
          getItem: async (k: string) => (await get<string>(k)) ?? null,
          setItem: (k: string, v: string) => set(k, v),
          removeItem: (k: string) => del(k),
        },
  key: CACHE_KEY,
  throttleTime: 1500,
})

export async function clearLocalCache() {
  browserClient?.clear()
  try {
    await del(CACHE_KEY)
  } catch {
    // sin IndexedDB no hay nada que limpiar
  }
}

// ── ¿Ya estamos en el navegador? (sin desajustes de hidratación) ─────────────
const noop = () => () => {}
export function useIsClient() {
  return useSyncExternalStore(noop, () => true, () => false)
}

// ── Sesión ───────────────────────────────────────────────────────────────────
interface SessionState {
  session: Session | null
  ready: boolean
}
const SessionContext = createContext<SessionState>({ session: null, ready: false })

function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ session: null, ready: false })

  useEffect(() => {
    let alive = true
    supabase.auth.getSession().then(({ data }) => {
      if (alive) setState({ session: data.session, ready: true })
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      setState({ session, ready: true })
      if (event === 'SIGNED_OUT') void clearLocalCache()
    })
    return () => {
      alive = false
      sub.subscription.unsubscribe()
    }
  }, [])

  return <SessionContext.Provider value={state}>{children}</SessionContext.Provider>
}

export function useSession() {
  return useContext(SessionContext)
}

// ── Organización activa ──────────────────────────────────────────────────────
export interface OrgMembership {
  role: Role
  display_name: string | null
  org: Org
}

interface OrgState {
  /** undefined mientras carga; [] si la cuenta todavía no tiene organización. */
  memberships: OrgMembership[] | undefined
  current: OrgMembership | null
  org: Org | null
  role: Role | null
  isAdmin: boolean
  loading: boolean
  switchOrg: (id: string) => void
  refresh: () => Promise<unknown>
  /** Mezcla un pedazo de settings y lo guarda (dueño/admin). */
  updateSettings: (patch: Partial<OrgSettings>) => Promise<void>
}

const OrgContext = createContext<OrgState | null>(null)
const ORG_KEY = 'fonos-org'

function OrgProvider({ children }: { children: ReactNode }) {
  const { session, ready } = useSession()
  const qc = useQueryClient()
  const uid = session?.user.id ?? null
  // La organización elegida en este dispositivo (este árbol sólo se usa ya en el navegador).
  const [chosen, setChosen] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null
    try {
      return localStorage.getItem(ORG_KEY)
    } catch {
      return null
    }
  })

  const query = useQuery({
    queryKey: ['memberships', uid],
    enabled: ready && !!uid,
    staleTime: 60_000,
    queryFn: async (): Promise<OrgMembership[]> => {
      const { data, error } = await supabase
        .from('memberships')
        .select('role, display_name, org:organizations(*)')
        .eq('user_id', uid!)
        .order('created_at', { ascending: true })
      if (error) throw error
      return ((data ?? []) as unknown as OrgMembership[]).filter((m) => m.org)
    },
  })

  const memberships = uid ? query.data : undefined
  const current = useMemo(() => {
    if (!memberships || memberships.length === 0) return null
    return memberships.find((m) => m.org.id === chosen) ?? memberships[0]
  }, [memberships, chosen])

  const switchOrg = useCallback((id: string) => {
    setChosen(id)
    try {
      localStorage.setItem(ORG_KEY, id)
    } catch {
      // modo privado
    }
  }, [])

  const refresh = useCallback(() => qc.invalidateQueries({ queryKey: ['memberships'] }), [qc])

  const updateSettings = useCallback(
    async (patch: Partial<OrgSettings>) => {
      if (!current) return
      const next: OrgSettings = { ...current.org.settings }
      for (const [k, v] of Object.entries(patch) as [keyof OrgSettings, object][]) {
        next[k] = { ...(next[k] as object | undefined), ...v } as never
      }
      // Optimista: la pantalla cambia ya; si falla, se vuelve a leer.
      qc.setQueryData<OrgMembership[]>(['memberships', uid], (old) =>
        old?.map((m) => (m.org.id === current.org.id ? { ...m, org: { ...m.org, settings: next } } : m)),
      )
      const { error } = await supabase.from('organizations').update({ settings: next }).eq('id', current.org.id)
      if (error) {
        await refresh()
        throw error
      }
      void qc.invalidateQueries({ queryKey: ['org', current.org.id, 'fx'] })
    },
    [current, qc, refresh, uid],
  )

  const value = useMemo<OrgState>(
    () => ({
      memberships,
      current,
      org: current?.org ?? null,
      role: current?.role ?? null,
      isAdmin: current?.role === 'owner' || current?.role === 'admin',
      loading: !ready || (!!uid && query.isPending),
      switchOrg,
      refresh,
      updateSettings,
    }),
    [memberships, current, ready, uid, query.isPending, switchOrg, refresh, updateSettings],
  )

  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>
}

export function useOrgState(): OrgState {
  const ctx = useContext(OrgContext)
  if (!ctx) throw new Error('useOrgState fuera de <Providers>')
  return ctx
}

/** La organización activa. Sólo dentro de la app (después del portero). */
export function useOrg() {
  const ctx = useOrgState()
  if (!ctx.org || !ctx.current) throw new Error('Sin organización activa')
  return { ...ctx, org: ctx.org, current: ctx.current, role: ctx.current.role, orgId: ctx.org.id }
}

export function useMembers() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: ['org', orgId, 'members'],
    queryFn: async (): Promise<Membership[]> => {
      const { data, error } = await supabase.from('memberships').select('*').eq('org_id', orgId).order('created_at')
      if (error) throw error
      return (data ?? []) as Membership[]
    },
  })
}

// ── Tema: sigue al sistema salvo que el usuario elija ────────────────────────
export type ThemeChoice = 'system' | 'light' | 'dark'

function applyTheme(choice: ThemeChoice) {
  const dark = choice === 'dark' || (choice === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#000000' : '#f2f2f7')
}

/** La elección de tema guardada en este dispositivo. */
function savedTheme(): ThemeChoice {
  if (typeof window === 'undefined') return 'system'
  try {
    const saved = localStorage.getItem(THEME_KEY)
    return saved === 'light' || saved === 'dark' ? saved : 'system'
  } catch {
    return 'system'
  }
}

// Un solo estado para toda la app: si se cambia en Ajustes, el menú de la barra lateral lo ve.
const useThemeStore = create<{ choice: ThemeChoice; set: (next: ThemeChoice) => void }>((set) => ({
  choice: savedTheme(),
  set: (next) => {
    set({ choice: next })
    try {
      if (next === 'system') localStorage.removeItem(THEME_KEY)
      else localStorage.setItem(THEME_KEY, next)
    } catch {
      // modo privado
    }
    applyTheme(next)
  },
}))

export function useTheme() {
  const theme = useThemeStore((s) => s.choice)
  const setTheme = useThemeStore((s) => s.set)
  return { theme, setTheme }
}

function ThemeWatcher() {
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => {
      let saved: string | null = null
      try {
        saved = localStorage.getItem(THEME_KEY)
      } catch {
        // modo privado
      }
      if (saved !== 'light' && saved !== 'dark') applyTheme('system')
    }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return null
}

// ── Todo junto ───────────────────────────────────────────────────────────────
export function Providers({ children }: { children: ReactNode }) {
  return (
    <PersistQueryClientProvider
      client={getClient()}
      persistOptions={{
        persister,
        maxAge: 1000 * 60 * 60 * 24,
        buster: 'v1',
        dehydrateOptions: {
          shouldDehydrateQuery: (q) => q.state.status === 'success' && q.meta?.persist !== false,
        },
      }}
    >
      <SessionProvider>
        <OrgProvider>{children}</OrgProvider>
      </SessionProvider>
      <ThemeWatcher />
      <Toaster position="top-center" offset={14} mobileOffset={{ top: 'calc(env(safe-area-inset-top, 0px) + 10px)' }} toastOptions={{ duration: 2600 }} />
    </PersistQueryClientProvider>
  )
}
