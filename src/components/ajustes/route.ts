'use client'

// Qué hoja de Ajustes está abierta, atada a la URL (?s=dolar) para que se pueda
// llegar con un enlace desde cualquier pantalla.
//
// No se usa useSearchParams: la pantalla se prerenderiza y ese hook la sacaría
// del prerender. Se lee window.location y se escribe con history.replaceState,
// que Next integra con su router (ver «Shallow routing» en su guía de SPAs).
//
// Dos cosas de este Next que marcan el diseño:
//  · Las pantallas no se desmontan al navegar: quedan escondidas con <Activity>
//    y conservan su estado. Los efectos se cortan al esconderse y vuelven a
//    correr al mostrarse. Por eso la hoja se suelta al esconderse (sin tocar la
//    URL, que ya es de otra pantalla) y ?s= se vuelve a leer en cada entrada.
//  · Cambiar sólo ?s= estando ya en Ajustes no remonta la pantalla: para
//    enterarse (el dólar de la barra lateral enlaza a ?s=dolar) se escucha la
//    Navigation API donde existe, además de popstate y de los clics en enlaces
//    a esta misma pantalla.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

export const SETTING_KEYS = [
  'negocio', 'local', 'equipo', 'dolar', 'precios', 'cuotas', 'promos', 'canales', 'ia', 'etiquetas', 'respuestas',
  'automatizaciones', 'seguimientos', 'api', 'apariencia', 'datos', 'agenda', 'presupuestos', 'tasacion',
] as const

export type SettingKey = (typeof SETTING_KEYS)[number]

interface RouteState {
  /** La última hoja pedida. Sigue montada mientras se cierra, para que se vea salir. */
  key: SettingKey | null
  open: boolean
  /** Cambia en cada apertura: la hoja se monta de cero y arranca con los valores de ese momento. */
  n: number
}

function readKey(): SettingKey | null {
  const s = new URLSearchParams(window.location.search).get('s')
  return s && (SETTING_KEYS as readonly string[]).includes(s) ? (s as SettingKey) : null
}

function writeKey(key: SettingKey | null) {
  const url = new URL(window.location.href)
  if (key) url.searchParams.set('s', key)
  else url.searchParams.delete('s')
  const next = `${url.pathname}${url.search}${url.hash}`
  if (next !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    window.history.replaceState(null, '', next)
  }
}

type NavigationLike = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>

export function useSettingsRoute() {
  const [state, setState] = useState<RouteState>({ key: null, open: false, n: 0 })
  // Lo último que se decidió, para no reabrir (ni cerrar) dos veces lo mismo.
  const live = useRef<SettingKey | null>(null)

  const apply = useCallback((key: SettingKey | null) => {
    if (live.current === key) return
    live.current = key
    setState((s) => (key ? { key, open: true, n: s.n + 1 } : { ...s, open: false }))
  }, [])

  const show = useCallback(
    (key: SettingKey) => {
      apply(key)
      writeKey(key)
    },
    [apply],
  )

  const close = useCallback(() => {
    apply(null)
    writeKey(null)
  }, [apply])

  // La URL manda: al entrar, al volver a mostrarse la pantalla, con atrás/
  // adelante y cuando un enlace cambia sólo ?s=.
  useEffect(() => {
    const home = window.location.pathname
    const sync = () => {
      // Si la URL ya es de otra pantalla, no es asunto de Ajustes.
      if (window.location.pathname === home) apply(readKey())
    }
    sync()

    // Donde no hay Navigation API, el caso que queda es tocar un enlace a esta
    // misma pantalla con otro ?s= (la URL cambia sin avisar): se lee del enlace.
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const link = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!link || (link.target && link.target !== '_self')) return
      const url = new URL(link.href, window.location.href)
      if (url.origin !== window.location.origin || url.pathname !== home) return
      const s = url.searchParams.get('s')
      if (s && (SETTING_KEYS as readonly string[]).includes(s)) apply(s as SettingKey)
    }

    const navigation = (window as unknown as { navigation?: NavigationLike }).navigation
    window.addEventListener('popstate', sync)
    navigation?.addEventListener('currententrychange', sync)
    document.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('popstate', sync)
      navigation?.removeEventListener('currententrychange', sync)
      document.removeEventListener('click', onClick, true)
    }
  }, [apply])

  // Al esconderse la pantalla la hoja se desmonta entera (no «se cierra»): si
  // quedara cerrándose, la animación de salida se vería al volver.
  useLayoutEffect(
    () => () => {
      live.current = null
      setState((s) => (s.key === null ? s : { key: null, open: false, n: s.n }))
    },
    [],
  )

  return { section: state.key, open: state.open, n: state.n, show, close }
}
