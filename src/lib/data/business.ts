'use client'

// Lecturas del negocio que comparten varias pantallas: stock, proveedores y sus
// ofertas, el catálogo de venta, ventas, movimientos y pedidos.
// (Los numeric de Postgres pueden llegar como texto: acá se pasan a número.)

import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase/client'
import { useOrg } from '@/lib/app/providers'
import { buildCatalog, type CatalogEntry } from '@/lib/domain/catalog'
import type {
  Contact, Movement, Offer, PriceList, PurchaseOrder, PurchaseOrderItem, Sale, SaleItem, SalePayment, StockItem,
  SupplierBalance, SupplierLedgerRow, SupplierSource,
} from '@/lib/db/types'
import { fetchAll, qk, unwrap } from './core'

const n = (v: unknown) => (v === null || v === undefined ? 0 : Number(v))

// ── Stock ────────────────────────────────────────────────────────────────────
export function useStock() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.stock(orgId),
    queryFn: async () => {
      const rows = unwrap(
        await supabase.from('stock_items').select('*').eq('org_id', orgId)
          .in('status', ['available', 'reserved', 'service'])
          .order('received_at', { ascending: false }).limit(1000),
      ) as StockItem[]
      return rows.map((s) => ({ ...s, cost_usd: n(s.cost_usd), price_usd: n(s.price_usd) }))
    },
  })
}

// ── Proveedores ──────────────────────────────────────────────────────────────
export function useSuppliers() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.suppliers(orgId),
    queryFn: async () => {
      const rows = unwrap(await supabase.from('supplier_balances').select('*').eq('org_id', orgId).order('name')) as SupplierBalance[]
      return rows.map((s) => ({ ...s, balance_usd: n(s.balance_usd), consigned_value_usd: n(s.consigned_value_usd) }))
    },
  })
}

/** Lo que cada proveedor ofrece hoy (su último día de listas). */
export function useOffers() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.offers(orgId),
    queryFn: async () => {
      // Un local con muchos proveedores pasa fácil las 1000 ofertas: se traen todas.
      const rows = await fetchAll<Offer>((from, to) => supabase.from('supplier_offers').select('*').eq('org_id', orgId).order('id').range(from, to))
      return rows.map((o) => ({
        ...o,
        price_usd: o.price_usd === null ? null : n(o.price_usd),
        price_ars: o.price_ars === null ? null : n(o.price_ars),
        colors: o.colors ?? [],
      }))
    },
  })
}

export function usePriceLists(limit = 60) {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: [...qk.lists(orgId), limit],
    queryFn: async () =>
      unwrap(
        await supabase.from('price_lists').select('*').eq('org_id', orgId).order('received_at', { ascending: false }).limit(limit),
      ) as PriceList[],
  })
}

export function useSources() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.sources(orgId),
    queryFn: async () =>
      unwrap(await supabase.from('supplier_sources').select('*').eq('org_id', orgId).order('created_at')) as SupplierSource[],
  })
}

export function useSupplierLedger(supplierId: string | null) {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.ledger(orgId, supplierId ?? '-'),
    enabled: !!supplierId,
    queryFn: async () => {
      const rows = unwrap(
        await supabase.from('supplier_ledger').select('*').eq('org_id', orgId).eq('supplier_id', supplierId!)
          .order('occurred_at', { ascending: false }).limit(300),
      ) as SupplierLedgerRow[]
      return rows.map((r) => ({ ...r, amount_usd: n(r.amount_usd) }))
    },
  })
}

/** El catálogo de venta: stock propio + lo mejor de cada proveedor con el margen puesto. */
export function useCatalog(): { catalog: CatalogEntry[]; loading: boolean } {
  const { org } = useOrg()
  const stock = useStock()
  const offers = useOffers()
  const pricing = org.settings.pricing
  const catalog = useMemo(
    () => buildCatalog(stock.data ?? [], offers.data ?? [], pricing ?? {}),
    [stock.data, offers.data, pricing],
  )
  return { catalog, loading: stock.isPending || offers.isPending }
}

// ── Pedidos a proveedores ────────────────────────────────────────────────────
export type OrderWithItems = PurchaseOrder & { items: PurchaseOrderItem[] }

export function useOrders() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.orders(orgId),
    queryFn: async () => {
      const rows = unwrap(
        await supabase.from('purchase_orders').select('*, items:purchase_order_items(*)').eq('org_id', orgId)
          .order('created_at', { ascending: false }).limit(100),
      ) as OrderWithItems[]
      return rows.map((o) => ({
        ...o,
        total_usd: n(o.total_usd),
        items: (o.items ?? []).map((i) => ({ ...i, unit_price_usd: n(i.unit_price_usd) })),
      }))
    },
  })
}

// ── Ventas y plata ───────────────────────────────────────────────────────────
export type SaleFull = Sale & { items: SaleItem[]; payments: SalePayment[] }

export function useSales(limit = 200) {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: [...qk.sales(orgId), limit],
    queryFn: async () => {
      const rows = unwrap(
        await supabase.from('sales').select('*, items:sale_items(*), payments:sale_payments(*)').eq('org_id', orgId)
          .order('occurred_at', { ascending: false }).limit(limit),
      ) as SaleFull[]
      return rows.map((s) => ({
        ...s,
        subtotal_usd: n(s.subtotal_usd), discount_usd: n(s.discount_usd), total_usd: n(s.total_usd), fx_rate: n(s.fx_rate),
        total_ars: n(s.total_ars), cost_usd: n(s.cost_usd), profit_usd: n(s.profit_usd),
        items: (s.items ?? []).map((i) => ({ ...i, unit_price_usd: n(i.unit_price_usd), unit_cost_usd: n(i.unit_cost_usd), discount_usd: n(i.discount_usd), total_usd: n(i.total_usd) })),
        payments: (s.payments ?? []).map((p) => ({ ...p, amount: n(p.amount), amount_usd: n(p.amount_usd), surcharge_pct: n(p.surcharge_pct) })),
      }))
    },
  })
}

/** Qué se llevaron en esas ventas (los títulos, por venta): para verlo sin abrirlas. */
export function useSoldTitles(saleIds: string[]) {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: [...qk.sales(orgId), 'titulos', ...saleIds],
    enabled: saleIds.length > 0,
    queryFn: async () => {
      const rows = unwrap(
        await supabase.from('sale_items').select('sale_id, title').eq('org_id', orgId).in('sale_id', saleIds).order('created_at', { ascending: true }),
      ) as Pick<SaleItem, 'sale_id' | 'title'>[]
      const bySale: Record<string, string[]> = {}
      for (const r of rows) (bySale[r.sale_id] ??= []).push(r.title)
      return bySale
    },
  })
}

export function useMovements(limit = 400) {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: [...qk.movements(orgId), limit],
    queryFn: async () => {
      const rows = unwrap(
        await supabase.from('account_movements').select('*').eq('org_id', orgId)
          .order('occurred_at', { ascending: false }).limit(limit),
      ) as Movement[]
      return rows.map((m) => ({ ...m, amount: n(m.amount), amount_usd: m.amount_usd === null ? null : n(m.amount_usd) }))
    },
  })
}

export function useContacts() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.contacts(orgId),
    queryFn: async () =>
      unwrap(
        await supabase.from('contacts').select('*').eq('org_id', orgId).eq('kind', 'customer').is('merged_into', null)
          .order('created_at', { ascending: false }).limit(500),
      ) as Contact[],
  })
}
