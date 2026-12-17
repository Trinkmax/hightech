'use client'

// Lecturas compartidas por toda la app (TanStack Query sobre Supabase).
// Convención de claves: ['org', orgId, nombre, ...parámetros].

import { useEffect } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { useNow } from '@/lib/app/now'
import { useOrg } from '@/lib/app/providers'
import type {
  AccountBalance, Conversation, Dashboard, FxCurrent, FxDaily, Message, PaymentPlan, Promotion, QuickReply, Tag,
} from '@/lib/db/types'

export const qk = {
  fx: (org: string) => ['org', org, 'fx'] as const,
  fxDaily: (org: string) => ['org', org, 'fx-daily'] as const,
  dashboard: (org: string) => ['org', org, 'dashboard'] as const,
  accounts: (org: string) => ['org', org, 'accounts'] as const,
  movements: (org: string) => ['org', org, 'movements'] as const,
  plans: (org: string) => ['org', org, 'plans'] as const,
  promos: (org: string) => ['org', org, 'promos'] as const,
  tags: (org: string) => ['org', org, 'tags'] as const,
  quickReplies: (org: string) => ['org', org, 'quick-replies'] as const,
  conversations: (org: string) => ['org', org, 'conversations'] as const,
  messages: (org: string, conversation: string) => ['org', org, 'messages', conversation] as const,
  pending: (org: string) => ['org', org, 'pending'] as const,
  followUps: (org: string) => ['org', org, 'follow-ups'] as const,
  followUpStats: (org: string) => ['org', org, 'follow-up-stats'] as const,
  stock: (org: string) => ['org', org, 'stock'] as const,
  suppliers: (org: string) => ['org', org, 'suppliers'] as const,
  offers: (org: string) => ['org', org, 'offers'] as const,
  lists: (org: string) => ['org', org, 'price-lists'] as const,
  sources: (org: string) => ['org', org, 'sources'] as const,
  looseLists: (org: string) => ['org', org, 'loose-lists'] as const,
  ledger: (org: string, supplier: string) => ['org', org, 'ledger', supplier] as const,
  orders: (org: string) => ['org', org, 'orders'] as const,
  sales: (org: string) => ['org', org, 'sales'] as const,
  contacts: (org: string) => ['org', org, 'contacts'] as const,
  channels: (org: string) => ['org', org, 'channels'] as const,
  automations: (org: string) => ['org', org, 'automations'] as const,
  secrets: (org: string) => ['org', org, 'secrets'] as const,
  apiKeys: (org: string) => ['org', org, 'api-keys'] as const,
  appointments: (org: string) => ['org', org, 'appointments'] as const,
  calendarFeeds: (org: string) => ['org', org, 'calendar-feeds'] as const,
  appraisals: (org: string) => ['org', org, 'appraisals'] as const,
  quotes: (org: string) => ['org', org, 'quotes'] as const,
}

/** Tira el error de PostgREST o devuelve los datos. */
export function unwrap<T>(res: { data: T | null; error: unknown }): T {
  if (res.error) throw res.error
  return res.data as T
}

/**
 * La API devuelve como mucho 1000 filas por pedido (y corta sin avisar). Esto
 * las trae todas, de a páginas. La consulta tiene que venir ordenada por algo
 * único (el id) para que una fila no aparezca en dos páginas.
 */
export async function fetchAll<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>,
  max = 20_000,
): Promise<T[]> {
  const size = 1000
  const out: T[] = []
  for (let from = 0; from < max; from += size) {
    const res = await page(from, from + size - 1)
    if (res.error) throw res.error
    const rows = (res.data ?? []) as T[]
    out.push(...rows)
    if (rows.length < size) break
  }
  return out
}

// ── Dólar ────────────────────────────────────────────────────────────────────
export function useFx() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.fx(orgId),
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
    queryFn: async (): Promise<FxCurrent | null> => {
      const rows = unwrap(await supabase.rpc('fx_current', { p_org: orgId })) as FxCurrent[] | null
      const row = rows?.[0] ?? null
      if (!row) return null
      // numeric llega como número o texto según el tamaño: se normaliza.
      const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))
      return {
        ...row,
        rate: n(row.rate), base: n(row.base), day_max: n(row.day_max), day_min: n(row.day_min),
        last: n(row.last), prev_close: n(row.prev_close), readings: n(row.readings),
      }
    },
  })
}

/** La cotización lista para usar (0 si todavía no hay). */
export function useFxRate(): number {
  return useFx().data?.rate ?? 0
}

export function useFxDaily(days = 14) {
  const { org, orgId } = useOrg()
  const kind = org.settings.fx?.kind ?? 'blue'
  const region = org.settings.fx?.region ?? 'cordoba'
  return useQuery({
    queryKey: [...qk.fxDaily(orgId), kind, region, days],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<FxDaily[]> => {
      const rows = unwrap(
        await supabase.from('fx_daily').select('*').eq('kind', kind).eq('region', region)
          .order('day', { ascending: false }).limit(days),
      ) as FxDaily[]
      return rows
        .map((r) => ({ ...r, max_sell: Number(r.max_sell), min_sell: Number(r.min_sell), close_sell: Number(r.close_sell), max_buy: Number(r.max_buy) }))
        .reverse()
    },
  })
}

// ── Tablero ──────────────────────────────────────────────────────────────────
export function useDashboard() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.dashboard(orgId),
    queryFn: async () => unwrap(await supabase.rpc('dashboard', { p_org: orgId })) as Dashboard,
  })
}

// ── Catálogos chicos ─────────────────────────────────────────────────────────
export function useAccounts() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.accounts(orgId),
    queryFn: async () => {
      const rows = unwrap(await supabase.from('account_balances').select('*').eq('org_id', orgId).order('sort')) as AccountBalance[]
      return rows.map((a) => ({ ...a, balance: Number(a.balance), opening_balance: Number(a.opening_balance) }))
    },
  })
}

export function usePlans() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.plans(orgId),
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const rows = unwrap(await supabase.from('payment_plans').select('*').eq('org_id', orgId).order('sort')) as PaymentPlan[]
      return rows.map((p) => ({ ...p, surcharge_pct: Number(p.surcharge_pct) }))
    },
  })
}

export function usePromos() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.promos(orgId),
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const rows = unwrap(await supabase.from('promotions').select('*').eq('org_id', orgId).order('created_at')) as Promotion[]
      return rows.map((p) => ({ ...p, value: Number(p.value) }))
    },
  })
}

export function useTags() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.tags(orgId),
    staleTime: 5 * 60_000,
    queryFn: async () => unwrap(await supabase.from('tags').select('*').eq('org_id', orgId).order('sort')) as Tag[],
  })
}

export function useQuickReplies() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.quickReplies(orgId),
    staleTime: 5 * 60_000,
    queryFn: async () => unwrap(await supabase.from('quick_replies').select('*').eq('org_id', orgId).order('sort')) as QuickReply[],
  })
}

// ── Conversaciones (la lista de chats) ───────────────────────────────────────
export const CONVERSATION_SELECT =
  '*, contact:contacts(*), tags:conversation_tags(source, tag:tags(*))'

/** La lista trae los que tuvieron movimiento más reciente; los demás, con useOlderConversations. */
export const RECENT_CONVERSATIONS = 400

export function useConversations() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.conversations(orgId),
    queryFn: async () => {
      const rows = unwrap(
        await supabase.from('conversations').select(CONVERSATION_SELECT).eq('org_id', orgId)
          .order('last_message_at', { ascending: false, nullsFirst: false }).limit(RECENT_CONVERSATIONS),
      ) as Conversation[]
      // La charla vacía que deja una ficha que se unió a otra.
      return rows.filter((c) => !c.contact?.merged_into)
    },
  })
}

/** Los números de los globos: sin leer y esperando respuesta. */
export function useInboxCounts() {
  const { data } = useConversations()
  const now = useNow(60_000)
  let unread = 0
  let waiting = 0
  for (const c of data ?? []) {
    if (c.archived) continue
    if (c.unread_count > 0 && !c.muted) unread += 1
    if (c.kind === 'customer' && c.waiting_since && !(c.snoozed_until && Date.parse(c.snoozed_until) > now)) waiting += 1
  }
  return { unread, waiting }
}

// ── Tiempo real ──────────────────────────────────────────────────────────────
function upsertMessage(qc: QueryClient, org: string, m: Message) {
  qc.setQueryData<Message[]>(qk.messages(org, m.conversation_id), (old) => {
    if (!old) return old
    const i = old.findIndex((x) => x.id === m.id)
    if (i >= 0) {
      const next = old.slice()
      next[i] = { ...old[i], ...m }
      return next
    }
    return [...old, m].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
  })
}

/** Se monta una sola vez en el shell: mantiene la caché al día con lo que pasa en la base. */
export function useRealtimeBridge() {
  const { orgId } = useOrg()
  const qc = useQueryClient()

  useEffect(() => {
    const timers = new Map<string, ReturnType<typeof setTimeout>>()
    // Varias filas que cambian juntas disparan un solo refresco.
    const later = (name: string, keys: readonly unknown[][], ms = 250) => {
      clearTimeout(timers.get(name))
      timers.set(name, setTimeout(() => keys.forEach((k) => void qc.invalidateQueries({ queryKey: k })), ms))
    }
    const filter = `org_id=eq.${orgId}`
    const channel = supabase
      .channel(`fonos-${orgId}`)
      .on('postgres_changes', { event: '*', schema: 'fonos', table: 'messages', filter }, (p) => {
        if (p.eventType !== 'DELETE') upsertMessage(qc, orgId, p.new as Message)
        later('conv', [[...qk.conversations(orgId)], [...qk.pending(orgId)]], 150)
      })
      .on('postgres_changes', { event: '*', schema: 'fonos', table: 'conversations', filter }, () =>
        later('conv', [[...qk.conversations(orgId)], [...qk.pending(orgId)]], 150))
      .on('postgres_changes', { event: '*', schema: 'fonos', table: 'conversation_tags', filter }, () =>
        later('conv', [[...qk.conversations(orgId)], [...qk.pending(orgId)]], 150))
      .on('postgres_changes', { event: '*', schema: 'fonos', table: 'follow_ups', filter }, () =>
        later('toques', [[...qk.followUps(orgId)], [...qk.followUpStats(orgId)]], 200))
      // Un cliente que elige o confirma su turno desde WhatsApp aparece solo en la agenda.
      .on('postgres_changes', { event: '*', schema: 'fonos', table: 'appointments', filter }, () =>
        later('turnos', [[...qk.appointments(orgId)]], 200))
      .on('postgres_changes', { event: '*', schema: 'fonos', table: 'stock_items', filter }, () =>
        later('stock', [[...qk.stock(orgId)], [...qk.dashboard(orgId)], [...qk.suppliers(orgId)]]))
      .on('postgres_changes', { event: '*', schema: 'fonos', table: 'sales', filter }, () =>
        later('sales', [[...qk.sales(orgId)], [...qk.dashboard(orgId)], [...qk.accounts(orgId)], [...qk.suppliers(orgId)]]))
      .on('postgres_changes', { event: 'INSERT', schema: 'fonos', table: 'price_lists', filter }, () =>
        later('lists', [[...qk.offers(orgId)], [...qk.lists(orgId)], [...qk.suppliers(orgId)]]))
      .on('postgres_changes', { event: '*', schema: 'fonos', table: 'loose_lists', filter }, () =>
        later('loose', [[...qk.looseLists(orgId)]], 200))
      .on('postgres_changes', { event: 'INSERT', schema: 'fonos', table: 'fx_readings' }, () =>
        later('fx', [[...qk.fx(orgId)], [...qk.fxDaily(orgId)]], 800))
      .subscribe()

    return () => {
      timers.forEach((t) => clearTimeout(t))
      void supabase.removeChannel(channel)
    }
  }, [orgId, qc])
}
