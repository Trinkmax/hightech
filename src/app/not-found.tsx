import Link from 'next/link'

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-6 text-center">
      <div className="animate-rise">
        <p className="font-rounded text-[64px] leading-none font-semibold tracking-[-0.04em] text-ink-3">404</p>
        <h1 className="t-title2 mt-3">Esta pantalla no existe</h1>
        <p className="mt-1.5 text-[15px] leading-5 text-ink-2">Puede que el link esté viejo o mal escrito.</p>
        <Link
          href="/inicio"
          className="pressable mt-6 inline-flex h-11 items-center justify-center rounded-full bg-tint px-6 text-[16px] font-semibold text-on-tint"
        >
          Ir al inicio
        </Link>
      </div>
    </main>
  )
}
