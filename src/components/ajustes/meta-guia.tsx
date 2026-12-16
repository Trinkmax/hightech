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
    text: 'Entrá a developers.facebook.com con la cuenta que administra tu negocio, creá una app y elegí el caso de uso «Conectar con los clientes a través de WhatsApp».',
  },
  {
    title: 'Publicala',
    text: 'En «Configuración de la aplicación → Información básica» cargá la dirección de tu política de privacidad y después tocá «Publicar». Sin publicar, Meta no entrega los mensajes de tus clientes.',
  },
  {
    title: 'Sumá el número del local',
    text: 'En «Casos de uso → WhatsApp → Configuración de producción», tocá «Añadir número de teléfono». Si ya lo usás en WhatsApp Business, Meta lo reconoce: escaneá el código desde ese celular, elegí compartir los chats, y queda en los dos lados.',
  },
  {
    title: 'Creá un usuario del sistema',
    text: 'En la configuración del negocio, «Usuarios del sistema → Añadir». Asignale la app, la cuenta de WhatsApp y la cuenta de mensajes: son dos cuentas distintas, y las dos van con «Acceso total».',
  },
  {
    title: 'Generá el token',
    text: 'En ese usuario tocá «Generar identificador»: elegí tu app, caducidad «Nunca» y los permisos whatsapp_business_messaging y whatsapp_business_management.',
  },
  {
    title: 'Completá «App de Meta» acá en fonOS',
    text: 'Pegá la «Clave secreta» de tu app (está en «Información básica»). Generá también el token de verificación y copialo antes de guardar.',
  },
  {
    title: 'Configurá el webhook en Meta',
    text: 'En tu app, «Casos de uso → WhatsApp → Configuración de producción», pegá la URL del webhook y ese token de verificación. Tocá «Verificar y guardar» y suscribí estos campos: messages, smb_message_echoes, smb_app_state_sync, history y account_update.',
  },
  {
    title: 'Cargá el canal y guardalo',
    text: 'Agregá el WhatsApp acá, con el Phone number ID, el ID de la cuenta (WABA ID) y el token. Al guardar, fonOS lo prueba, activa los avisos de mensajes, trae los chats del celular y te dice si falta algo.',
  },
]

// Por la página de Facebook vinculada: no pide iniciar sesión en Instagram desde Meta, y la clave (del usuario del sistema) no vence.
const INSTAGRAM =
  'La cuenta de Instagram tiene que estar vinculada a una página de Facebook del negocio. En la configuración del negocio, en «Páginas», asignale esa página al usuario del sistema con «Mensajes y llamadas» y «Actividad de la comunidad». En tu app, agregá los permisos instagram_basic, instagram_manage_messages, pages_show_list, pages_read_engagement y business_management (caso de uso de Instagram) y pages_manage_metadata (caso de uso «Administra todo en tu página»). En «API setup with Unified login → Configura los webhooks» pegá la misma URL y token de verificación y suscribí messages y message_reactions. Generá la clave del usuario del sistema con esos seis permisos y cargala en el canal de Instagram, con el ID de la cuenta: fonOS encuentra la página sola. Por último, en la app de Instagram prendé «Permitir el acceso a los mensajes» (Mensajes y respuestas a historias → Controles de mensajes → Herramientas conectadas).'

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
          <span className="block text-[14px] leading-[19px] text-ink-2 lg:text-[12.5px] lg:leading-[17px]">Ocho pasos, casi todos en Meta</span>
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
