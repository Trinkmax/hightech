'use client'

// Tasaciones: el valor de base de un modelo (de la tabla del dueño, las listas
// de los proveedores o el stock), guardar lo que se tasó y leer lo que se le
// tasó a una persona.

import { useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useOrg } from '@/lib/app/providers'
import type { AppraisalRow } from '@/lib/db/types'
import type { DeviceCategory } from '@/lib/domain/devices'
import { variantKey, type Category } from '@/lib/domain/price-list-parser'
import { publicPriceUsd } from '@/lib/domain/pricing'
import { tradeInBase, tradeInConfig, type BaseResult, type TradeInConfig } from '@/lib/domain/tasacion'
import { supabase } from '@/lib/supabase/client'
import { useOffers, useStock } from './business'
import { qk, unwrap } from './core'

export function useTradeInConfig(): TradeInConfig {
  const { org } = useOrg()
  return useMemo(() => tradeInConfig(org.settings.tradein), [org.settings.tradein])
}

/** La clave de variante con la que se busca el modelo en las listas («iphone-13-128»). */
export function tradeKey(category: DeviceCategory, model: string, storage: string | null): string {
  // En los relojes el tamaño va en el nombre (así los escriben las listas).
  if (category === 'watch' && storage) return variantKey('watch', `${model} ${storage}`, null)
  return variantKey(category as Category, model, storage)
}

export interface TradeBase extends BaseResult {
  key: string
  /** A cuánto se revendería un usado igual (para el vendedor, nunca para el cliente). */
  resaleUsd: number | null
  /** El sellado más barato hoy, para comparar. */
  newCostUsd: number | null
}

/** El valor de base del modelo elegido, con todo lo que hay hoy en las listas y el stock. */
export function useTradeBase(category: DeviceCategory, model: string, storage: string | null, year: number | null): TradeBase & { loading: boolean } {
  const { org } = useOrg()
  const cfg = useTradeInConfig()
  const offers = useOffers()
  const stock = useStock()
  return useMemo(() => {
    const key = model ? tradeKey(category, model, storage) : ''
    const used = (offers.data ?? []).filter((o) => o.variant_key === key && (o.condition === 'used' || o.condition === 'cpo') && o.price_usd)
    const sealed = (offers.data ?? []).filter((o) => o.variant_key === key && o.condition === 'new' && o.price_usd)
    const mine = (stock.data ?? []).filter((s) => s.variant_key === key && s.condition === 'used' && s.status === 'available')
    const min = (xs: number[]) => (xs.length ? Math.min(...xs) : null)
    const usedCost = min(used.map((o) => Number(o.price_usd)))
    const stockUsedCost = min(mine.map((s) => s.cost_usd).filter((c) => c > 0))
    const newCost = min(sealed.map((o) => Number(o.price_usd)))
    const base = tradeInBase({ variantKey: key || null, usedCost, stockUsedCost, newCost, year }, cfg)
    const resale = min(mine.map((s) => s.price_usd).filter((p) => p > 0))
      ?? (usedCost ? publicPriceUsd(usedCost, { condition: 'used', category }, org.settings.pricing ?? {}) : null)
    return { ...base, key, resaleUsd: resale, newCostUsd: newCost, loading: offers.isPending || stock.isPending }
  }, [category, model, storage, year, offers.data, offers.isPending, stock.data, stock.isPending, cfg, org.settings.pricing])
}

export function useContactAppraisals(contactId: string | null | undefined) {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: [...qk.appraisals(orgId), 'contacto', contactId ?? '-'],
    enabled: !!contactId,
    queryFn: async () => {
      const rows = unwrap(
        await supabase.from('appraisals').select('*').eq('org_id', orgId).eq('contact_id', contactId!).order('created_at', { ascending: false }).limit(10),
      ) as AppraisalRow[]
      return rows.map((r) => ({ ...r, base_usd: Number(r.base_usd), offer_usd: Number(r.offer_usd) }))
    },
  })
}

export function useAppraisalActions() {
  const { orgId } = useOrg()
  const qc = useQueryClient()
  return useMemo(
    () => ({
      save: async (row: Omit<AppraisalRow, 'id' | 'org_id' | 'created_at' | 'created_by'>) => {
        const { data, error } = await supabase.from('appraisals').insert({ ...row, org_id: orgId }).select('*').single()
        if (error) throw error
        void qc.invalidateQueries({ queryKey: qk.appraisals(orgId) })
        return data as AppraisalRow
      },
    }),
    [orgId, qc],
  )
}
