'use client'

// La bienvenida: se crea la organización y, si el dueño quiere, se cargan datos
// de ejemplo para recorrer el sistema con todo funcionando.

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Check, SignOut } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useIsClient, useOrgState, useSession, type OrgMembership } from '@/lib/app/providers'
import { seedDemoLists } from '@/lib/demo/lists'
import { errorMessage, supabase } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'
import { Wordmark } from '@/components/ui/bits'
import { Button, Spinner } from '@/components/ui/button'
import { Switch } from '@/components/ui/controls'
import { Field, Input } from '@/components/ui/field'

const STEPS = [
  'Creando tu organización',
  'Cuentas, cuotas y etiquetas',
  'Stock, ventas y chats de ejemplo',
  'Leyendo las listas de los proveedores',
]

export default function BienvenidaPage() {
  const router = useRouter()
  const qc = useQueryClient()
  const { session, ready } = useSession()
  const { memberships, switchOrg, refresh } = useOrgState()
  const [name, setName] = useState('')
  const [demo, setDemo] = useState(true)
  const [step, setStep] = useState(-1)
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const working = step >= 0
  // «?nueva=1»: alguien que ya tiene una organización y suma otra.
  const isClient = useIsClient()
  const isNew = isClient && new URLSearchParams(window.location.search).has('nueva')

  useEffect(() => {
    if (!ready) return
    if (!session) router.replace('/login')
    else if (!working && !isNew && memberships && memberships.length > 0) router.replace('/inicio')
  }, [ready, session, memberships, working, isNew, router])

  // Quien va a trabajar en un local que ya existe espera acá a que lo sumen. Si
  // ya está, el efecto de arriba lo lleva adentro.
  async function checkTeam() {
    setChecking(true)
    await refresh()
    setChecking(false)
    const mine = qc.getQueryData<OrgMembership[]>(['memberships', session?.user.id])
    if (!mine?.length) toast('Todavía no te sumaron. Avisale al dueño del local.')
  }

  async function create(e: React.FormEvent) {
    e.preventDefault()
    if (working) return
    setError(null)
    setStep(0)
    try {
      const { data: orgId, error: e1 } = await supabase.rpc('create_organization', { p_name: name.trim() })
      if (e1 || !orgId) throw e1 ?? new Error('No se pudo crear la organización')
      setStep(1)
      if (demo) {
        setStep(2)
        const { data: seed, error: e2 } = await supabase.rpc('seed_demo', { p_org: orgId })
        if (e2) throw e2
        setStep(3)
        await seedDemoLists(orgId as string, seed)
      }
      setStep(STEPS.length)
      switchOrg(orgId as string)
      await refresh()
      await qc.invalidateQueries({ queryKey: ['org', orgId] })
      router.replace('/inicio')
    } catch (err) {
      setError(errorMessage(err))
      setStep(-1)
    }
  }

  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden bg-canvas px-5 py-10">
      <div className="aurora" />
      <div className="relative w-full max-w-[420px]">
        {!working ? (
          <form onSubmit={create} className="stagger">
            <Wordmark className="h-8" />
            <h1 className="t-title1 mt-5">{isNew ? 'Nueva organización' : 'Armemos tu local'}</h1>
            <p className="mt-1.5 text-[16px] leading-[22px] text-ink-2">
              Cada organización tiene sus propios chats, stock, cuentas y claves. Podés tener más de una.
            </p>

            <div className="glass mt-6 space-y-4 rounded-[30px] p-5">
              <Field label="¿Cómo se llama tu local?">
                <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="HighTech" required minLength={2} maxLength={80} autoFocus />
              </Field>
              <div className="flex items-center gap-3 rounded-[16px] bg-fill-4 px-3.5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] leading-5 font-medium">Empezar con datos de ejemplo</p>
                  <p className="mt-0.5 text-[13px] leading-[17px] text-ink-2">
                    Proveedores, listas de precios, stock, ventas y chats para recorrer todo. Después se borran con un toque.
                  </p>
                </div>
                <Switch checked={demo} onChange={setDemo} label="Datos de ejemplo" />
              </div>
              {error && (
                <p role="alert" className="rounded-[14px] bg-[color-mix(in_srgb,var(--red)_13%,transparent)] px-3.5 py-2.5 text-[14px] leading-[19px] text-sys-red">
                  {error}
                </p>
              )}
              <Button type="submit" size="lg" block iconRight={<ArrowRight size={18} weight="bold" />}>
                Crear organización
              </Button>
            </div>

            {!isNew && (
              <p className="mt-5 px-3 text-center text-[14px] leading-5 text-ink-2">
                ¿Vas a trabajar en un local que ya usa fonOS? No crees otro: pedile al dueño que te sume con{' '}
                <span className="font-medium text-ink">{session?.user.email}</span>.{' '}
                <button
                  type="button"
                  disabled={checking}
                  onClick={() => void checkTeam()}
                  className="pressable relative font-semibold text-tint before:absolute before:-inset-x-2 before:-inset-y-3 before:content-[''] disabled:opacity-50"
                >
                  Ya me sumaron
                </button>
              </p>
            )}

            <button
              type="button"
              onClick={() => (isNew ? router.back() : void supabase.auth.signOut())}
              className="pressable mx-auto mt-5 flex items-center gap-1.5 text-[14px] text-ink-2"
            >
              {isNew ? 'Volver' : (<><SignOut size={15} /> Salir de {session?.user.email}</>)}
            </button>
          </form>
        ) : (
          <div className="animate-pop">
            <Wordmark className="h-8 animate-[pulse-dot_2s_ease-in-out_infinite]" />
            <h1 className="t-title1 mt-5">Preparando {name.trim()}…</h1>
            <ol className="mt-6 space-y-3">
              {STEPS.slice(0, demo ? STEPS.length : 2).map((label, i) => {
                const done = step > i
                const now = step === i
                return (
                  <li
                    key={label}
                    className={cn(
                      'flex items-center gap-3 text-[17px] leading-[22px] transition-opacity duration-300',
                      !done && !now && 'opacity-35',
                    )}
                  >
                    <span
                      className={cn(
                        'grid size-7 shrink-0 place-items-center rounded-full transition-colors duration-300',
                        done ? 'bg-sys-green text-white' : 'bg-fill-3 text-ink-2',
                      )}
                    >
                      {done ? <Check size={15} weight="bold" className="animate-pop" /> : now ? <Spinner size={15} /> : null}
                    </span>
                    {label}
                  </li>
                )
              })}
            </ol>
          </div>
        )}
      </div>
    </main>
  )
}
