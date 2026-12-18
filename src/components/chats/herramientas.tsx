'use client'

// Las herramientas dentro del chat, a un toque:
//  · Tex sugiere arriba del teclado lo que corresponde según lo que escribió el
//    cliente: «Tasar su iPhone 13», «Agendar turno», «Presupuesto: iPhone 16 Pro».
//  · La franja del próximo turno de esta persona (con sus tildes).
//  · Los botones de WhatsApp que salieron con un mensaje (confirmar, elegir
//    horario), dibujados como los ve el cliente.

import { useMemo, useState } from 'react'
import { CalendarCheck, CalendarPlus, ListBullets, Receipt, Scales } from '@phosphor-icons/react'
import { useNow } from '@/lib/app/now'
import { openTool } from '@/lib/app/tools'
import { useContactAppointments, useOrgTz } from '@/lib/data/agenda'
import { useCatalog } from '@/lib/data/business'
import { slotTitle } from '@/lib/domain/agenda'
import { findInCatalog } from '@/lib/domain/catalog'
import { autoQuote } from '@/lib/domain/quote-auto'
import { detectTradeIn } from '@/lib/domain/tasacion'
import type { Conversation, Message } from '@/lib/db/types'
import { haptic } from '@/lib/haptics'
import { cn, fold } from '@/lib/utils'
import { TurnoDetalle } from '@/components/agenda/turno-detalle'
import { CONFIRMATION_TEXT, confirmationOf, TurnoTicks } from '@/components/agenda/piezas'
import { DeviceTile } from '@/components/equipos/device-photo'
import { TexFace } from '@/components/tex/tex'
import type { DeviceCategory } from '@/lib/domain/devices'
import { photoOf } from '@/lib/domain/photos'
import { nameOf } from './piezas'

const TURNO = /\bturno|pasar por|paso (?:hoy|mañana|manana|el)|a que hora (?:puedo|abren)|que horario|horarios?\b|cuando puedo (?:ir|pasar)|ir al local|voy (?:hoy|mañana|manana)|retirar|lo paso a buscar/

/** Los textos del cliente que importan para sugerir: lo que espera respuesta o, si no, lo último que escribió. */
function customerTexts(conversation: Conversation, messages: Message[] | undefined): string[] {
  if (!messages?.length) return []
  const since = conversation.waiting_since ? Date.parse(conversation.waiting_since) - 1000 : 0
  const inbound = messages.filter((m) => m.direction === 'inbound' && m.body)
  const waiting = inbound.filter((m) => Date.parse(m.created_at) >= since)
  return (waiting.length ? waiting : inbound.slice(-3)).map((m) => m.body as string).slice(-6)
}

/** El equipo del que se habla, en vez de un ícono (si hay foto de ese modelo). */
const chipPhoto = (model: string | null | undefined, color: string | null | undefined, category?: string) =>
  photoOf(model, color) ? <DeviceTile model={model} color={color} category={category as DeviceCategory} cover size={28} className="-ml-2 !rounded-full lg:-ml-2.5" /> : null

export function ToolChips({ conversation, messages }: { conversation: Conversation; messages: Message[] | undefined }) {
  const { catalog } = useCatalog()
  const texts = useMemo(() => customerTexts(conversation, messages), [conversation, messages])
  const target = { conversationId: conversation.id, contactId: conversation.contact_id, name: conversation.contact?.name ?? nameOf(conversation), phone: conversation.contact?.phone ?? null }
  const chips = useMemo(() => {
    // Sólo cuando alguien espera respuesta: ahí es cuando hacen falta.
    if (conversation.kind !== 'customer' || !conversation.waiting_since || !texts.length) return []
    const out: { key: string; label: string; icon: React.ReactNode; run: () => void }[] = []
    const detected = detectTradeIn(texts)
    const all = fold(texts.join(' '))
    // Lo que nombra que no es su equipo («vi la publi del 17 pro») es lo que se quiere llevar.
    const product = findInCatalog(catalog, texts.join(' '))[0]
    if (detected.model || conversation.intent === 'canje' || /\b(canje|parte de pago|toman mi|entrego mi)\b/.test(all)) {
      out.push({
        key: 'tasar', label: detected.model ? `Tasar su ${detected.model}` : 'Tasar su usado',
        icon: chipPhoto(detected.model, null) ?? <Scales size={15} weight="bold" />, run: () => openTool({ kind: 'tasar', ...target, detected: { ...detected, wants: detected.wants ?? product?.label ?? null } }),
      })
    }
    // «¿En qué colores?»: los que hay hoy de ese modelo, con sus fotos (y de la capacidad que nombró, si nombró una).
    const gb = product?.storage ? parseInt(product.storage, 10) : 0
    if (product?.model && photoOf(product.model, null) && /\bcolor(es)?\b/.test(all)) {
      out.push({
        key: 'colores', label: `Colores del ${product.model.replace(/^iPhone (?=\d)/, '')}`,
        icon: <DeviceTile model={product.model} colors={product.stockColors.concat(product.offerColors)} category={product.category as DeviceCategory} cover size={28} className="-ml-2 !rounded-full lg:-ml-2.5" />,
        run: () => openTool({ kind: 'colores', ...target, model: product.model, storage: gb && new RegExp(`\\b${gb}\\s*(gb|tb|gigas?)?\\b`).test(all) ? product.storage : null }),
      })
    }
    // El presupuesto ya armado con lo que pidió: nuevo, usado y otra capacidad (o los dos modelos que nombró).
    const auto = product ? autoQuote(catalog, texts) : null
    if (auto && !detected.model) {
      out.push({
        key: 'presu',
        label: auto.mode === 'options' ? `Presupuesto · ${auto.items.length} opciones` : `Presupuesto: ${auto.items[0].title}`,
        icon: chipPhoto(auto.items[0].model, auto.items[0].color, auto.items[0].category) ?? <Receipt size={15} weight="bold" />,
        run: () => openTool({ kind: 'presupuesto', ...target, draft: { items: auto.items, mode: auto.mode }, texts }),
      })
    }
    if (TURNO.test(all) || conversation.intent === 'compra') {
      out.push({ key: 'turno', label: 'Agendar turno', icon: <CalendarPlus size={15} weight="bold" />, run: () => openTool({ kind: 'turno', ...target, product: product?.label ?? null }) })
    }
    return out.slice(0, 2)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation.id, conversation.intent, conversation.kind, conversation.waiting_since, texts, catalog])

  if (!chips.length) return null
  return (
    // De borde a borde: si no entran, se deslizan (nunca quedan cortadas contra el teclado).
    <div className="no-scrollbar -mx-2.5 flex items-center gap-1.5 overflow-x-auto px-2.5 animate-rise lg:mx-0 lg:px-0">
      {/* En el celular, con dos sugerencias, la cara de Tex deja el lugar: abajo ya firma la respuesta. */}
      <span className={cn('glass glass-clear size-9 shrink-0 place-items-center rounded-full lg:grid', chips.length > 1 ? 'hidden' : 'grid')} title="Tex sugiere">
        <TexFace size={14} label="Tex sugiere" />
      </span>
      {chips.map((c) => (
        <button
          key={c.key}
          type="button"
          onClick={() => { haptic('tick'); c.run() }}
          className="glass glass-thick pressable flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-[13.5px] font-semibold whitespace-nowrap text-ink lg:h-8 lg:px-3.5 lg:text-[13px]"
        >
          <span className="text-tint">{c.icon}</span>
          {c.label}
        </button>
      ))}
    </div>
  )
}

/** La franja con el próximo turno de esta persona. */
export function TurnoBanner({ conversation }: { conversation: Conversation }) {
  const tz = useOrgTz()
  const now = useNow(60_000)
  const { data = [] } = useContactAppointments(conversation.kind === 'customer' ? conversation.contact_id : null)
  const [open, setOpen] = useState(false)
  const next = data
    .filter((a) => (a.status === 'confirmed' || a.status === 'pending') && Date.parse(a.ends_at) > now)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))[0]
  if (!next) return null
  const c = confirmationOf(next)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="glass glass-thick pressable pointer-events-auto flex h-9 max-w-full items-center gap-2 rounded-full pr-3.5 pl-2.5 text-[13.5px] font-semibold text-ink animate-pop lg:h-8 lg:text-[12.5px]"
      >
        <CalendarCheck size={17} weight="fill" className={cn(c === 'pendiente' ? 'text-sys-orange' : 'text-sys-red')} />
        <span className="nums truncate">Turno {slotTitle(Date.parse(next.starts_at), tz, now)}</span>
        <TurnoTicks a={next} className="text-ink-3" />
        <span className="hidden truncate font-medium text-ink-2 sm:inline">{CONFIRMATION_TEXT[c]}</span>
      </button>
      <TurnoDetalle key={next.id} a={next} open={open} onOpenChange={setOpen} />
    </>
  )
}

interface InteractiveMeta {
  kind: 'buttons' | 'list'
  buttons?: { id: string; title: string }[]
  button?: string
  rows?: { id: string; title: string; description?: string }[]
}

/** Los botones que salieron con el mensaje, como los ve el cliente en WhatsApp. */
export function InteractiveButtons({ meta }: { meta: unknown }) {
  const i = (meta as { interactive?: InteractiveMeta } | null)?.interactive
  const [show, setShow] = useState(false)
  if (!i || (i.kind === 'buttons' && !i.buttons?.length) || (i.kind === 'list' && !i.rows?.length)) return null
  return (
    <div className="-mx-2.5 mt-1.5 -mb-[7px] border-t border-[var(--wa-divider)]">
      {i.kind === 'list' ? (
        <>
          <button type="button" onClick={() => setShow((v) => !v)} className="flex h-10 w-full items-center justify-center gap-1.5 text-[15px] font-medium text-wa-tick lg:h-9 lg:text-[14px]">
            <ListBullets size={17} weight="bold" /> {i.button ?? 'Ver opciones'}
          </button>
          {show && (
            <ul className="border-t border-[var(--wa-divider)] pb-1">
              {i.rows!.map((r) => (
                <li key={r.id} className="px-3.5 py-1.5">
                  <span className="block text-[14.5px] leading-5 font-medium">{r.title}</span>
                  {r.description && <span className="block text-[12px] leading-4 opacity-70">{r.description}</span>}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        i.buttons!.map((b, k) => (
          <p key={b.id} className={cn('flex h-10 items-center justify-center text-[15px] font-medium text-wa-tick lg:h-9 lg:text-[14px]', k > 0 && 'border-t border-[var(--wa-divider)]')}>{b.title}</p>
        ))
      )}
    </div>
  )
}
