'use client'

// Si una pantalla se rompe, la app no queda en blanco: se puede reintentar.

import { useEffect } from 'react'

export default function ErrorScreen({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('[fonOS]', error)
  }, [error])

  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-6 text-center">
      <div className="animate-rise">
        <h1 className="t-title2">Algo se rompió en esta pantalla</h1>
        <p className="mx-auto mt-1.5 max-w-[34ch] text-[15px] leading-5 text-ink-2">
          Tus datos están a salvo. Probá de nuevo; si sigue pasando, recargá la app.
        </p>
        <div className="mt-6 flex items-center justify-center gap-2">
          <button type="button" onClick={reset} className="pressable h-11 rounded-full bg-tint px-6 text-[16px] font-semibold text-on-tint">
            Reintentar
          </button>
          <button type="button" onClick={() => window.location.reload()} className="pressable h-11 rounded-full bg-fill-3 px-6 text-[16px] font-medium">
            Recargar
          </button>
        </div>
      </div>
    </main>
  )
}
