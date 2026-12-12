'use client'

// /demo: abre fonOS con datos de ejemplo en memoria, sin cuenta y sin tocar la
// base. Marca la pestaña como demo y recarga en Inicio (el modo se decide al
// cargar la página).

import { useEffect } from 'react'
import { Splash } from '@/components/shell/app-shell'

export default function DemoPage() {
  useEffect(() => {
    try {
      sessionStorage.setItem('fonos-demo', '1')
    } catch {
      // sin sessionStorage no hay demo
    }
    const to = new URLSearchParams(window.location.search).get('ir') || '/inicio'
    window.location.replace(to.startsWith('/') ? to : '/inicio')
  }, [])
  return <Splash />
}
