'use client'

// Turnos: leer la agenda, agendar, mover, cambiar el estado y avisarle al
// cliente. Agendar y mover pasan por la base (book_appointment,
// move_appointment), que respeta los cupos aunque dos personas elijan el mismo
// horario a la vez. Mover se ve al instante (arrastrar y soltar no espera).

import { useCallback, useMemo } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useOrg } from '@/lib/app/providers'
import { agendaConfig, type AgendaConfig } from '@/lib/domain/agenda'
import type { Appointment, CalendarFeed } from '@/lib/db/types'
import { callFunction, DEMO, FUNCTIONS_URL, readFunctionError, supabase } from '@/lib/supabase/client'
import { qk, unwrap } from './core'

const SELECT = '*, contact:contacts(*)'

/** Los horarios, servicios y recordatorios del local, completos. */
export function useAgendaConfig(): AgendaConfig {
  const { org } = useOrg()
  return useMemo(() => agendaConfig(org.settings.agenda), [org.settings.agenda])
}

/** La zona horaria del local (los turnos se ven siempre en la hora del local). */
export function useOrgTz(): string {
  return useOrg().org.timezone || 'America/Argentina/Cordoba'
}

/** Los turnos que empiezan entre dos instantes (con los cancelados: la pantalla decide qué mostrar). */
export function useAppointments(fromIso: string, toIso: string, enabled = true) {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: [...qk.appointments(orgId), 'rango', fromIso, toIso],
    enabled,
    staleTime: 15_000,
    placeholderData: (prev) => prev,
    queryFn: async () =>
      unwrap(
        await supabase.from('appointments').select(SELECT).eq('org_id', orgId).gte('starts_at', fromIso).lt('starts_at', toIso)
          .order('starts_at').limit(1000),
      ) as Appointment[],
  })
}

/** Los turnos de una persona: los que vienen y los últimos que pasaron. */
export function useContactAppointments(contactId: string | null | undefined) {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: [...qk.appointments(orgId), 'contacto', contactId ?? '-'],
    enabled: !!contactId,
    queryFn: async () =>
      unwrap(
        await supabase.from('appointments').select(SELECT).eq('org_id', orgId).eq('contact_id', contactId!)
          .order('starts_at', { ascending: false }).limit(20),
      ) as Appointment[],
  })
}

export interface BookInput {
  startsAt: number
  minutes: number
  service: string
  contactId?: string | null
  conversationId?: string | null
  customerName?: string | null
  customerPhone?: string | null
  product?: string | null
  notes?: string | null
}

export type BookResult = { ok: true; row: Appointment } | { ok: false; busy: true } | { ok: false; busy: false; message: string }

/** Lo que pasó al avisarle al cliente. */
export interface NotifyResult {
  ok: boolean
  /** Salió (o, sin canal configurado, quedó guardado como enviado). */
  sent: boolean
  /** No se pudo mandar solo (pasaron 24 h sin plantilla, sin canal…): hay que mandarlo a mano. */
  manual?: boolean
  /** El texto, para copiarlo o mandarlo desde el teléfono. */
  text?: string
  message?: string
}

const isBusy = (e: unknown) => {
  const x = e as { hint?: string; message?: string } | null
  return x?.hint === 'ocupado' || /ocupado/i.test(x?.message ?? '')
}

export function useAgendaActions() {
  const { orgId } = useOrg()
  const qc = useQueryClient()
  const key = qk.appointments(orgId)

  const refresh = useCallback(() => qc.invalidateQueries({ queryKey: key }), [key, qc])

  /** Cambia un turno en todas las listas que lo tengan, ya mismo. Devuelve cómo estaban, para volver atrás. */
  const patchLocal = useCallback(
    (id: string, patch: Partial<Appointment>) => {
      const before = qc.getQueriesData<Appointment[]>({ queryKey: key })
      qc.setQueriesData<Appointment[]>({ queryKey: key }, (old) => (Array.isArray(old) ? old.map((a) => (a.id === id ? { ...a, ...patch } : a)) : old))
      return () => before.forEach(([k, v]) => qc.setQueryData(k, v))
    },
    [key, qc],
  )

  const book = useCallback(
    async (input: BookInput, opts: { force?: boolean } = {}): Promise<BookResult> => {
      const { data, error } = await supabase.rpc('book_appointment', {
        p: {
          org_id: orgId, starts_at: new Date(input.startsAt).toISOString(), minutes: input.minutes, service: input.service,
          contact_id: input.contactId ?? null, conversation_id: input.conversationId ?? null,
          customer_name: input.customerName ?? null, customer_phone: input.customerPhone ?? null,
          product: input.product ?? null, notes: input.notes ?? null, force: !!opts.force,
        },
      })
      if (error) return isBusy(error) ? { ok: false, busy: true } : { ok: false, busy: false, message: (error as { message?: string }).message ?? 'No se pudo agendar.' }
      void refresh()
      return { ok: true, row: data as Appointment }
    },
    [orgId, refresh],
  )

  /** Otro día u horario. Se ve movido ya; si la base dice que no, vuelve a su lugar. */
  const move = useCallback(
    async (a: Appointment, startsAt: number, opts: { minutes?: number; force?: boolean } = {}): Promise<BookResult> => {
      const minutes = opts.minutes ?? Math.round((Date.parse(a.ends_at) - Date.parse(a.starts_at)) / 60_000)
      const undo = patchLocal(a.id, {
        starts_at: new Date(startsAt).toISOString(), ends_at: new Date(startsAt + minutes * 60_000).toISOString(),
        customer_confirmed_at: null, notified_at: null,
      })
      const { data, error } = await supabase.rpc('move_appointment', {
        p_id: a.id, p_starts: new Date(startsAt).toISOString(), p_minutes: minutes, p_force: !!opts.force,
      })
      if (error) {
        undo()
        return isBusy(error) ? { ok: false, busy: true } : { ok: false, busy: false, message: (error as { message?: string }).message ?? 'No se pudo mover.' }
      }
      void refresh()
      return { ok: true, row: data as Appointment }
    },
    [patchLocal, refresh],
  )

  const setStatus = useCallback(
    async (a: Appointment, status: Appointment['status'], reason?: string) => {
      const patch: Partial<Appointment> = { status, ...(status === 'cancelled' ? { cancel_reason: reason?.trim() || null } : {}), ...(status === 'confirmed' ? { hold_until: null } : {}) }
      const undo = patchLocal(a.id, patch)
      const { data, error } = await supabase.from('appointments').update(patch).eq('id', a.id).eq('org_id', orgId).select('id')
      if (error || !data?.length) {
        undo()
        throw error ?? new Error('No se pudo guardar el cambio.')
      }
      void refresh()
    },
    [orgId, patchLocal, refresh],
  )

  const update = useCallback(
    async (a: Appointment, patch: Pick<Partial<Appointment>, 'notes' | 'product' | 'service' | 'customer_name' | 'customer_phone'>) => {
      const undo = patchLocal(a.id, patch)
      const { data, error } = await supabase.from('appointments').update(patch).eq('id', a.id).eq('org_id', orgId).select('id')
      if (error || !data?.length) {
        undo()
        throw error ?? new Error('No se pudo guardar el cambio.')
      }
      void refresh()
    },
    [orgId, patchLocal, refresh],
  )

  /** Le avisa al cliente por su chat (agendado, movido, cancelado, confirmado o un recordatorio ya). */
  const notify = useCallback(
    async (id: string, kind: 'booked' | 'moved' | 'cancelled' | 'confirmed' | 'remind'): Promise<NotifyResult> => {
      const res = await callFunction('fonos-agenda', { action: 'notify', appointment_id: id, kind })
      if (!res.ok) {
        const err = await readFunctionError(res)
        return { ok: false, sent: false, message: err.message }
      }
      void refresh()
      return (await res.json()) as NotifyResult
    },
    [refresh],
  )

  /** Le manda al cliente los horarios libres con botones para que elija. */
  const offer = useCallback(
    async (conversationId: string, service?: string | null): Promise<NotifyResult & { slots?: number }> => {
      const res = await callFunction('fonos-agenda', { action: 'offer', conversation_id: conversationId, service: service ?? null })
      if (!res.ok) {
        const err = await readFunctionError(res)
        return { ok: false, sent: false, message: err.message }
      }
      return (await res.json()) as NotifyResult & { slots?: number }
    },
    [],
  )

  return { book, move, setStatus, update, notify, offer, refresh }
}

// ── El calendario de Apple ───────────────────────────────────────────────────
export function useCalendarFeeds() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.calendarFeeds(orgId),
    meta: { persist: false },
    queryFn: async () =>
      unwrap(
        await supabase.from('calendar_feeds').select('id, org_id, user_id, label, hint, last_used_at, revoked_at, created_at')
          .eq('org_id', orgId).is('revoked_at', null).order('created_at', { ascending: false }),
      ) as CalendarFeed[],
  })
}

/** Las dos formas del enlace: webcal:// abre el «Suscribirse» del iPhone y de la Mac; https sirve para copiarlo. */
export function feedUrls(token: string): { https: string; webcal: string } {
  const https = `${FUNCTIONS_URL}/fonos-agenda/ics/${token}`
  return { https, webcal: https.replace(/^https?:\/\//, 'webcal://') }
}

export function useCalendarFeedActions() {
  const { orgId } = useOrg()
  const qc = useQueryClient()
  return useMemo(
    () => ({
      /** Crea un enlace. Devuelve el token: es la ÚNICA vez que existe fuera de la base. */
      create: async (label: string): Promise<string> => {
        const { data, error } = await supabase.rpc('create_calendar_feed', { p_org: orgId, p_label: label })
        if (error) throw error
        const token = typeof data === 'string' ? data : ''
        if (!token) throw new Error('No se pudo crear el enlace. Probá de nuevo.')
        if (DEMO) await supabase.from('calendar_feeds').insert({ org_id: orgId, label, hint: token.slice(-4), revoked_at: null, last_used_at: null })
        await qc.invalidateQueries({ queryKey: qk.calendarFeeds(orgId) })
        return token
      },
      revoke: async (id: string) => {
        const { data, error } = await supabase.from('calendar_feeds').update({ revoked_at: new Date().toISOString() }).eq('id', id).eq('org_id', orgId).select('id')
        if (error) throw error
        if (!data?.length) throw new Error('No se pudo desactivar: sólo el que lo creó o un administrador puede hacerlo.')
        await qc.invalidateQueries({ queryKey: qk.calendarFeeds(orgId) })
      },
    }),
    [orgId, qc],
  )
}
