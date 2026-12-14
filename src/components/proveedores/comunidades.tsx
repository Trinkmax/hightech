'use client'

// «Listas de comunidades»: los proveedores pasan los precios por comunidades y
// grupos, y WhatsApp no deja que otro sistema los lea. Lo que sí se puede, sin
// ningún riesgo: reenviar la lista al WhatsApp del local. Acá se explica y se
// elige desde qué celulares se reenvía. También, la bandeja de las que llegaron
// y no se supo de quién eran.

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowBendUpRight, CaretRight, ClipboardText, Question, WhatsappLogo } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useNow } from '@/lib/app/now'
import { useOrg } from '@/lib/app/providers'
import { qk, useConversations } from '@/lib/data/core'
import { useChannels, useOffline } from '@/lib/data/settings'
import { setListInbox, useInvalidate, useLooseLists } from '@/lib/data/suppliers'
import type { Conversation, LooseList } from '@/lib/db/types'
import { haptic } from '@/lib/haptics'
import { errorMessage } from '@/lib/supabase/client'
import { formatPhone, num, plural, timeAgo } from '@/lib/utils'
import { nameOf } from '@/components/chats/piezas'
import { Avatar } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/controls'
import { Field, Select } from '@/components/ui/field'
import { Sheet } from '@/components/ui/sheet'
import { Aviso, Bloque, Grupo } from './comun'

const TEXTO = 'text-[14px] leading-[19px] text-ink-2 lg:text-[13px] lg:leading-[18px]'

/** Cómo se ve en el celular: la reenviás y el local te contesta. */
function Ejemplo() {
  return (
    <div className="relative isolate overflow-hidden rounded-[22px] bg-[var(--wa-wallpaper-base)] px-3.5 py-4">
      <div aria-hidden className="wa-wallpaper absolute inset-0 -z-10" />
      <div className="flex flex-col items-end gap-2">
        <span className="wa-bubble wa-bubble-out block !max-w-[84%]">
          <span className="mb-0.5 flex items-center gap-1 text-[12.5px] leading-4 italic opacity-60">
            <ArrowBendUpRight size={13} weight="bold" /> Reenviado
          </span>
          🍎 <strong className="font-semibold">TECNO IMPORT</strong> 🍎
          <span className="block">iPhone 17 256GB — U$S 920</span>
          <span className="block">iPhone 16 128GB — U$S 790</span>
          <span className="block opacity-60">…</span>
        </span>
        <span className="wa-bubble wa-bubble-in block !max-w-[84%] self-start">
          ✅ <strong className="font-semibold">Tecno Import</strong> · 24 productos cargados
        </span>
      </div>
    </div>
  )
}

const PASOS = [
  ['Abrí la comunidad en tu celular', 'La de siempre: no hay que sumar a nadie ni cambiar nada.'],
  ['Mantené apretada la lista y tocá «Reenviar»', 'Si vino en varios mensajes, elegilos todos juntos.'],
  ['Mandala al WhatsApp del local', 'Te contesta con lo que cargó. Si no sabe de quién es, te pregunta.'],
] as const

export function Comunidades({ open, onOpenChange, onPegar }: { open: boolean; onOpenChange: (open: boolean) => void; onPegar: () => void }) {
  const { orgId } = useOrg()
  const invalidate = useInvalidate()
  const conversations = useConversations()
  const offline = useOffline()('whatsapp')
  const channels = useChannels()
  const number = channels.data?.find((c) => c.platform === 'whatsapp' && c.status === 'connected')?.display_id ?? null
  // Si las comunidades están en el mismo celular del local, se reenvía desde ahí.
  const onPhone = !!channels.data?.some((c) => c.platform === 'whatsapp' && c.on_phone)
  const [busy, setBusy] = useState(false)

  const { chosen, options } = useMemo(() => {
    const all = (conversations.data ?? []).filter((c) => c.platform === 'whatsapp')
    return { chosen: all.filter((c) => c.reads_lists), options: all.filter((c) => !c.reads_lists && !c.supplier_id).slice(0, 80) }
  }, [conversations.data])

  async function toggle(c: Conversation, on: boolean) {
    if (busy) return
    setBusy(true)
    try {
      await setListInbox(c, on)
      void invalidate(qk.conversations(orgId), qk.pending(orgId))
      haptic(on ? 'success' : 'soft')
      toast(on ? `Listo: reenviá las listas desde ${nameOf(c)}` : `Ya no se leen listas de ${nameOf(c)}`)
    } catch (err) {
      haptic('warning')
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Listas de comunidades" description="Reenvialas al WhatsApp del local y se cargan solas." size="lg" tall>
      <div className="pb-4">
        <Ejemplo />

        <ol className="mt-5 space-y-3.5 px-1">
          {PASOS.map(([title, text], i) => (
            <li key={title} className="flex gap-3">
              <span className="nums grid size-6 shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--green)_16%,transparent)] text-[13px] font-semibold text-sys-green">{i + 1}</span>
              <span className="min-w-0">
                <span className="block text-[15.5px] leading-[21px] font-semibold lg:text-[14px] lg:leading-5">{title}</span>
                <span className={TEXTO}>{i === 2 && number ? `${number}. ${text}` : text}</span>
              </span>
            </li>
          ))}
        </ol>

        {offline && (
          <Aviso tone="orange" className="mt-5">
            <span className="block font-semibold">Falta conectar el WhatsApp del local</span>
            Sin eso no hay a dónde reenviarlas.{' '}
            <Link href="/ajustes?s=canales" className="font-semibold underline underline-offset-2">Conectarlo</Link>. Mientras tanto, copiá la lista y pegala:
            reconocemos igual de quién es.
            <Button
              variant="gray"
              size="sm"
              className="mt-2.5 h-11 px-4 lg:h-8 lg:px-3"
              icon={<ClipboardText size={16} weight="bold" />}
              onClick={() => {
                onOpenChange(false)
                onPegar()
              }}
            >
              Pegar una lista
            </Button>
          </Aviso>
        )}

        <Bloque title={onPhone ? 'En qué chats' : 'Desde qué celulares'}>
          {onPhone && (
            <p className={`mb-3 px-1 ${TEXTO}`}>
              Si las comunidades están en el celular del local, reenviá la lista desde ahí a uno de estos chats (el tuyo, por ejemplo) y también se carga.
            </p>
          )}
          {chosen.length > 0 && (
            <Grupo className="mb-3">
              {chosen.map((c) => (
                <div key={c.id} className="flex items-center gap-3 px-4 py-2.5" style={{ '--row-inset': '68px' } as React.CSSProperties}>
                  <Avatar name={nameOf(c)} src={c.contact?.avatar_url} size={40} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[16px] leading-[21px] font-medium lg:text-[14px] lg:leading-5">{nameOf(c)}</span>
                    <span className={TEXTO}>{c.contact?.phone ? formatPhone(c.contact.phone) : 'Se leen sus listas'}</span>
                  </span>
                  <Switch checked onChange={() => void toggle(c, false)} disabled={busy} label={`Leer las listas que reenvía ${nameOf(c)}`} />
                </div>
              ))}
            </Grupo>
          )}
          {options.length > 0 ? (
            <Field hint={chosen.length > 0 ? undefined : 'Elegí tu chat (o el de quien las reenvía). Si no aparece, mandale un «hola» al WhatsApp del local desde ese celular.'}>
              <Select
                value=""
                disabled={busy}
                aria-label="Elegir el chat desde el que se reenvían las listas"
                onChange={(e) => {
                  const c = options.find((o) => o.id === e.target.value)
                  if (c) void toggle(c, true)
                }}
              >
                <option value="" disabled>{chosen.length > 0 ? 'Agregar otro…' : 'Elegí el chat'}</option>
                {options.map((c) => <option key={c.id} value={c.id}>{nameOf(c)}{c.contact?.phone ? ` · ${formatPhone(c.contact.phone)}` : ''}</option>)}
              </Select>
            </Field>
          ) : (
            chosen.length === 0 && <p className={`px-1 ${TEXTO}`}>Mandale un «hola» al WhatsApp del local desde ese celular y va a aparecer acá para elegirlo.</p>
          )}
        </Bloque>

        <details className="group mt-6">
          <summary className="pressable flex h-11 cursor-pointer list-none items-center gap-1 px-1 text-[14px] leading-none font-medium text-tint select-none lg:h-8 lg:text-[13px] [&::-webkit-details-marker]:hidden">
            <CaretRight size={12} weight="bold" className="transition-transform duration-200 ease-[var(--ease-out)] group-open:rotate-90" />
            ¿Y que se lean sin reenviar?
          </summary>
          <div className={`space-y-2 rounded-[14px] bg-fill-4 px-3.5 py-3 ${TEXTO}`}>
            <p>WhatsApp no deja que ningún sistema lea comunidades ni grupos por su conexión oficial.</p>
            <p>
              Hay programas no oficiales (Evolution API, WAHA) que lo hacen desde una línea aparte. WhatsApp puede suspender esa línea: nunca uses la del local.
            </p>
            <p>
              Si tenés uno, que le mande los mensajes a fonOS con una{' '}
              <Link href="/ajustes?s=api" className="font-medium text-tint">clave de API</Link>. La primera lista de cada comunidad te preguntamos de quién es; las demás se cargan solas.
            </p>
          </div>
        </details>
      </div>
    </Sheet>
  )
}

/** Arriba de Precios: las que llegaron y esperan que alguien diga de quién son. */
export function SinDueno({ onOpen }: { onOpen: (list: LooseList) => void }) {
  const { data = [] } = useLooseLists()
  const conversations = useConversations()
  const now = useNow(60_000)
  const from = (l: LooseList) => {
    const c = conversations.data?.find((x) => x.id === l.conversation_id)
    return l.chat_name ?? (c ? `Reenviada por ${nameOf(c)}` : 'Reenviada')
  }
  if (data.length === 0) return null
  return (
    <div className="card rows mb-4 overflow-hidden animate-rise">
      {data.slice(0, 4).map((l) => (
        <button key={l.id} type="button" onClick={() => onOpen(l)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors active:bg-fill-4 hoverable:hover:bg-fill-4" style={{ '--row-inset': '68px' } as React.CSSProperties}>
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--orange)_16%,transparent)] text-sys-orange">
            {l.external_ref ? <WhatsappLogo size={22} weight="fill" /> : <Question size={22} weight="bold" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[16px] leading-[21px] font-semibold lg:text-[14px] lg:leading-5">¿De quién es esta lista?</span>
            <span className="nums block truncate text-[13.5px] leading-[18px] text-ink-2 lg:text-[12.5px]">
              {[from(l), plural(l.items_count, 'producto', 'productos'), timeAgo(l.received_at, now)].join(' · ')}
            </span>
          </span>
          <CaretRight size={14} weight="bold" className="shrink-0 text-ink-3" />
        </button>
      ))}
      {data.length > 4 && <p className="px-4 py-2.5 text-[13px] text-ink-2">y {num(data.length - 4)} más</p>}
    </div>
  )
}
