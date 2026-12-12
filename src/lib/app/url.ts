'use client'

// Estado de la pantalla en la URL (?c=…&v=…) sin recargar ni pasar por el
// router: abrir un chat suma una entrada al historial, así el «atrás» del
// sistema (el gesto de iOS, el botón de Android) lo cierra.
// Se lee window.location a mano en vez de useSearchParams, que obligaría a
// suspender toda la pantalla al prerenderizar.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

type Changes = Record<string, string | null | undefined>

function next(changes: Changes): string {
  const u = new URLSearchParams(window.location.search)
  for (const [k, v] of Object.entries(changes)) {
    if (v === null || v === undefined || v === '') u.delete(k)
    else u.set(k, v)
  }
  const qs = u.toString()
  return qs ? `${window.location.pathname}?${qs}` : window.location.pathname
}

export function useUrlState() {
  // La app se arma en el navegador: la URL ya está desde el primer dibujo (sin parpadeo de «sin parámetros»).
  const [search, setSearch] = useState(() => (typeof window === 'undefined' ? '' : window.location.search))
  const pushed = useRef(0)

  useEffect(() => {
    const sync = () => setSearch(window.location.search)
    sync()
    const onPop = () => {
      pushed.current = Math.max(0, pushed.current - 1)
      sync()
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  const params = useMemo(() => new URLSearchParams(search), [search])

  /** Suma una entrada al historial (abrir algo que se cierra con «atrás»). */
  const push = useCallback((changes: Changes) => {
    window.history.pushState(null, '', next(changes))
    pushed.current += 1
    setSearch(window.location.search)
  }, [])

  /** Cambia la URL sin sumar historial (filtros, pestañas). */
  const replace = useCallback((changes: Changes) => {
    window.history.replaceState(null, '', next(changes))
    setSearch(window.location.search)
  }, [])

  /** Cierra lo que se abrió con push: vuelve atrás si se puede; si no, limpia. */
  const back = useCallback(
    (fallback: Changes) => {
      if (pushed.current > 0) window.history.back()
      else replace(fallback)
    },
    [replace],
  )

  return { params, push, replace, back }
}

/**
 * El alto real visible (con el teclado abierto, iOS no achica el layout): deja
 * en --vvh y --vvt lo que queda a la vista, para pantallas a alto completo.
 */
export function useVisualViewport() {
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const root = document.documentElement
    const sync = () => {
      root.style.setProperty('--vvh', `${vv.height}px`)
      root.style.setProperty('--vvt', `${vv.offsetTop}px`)
    }
    sync()
    vv.addEventListener('resize', sync)
    vv.addEventListener('scroll', sync)
    return () => {
      vv.removeEventListener('resize', sync)
      vv.removeEventListener('scroll', sync)
      root.style.removeProperty('--vvh')
      root.style.removeProperty('--vvt')
    }
  }, [])
}
