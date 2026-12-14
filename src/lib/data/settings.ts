'use client'

// Lecturas y escrituras de Ajustes: canales de Meta, automatizaciones, claves
// de API, el estado de los secretos (el valor nunca vuelve al navegador), el
// equipo y las listas chicas que se editan desde ahí (cuotas, promos,
// etiquetas, respuestas rápidas).
// Las escrituras son optimistas: la pantalla cambia ya; si la base dice que no,
// vuelve atrás y el error sube a quien llamó, que lo muestra con errorMessage.

import { useCallback, useMemo } from 'react'
import { useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useOrg, useSession, type OrgMembership } from '@/lib/app/providers'
import type { ApiKey, Automation, Channel, FxDaily, Membership, Role } from '@/lib/db/types'
import { callFunction, DEMO, readFunctionError, supabase } from '@/lib/supabase/client'
import { qk, unwrap } from './core'

// Con RLS, cambiar o borrar una fila ajena no da error: simplemente no toca
// nada. Por eso se piden las filas afectadas y, si no vuelve ninguna, se avisa.
const NOTHING_CHANGED = 'No se pudo guardar: ya no existe o no tenés permiso para cambiarlo.'

type Written = PromiseLike<{ data: unknown; error: unknown }>

/** Un id listo para insertar: la fila optimista y la de la base son la misma. */
export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  // Sin randomUUID (http en la red local): un UUID v4 armado a mano.
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

/** Una contraseña al azar (para el token de verificación del webhook de Meta). */
export function randomToken(bytes = 20): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)), (x) => x.toString(16).padStart(2, '0')).join('')
}

/** Lo que encontró fonos-connect al probar un canal contra Meta. */
export interface ChannelReport {
  ok: boolean
  /** El primer problema, si hay. */
  message: string | null
  checks: { key: string; state: 'ok' | 'warn' | 'error'; text: string }[]
}

// ── Lecturas ─────────────────────────────────────────────────────────────────
export function useChannels() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.channels(orgId),
    queryFn: async () => unwrap(await supabase.from('channels').select('*').eq('org_id', orgId).order('created_at')) as Channel[],
    // Mientras se traen los chats del celular, el avance se mira seguido.
    refetchInterval: (q) => ((q.state.data as Channel[] | undefined)?.some((c) => c.history_status === 'running') ? 5_000 : false),
  })
}

/**
 * ¿Falta conectar esa plataforma? Entonces lo que se escribe queda guardado en
 * fonOS pero no le llega a nadie, y hay que decirlo. (El demo no manda nada: ahí no avisa.)
 */
export function useOffline(): (platform: string) => boolean {
  const { data } = useChannels()
  return useCallback((platform) => !DEMO && !!data && !data.some((c) => c.status === 'connected' && c.platform === platform), [data])
}

export function useAutomations() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.automations(orgId),
    queryFn: async () =>
      unwrap(await supabase.from('automations').select('*').eq('org_id', orgId).order('created_at')) as Automation[],
  })
}

/** Sólo dueño y administradores pueden leerlas (RLS): al resto ni se le pregunta. */
export function useApiKeys(enabled = true) {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.apiKeys(orgId),
    enabled,
    // Nada de claves en el disco, ni siquiera el prefijo.
    meta: { persist: false },
    queryFn: async () =>
      unwrap(
        await supabase.from('api_keys').select('id, org_id, name, prefix, last_used_at, revoked_at, created_at')
          .eq('org_id', orgId).order('created_at', { ascending: false }),
      ) as ApiKey[],
  })
}

export interface SecretStatus {
  name: string
  /** «••••4f2a»: los últimos cuatro caracteres, nunca el valor. */
  hint: string | null
  updated_at: string
}

/** Qué secretos están cargados. El valor no se puede leer desde la app. */
export function useSecrets() {
  const { orgId } = useOrg()
  return useQuery({
    queryKey: qk.secrets(orgId),
    meta: { persist: false },
    queryFn: async () => (unwrap(await supabase.rpc('secrets_status', { p_org: orgId })) ?? []) as SecretStatus[],
  })
}

export function findSecret(list: SecretStatus[] | undefined, name: string): SecretStatus | null {
  return list?.find((s) => s.name === name) ?? null
}

export interface FxSync {
  checked_at: string
  ok: boolean
  readings: number
  message: string | null
}

/** Cuándo se consultó InfoDolar por última vez y cómo salió (una sola fila, para todo fonOS). */
export function useFxSync() {
  const { orgId } = useOrg()
  return useQuery({
    // Cuelga de fx: «Actualizar ahora» y cada lectura nueva lo refrescan.
    queryKey: [...qk.fx(orgId), 'sync'],
    staleTime: 60_000,
    queryFn: async (): Promise<FxSync | null> => {
      const { data, error } = await supabase.from('fx_sync').select('checked_at, ok, readings, message').limit(1).maybeSingle()
      // Es un dato de cortesía: si no se puede leer, la pantalla sigue sin él.
      if (error) return null
      return (data as FxSync | null) ?? null
    },
  })
}

/**
 * Las cotizaciones de los últimos días de TODOS los tipos y plazas. Sirve para
 * saber qué se puede elegir y para mostrar cómo quedaría el dólar antes de
 * guardar un cambio de tipo o de plaza.
 */
export function useFxMarket() {
  const { orgId } = useOrg()
  return useQuery({
    // Cuelga de fxDaily: cuando entra una lectura nueva se refresca con el resto.
    queryKey: [...qk.fxDaily(orgId), 'market'],
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<FxDaily[]> => {
      const since = new Date(Date.now() - 16 * 86_400_000).toISOString().slice(0, 10)
      const rows = unwrap(
        await supabase.from('fx_daily').select('*').gte('day', since).order('day', { ascending: false }).limit(800),
      ) as FxDaily[]
      const n = (v: unknown) => (v === null || v === undefined ? null : Number(v))
      return rows
        .map((r) => ({ ...r, max_sell: n(r.max_sell), min_sell: n(r.min_sell), close_sell: n(r.close_sell), max_buy: n(r.max_buy) }))
        .reverse()
    },
  })
}

// ── Listas chicas: alta, cambio y baja con la caché al día ───────────────────
export interface Crud<T extends { id: string }> {
  create: (row: T) => Promise<void>
  update: (id: string, patch: Partial<T>) => Promise<void>
  remove: (id: string) => Promise<void>
}

/**
 * Alta, cambio y baja de una tabla de la organización. `keyOf` es la clave de
 * la lista en caché (qk.plans, qk.tags…): se actualiza antes de ir a la base.
 */
export function useCrud<T extends { id: string }>(table: string, keyOf: (org: string) => QueryKey): Crud<T> {
  const { orgId } = useOrg()
  const qc = useQueryClient()

  return useMemo(() => {
    const key = keyOf(orgId)
    const write = async (apply: (rows: T[]) => T[], send: () => Written, mustTouch: boolean) => {
      // Un refresco en vuelo pisaría el cambio optimista con datos viejos.
      await qc.cancelQueries({ queryKey: key })
      const before = qc.getQueryData<T[]>(key)
      if (before) qc.setQueryData<T[]>(key, apply(before))
      try {
        const res = await send()
        if (res.error) throw res.error
        if (mustTouch && Array.isArray(res.data) && res.data.length === 0) throw new Error(NOTHING_CHANGED)
      } catch (err) {
        if (before) qc.setQueryData<T[]>(key, before)
        throw err
      } finally {
        void qc.invalidateQueries({ queryKey: key })
      }
    }
    // El cliente no está tipado por tabla: las filas viajan como objetos sueltos.
    const plain = (v: object) => v as Record<string, unknown>
    return {
      create: (row) => write((rows) => [...rows, row], () => supabase.from(table).insert(plain(row)), false),
      update: (id, patch) =>
        write(
          (rows) => rows.map((r) => (r.id === id ? { ...r, ...patch } : r)),
          () => supabase.from(table).update(plain(patch)).eq('id', id).eq('org_id', orgId).select('id'),
          true,
        ),
      remove: (id) =>
        write(
          (rows) => rows.filter((r) => r.id !== id),
          () => supabase.from(table).delete().eq('id', id).eq('org_id', orgId).select('id'),
          true,
        ),
    }
  }, [keyOf, orgId, qc, table])
}

// ── Acciones sueltas ─────────────────────────────────────────────────────────
export type FxRefresh = 'updated' | 'same' | 'fresh'

export function useSettingsActions() {
  const { orgId, refresh } = useOrg()
  const { session } = useSession()
  const qc = useQueryClient()
  const uid = session?.user.id ?? null

  return useMemo(() => {
    /** Cambia el nombre de la organización (se ve al instante en toda la app). */
    const renameOrg = async (name: string) => {
      const key = ['memberships', uid]
      const before = qc.getQueryData<OrgMembership[]>(key)
      qc.setQueryData<OrgMembership[]>(key, (old) =>
        old?.map((m) => (m.org.id === orgId ? { ...m, org: { ...m.org, name } } : m)),
      )
      const { data, error } = await supabase.from('organizations').update({ name }).eq('id', orgId).select('id')
      if (error || !data?.length) {
        if (before) qc.setQueryData(key, before)
        throw error ?? new Error(NOTHING_CHANGED)
      }
      void refresh()
    }

    /** El dueño cambia el rol de alguien del equipo. */
    const setMemberRole = async (userId: string, role: Role) => {
      const key = ['org', orgId, 'members']
      await qc.cancelQueries({ queryKey: key })
      const before = qc.getQueryData<Membership[]>(key)
      qc.setQueryData<Membership[]>(key, (old) => old?.map((m) => (m.user_id === userId ? { ...m, role } : m)))
      const { data, error } = await supabase.from('memberships').update({ role }).eq('org_id', orgId).eq('user_id', userId).select('user_id')
      if (error || !data?.length) {
        if (before) qc.setQueryData(key, before)
        throw error ?? new Error(NOTHING_CHANGED)
      }
      void qc.invalidateQueries({ queryKey: key })
    }

    /**
     * Suma a alguien que ya tiene cuenta en fonOS, por su mail. Quién puede
     * sumar y con qué rol lo decide la base (add_member).
     */
    const addMember = async (email: string, role: Role) => {
      const { data, error } = await supabase.rpc('add_member', { p_org: orgId, p_email: email, p_role: role })
      if (error) throw error
      await qc.invalidateQueries({ queryKey: ['org', orgId, 'members'] })
      return data as Pick<Membership, 'user_id' | 'role' | 'display_name' | 'email'>
    }

    /** Saca a alguien del equipo: deja de entrar, pero lo que vendió y escribió queda. */
    const removeMember = async (userId: string) => {
      const { data, error } = await supabase.from('memberships').delete().eq('org_id', orgId).eq('user_id', userId).select('user_id')
      if (error) throw error
      if (!data?.length) throw new Error(NOTHING_CHANGED)
      void qc.invalidateQueries({ queryKey: ['org', orgId, 'members'] })
    }

    /**
     * Guarda un secreto de la organización (cifrado, del lado de la base). Con
     * el valor vacío lo borra. Acá no se registra ni se guarda nada del valor.
     */
    const saveSecret = async (name: string, value: string) => {
      const { error } = await supabase.rpc('set_secret', { p_org: orgId, p_name: name, p_value: value })
      if (error) throw error
      await qc.invalidateQueries({ queryKey: qk.secrets(orgId) })
    }

    /**
     * Prueba un canal contra Meta y activa los avisos de mensajes nuevos (sin
     * eso no llega ninguno). Cómo quedó lo guarda la función en el canal. Con un
     * PIN, antes registra el número en la API: el último paso de uno nuevo.
     */
    const connectChannel = async (id: string, pin?: string): Promise<ChannelReport> => {
      try {
        const res = await callFunction('fonos-connect', { channel_id: id, ...(pin ? { pin } : {}) })
        if (!res.ok) throw new Error((await readFunctionError(res)).message)
        return (await res.json()) as ChannelReport
      } finally {
        await qc.invalidateQueries({ queryKey: qk.channels(orgId) })
      }
    }

    /** Crea una clave de API. Devuelve la clave completa: es la ÚNICA vez que existe fuera de la base. */
    const createApiKey = async (name: string): Promise<string> => {
      const { data, error } = await supabase.rpc('create_api_key', { p_org: orgId, p_name: name })
      if (error) throw error
      const key = typeof data === 'string' ? data : ''
      if (!key) throw new Error('No se pudo crear la clave. Probá de nuevo.')
      // El modo demo devuelve una clave de mentira pero no guarda la fila: se
      // suma acá para que la lista la muestre igual que con la base real.
      if (DEMO) await supabase.from('api_keys').insert({ org_id: orgId, name, prefix: key.slice(0, 14), last_used_at: null, revoked_at: null })
      await qc.invalidateQueries({ queryKey: qk.apiKeys(orgId) })
      return key
    }

    /** Le pide a InfoDolar la cotización ya, sin esperar a la tarea programada. */
    const refreshFx = async (): Promise<FxRefresh> => {
      const res = await callFunction('fonos-tick', {})
      if (!res.ok) throw new Error((await readFunctionError(res)).message)
      const j = (await res.json().catch(() => null)) as { ok?: boolean; scraped?: number; inserted?: number; skipped?: boolean; message?: string } | null
      // Aunque una de las dos páginas de InfoDolar haya fallado, la otra pudo traer valores nuevos.
      await Promise.all([
        qc.invalidateQueries({ queryKey: qk.fx(orgId) }),
        qc.invalidateQueries({ queryKey: qk.fxDaily(orgId) }),
      ])
      if (j?.ok === false) throw new Error(`${j.message || 'No se pudo leer InfoDolar.'}${j.scraped ? '' : ' Se mantiene la última cotización.'}`)
      return j?.skipped ? 'fresh' : (j?.inserted ?? 0) > 0 ? 'updated' : 'same'
    }

    /**
     * Vacía los datos operativos de ESTA organización (fonos.clear_org_data):
     * chats y contactos, stock, ventas, proveedores, movimientos, promos,
     * automatizaciones y canales. Quedan cuotas, etiquetas, respuestas y ajustes.
     */
    const clearOrgData = async () => {
      const { error } = await supabase.rpc('clear_org_data', { p_org: orgId })
      if (error) throw error
      await qc.invalidateQueries({ queryKey: ['org', orgId] })
    }

    return { renameOrg, setMemberRole, addMember, removeMember, saveSecret, connectChannel, createApiKey, refreshFx, clearOrgData }
  }, [orgId, qc, refresh, uid])
}
