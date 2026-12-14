'use client'

// Seguimientos: los que están en curso, cuándo es el próximo toque de cada uno
// y lo que se puede hacer con ellos. Las reglas (horario, 24 h de Meta, a quién
// no molestar) están en src/lib/chats/followups.ts y son las mismas que usa la
// función que los manda sola.

import { useCallback, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useNow } from '@/lib/app/now'
import { useOrg } from '@/lib/app/providers'
import {
  followUpConfig, nextOpen, planNow, planTouch, productIn, renderTemplate, templateValues, touchText, worthFollowing, type FollowUpConfig, type TouchPlan,
} from '@/lib/chats/followups'
import { normalizarPendiente, type FilaPendiente, type Pendiente } from '@/lib/chats/pending'
import { callFunction, errorMessage, readFunctionError, supabase } from '@/lib/supabase/client'
import { qk, unwrap } from './core'
import { useChannels } from './settings'

interface Row {
  id: string
  conversation_id: string
  status: 'active' | 'paused'
  step: number
  touches: number
  anchor_at: string
  last_touch_at: string | null
  next_at: string | null
  created_at: string
  conversation: FilaPendiente & { kind: string; archived: boolean; channel_id?: string | null; ai_mode?: string | null }
}

export interface FollowUp extends Omit<Row, 'conversation'> {
  /** El chat, con la misma forma que en Por responder: la tarjeta es la misma. */
  chat: Pendiente
  /** El próximo toque; null cuando ya salieron todos y sólo queda esperar. */
  plan: TouchPlan | null
  /** Cómo saldría si alguien lo hace ya. */
  now: TouchPlan
  product: string | null
  /** Le toca a una persona: se aprueba (o se manda) a mano. */
  byHand: boolean
}

export function useFollowUpConfig(): FollowUpConfig {
  const { org } = useOrg()
  return useMemo(() => followUpConfig(org.settings.followups), [org.settings.followups])
}

/** Los canales por los que los toques pueden salir solos. */
function useLiveChannels(): Set<string> {
  const { data } = useChannels()
  return useMemo(() => new Set((data ?? []).filter((c) => c.status === 'connected').map((c) => c.id)), [data])
}

export function useFollowUps() {
  const { orgId, org } = useOrg()
  const cfg = useFollowUpConfig()
  const live = useLiveChannels()
  const now = useNow(30_000)
  const query = useQuery({
    queryKey: qk.followUps(orgId),
    queryFn: async () => (unwrap(await supabase.rpc('follow_ups_board', { p_org: orgId })) ?? []) as Row[],
  })

  const list = useMemo(() => {
    const out: FollowUp[] = []
    for (const { conversation, ...row } of query.data ?? []) {
      // Con los seguimientos apagados sólo queda lo que alguien programó a mano.
      if (!cfg.enabled && !row.next_at) continue
      const chat = normalizarPendiente(conversation)
      const sent = chat.hilo.findLast((m) => m.direction === 'outbound')
      const said = chat.hilo.findLast((m) => m.direction === 'inbound')
      // Lo que no vale la pena seguir lo cierra el servidor; mientras tanto no se muestra.
      if (!row.next_at) {
        const v = worthFollowing({
          kind: conversation.kind, archived: conversation.archived, intent: conversation.intent, lastInbound: said?.body ?? null,
          lastInboundAt: conversation.last_inbound_at, lastOutbound: sent?.body ?? null, lastOutboundType: sent?.type ?? null, touches: row.touches,
        })
        if (!v.ok) continue
      }
      const plan = planTouch(row, conversation.last_inbound_at, conversation.platform, cfg, org.timezone, now)
      // Lo que la función no manda sola: igual que en fonos-followup.
      const alone = cfg.enabled && cfg.mode === 'auto' && plan?.channel !== 'manual' && live.has(conversation.channel_id ?? '') && conversation.ai_mode !== 'off'
      out.push({
        ...row, chat, plan, now: planNow(row, conversation.last_inbound_at, conversation.platform, cfg, org.timezone, now),
        product: productIn(...chat.hilo.filter((m) => m.direction === 'outbound').map((m) => m.body).reverse(), said?.body, chat.resumen),
        byHand: !alone,
      })
    }
    // Entre los que ya hay que mandar, primero los que pierden las 24 h de Meta.
    const closes = (f: FollowUp) => (f.plan?.channel === 'direct' ? Date.parse(f.chat.puedeResponderHasta ?? '') || Infinity : Infinity)
    return out.sort((a, b) => (a.plan?.at ?? Infinity) - (b.plan?.at ?? Infinity) || (closes(a) === closes(b) ? 0 : closes(a) - closes(b)))
  }, [query.data, cfg, live, now, org.timezone])

  /** Los que hay que mandar ahora y esperan el visto bueno de alguien. */
  const ready = useMemo(() => list.filter((f) => f.status === 'active' && f.plan?.due && f.byHand), [list])
  return { list, ready, now, loading: query.isPending }
}

export function useFollowUp(conversationId: string | null): FollowUp | null {
  const { list } = useFollowUps()
  return useMemo(() => list.find((f) => f.conversation_id === conversationId) ?? null, [list, conversationId])
}

export interface FollowUpStats { people: number; touches: number; replied: number; won: number; won_usd: number }
export function useFollowUpStats() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.followUpStats(orgId),
    queryFn: async () => unwrap(await supabase.rpc('follow_up_stats', { p_org: orgId, p_days: 30 })) as FollowUpStats,
  })
}

/** «Más tarde», respetando el horario del local. */
export function laterAt(cfg: FollowUpConfig, tz: string, hours: number, now = Date.now()): number {
  return nextOpen(now + hours * 3_600_000, cfg, tz)
}

export function useFollowUpActions() {
  const { orgId } = useOrg()
  const qc = useQueryClient()

  const refresh = useCallback(() => {
    void qc.invalidateQueries({ queryKey: qk.followUps(orgId) })
    void qc.invalidateQueries({ queryKey: qk.followUpStats(orgId) })
  }, [orgId, qc])

  /** Cambia la lista en pantalla ya; si la base dice que no, vuelve y avisa. */
  const apply = useCallback(
    async (change: (rows: Row[]) => Row[], run: () => PromiseLike<{ error: unknown }>): Promise<boolean> => {
      const key = qk.followUps(orgId)
      const before = qc.getQueryData<Row[]>(key)
      qc.setQueryData<Row[]>(key, (old) => (old ? change(old) : old))
      const { error } = await run()
      if (error) {
        qc.setQueryData(key, before)
        toast.error(errorMessage(error))
        return false
      }
      refresh()
      return true
    },
    [orgId, qc, refresh],
  )

  const setPaused = useCallback(
    (id: string, paused: boolean) => {
      const status = paused ? ('paused' as const) : ('active' as const)
      return apply((rows) => rows.map((r) => (r.id === id ? { ...r, status } : r)), () => supabase.from('follow_ups').update({ status }).eq('id', id))
    },
    [apply],
  )

  const stop = useCallback(
    (id: string, reason = 'Lo cortaste vos') =>
      apply(
        (rows) => rows.filter((r) => r.id !== id),
        () => supabase.from('follow_ups').update({ status: 'stopped', reason, ended_at: new Date().toISOString() }).eq('id', id),
      ),
    [apply],
  )

  /** Elegir a mano cuándo (o, sin fecha, volver al ritmo normal). Si el chat no tenía seguimiento, lo abre. */
  const plan = useCallback(
    async (conversationId: string, at: number | null): Promise<boolean> => {
      const next_at = at ? new Date(at).toISOString() : null
      return apply(
        (rows) => rows.map((r) => (r.conversation_id === conversationId ? { ...r, status: 'active' as const, next_at } : r)),
        () => supabase.rpc('plan_follow_up', { p_conversation: conversationId, p_at: next_at }),
      )
    },
    [apply],
  )

  /** Manda el toque por el canal del chat. Devuelve false si no salió (y explica por qué). */
  const send = useCallback(
    async (f: Pick<FollowUp, 'id' | 'step' | 'conversation_id'>, text: string): Promise<boolean> => {
      try {
        const res = await callFunction('fonos-followup', { action: 'send', id: f.id, step: f.step, text })
        if (!res.ok) throw await readFunctionError(res)
        const j = (await res.json().catch(() => null)) as { ok?: boolean; message?: string } | null
        if (j?.ok === false) throw new Error(j.message || 'No se pudo enviar el toque.')
        void qc.invalidateQueries({ queryKey: qk.messages(orgId, f.conversation_id) })
        void qc.invalidateQueries({ queryKey: qk.conversations(orgId) })
        return true
      } catch (err) {
        toast.error(errorMessage(err))
        return false
      } finally {
        refresh()
      }
    },
    [orgId, qc, refresh],
  )

  /** Lo mandó desde su teléfono: se cuenta como hecho. */
  const sentByPhone = useCallback(
    (f: Pick<FollowUp, 'id' | 'step'>) =>
      apply((rows) => rows.filter((r) => r.id !== f.id), () => supabase.rpc('touch_by_hand', { p_id: f.id, p_step: f.step })),
    [apply],
  )

  return { setPaused, stop, plan, send, sentByPhone }
}

// ── El texto del toque ───────────────────────────────────────────────────────
export interface TouchDraft {
  texto: string
  estado: 'escribiendo' | 'listo'
  origen: 'ia' | 'reglas'
  editado: boolean
  /** La IA leyó la charla y recomienda no insistir (dijo que no, ya compró…). */
  mejorNo?: string
}

export function useTouchDrafts() {
  const { org } = useOrg()
  const cfg = useFollowUpConfig()
  const [drafts, setDrafts] = useState<Record<string, TouchDraft>>({})
  const asked = useRef(new Set<string>())
  const aiOff = org.settings.ai?.enabled === false

  const request = useCallback(
    async (f: FollowUp, opts: { again?: string } = {}) => {
      // Un texto por toque: al pasar al siguiente se pide otro.
      const key = `${f.id}:${f.step}`
      if (!opts.again && asked.current.has(key)) return
      asked.current.add(key)
      const step = cfg.steps[f.step]
      const set = (d: TouchDraft) => setDrafts((all) => ({ ...all, [f.id]: d }))
      const rules = () =>
        set({
          texto: touchText({
            goal: f.now.goal, text: step?.text, firstName: f.chat.nombrePila, product: f.product,
            seed: `${f.id}${f.step}${opts.again ?? ''}`,
          }),
          estado: 'listo', origen: 'reglas', editado: false,
        })
      if (f.now.channel === 'template' && step?.template) {
        // Pasadas las 24 h Meta sólo deja mandar el texto que aprobó: es el que se muestra.
        const { body } = step.template
        return set({ texto: renderTemplate(body, templateValues(body, f.chat.nombrePila, f.product)), estado: 'listo', origen: 'reglas', editado: false })
      }
      if (aiOff || f.now.goal === 'own') return rules()
      set({ texto: '', estado: 'escribiendo', origen: 'ia', editado: false })
      try {
        const res = await callFunction('fonos-followup', { action: 'draft', id: f.id, previous: opts.again ?? null })
        if (!res.ok) return rules()
        const j = (await res.json()) as { send?: boolean; text?: string; origin?: 'ia' | 'reglas'; reason?: string }
        if (j.send === false) return set({ texto: '', estado: 'listo', origen: 'ia', editado: false, mejorNo: j.reason || 'Parece que no hace falta insistir' })
        if (!j.text?.trim()) return rules()
        set({ texto: j.text.trim(), estado: 'listo', origen: j.origin ?? 'reglas', editado: false })
      } catch {
        rules()
      }
    },
    [aiOff, cfg.steps],
  )

  const edit = useCallback(
    (id: string, texto: string) =>
      setDrafts((all) => ({ ...all, [id]: { texto, estado: 'listo', origen: all[id]?.origen ?? 'reglas', editado: true } })),
    [],
  )
  return { drafts, request, edit }
}
