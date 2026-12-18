'use client'

// Las herramientas que se abren desde cualquier lado (el chat, la ficha, Vender,
// la agenda): tasar un usado, armar un presupuesto, mostrar los colores de un
// modelo y agendar un turno. Una sola abierta a la vez; la hoja vive en el marco
// de la app (components/herramientas).

import { create } from 'zustand'
import type { QuoteDraft } from '@/lib/domain/presupuesto'
import type { Detected } from '@/lib/domain/tasacion'

/** A quién va dirigido: el chat (si lo hay) y la persona. */
export interface ToolTarget {
  conversationId?: string | null
  contactId?: string | null
  name?: string | null
  phone?: string | null
}

export type Tool =
  | (ToolTarget & { kind: 'tasar'; detected?: Detected | null; /** Se abrió desde Vender: el resultado va al ticket. */ forSale?: boolean })
  | (ToolTarget & {
    kind: 'presupuesto'
    draft?: Partial<QuoteDraft> | null
    /** Lo que quiere llevarse, para buscarlo en el catálogo. */
    wants?: string | null
    /** Los últimos mensajes del cliente: con eso se arman las opciones solas. */
    texts?: string[] | null
  })
  | (ToolTarget & { kind: 'colores'; /** «iPhone 16 Pro» */ model?: string | null; storage?: string | null })
  | (ToolTarget & { kind: 'turno'; service?: string | null; product?: string | null; at?: number | null })

interface ToolsState {
  tool: Tool | null
  /** Cambia en cada apertura: la hoja arranca de cero. */
  n: number
  open: (tool: Tool) => void
  close: () => void
}

export const useTools = create<ToolsState>((set) => ({
  tool: null,
  n: 0,
  open: (tool) => set((s) => ({ tool, n: s.n + 1 })),
  close: () => set({ tool: null }),
}))

export const openTool = (tool: Tool) => useTools.getState().open(tool)
