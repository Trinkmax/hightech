'use client'

// Donde viven las herramientas que se abren desde cualquier pantalla (tasar,
// presupuesto, colores, turno). Se monta una vez en el marco de la app; la última hoja
// queda montada mientras se cierra, para que se vea salir.

import { useState } from 'react'
import { useTools, type Tool } from '@/lib/app/tools'
import { TurnoSheet } from '@/components/agenda/turno-sheet'
import { ColoresSheet } from './colores'
import { PresupuestoSheet } from './presupuesto'
import { TasacionSheet } from './tasacion'

export function ToolsHost() {
  const tool = useTools((s) => s.tool)
  const n = useTools((s) => s.n)
  const close = useTools((s) => s.close)
  const [last, setLast] = useState<{ tool: Tool; n: number } | null>(null)
  // Lo último que se abrió (se deriva al renderizar: no hace falta un efecto).
  if (tool && last?.n !== n) setLast({ tool, n })
  const shown = tool ? { tool, n } : last
  if (!shown) return null
  const onOpenChange = (o: boolean) => {
    if (!o) close()
  }
  const open = !!tool
  const t = shown.tool
  if (t.kind === 'tasar') return <TasacionSheet key={shown.n} tool={t} open={open} onOpenChange={onOpenChange} />
  if (t.kind === 'presupuesto') return <PresupuestoSheet key={shown.n} tool={t} open={open} onOpenChange={onOpenChange} />
  if (t.kind === 'colores') return <ColoresSheet key={shown.n} tool={t} open={open} onOpenChange={onOpenChange} />
  return <TurnoSheet key={shown.n} tool={t} open={open} onOpenChange={onOpenChange} />
}
