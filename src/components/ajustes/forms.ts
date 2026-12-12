'use client'

// La mecánica que comparten los editores de Ajustes: correr una acción que
// guarda (ocupado → aviso o error legible), llevar un borrador con su «hay
// cambios», y no perder lo escrito si la hoja se cierra sin guardar.
//
// Cada hoja se monta de cero al abrirse (ver route.ts), así que el borrador
// arranca siempre con los valores de ese momento y no hace falta sincronizarlo.

import { useCallback, useId, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { haptic } from '@/lib/haptics'
import { errorMessage } from '@/lib/supabase/client'

/** Corre algo que guarda: marca «ocupado», avisa si salió bien y, si no, muestra el error en castellano. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  // El estado tarda un render en llegar: el candado evita el doble toque.
  const lock = useRef(false)

  const run = useCallback(async (fn: () => Promise<unknown>, ok?: string): Promise<boolean> => {
    if (lock.current) return false
    lock.current = true
    setBusy(true)
    try {
      await fn()
      haptic('success')
      if (ok) toast.success(ok)
      return true
    } catch (err) {
      haptic('warning')
      toast.error(errorMessage(err))
      return false
    } finally {
      lock.current = false
      setBusy(false)
    }
  }, [])

  return { busy, run }
}

/**
 * La hoja se puede cerrar arrastrándola: si había cambios sin guardar, en vez
 * de perderlos en silencio se ofrece guardarlos con un toque. (Quien viene de
 * Ajustes del iPhone espera que todo se guarde solo.)
 */
function offerUnsaved(what: string, save: () => unknown) {
  // «de el plan» → «del plan»
  const of = what.startsWith('el ') ? `del ${what.slice(3)}` : `de ${what}`
  toast(`No se guardaron los cambios ${of}`, {
    duration: 7000,
    action: { label: 'Guardar', onClick: () => void save() },
    actionButtonStyle: {
      height: 30,
      padding: '0 13px',
      borderRadius: 999,
      background: 'var(--tint)',
      color: 'var(--on-tint)',
      fontSize: 13,
      fontWeight: 600,
    },
  })
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Lo que tarda una hoja en terminar de irse (la del celular baja en medio segundo). */
export const EXIT_MS = 600

// ── Una hoja = un formulario ─────────────────────────────────────────────────
/** Para guardados en dos pasos: lo que ya entró pasa a ser el punto de partida. */
export interface SaveTools<T> {
  rebase: (next: T) => void
}

export function useSettingsForm<T extends object>(opts: {
  initial: () => T
  /** Guarda el borrador. Si tira un error, la hoja queda abierta con lo escrito. */
  save: (draft: T, tools: SaveTools<T>) => Promise<unknown>
  valid?: (draft: T) => boolean
  /** El aviso al guardar: «Dólar actualizado». */
  saved: string
  /** Para el aviso de cambios sin guardar: «el dólar», «los datos del local». */
  what: string
  /** Quien no puede editar no tiene nada que guardar. */
  canEdit: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [base, setBase] = useState<T>(opts.initial)
  const [draft, setDraft] = useState<T>(base)
  const { busy, run } = useAction()
  const formId = useId()

  const dirty = !same(base, draft)
  const valid = opts.valid ? opts.valid(draft) : true

  const patch = useCallback((p: Partial<T>) => setDraft((d) => ({ ...d, ...p })), [])

  const rebase = useCallback((next: T) => {
    setBase(next)
    setDraft(next)
  }, [])

  const persist = (d: T) => run(() => opts.save(d, { rebase }), opts.saved)

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!opts.canEdit || busy || !dirty || !valid) return
    if (await persist(draft)) opts.onOpenChange(false)
  }

  const onSheetChange = (open: boolean) => {
    if (!open) {
      if (opts.canEdit && dirty && valid && !busy) offerUnsaved(opts.what, () => persist(draft))
      // Lo escrito (puede haber una clave) no se queda en una hoja cerrada. Se
      // suelta cuando terminó de salir, para que no se vea cambiar.
      setTimeout(() => setDraft(base), EXIT_MS)
    }
    opts.onOpenChange(open)
  }

  return { draft, patch, setDraft, rebase, dirty, valid, busy, formId, submit, onSheetChange, canSave: opts.canEdit && dirty && valid }
}

// ── Una lista con su editor adentro de la misma hoja ─────────────────────────
export function useEditor<D extends object>(opts: {
  save: (draft: D, tools: SaveTools<D>) => Promise<unknown>
  valid: (draft: D) => boolean
  /** «Plan guardado» */
  saved: string
  /** «el plan», «la promo» */
  what: string
  onOpenChange: (open: boolean) => void
}) {
  const [state, setState] = useState<{ draft: D; base: D; isNew: boolean } | null>(null)
  const { busy, run } = useAction()
  const formId = useId()

  const draft = state?.draft ?? null
  const dirty = !!state && !same(state.base, state.draft)
  const valid = !!state && opts.valid(state.draft)

  const start = useCallback((d: D, isNew = false) => setState({ draft: d, base: d, isNew }), [])
  const patch = useCallback((p: Partial<D>) => setState((s) => (s ? { ...s, draft: { ...s.draft, ...p } } : s)), [])
  /** Mitad del guardado ya entró (se creó la fila): lo que sigue parte de acá. */
  const rebase = useCallback((d: D) => setState((s) => (s ? { draft: d, base: d, isNew: false } : s)), [])
  const stop = useCallback(() => setState(null), [])

  const persist = (d: D) => run(() => opts.save(d, { rebase }), opts.saved)

  const offer = () => {
    if (state && dirty && valid && !busy) offerUnsaved(opts.what, () => persist(state.draft))
  }

  /** «Atrás»: vuelve a la lista. */
  const back = () => {
    offer()
    setState(null)
  }

  // Uno nuevo se puede guardar tal cual viene (ya trae valores razonables); uno existente, sólo si cambió.
  const canSave = valid && (dirty || (state?.isNew ?? false))

  const submit = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!state || busy || !canSave) return
    if (await persist(state.draft)) setState(null)
  }

  const onSheetChange = (open: boolean) => {
    if (!open) {
      offer()
      // Igual que arriba: nada escrito queda vivo en una hoja cerrada.
      setTimeout(() => setState(null), EXIT_MS)
    }
    opts.onOpenChange(open)
  }

  return {
    draft, isNew: state?.isNew ?? false, dirty, valid, busy, formId, canSave, start, patch, rebase, stop, back, submit, onSheetChange,
  }
}
