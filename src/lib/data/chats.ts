'use client'

// Lecturas y acciones de los chats: el hilo de una conversación, mandar un
// mensaje (aparece al instante y después se confirma), etiquetas, leído,
// archivar, postergar y «Por responder».

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useOrg } from '@/lib/app/providers'
import { armarPilas, normalizarPendiente, type FilaPendiente, type Pilas } from '@/lib/chats/pending'
import type { Conversation, Message, Tag } from '@/lib/db/types'
import { buildCatalog } from '@/lib/domain/catalog'
import { suggestReply, type DraftContext } from '@/lib/domain/quick-draft'
import { callFunction, DEMO, errorMessage, readFunctionError, supabase } from '@/lib/supabase/client'
import { firstName } from '@/lib/utils'
import { useOffers, useStock } from './business'
import { fetchAll, qk, unwrap, useConversations, useFxRate, usePlans, usePromos } from './core'
import { MEDIA_BUCKET, uploadAttachment, type OutgoingMedia } from './media'

/** Los adjuntos que están saliendo (o fallaron): si hay que reintentar, el archivo sigue acá. */
const outbox = new Map<string, OutgoingMedia>()

// ── El hilo ──────────────────────────────────────────────────────────────────
export function useMessages(conversationId: string | null) {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.messages(orgId, conversationId ?? '-'),
    enabled: !!conversationId,
    queryFn: async () =>
      (
        unwrap(
          await supabase.from('messages').select('*').eq('conversation_id', conversationId!)
            .order('created_at', { ascending: false }).limit(300),
        ) as Message[]
      ).reverse(),
  })
}

export function useConversation(id: string | null): Conversation | null {
  const { data } = useConversations()
  return useMemo(() => data?.find((c) => c.id === id) ?? null, [data, id])
}

// ── Acciones ─────────────────────────────────────────────────────────────────
export function useChatActions() {
  const { orgId } = useOrg()
  const qc = useQueryClient()

  /** Cambia la conversación en pantalla ya, y después en la base (si falla, vuelve). */
  const patch = useCallback(
    async (id: string, changes: Partial<Conversation>) => {
      const key = qk.conversations(orgId)
      const before = qc.getQueryData<Conversation[]>(key)
      qc.setQueryData<Conversation[]>(key, (old) => old?.map((c) => (c.id === id ? { ...c, ...changes } : c)))
      const { error } = await supabase.from('conversations').update(changes).eq('id', id)
      if (error) {
        qc.setQueryData(key, before)
        toast.error(errorMessage(error))
        return false
      }
      void qc.invalidateQueries({ queryKey: qk.pending(orgId) })
      return true
    },
    [orgId, qc],
  )

  const markRead = useCallback(
    (c: Conversation) => {
      if (c.unread_count > 0) void patch(c.id, { unread_count: 0 })
    },
    [patch],
  )

  /**
   * Sube el adjunto (si hace falta) y le pide a fonos-send que mande el mensaje.
   * El id viaja como `client_id`: reintentar manda EL MISMO mensaje, no otro.
   */
  const dispatch = useCallback(
    async (m: Message, media: OutgoingMedia | undefined): Promise<boolean> => {
      const mKey = qk.messages(orgId, m.conversation_id)
      const settle = (changes: Partial<Message>) =>
        qc.setQueryData<Message[]>(mKey, (old) => old?.map((x) => (x.id === m.id ? { ...x, ...changes } : x)))
      const body = (m.body ?? '').trim()

      try {
        let attached: Record<string, unknown> | undefined
        if (m.type !== 'text') {
          // Si ya había subido (falló después, al mandar), no se sube de nuevo.
          let path = m.media_url?.startsWith(`${MEDIA_BUCKET}/`) ? m.media_url.slice(MEDIA_BUCKET.length + 1) : null
          if (!path) {
            if (!media) throw new Error('Ese archivo ya no está en este dispositivo. Adjuntalo de nuevo.')
            path = await uploadAttachment(orgId, m.conversation_id, m.id, media)
            if (!DEMO) settle({ media_url: `${MEDIA_BUCKET}/${path}` })
          }
          const meta = (m.media_meta ?? {}) as { filename?: string; size?: number; width?: number; height?: number }
          attached = {
            path, mime: m.media_mime, filename: meta.filename, size: meta.size,
            ...(meta.width && meta.height ? { width: meta.width, height: meta.height } : {}),
            // El modo demo no tiene depósito: muestra el archivo desde la memoria.
            ...(DEMO && media?.previewUrl ? { demo_url: media.previewUrl } : {}),
          }
        }
        const res = await callFunction('fonos-send', {
          conversation_id: m.conversation_id, ...(body ? { body } : {}), ...(attached ? { media: attached } : {}), client_id: m.id,
        })
        if (!res.ok) {
          const err = await readFunctionError(res)
          settle({ status: 'failed', error: err.message })
          toast.error(err.message)
          return false
        }
        const j = (await res.json().catch(() => null)) as { ok?: boolean; message?: unknown } | null
        if (j && j.ok === false) {
          settle({ status: 'failed', error: typeof j.message === 'string' ? j.message : 'No se pudo enviar' })
          toast.error(typeof j.message === 'string' ? j.message : 'No se pudo enviar el mensaje.')
          return false
        }
        outbox.delete(m.id)
        // Si el tiempo real ya lo puso en «entregado» o «leído», no se pisa.
        qc.setQueryData<Message[]>(mKey, (old) => old?.map((x) => (x.id === m.id && x.status === 'pending' ? { ...x, status: 'sent', error: null } : x)))
        void qc.invalidateQueries({ queryKey: qk.pending(orgId) })
        return true
      } catch (err) {
        settle({ status: 'failed', error: errorMessage(err) })
        toast.error(errorMessage(err))
        return false
      }
    },
    [orgId, qc],
  )

  const send = useCallback(
    async (conversationId: string, text: string, sender: 'user' | 'ai' = 'user', media?: OutgoingMedia): Promise<boolean> => {
      const body = text.trim()
      if (!body && !media) return false
      const id = crypto.randomUUID()
      const now = new Date().toISOString()
      const type = media?.kind ?? 'text'
      const optimistic: Message = {
        id, org_id: orgId, conversation_id: conversationId, direction: 'outbound', type, body: body || null,
        // La foto se ve ya mismo, desde el dispositivo; cuando termina de subir pasa a apuntar al depósito.
        media_url: media?.previewUrl ?? null, media_mime: media?.mime ?? null,
        media_meta: media ? { filename: media.filename, size: media.size, width: media.width, height: media.height } : null,
        status: 'pending', external_id: null, reply_to_id: null, sender, error: null, created_at: now,
      }
      if (media) outbox.set(id, media)
      qc.setQueryData<Message[]>(qk.messages(orgId, conversationId), (old) => (old ? [...old, optimistic] : old))
      qc.setQueryData<Conversation[]>(qk.conversations(orgId), (old) =>
        old?.map((c) =>
          c.id === conversationId
            ? { ...c, last_message_at: now, last_message_preview: body, last_message_dir: 'outbound', last_message_type: type, last_message_status: 'pending', waiting_since: null, unread_count: 0 }
            : c,
        ),
      )
      return dispatch(optimistic, media)
    },
    [dispatch, orgId, qc],
  )

  /** Reintenta uno que falló: es el mismo mensaje (misma burbuja), no una copia. */
  const resend = useCallback(
    (m: Message) => {
      qc.setQueryData<Message[]>(qk.messages(orgId, m.conversation_id), (old) =>
        old?.map((x) => (x.id === m.id ? { ...x, status: 'pending', error: null } : x)))
      return dispatch({ ...m, status: 'pending', error: null }, outbox.get(m.id))
    },
    [dispatch, orgId, qc],
  )

  const toggleTag = useCallback(
    async (c: Conversation, tag: Tag) => {
      const has = (c.tags ?? []).some((t) => t.tag.id === tag.id)
      const key = qk.conversations(orgId)
      qc.setQueryData<Conversation[]>(key, (old) =>
        old?.map((x) =>
          x.id === c.id
            ? { ...x, tags: has ? (x.tags ?? []).filter((t) => t.tag.id !== tag.id) : [...(x.tags ?? []), { tag, source: 'user' as const }] }
            : x,
        ),
      )
      const res = has
        ? await supabase.from('conversation_tags').delete().eq('conversation_id', c.id).eq('tag_id', tag.id)
        : await supabase.from('conversation_tags').insert({ conversation_id: c.id, tag_id: tag.id, org_id: orgId, source: 'user' })
      if (res.error) {
        toast.error(errorMessage(res.error))
        void qc.invalidateQueries({ queryKey: key })
      }
    },
    [orgId, qc],
  )

  /** «Listo»: nadie tiene que contestar (un gracias, algo ya resuelto por otro lado). */
  const markHandled = useCallback((id: string) => patch(id, { waiting_since: null, snoozed_until: null }), [patch])
  /** «Después»: sale de Por responder por un rato. */
  const snooze = useCallback(
    (id: string, minutes = 60) => patch(id, { snoozed_until: new Date(Date.now() + minutes * 60_000).toISOString() }),
    [patch],
  )

  return { patch, markRead, send, resend, toggleTag, markHandled, snooze }
}

// ── Por responder ────────────────────────────────────────────────────────────
export function usePending() {
  const { orgId } = useOrg()
  const query = useQuery({
    queryKey: qk.pending(orgId),
    queryFn: async () => (unwrap(await supabase.rpc('pending_conversations', { p_org: orgId })) ?? []) as FilaPendiente[],
  })
  // El reloj: las ventanas se cierran y lo postergado vuelve sin recargar.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(t)
  }, [])
  const pilas: Pilas = useMemo(() => {
    const lista = (query.data ?? [])
      .filter((f) => !(f.snoozed_until && Date.parse(f.snoozed_until) > now))
      .map(normalizarPendiente)
    return armarPilas(lista, now)
  }, [query.data, now])
  return { pilas, now, loading: query.isPending, refetch: query.refetch }
}

// ── Borradores de respuesta ──────────────────────────────────────────────────
export type AjusteBorrador = 'otra' | 'mas_corta' | 'mas_calida' | 'cerrar'

export interface Borrador {
  texto: string
  estado: 'escribiendo' | 'listo' | 'error'
  /** 'ia' lo escribió Claude; 'reglas' salió del borrador rápido (sin clave de IA). */
  origen: 'ia' | 'reglas'
  editado: boolean
  error?: string
}

/** Lo que el borrador rápido necesita saber del negocio (se arma una vez). */
export function useDraftContext() {
  const { org } = useOrg()
  const stock = useStock()
  const offers = useOffers()
  const plans = usePlans()
  const promos = usePromos()
  const fxRate = useFxRate()
  return useMemo(
    () => ({
      catalog: buildCatalog(stock.data ?? [], offers.data ?? [], org.settings.pricing ?? {}),
      fxRate,
      plans: (plans.data ?? []).filter((p) => p.is_active),
      business: org.settings.business ?? {},
      promos: (promos.data ?? []).filter((p) => p.is_active).map((p) => p.description ?? p.name),
    }),
    [stock.data, offers.data, org.settings.pricing, org.settings.business, fxRate, plans.data, promos.data],
  )
}

/**
 * Los borradores por conversación. Pide el de la IA (llega letra por letra); si
 * la organización no tiene clave o la función no responde, cae al borrador
 * rápido por reglas para que la tarjeta nunca quede vacía.
 */
export function useDrafts() {
  const { orgId, org } = useOrg()
  const base = useDraftContext()
  const baseRef = useRef(base)
  baseRef.current = base
  const [drafts, setDrafts] = useState<Record<string, Borrador>>({})
  const running = useRef(new Map<string, AbortController>())
  const aiOff = useRef(org.settings.ai?.enabled === false)
  aiOff.current = org.settings.ai?.enabled === false

  const set = useCallback((id: string, b: Borrador | ((old: Borrador | undefined) => Borrador)) => {
    setDrafts((d) => ({ ...d, [id]: typeof b === 'function' ? b(d[id]) : b }))
  }, [])

  const request = useCallback(
    async (
      conv: { id: string; nombrePila: string | null; waiting: string[]; alreadyTalking: boolean; saved?: string | null },
      opts: { adjust?: AjusteBorrador; previous?: string; force?: boolean } = {},
    ) => {
      if (!opts.adjust && !opts.force) {
        if (running.current.has(conv.id)) return
        if (conv.saved) {
          set(conv.id, (old) => old ?? { texto: conv.saved!, estado: 'listo', origen: 'ia', editado: false })
          return
        }
      }
      running.current.get(conv.id)?.abort()
      const ctrl = new AbortController()
      running.current.set(conv.id, ctrl)
      set(conv.id, { texto: '', estado: 'escribiendo', origen: 'ia', editado: false })

      const fallback = (aviso?: string) => {
        const ctx: DraftContext = { ...baseRef.current, firstName: conv.nombrePila, waiting: conv.waiting, alreadyTalking: conv.alreadyTalking }
        let texto = suggestReply(ctx)
        if (opts.adjust === 'mas_corta') texto = texto.split(/(?<=[.?!])\s+/).slice(0, 2).join(' ')
        set(conv.id, { texto, estado: 'listo', origen: 'reglas', editado: false, error: aviso })
      }

      if (aiOff.current) {
        running.current.delete(conv.id)
        return fallback()
      }

      try {
        const res = await callFunction(
          'fonos-ai',
          { action: 'draft', org_id: orgId, conversation_id: conv.id, adjust: opts.adjust ?? null, previous: opts.previous ?? null },
          { signal: ctrl.signal },
        )
        if (!res.ok || !res.body) {
          const err = await readFunctionError(res)
          // Sin clave o sin función: no es un error para quien atiende, hay borrador igual.
          return fallback(err.code === 'sin_clave' || err.code === 'no_disponible' ? undefined : err.message)
        }
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let texto = ''
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          texto += decoder.decode(value, { stream: true })
          const parcial = texto
          set(conv.id, { texto: parcial, estado: 'escribiendo', origen: 'ia', editado: false })
        }
        texto = texto.trim()
        if (!texto) return fallback()
        set(conv.id, { texto, estado: 'listo', origen: 'ia', editado: false })
      } catch (err) {
        if (ctrl.signal.aborted) return
        fallback()
        console.warn('[borrador]', errorMessage(err))
      } finally {
        if (running.current.get(conv.id) === ctrl) running.current.delete(conv.id)
      }
    },
    [orgId, set],
  )

  const edit = useCallback(
    (id: string, texto: string) => set(id, (old) => ({ texto, estado: 'listo', origen: old?.origen ?? 'reglas', editado: true })),
    [set],
  )
  const clear = useCallback((id: string) => {
    running.current.get(id)?.abort()
    setDrafts((d) => {
      const next = { ...d }
      delete next[id]
      return next
    })
  }, [])

  useEffect(() => {
    const map = running.current
    return () => map.forEach((c) => c.abort())
  }, [])

  return { drafts, request, edit, clear }
}

/** El nombre para saludar de una conversación de la lista. */
export function pilaDe(c: Conversation): string | null {
  return firstName(c.contact?.name)
}

// ── Borrar a una persona ─────────────────────────────────────────────────────
/**
 * Cuando alguien lo pide (ver /privacidad): su ficha, sus charlas y sus archivos,
 * para siempre. Las ventas quedan, porque el local las necesita. Sólo dueño y
 * administradores (lo decide la base).
 */
export async function forgetContact(contactId: string): Promise<void> {
  // Las fichas que se unieron a ésta son la misma persona.
  const same = unwrap(await supabase.from('contacts').select('id').eq('merged_into', contactId)) as { id: string }[]
  const ids = [contactId, ...same.map((c) => c.id)]
  const chats = unwrap(await supabase.from('conversations').select('id').in('contact_id', ids)) as { id: string }[]

  // Primero los archivos: sin la charla ya no se sabría cuáles eran.
  const paths: string[] = []
  for (const c of chats) {
    const rows = await fetchAll<{ media_url: string | null }>((from, to) =>
      supabase.from('messages').select('id, media_url').eq('conversation_id', c.id).not('media_url', 'is', null).order('id').range(from, to))
    for (const m of rows) if (m.media_url?.startsWith(`${MEDIA_BUCKET}/`)) paths.push(m.media_url.slice(MEDIA_BUCKET.length + 1))
  }
  const bucket = supabase.storage.from(MEDIA_BUCKET)
  for (let i = 0; i < paths.length; i += 100) {
    const batch = paths.slice(i, i + 100)
    const { data, error } = await bucket.remove(batch)
    if (error) throw error
    // Sin permiso, el depósito no da error: devuelve menos archivos. Si alguno
    // sigue ahí no se borra la charla, que es lo único que dice de quién es.
    const removed = new Set((data ?? []).map((f) => f.name))
    const rest = batch.filter((p) => !removed.has(p))
    if (rest.length === 0) continue
    const { data: still } = await bucket.createSignedUrls(rest, 60)
    if (still?.some((f) => !f.error && f.signedUrl)) throw new Error('No pudimos borrar los archivos de la charla. Probá de nuevo.')
  }

  // La ficha arrastra sus charlas, mensajes, etiquetas y seguimientos.
  const gone = unwrap(await supabase.from('contacts').delete().in('id', ids).select('id')) as { id: string }[]
  if (gone.length === 0) throw new Error('Sólo el dueño o un administrador puede borrar a una persona.')
}
