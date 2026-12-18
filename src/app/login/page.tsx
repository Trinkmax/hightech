'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowRight, ChatsCircle, CurrencyDollar, DeviceMobile } from '@phosphor-icons/react'
import { useSession } from '@/lib/app/providers'
import { callFunction, errorMessage, readFunctionError, supabase } from '@/lib/supabase/client'
import { Wordmark } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/controls'
import { Field, Input } from '@/components/ui/field'
import { DevicePhoto } from '@/components/equipos/device-photo'

type Mode = 'entrar' | 'crear'

function authError(message: string): string {
  if (/invalid login credentials/i.test(message)) return 'El mail o la contraseña no coinciden.'
  if (/email not confirmed/i.test(message)) return 'Todavía no confirmaste tu mail. Revisá tu casilla.'
  if (/rate limit|too many/i.test(message)) return 'Muchos intentos seguidos. Esperá un momento.'
  if (/fetch|network/i.test(message)) return 'Sin conexión. Revisá internet y probá de nuevo.'
  return 'No pudimos iniciar sesión. Probá de nuevo.'
}

/** La vidriera del local, asomando abajo: de esto se trata. */
const ESTANTE = [
  ['iPhone 17', 'Verde salvia'], ['iPhone 16 Pro', 'Titanio desierto'], ['iPhone Air', 'Azul cielo'], ['iPhone 17 Pro', 'Naranja cósmico'],
  ['iPhone 17', 'Lavanda'], ['iPhone 18 Pro', 'Burdeos'], ['iPhone 15 Pro', 'Titanio natural'],
] as const

function Estante() {
  const mid = (ESTANTE.length - 1) / 2
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 flex h-[104px] justify-center overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_12%,#000_88%,transparent)] lg:h-[190px]">
      {ESTANTE.map(([model, color], i) => {
        const away = Math.abs(i - mid)
        return (
          <span
            key={model + color}
            className="-ml-5 shrink-0 animate-rise first:ml-0 lg:-ml-9"
            style={{ zIndex: 10 - away, marginTop: away * 9, animationDelay: `${120 + away * 60}ms` }}
          >
            <DevicePhoto model={model} color={color} view="back" h={380} eager label="" className="h-[210px] w-auto max-w-none rounded-[16%/8%] shadow-[0_18px_40px_-12px_rgba(0,0,0,0.5)] lg:h-[380px]" />
          </span>
        )
      })}
    </div>
  )
}

export default function LoginPage() {
  const router = useRouter()
  const { session, ready } = useSession()
  const [mode, setMode] = useState<Mode>('entrar')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (ready && session) router.replace('/inicio')
  }, [ready, session, router])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (loading) return
    setError(null)
    setLoading(true)
    try {
      if (mode === 'crear') {
        const res = await callFunction('fonos-signup', { email, password, name })
        if (!res.ok) {
          const err = await readFunctionError(res)
          if (err.code === 'existe') setMode('entrar')
          setError(err.message)
          return
        }
      }
      const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
      if (signInError) {
        setError(authError(signInError.message))
        return
      }
      router.replace('/inicio')
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden bg-canvas px-5 pt-10 pb-[132px] lg:pb-[210px]">
      <div className="aurora" />
      <Estante />
      <div className="relative z-20 w-full max-w-[400px] stagger">
        <div className="mb-7 flex flex-col items-center text-center">
          <Wordmark className="h-11" />
          <p className="mt-4 max-w-[30ch] text-[15px] leading-5 text-ink-2">
            Chats, ventas, stock y proveedores de tu casa de iPhone en un solo lugar.
          </p>
        </div>

        <form onSubmit={submit} className="glass rounded-[30px] p-5">
          <Segmented
            value={mode}
            onChange={(m) => {
              setMode(m)
              setError(null)
            }}
            options={[
              { value: 'entrar', label: 'Ingresar' },
              { value: 'crear', label: 'Crear cuenta' },
            ]}
          />
          <div className="mt-4 space-y-3">
            {mode === 'crear' && (
              <Field label="Tu nombre">
                <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="Ignacio" required minLength={2} />
              </Field>
            )}
            <Field label="Mail">
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                inputMode="email"
                autoCapitalize="none"
                placeholder="vos@tulocal.com"
                required
              />
            </Field>
            <Field label="Contraseña" hint={mode === 'crear' ? 'Al menos 8 caracteres.' : undefined}>
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === 'crear' ? 'new-password' : 'current-password'}
                placeholder="••••••••"
                required
                minLength={mode === 'crear' ? 8 : 1}
              />
            </Field>
          </div>

          {error && (
            <p role="alert" className="mt-3 rounded-[14px] bg-[color-mix(in_srgb,var(--red)_13%,transparent)] px-3.5 py-2.5 text-[14px] leading-[19px] text-sys-red">
              {error}
            </p>
          )}

          <Button type="submit" size="lg" block loading={loading} className="mt-5" iconRight={<ArrowRight size={18} weight="bold" />}>
            {mode === 'crear' ? 'Crear mi cuenta' : 'Ingresar'}
          </Button>
        </form>

        <ul className="mt-6 flex items-center justify-center gap-5 text-[12.5px] leading-4 text-ink-2">
          <li className="flex items-center gap-1.5"><ChatsCircle size={16} weight="fill" className="text-sys-green" /> WhatsApp e Instagram</li>
          <li className="flex items-center gap-1.5"><DeviceMobile size={16} weight="fill" className="text-tint" /> Stock</li>
          <li className="flex items-center gap-1.5"><CurrencyDollar size={16} weight="fill" className="text-sys-orange" /> Dólar al día</li>
        </ul>
      </div>
    </main>
  )
}
