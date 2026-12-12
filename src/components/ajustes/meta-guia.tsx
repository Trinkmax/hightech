'use client'

// «Cómo conectar»: los pasos en el panel de Meta, dichos sin jerga. Va plegado
// para no tapar la lista de canales; quien lo necesita lo abre.

import { useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { CaretDown, Question } from '@phosphor-icons/react'
import { haptic } from '@/lib/haptics'
import { cn } from '@/lib/utils'

const STEPS: { title: string; text: string }[] = [
  {
    title: 'Creá tu app de Meta',
    text: 'Entrá a developers.facebook.com con la cuenta que administra tu negocio y creá una app de tipo «Negocios».',
  },
  {
    title: 'Sumale WhatsApp',
    text: 'En la app, agregá el producto «WhatsApp» y elegí (o registrá) el número de tu local.',
  },
  {
    title: 'Copiá el identificador y el token',
    text: 'En «WhatsApp → Configuración de la API» está el Phone number ID. Generá un token permanente desde un usuario del sistema y pegá los dos acá, en el canal de WhatsApp.',
  },
  {
    title: 'Completá «App de Meta» acá en fonOS',
    text: 'Copiá la «Clave secreta» de tu app (Configuración de la app → Básica) y guardala: con ella fonOS comprueba que los mensajes vienen de verdad de Meta. Generá también el token de verificación y copialo.',
  },
  {
    title: 'Configurá el webhook en Meta',
    text: 'En «WhatsApp → Configuración», pegá la URL del webhook (está en «App de Meta») y el token de verificación que generaste. Tocá «Verificar y guardar».',
  },
  {
    title: 'Suscribite a los mensajes',
    text: 'En la lista de campos del webhook, activá «messages». Sin eso, Meta no avisa cuando te escriben.',
  },
]

const INSTAGRAM =
  'En la misma app, agregá el producto «Instagram», conectá tu cuenta profesional y generá su token. Cargá el ID de la cuenta y el token en el canal de Instagram, usá la misma URL del webhook y suscribite también a «messages».'

export function MetaGuia() {
  const [open, setOpen] = useState(false)
  const still = useReducedMotion()
  return (
    <section className="overflow-hidden rounded-[22px] bg-surface-2">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          haptic('soft')
          setOpen((v) => !v)
        }}
        className="flex min-h-[52px] w-full items-center gap-3 px-4 text-left outline-offset-[-2px] transition-colors duration-150 active:bg-fill-4 lg:min-h-[44px] hoverable:hover:bg-fill-4"
      >
        <Question size={22} weight="fill" className="shrink-0 text-tint" />
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] leading-[22px] font-medium lg:text-[14px] lg:leading-5">Cómo conectar</span>
          <span className="block text-[14px] leading-[19px] text-ink-2 lg:text-[12.5px] lg:leading-[17px]">Seis pasos en el panel de Meta</span>
        </span>
        <CaretDown size={15} weight="bold" className={cn('shrink-0 text-ink-3 transition-transform duration-200 ease-[var(--ease-out)]', open && 'rotate-180')} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: still ? 0 : 0.28, ease: [0.23, 1, 0.32, 1] }}
            className="overflow-hidden"
          >
            <ol className="space-y-4 px-4 pt-1 pb-4">
              {STEPS.map((s, i) => (
                <li key={s.title} className="flex gap-3">
                  <span className="nums mt-px grid size-6 shrink-0 place-items-center rounded-full bg-tint text-[13px] leading-none font-semibold text-on-tint">
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[15px] leading-5 font-semibold lg:text-[13.5px]">{s.title}</p>
                    <p className="mt-0.5 text-[14px] leading-[19px] text-ink-2 lg:text-[13px] lg:leading-[18px]">{s.text}</p>
                  </div>
                </li>
              ))}
            </ol>
            <div className="mx-4 mb-4 rounded-[16px] bg-fill-4 px-3.5 py-3">
              <p className="text-[15px] leading-5 font-semibold lg:text-[13.5px]">¿Y para Instagram?</p>
              <p className="mt-0.5 text-[14px] leading-[19px] text-ink-2 lg:text-[13px] lg:leading-[18px]">{INSTAGRAM}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}
