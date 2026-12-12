'use client'

import { useEffect, useState } from 'react'

/**
 * «Ahora», como estado: se actualiza cada tanto para que lo que depende del
 * reloj (ventanas de 24 h, «hace 5 min», lo postergado) cambie solo, sin leer
 * la hora en medio de un render.
 */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(t)
  }, [intervalMs])
  return now
}
