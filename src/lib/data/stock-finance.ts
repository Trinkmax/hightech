'use client'

// Lo propio de Stock y Finanzas: las escrituras (optimistas donde ayuda) y un
// par de lecturas puntuales. Las lecturas compartidas viven en core.ts y
// business.ts; acá no se repite ninguna.

import { useCallback, useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useOrg, useSession } from '@/lib/app/providers'
import type {
  Account, Condition, Contact, Currency, Movement, Ownership, StockItem, SysColor,
} from '@/lib/db/types'
import { supabase } from '@/lib/supabase/client'
import type { SaleFull } from './business'
import { qk, unwrap } from './core'

const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v))

/**
 * Con RLS, editar o borrar algo sin permiso no da error: no toca ninguna fila.
 * Se piden las filas afectadas y, si no vuelve ninguna, se avisa con el mismo
 * código que usa Postgres (errorMessage lo traduce).
 */
function denied(): Error {
  return Object.assign(new Error('No tenés permiso para hacer esto.'), { code: '42501' })
}

// ── Stock ────────────────────────────────────────────────────────────────────
const IN_SHOP: StockItem['status'][] = ['available', 'reserved', 'service']

export type StockChanges = Partial<
  Pick<StockItem, 'price_usd' | 'cost_usd' | 'notes' | 'status' | 'reserved_for' | 'qty' | 'imei' | 'battery_health'>
>

export interface NewStockRow {
  kind: StockItem['kind']
  category: string
  title: string
  model?: string | null
  storage?: string | null
  color?: string | null
  condition?: Condition
  variant_key?: string | null
  imei?: string | null
  battery_health?: number | null
  qty?: number
  supplier_id?: string | null
  ownership: Ownership
  cost_usd: number
  price_usd: number
  notes?: string | null
}

// Un temporizador por ítem: varios toques seguidos al contador son una sola escritura.
// (A nivel de módulo: la lista y la ficha comparten la fila aunque usen el hook por separado.)
const qtyTimers = new Map<string, ReturnType<typeof setTimeout>>()

// Las escrituras de un mismo ítem salen de a una y en orden: «reservar» y enseguida
// «liberar» no pueden llegar cruzadas a la base.
const lanes = new Map<string, { tail: Promise<unknown>; pending: number }>()

/** Manda una escritura detrás de las que ese ítem ya tiene en camino. `last` dice si no quedó ninguna más. */
async function inOrder<T>(id: string, send: () => PromiseLike<T>): Promise<{ result: T; last: boolean }> {
  const lane = lanes.get(id) ?? { tail: Promise.resolve(), pending: 0 }
  lanes.set(id, lane)
  lane.pending += 1
  const run = lane.tail.then(send, send)
  lane.tail = run.then(
    () => undefined,
    () => undefined,
  )
  try {
    const result = await run
    return { result, last: lane.pending === 1 }
  } finally {
    lane.pending -= 1
    if (lane.pending === 0) lanes.delete(id)
  }
}

export function useStockActions() {
  const { orgId } = useOrg()
  const { session } = useSession()
  const qc = useQueryClient()
  const uid = session?.user.id ?? null

  return useMemo(() => {
    const key = qk.stock(orgId)

    /** El stock cambia tres pantallas: la lista, el tablero y la consignación de cada proveedor. */
    const refresh = () => {
      void qc.invalidateQueries({ queryKey: qk.dashboard(orgId) })
      void qc.invalidateQueries({ queryKey: qk.suppliers(orgId) })
      return qc.invalidateQueries({ queryKey: key })
    }

    const apply = (id: string, changes: StockChanges) =>
      qc.setQueryData<StockItem[]>(key, (old) =>
        old?.flatMap((s) => {
          if (s.id !== id) return [s]
          const next = { ...s, ...changes }
          // Devuelto o vendido: deja de estar en el local.
          return IN_SHOP.includes(next.status) ? [next] : []
        }),
      )

    return {
      /** Cambia un ítem ya en pantalla; si la base dice que no, vuelve atrás y tira el error. */
      async update(id: string, changes: StockChanges) {
        // Un refresco en vuelo pisaría el cambio optimista con datos viejos.
        await qc.cancelQueries({ queryKey: key })
        const before = qc.getQueryData<StockItem[]>(key)
        apply(id, changes)
        const { result, last } = await inOrder(id, () =>
          supabase.from('stock_items').update(changes).eq('id', id).eq('org_id', orgId),
        )
        if (result.error) {
          // Si hay otra escritura de este ítem en camino, no se pisa lo que ella ya puso en pantalla.
          if (last) qc.setQueryData(key, before)
          void refresh()
          throw result.error
        }
        // Se vuelve a leer recién con la última: un refresco intermedio mostraría un estado viejo.
        if (last) void refresh()
      },

      /** El contador de un accesorio: la pantalla cambia en cada toque y se guarda una sola vez, al final. */
      async setQty(id: string, qty: number, onError: (err: unknown) => void) {
        await qc.cancelQueries({ queryKey: key })
        apply(id, { qty })
        clearTimeout(qtyTimers.get(id))
        qtyTimers.set(
          id,
          setTimeout(async () => {
            qtyTimers.delete(id)
            const { result } = await inOrder(id, () =>
              supabase.from('stock_items').update({ qty }).eq('id', id).eq('org_id', orgId),
            )
            if (result.error) onError(result.error)
            // Si siguió tocando, hay otro guardado pendiente: el refresco lo hace ése.
            if (!qtyTimers.has(id)) void refresh()
          }, 500),
        )
      },

      /** Alta de stock. Espera a que la lista se refresque: al cerrar la hoja ya están ahí. */
      async add(rows: NewStockRow[]) {
        const now = new Date().toISOString()
        const { error } = await supabase
          .from('stock_items')
          .insert(rows.map((r) => ({ org_id: orgId, status: 'available', received_at: now, created_by: uid, ...r })))
        if (error) throw error
        await refresh()
      },

      /** Borrar es sólo para dueño y administradores (RLS). */
      async remove(id: string) {
        const { data, error } = await supabase.from('stock_items').delete().eq('id', id).eq('org_id', orgId).select('id')
        if (error) throw error
        if (!data || data.length === 0) throw denied()
        qc.setQueryData<StockItem[]>(key, (old) => old?.filter((s) => s.id !== id))
        void refresh()
      },
    }
  }, [orgId, qc, uid])
}

/** Un contacto puntual: a nombre de quién está la reserva, a qué número va el comprobante. */
export function useContact(id: string | null | undefined) {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: [...qk.contacts(orgId), 'uno', id ?? '-'],
    enabled: !!id,
    staleTime: 5 * 60_000,
    queryFn: async () =>
      unwrap(await supabase.from('contacts').select('*').eq('org_id', orgId).eq('id', id!).maybeSingle()) as Contact | null,
  })
}

// ── Finanzas: lecturas ───────────────────────────────────────────────────────
const toMovement = (m: Movement): Movement => ({
  ...m,
  amount: n(m.amount),
  amount_usd: m.amount_usd === null || m.amount_usd === undefined ? null : n(m.amount_usd),
  fx_rate: m.fx_rate === null || m.fx_rate === undefined ? null : n(m.fx_rate),
})

/** El historial de UNA cuenta (el listado general trae sólo lo último de todas). */
export function useAccountMovements(accountId: string | null, limit = 200) {
  const { orgId } = useOrg()
  return useQuery({
    // Cuelga de movements: cualquier movimiento nuevo lo refresca con el resto.
    queryKey: [...qk.movements(orgId), 'cuenta', accountId ?? '-', limit],
    enabled: !!accountId,
    queryFn: async () => {
      const rows = unwrap(
        await supabase.from('account_movements').select('*').eq('org_id', orgId).eq('account_id', accountId!)
          .order('occurred_at', { ascending: false }).limit(limit),
      ) as Movement[]
      return rows.map(toMovement)
    },
  })
}

/** Los gastos del mes en curso, completos (para el resumen por rubro). */
export function useMonthExpenses() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: [...qk.movements(orgId), 'gastos-del-mes'],
    queryFn: async () => {
      // El mes se calcula al pedir (no al dibujar): la clave no depende del reloj.
      const now = new Date()
      const since = new Date(now.getFullYear(), now.getMonth(), 1).toISOString()
      const rows = unwrap(
        await supabase.from('account_movements').select('*').eq('org_id', orgId).eq('kind', 'expense')
          .gte('occurred_at', since).order('occurred_at', { ascending: false }).limit(1000),
      ) as Movement[]
      return rows.map(toMovement)
    },
  })
}

/** Una venta que no está entre las últimas cargadas (se llega desde un movimiento viejo). */
export function useSale(id: string | null, enabled = true) {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: [...qk.sales(orgId), 'una', id ?? '-'],
    enabled: !!id && enabled,
    queryFn: async (): Promise<SaleFull | null> => {
      const s = unwrap(
        await supabase.from('sales').select('*, items:sale_items(*), payments:sale_payments(*)').eq('org_id', orgId)
          .eq('id', id!).maybeSingle(),
      ) as SaleFull | null
      if (!s) return null
      return {
        ...s,
        subtotal_usd: n(s.subtotal_usd), discount_usd: n(s.discount_usd), total_usd: n(s.total_usd), fx_rate: n(s.fx_rate),
        total_ars: n(s.total_ars), cost_usd: n(s.cost_usd), profit_usd: n(s.profit_usd),
        items: (s.items ?? []).map((i) => ({ ...i, unit_price_usd: n(i.unit_price_usd), unit_cost_usd: n(i.unit_cost_usd), discount_usd: n(i.discount_usd), total_usd: n(i.total_usd) })),
        payments: (s.payments ?? []).map((p) => ({ ...p, amount: n(p.amount), amount_usd: n(p.amount_usd), surcharge_pct: n(p.surcharge_pct) })),
      }
    },
  })
}

// ── Finanzas: escrituras ─────────────────────────────────────────────────────
export interface MovementInput {
  accountId: string
  /** Con signo, en la moneda de la cuenta: negativo si sale plata. */
  amount: number
  /** Lo mismo en dólares al momento (null si no hay cotización para convertir). */
  amountUsd: number | null
  fxRate: number | null
  kind: 'expense' | 'income' | 'adjustment'
  category?: string | null
  description?: string | null
  /** ISO. Por defecto, ahora. */
  occurredAt?: string
}

export interface AccountInput {
  name: string
  kind: Account['kind']
  currency: Currency
  color: SysColor
  holder: string | null
  alias: string | null
  cbu: string | null
  opening_balance: number
}

export function useFinanceActions() {
  const { orgId } = useOrg()
  const { session } = useSession()
  const qc = useQueryClient()
  const uid = session?.user.id ?? null

  /** Saldos y movimientos van juntos; se espera a que vuelvan para cerrar la hoja con todo al día. */
  const refreshMoney = useCallback(() => {
    void qc.invalidateQueries({ queryKey: qk.dashboard(orgId) })
    return Promise.all([
      qc.invalidateQueries({ queryKey: qk.accounts(orgId) }),
      qc.invalidateQueries({ queryKey: qk.movements(orgId) }),
    ])
  }, [orgId, qc])

  return useMemo(
    () => ({
      /** Un gasto, un ingreso o un ajuste de saldo: una fila en el libro de la cuenta. */
      async addMovement(m: MovementInput) {
        const { error } = await supabase.from('account_movements').insert({
          org_id: orgId,
          account_id: m.accountId,
          amount: m.amount,
          amount_usd: m.amountUsd,
          fx_rate: m.fxRate,
          kind: m.kind,
          category: m.category?.trim() || null,
          description: m.description?.trim() || null,
          occurred_at: m.occurredAt ?? new Date().toISOString(),
          created_by: uid,
        })
        if (error) throw error
        await refreshMoney()
      },

      /** Pasar plata entre cuentas (y comprar o vender dólares): atómico, por RPC. */
      async transfer(p: { from: string; to: string; amountFrom: number; amountTo: number; note?: string }) {
        const { error } = await supabase.rpc('transfer_between_accounts', {
          p_org: orgId,
          p_from: p.from,
          p_to: p.to,
          p_amount_from: p.amountFrom,
          p_amount_to: p.amountTo,
          p_note: p.note?.trim() || null,
        })
        if (error) throw error
        await refreshMoney()
      },

      /** Alta o cambio de una cuenta. Sólo dueño y administradores (RLS). */
      async saveAccount(id: string | null, values: AccountInput) {
        if (id) {
          const { data, error } = await supabase.from('accounts').update(values).eq('id', id).eq('org_id', orgId).select('id')
          if (error) throw error
          if (!data || data.length === 0) throw denied()
        } else {
          const known = qc.getQueryData<Account[]>(qk.accounts(orgId)) ?? []
          const sort = known.reduce((max, a) => Math.max(max, a.sort ?? 0), 0) + 1
          const { error } = await supabase.from('accounts').insert({ org_id: orgId, ...values, sort })
          if (error) throw error
        }
        void qc.invalidateQueries({ queryKey: qk.dashboard(orgId) })
        await qc.invalidateQueries({ queryKey: qk.accounts(orgId) })
      },

      /** Anular una venta: la RPC devuelve el stock, revierte los cobros y la cuenta del proveedor. */
      async voidSale(saleId: string, reason: string) {
        const { error } = await supabase.rpc('void_sale', { p_sale: saleId, p_reason: reason.trim() || null })
        if (error) throw error
        for (const k of [qk.stock, qk.accounts, qk.movements, qk.suppliers, qk.dashboard]) {
          void qc.invalidateQueries({ queryKey: k(orgId) })
        }
        await qc.invalidateQueries({ queryKey: qk.sales(orgId) })
      },
    }),
    [orgId, qc, refreshMoney, uid],
  )
}
