'use client'

import { useEffect } from 'react'
import { create } from 'zustand'

// Estado chico de la interfaz que cruza pantallas: si la barra inferior se
// esconde (dentro de un chat, como en WhatsApp) y el carrito del pedido a
// proveedores.

interface ShellState {
  /** Cuántas pantallas pidieron esconder la barra (un contador: no se pisan). */
  tabBarHidden: number
  hideTabBar: () => () => void
}

export const useShell = create<ShellState>((set) => ({
  tabBarHidden: 0,
  hideTabBar: () => {
    set((s) => ({ tabBarHidden: s.tabBarHidden + 1 }))
    let done = false
    return () => {
      if (done) return
      done = true
      set((s) => ({ tabBarHidden: Math.max(0, s.tabBarHidden - 1) }))
    }
  },
}))

/** Esconde la barra inferior mientras `active` sea verdadero. */
export function useHideTabBar(active: boolean) {
  const hide = useShell((s) => s.hideTabBar)
  useEffect(() => {
    if (!active) return
    return hide()
  }, [active, hide])
}
