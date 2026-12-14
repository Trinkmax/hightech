// Política de privacidad, pública: la pide Meta para conectar WhatsApp e
// Instagram, y la puede leer cualquiera que le escriba al local. Dice lo que
// fonOS hace de verdad: si cambia qué se guarda, con quién se comparte o para
// qué se usa, esta página tiene que cambiar con eso.

import type { Metadata } from 'next'
import { Wordmark } from '@/components/ui/bits'

export const metadata: Metadata = {
  title: 'Política de privacidad',
  description: 'Qué datos guardamos cuando nos escribís, para qué los usamos y cómo pedir que los borremos.',
  robots: { index: true, follow: true },
}

const ACTUALIZADA = '14 de diciembre de 2026'
const WHATSAPP = '+54 9 351 714-9402'
const DOMICILIO = 'Ayacucho 341, Córdoba, Argentina'

const SECCIONES: { id?: string; title: string; body: (string | string[])[] }[] = [
  {
    title: 'Qué datos guardamos',
    body: [
      [
        'Cómo te llamás en WhatsApp o Instagram, y tu número o tu usuario.',
        'Los mensajes que nos mandás y los que te mandamos, con sus fotos, audios y archivos.',
        'Lo que nos comprás o nos dejás en parte de pago, y cómo lo pagaste. No guardamos números de tarjeta.',
        'Notas para atenderte mejor; por ejemplo, qué modelo buscás.',
      ],
      'Los recibimos de vos, cuando nos escribís o nos comprás. WhatsApp e Instagram nos los pasan a través de Meta.',
    ],
  },
  {
    title: 'Para qué los usamos',
    body: [
      [
        'Contestarte, pasarte precios y coordinar la entrega.',
        'Registrar tu compra y responder por la garantía.',
        'Volver a escribirte si nos consultaste y la charla quedó abierta. Son pocos mensajes, y si nos decís que no, no te escribimos más.',
      ],
      'No vendemos tus datos ni los usamos para mostrarte publicidad de otros.',
    ],
  },
  {
    title: 'Respuestas con inteligencia artificial',
    body: [
      'Algunas respuestas las sugiere o las escribe una inteligencia artificial (Claude, de la empresa Anthropic). Para eso le enviamos la parte necesaria de la conversación. El equipo de HighTech ve todos los chats y puede seguirlos en cualquier momento.',
    ],
  },
  {
    title: 'Con quién los compartimos',
    body: [
      'Sólo con las empresas que hacen funcionar el servicio, y sólo para eso. Sus servidores pueden estar fuera de la Argentina.',
      [
        'Meta: WhatsApp e Instagram, para recibir y mandar los mensajes.',
        'Supabase: la base de datos y los archivos.',
        'Anthropic: la inteligencia artificial.',
        'Vercel: la aplicación web con la que atendemos.',
      ],
      'También si lo exige la ley o un juez.',
    ],
  },
  {
    title: 'Cuánto tiempo y cómo los cuidamos',
    body: [
      'Los guardamos mientras seas cliente o pueda hacer falta responder por una compra. Los ven sólo el equipo de HighTech y quienes mantienen fonOS, con usuario y contraseña, y viajan cifrados.',
    ],
  },
  {
    id: 'borrar',
    title: 'Cómo pedir que los borremos',
    body: [
      `Escribinos al WhatsApp ${WHATSAPP}, o por el mismo chat donde nos hablaste, y pedí «borren mis datos». Borramos tu ficha, la conversación y los archivos dentro de los 5 días hábiles. Si nos compraste, conservamos el registro de esa venta, porque lo exigen las normas contables.`,
      'Por el mismo medio podés pedir que los corrijamos, o una copia, que te damos dentro de los 10 días. Es gratis y es tu derecho por la Ley 25.326 de Protección de los Datos Personales. Si no te respondemos, podés reclamar ante la Agencia de Acceso a la Información Pública, que es el órgano que la controla.',
    ],
  },
]

export default function Privacidad() {
  return (
    <main className="min-h-dvh bg-canvas px-5 pt-[calc(env(safe-area-inset-top,0px)+40px)] pb-[calc(env(safe-area-inset-bottom,0px)+56px)] text-ink lg:pt-16">
      <article className="mx-auto max-w-[640px]">
        <Wordmark className="h-5 text-ink-2" />
        <h1 className="t-large mt-6">Política de privacidad</h1>
        <p className="mt-3 text-[17px] leading-[25px] text-ink-2">
          HighTech, con domicilio en {DOMICILIO}, atiende a sus clientes con fonOS. Acá te contamos qué pasa con tus datos cuando nos escribís o nos comprás.
        </p>
        <p className="mt-2 text-[14px] text-ink-3">Actualizada el {ACTUALIZADA}</p>

        {SECCIONES.map((s) => (
          <section key={s.title} id={s.id} className="mt-9 scroll-mt-8">
            <h2 className="t-title3">{s.title}</h2>
            {s.body.map((b, i) =>
              Array.isArray(b) ? (
                <ul key={i} className="mt-2.5 list-disc space-y-1.5 pl-5 text-[16px] leading-[24px] text-ink-2 marker:text-ink-3">
                  {b.map((t) => <li key={t}>{t}</li>)}
                </ul>
              ) : (
                <p key={i} className="mt-2.5 text-[16px] leading-[24px] text-ink-2">{b}</p>
              ),
            )}
          </section>
        ))}
      </article>
    </main>
  )
}
