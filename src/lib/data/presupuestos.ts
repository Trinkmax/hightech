'use client'

// Presupuestos: los que salieron (por persona) y el logo de la organización,
// que va en cada imagen. El logo vive en el bucket privado fonos-media
// («<org>/marca/…») y organizations.logo_url guarda su ruta, igual que los adjuntos.

import { useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useOrg } from '@/lib/app/providers'
import type { QuoteRow } from '@/lib/db/types'
import { quoteLook, type QuoteLook } from '@/lib/domain/presupuesto'
import { DEMO, supabase } from '@/lib/supabase/client'
import { qk, unwrap } from './core'
import { MEDIA_BUCKET, rememberLocalPreview, useMediaUrl } from './media'
import { newId } from './settings'

export function useQuoteLook(): QuoteLook {
  const { org } = useOrg()
  return useMemo(() => quoteLook(org.settings.quotes), [org.settings.quotes])
}

/** El logo de la organización, listo para mostrar o dibujar (null si no cargó uno). */
export function useOrgLogo(): { url: string | null; pending: boolean } {
  const { org } = useOrg()
  const { url, pending } = useMediaUrl(org.logo_url)
  return { url: org.logo_url ? url : null, pending }
}

export function useQuotes(contactId?: string | null) {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: [...qk.quotes(orgId), contactId ?? 'todos'],
    enabled: contactId !== null,
    queryFn: async () => {
      let q = supabase.from('quotes').select('*').eq('org_id', orgId)
      if (contactId) q = q.eq('contact_id', contactId)
      const rows = unwrap(await q.order('created_at', { ascending: false }).limit(contactId ? 10 : 100)) as QuoteRow[]
      return rows.map((r) => ({ ...r, total_usd: Number(r.total_usd), discount_usd: Number(r.discount_usd), total_ars: r.total_ars === null ? null : Number(r.total_ars) }))
    },
  })
}

/** Achica el logo a 800 px y lo deja en PNG: conserva la transparencia y pesa poco. */
async function prepareLogo(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    await img.decode()
    const scale = Math.min(1, 800 / Math.max(img.naturalWidth || 800, img.naturalHeight || 800))
    const w = Math.max(1, Math.round((img.naturalWidth || 800) * scale))
    const h = Math.max(1, Math.round((img.naturalHeight || 800) * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('No pudimos preparar el logo.')
    ctx.drawImage(img, 0, 0, w, h)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
    if (!blob) throw new Error('No pudimos preparar el logo.')
    return blob
  } catch (err) {
    throw err instanceof Error && err.message.startsWith('No pudimos') ? err : new Error('No pudimos leer esa imagen. Probá con un PNG o un JPG.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function useQuoteActions() {
  const { orgId, refresh } = useOrg()
  const qc = useQueryClient()
  return useMemo(
    () => ({
      /** Guarda el presupuesto y devuelve su número (lo pone la base). */
      create: async (row: Omit<QuoteRow, 'id' | 'org_id' | 'number' | 'created_at' | 'updated_at' | 'created_by'>): Promise<QuoteRow> => {
        const { data, error } = await supabase.from('quotes').insert({ ...row, org_id: orgId }).select('*').single()
        if (error) throw error
        void qc.invalidateQueries({ queryKey: qk.quotes(orgId) })
        return data as QuoteRow
      },
      setStatus: async (id: string, status: QuoteRow['status']) => {
        const { error } = await supabase.from('quotes').update({ status }).eq('id', id).eq('org_id', orgId)
        if (error) throw error
        void qc.invalidateQueries({ queryKey: qk.quotes(orgId) })
      },
      /** Sube el logo y lo deja como el de la organización (dueño o administrador). */
      uploadLogo: async (file: File) => {
        if (!file.type.startsWith('image/')) throw new Error('El logo tiene que ser una imagen (PNG, JPG o SVG).')
        const blob = await prepareLogo(file)
        const path = `${orgId}/marca/logo-${newId()}.png`
        const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, blob, { contentType: 'image/png' })
        if (error) throw error
        rememberLocalPreview(path, URL.createObjectURL(blob))
        // En el demo no hay depósito: el logo se ve desde la memoria.
        const ref = DEMO ? URL.createObjectURL(blob) : `${MEDIA_BUCKET}/${path}`
        const res = await supabase.from('organizations').update({ logo_url: ref }).eq('id', orgId).select('id')
        if (res.error) throw res.error
        if (!res.data?.length) throw new Error('Sólo el dueño o un administrador puede cambiar el logo.')
        await refresh()
      },
      removeLogo: async () => {
        const res = await supabase.from('organizations').update({ logo_url: null }).eq('id', orgId).select('id')
        if (res.error) throw res.error
        await refresh()
      },
    }),
    [orgId, qc, refresh],
  )
}
