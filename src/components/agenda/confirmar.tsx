'use client'

// Mover un turno siempre pide confirmación (sea arrastrándolo en el calendario
// o desde su ficha): se ve de qué horario a qué horario pasa y se elige si
// avisarle al cliente. Si el horario nuevo está lleno, se pregunta de nuevo.

import { useState } from 'react'
import { ArrowRight } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useNow } from '@/lib/app/now'
import { useAgendaActions, useOrgTz } from '@/lib/data/agenda'
import { slotTitle } from '@/lib/domain/agenda'
import type { Appointment } from '@/lib/db/types'
import { haptic } from '@/lib/haptics'
import { Switch } from '@/components/ui/controls'
import { Confirm } from '@/components/ui/sheet'
import { personOf } from './piezas'
import { handleNotify } from './turno-sheet'

export function ConfirmMove({
  a, to, onOpenChange, onDone,
}: {
  a: Appointment | null
  /** El horario nuevo (instante en que empieza). */
  to: number | null
  onOpenChange: (open: boolean) => void
  onDone?: (moved: boolean) => void
}) {
  const tz = useOrgTz()
  const now = useNow(60_000)
  const { move, notify } = useAgendaActions()
  const [tell, setTell] = useState(true)
  const [busy, setBusy] = useState(false)
  const [full, setFull] = useState(false)
  const open = !!a && to !== null
  const canTell = !!a?.conversation_id

  const run = async (force: boolean) => {
    if (!a || to === null || busy) return
    setBusy(true)
    const res = await move(a, to, { force })
    if (!res.ok) {
      setBusy(false)
      if (res.busy) return setFull(true)
      toast.error(res.message)
      onDone?.(false)
      return onOpenChange(false)
    }
    haptic('success')
    setFull(false)
    onOpenChange(false)
    onDone?.(true)
    const label = `Turno movido a ${slotTitle(to, tz, now)}`
    if (tell && canTell) handleNotify(await notify(a.id, 'moved'), a.contact?.phone ?? a.customer_phone, `${label} · le avisamos`)
    else toast.success(label)
    setBusy(false)
  }

  return (
    <>
      <Confirm
        open={open && !full}
        onOpenChange={(o) => {
          if (!o) onDone?.(false)
          onOpenChange(o)
        }}
        title={a ? `¿Mover el turno de ${personOf(a).split(' ')[0]}?` : 'Mover el turno'}
        message={
          a && to !== null ? (
            <div className="mt-1 space-y-3">
              <p className="nums flex items-center justify-center gap-2 text-[14px] font-semibold text-ink">
                <span className="text-ink-2 line-through decoration-1">{slotTitle(Date.parse(a.starts_at), tz, now)}</span>
                <ArrowRight size={14} weight="bold" className="text-ink-3" />
                <span>{slotTitle(to, tz, now)}</span>
              </p>
              {canTell && (
                <label className="flex items-center justify-between gap-3 rounded-[14px] bg-fill-4 px-3 py-2 text-left">
                  <span className="text-[13.5px] font-medium text-ink">Avisarle por WhatsApp</span>
                  <Switch checked={tell} onChange={setTell} label="Avisarle por WhatsApp" />
                </label>
              )}
            </div>
          ) : null
        }
        confirmLabel="Mover"
        loading={busy}
        onConfirm={() => void run(false)}
      />
      <Confirm
        open={full}
        onOpenChange={(o) => {
          if (!o) {
            setFull(false)
            onDone?.(false)
            onOpenChange(false)
          }
        }}
        title="Ese horario ya está ocupado"
        message="Si lo movés igual, van a coincidir dos turnos."
        confirmLabel="Mover igual"
        loading={busy}
        onConfirm={() => void run(true)}
      />
    </>
  )
}
