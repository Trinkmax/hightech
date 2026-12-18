'use client'

// «Por responder»: cada tarjeta ES un chat entero y se desliza entera.
//   - arriba, cuántas quedan (las rayitas, como las historias), quién es y hace
//     cuánto espera (con el color de la urgencia) y el caso fijado: qué quiere y
//     el producto del que habla, con su precio de hoy;
//   - en el medio, la charla con las burbujas del chat y, al final, la
//     respuesta sugerida como una burbuja por salir;
//   - abajo: «Listo» y «Después» a la izquierda y «Enviar» a la derecha, del
//     lado al que se desliza cada cosa.
// Lo que se ve en la burbuja verde es EXACTAMENTE lo que sale al deslizar.
// Después de los que esperan vienen los toques: a quien le contestamos y no
// escribió más. Es la misma tarjeta, con otras palabras.

import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ArrowsClockwise, CaretLeft, ChatCircleText, ChatsCircle, Check, CheckCircle, Clock, HandWaving, InstagramLogo,
  ClockCountdown, PaperPlaneRight, PencilSimple, Prohibit, Sparkle, Tag as TagIcon, WhatsappLogo,
} from '@phosphor-icons/react'
import Link from 'next/link'
import { toast } from 'sonner'
import { useOrg } from '@/lib/app/providers'
import { GOAL_LABEL } from '@/lib/chats/followups'
import {
  estadoVentana, minutosEsperando, textoVentana, tonoDeEspera, type Pendiente, type Pilas,
} from '@/lib/chats/pending'
import { useChatActions, useDraftContext, useDrafts, type AjusteBorrador, type Borrador } from '@/lib/data/chats'
import { laterAt, useFollowUpActions, useFollowUpConfig, useTouchDrafts, type FollowUp, type TouchDraft } from '@/lib/data/followups'
import { useOffline } from '@/lib/data/settings'
import { findInCatalog, type CatalogEntry } from '@/lib/domain/catalog'
import type { DeviceCategory } from '@/lib/domain/devices'
import { usdToArs } from '@/lib/domain/pricing'
import { haptic } from '@/lib/haptics'
import { cn, dayKey, dayLabel, hora, num, timeAgo, usd } from '@/lib/utils'
import { Avatar } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/field'
import { Sheet } from '@/components/ui/sheet'
import { DeviceTile } from '@/components/equipos/device-photo'
import { Mazo, type Direccion, type MazoRef } from './mazo'
import { Attachment } from './media'
import { avisarEnvio, Ticks, WaText } from './piezas'
import { cuando, ToqueSheet } from './seguimiento'

type Accion = 'enviar' | 'escribir' | 'chat' | 'esperar' | 'telefono'

function accionDerecha(p: Pendiente, b: Borrador | undefined, ahora: number): Accion {
  if (estadoVentana(p, ahora).tipo === 'cerrada') return 'chat'
  if (b?.estado === 'escribiendo') return 'esperar'
  if (b?.texto.trim() && b.estado !== 'error') return 'enviar'
  return 'escribir'
}

/** En un toque, la derecha manda; pasadas las 24 h y sin plantilla, se manda desde el teléfono. */
function accionToque(f: FollowUp, b: TouchDraft | undefined): Accion {
  if (!b || b.estado === 'escribiendo') return 'esperar'
  if (!b.texto.trim()) return 'escribir'
  return f.now.channel === 'manual' ? 'telefono' : 'enviar'
}
const claveToque = (f: FollowUp) => `t:${f.id}:${f.step}`

const SELLO: Record<Accion, string> = { enviar: 'ENVIAR', escribir: 'ESCRIBIR', chat: 'ABRIR CHAT', esperar: 'ESPERÁ', telefono: 'DESDE TU TELÉFONO' }
const TONO = { green: 'text-sys-green', orange: 'text-sys-orange', red: 'text-sys-red' }
const INTENCION: Record<string, string> = {
  consulta_precio: 'Consulta de precio', compra: 'Quiere comprar', canje: 'Plan canje', cuotas: 'Pregunta por cuotas',
  soporte: 'Servicio técnico', seguimiento: 'Seguimiento',
}

function Progreso({ total, actual }: { total: number; actual: number }) {
  if (total < 1) return <div className="h-[11px]" />
  if (total > 14) {
    return (
      <div className="mx-5 mt-2 h-[3px] overflow-hidden rounded-full bg-white/15">
        <div className="h-full rounded-full bg-wa-accent" style={{ width: `${Math.min(100, (actual / total) * 100)}%` }} />
      </div>
    )
  }
  return (
    <div role="img" aria-label={`Tarjeta ${Math.min(actual + 1, total)} de ${total}`} className="mx-5 mt-2 flex gap-[3px]">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={cn('h-[3px] min-w-0 flex-1 rounded-full', i < actual ? 'bg-wa-accent' : i === actual ? 'bg-wa-text' : 'bg-[var(--wa-divider)]')} />
      ))}
    </div>
  )
}

function Chip({ children, onClick, icon }: { children: ReactNode; onClick: () => void; icon?: ReactNode }) {
  return (
    <button
      type="button"
      data-sin-arrastre=""
      onClick={onClick}
      className="pressable flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[var(--wa-date-chip)] px-3 text-[13.5px] font-medium text-wa-accent shadow-sm lg:h-7 lg:text-[12.5px]"
    >
      {icon}
      {children}
    </button>
  )
}

/** De qué equipo habla, para verlo arriba de la tarjeta. */
interface Contexto {
  equipo: CatalogEntry
  texto: string
}

function Tarjeta({
  p, toque, ahora, borrador, fondo, progreso, contexto, onVolver, onEditar, onAjuste, onVerChat, onListo, onDespues, onDerecha,
}: {
  p: Pendiente
  /** Si la tarjeta es un seguimiento y no alguien que espera respuesta. */
  toque?: FollowUp
  ahora: number
  borrador?: Borrador & { mejorNo?: string }
  fondo: boolean
  progreso: { total: number; actual: number }
  contexto: Contexto | null
  onVolver: () => void
  onEditar: () => void
  onAjuste: (a: AjusteBorrador) => void
  onVerChat: () => void
  onListo: () => void
  onDespues: () => void
  onDerecha: () => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const lista = useRef<HTMLOListElement>(null)
  const pegada = useRef(true)
  const minutos = minutosEsperando(p, ahora)
  const ventana = estadoVentana(p, ahora)
  const accion = toque ? accionToque(toque, borrador as TouchDraft | undefined) : accionDerecha(p, borrador, ahora)
  const escribiendo = borrador?.estado === 'escribiendo' || (!!toque && !borrador)
  const canal = toque?.now.channel
  const texto = borrador?.texto ?? ''
  const desde = Date.parse(p.esperandoDesde)
  const espera = toque ? -1 : p.hilo.findIndex((m) => m.direction === 'inbound' && Date.parse(m.created_at) >= desde - 1000)

  // Arranca abajo de todo y sigue abajo mientras se escribe el borrador.
  useLayoutEffect(() => {
    const el = scroller.current
    const ol = lista.current
    if (!el || !ol) return
    pegada.current = true
    el.scrollTop = el.scrollHeight
    const alScrollear = () => { pegada.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24 }
    const obs = new ResizeObserver(() => { if (pegada.current) el.scrollTop = el.scrollHeight })
    obs.observe(el)
    obs.observe(ol)
    el.addEventListener('scroll', alScrollear, { passive: true })
    return () => {
      obs.disconnect()
      el.removeEventListener('scroll', alScrollear)
    }
  }, [p.id, p.hilo.length])

  const etiqueta = escribiendo
    ? 'Escribiendo…'
    : borrador?.editado
      ? (toque ? 'Tu mensaje' : 'Tu respuesta')
      : canal === 'template'
        ? 'Plantilla aprobada'
        : toque
          ? (borrador?.origen === 'ia' ? 'Toque de Tex' : 'Toque sugerido')
          : borrador?.origen === 'ia' ? 'Sugerencia de Tex' : 'Respuesta sugerida'
  const esperaTexto = toque
    ? `Toque ${toque.step + 1} de ${Math.max(toque.now.total, toque.step + 1)} · sin respuesta ${timeAgo(toque.last_touch_at ?? toque.anchor_at, ahora)}`
    : minutos < 1 ? 'Recién llegó' : `Espera ${timeAgo(p.esperandoDesde, ahora)}`

  return (
    <article aria-roledescription="tarjeta" aria-label={`Consulta de ${p.nombre}`} className="relative isolate flex h-full w-full flex-col overflow-hidden rounded-[30px] bg-[var(--wa-wallpaper-base)] text-wa-text shadow-[0_30px_80px_-30px_rgba(0,0,0,0.6)] lg:rounded-[24px] lg:ring-1 lg:ring-[var(--wa-divider)]">
      <div aria-hidden className="wa-wallpaper absolute inset-0" />
      <span aria-hidden className="pr-sello pr-sello-der">{SELLO[accion]}</span>
      <span aria-hidden className="pr-sello pr-sello-izq">{toque ? 'NO SEGUIR' : 'LISTO'}</span>

      <header className="relative z-20 shrink-0 bg-[color-mix(in_srgb,var(--wa-bg)_95%,transparent)] pt-[env(safe-area-inset-top,0px)] lg:pt-0">
        <Progreso total={progreso.total} actual={progreso.actual} />
        <div className="flex h-[54px] items-center gap-1 pr-2 pl-1 lg:h-14 lg:gap-2 lg:px-3">
          <button type="button" data-sin-arrastre="" onClick={onVolver} aria-label="Volver a los chats" className="pressable grid h-11 w-9 shrink-0 place-items-center text-wa-accent lg:hidden">
            <CaretLeft size={26} weight="bold" />
          </button>
          <button type="button" onClick={onVerChat} disabled={fondo} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl py-1 text-left active:opacity-60">
            <Avatar name={p.nombre} src={p.avatarUrl} size={38} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[16.5px] leading-5 font-semibold lg:text-[15px]">{p.nombre}</span>
              <span className={cn('flex min-w-0 items-center gap-1 text-[12.5px] leading-4 font-medium', toque ? 'text-wa-text-2' : TONO[tonoDeEspera(minutos)])}>
                {p.plataforma === 'instagram' ? <InstagramLogo size={13} weight="bold" className="shrink-0" /> : <WhatsappLogo size={13} weight="fill" className="shrink-0" />}
                <span className="truncate">{esperaTexto}</span>
                {minutos >= 15 && !fondo && !toque && <span aria-hidden className="ml-0.5 size-1.5 shrink-0 animate-[pulse-dot_1.6s_ease-in-out_infinite] rounded-full bg-current" />}
              </span>
            </span>
          </button>
          <button type="button" data-sin-arrastre="" onClick={onVerChat} disabled={fondo} aria-label="Abrir el chat" className="pressable grid size-10 shrink-0 place-items-center rounded-full text-wa-accent">
            <ChatCircleText size={22} />
          </button>
        </div>

        {/* El caso, fijado como un mensaje fijado de WhatsApp. */}
        <div className="flex items-center gap-3 border-t border-wa-divider py-2 pr-3 pl-4">
          <span aria-hidden className={cn('w-[3px] self-stretch rounded-full', toque ? 'bg-wa-accent' : p.esCierre ? 'bg-wa-text-3' : 'bg-sys-blue')} />
          {contexto && <DeviceTile model={contexto.equipo.model ?? contexto.equipo.label} color={contexto.equipo.stockColors[0] ?? contexto.equipo.offerColors[0]} colors={contexto.equipo.stockColors.length ? contexto.equipo.stockColors : contexto.equipo.offerColors} category={contexto.equipo.category as DeviceCategory} size={40} />}
          <div className="min-w-0 flex-1">
            <p className="flex min-w-0 items-center gap-1.5 text-[14.5px] leading-5 font-semibold lg:text-[13.5px]">
              {toque ? <ClockCountdown size={16} weight="fill" className="shrink-0 text-wa-accent" /> : p.esCierre ? <HandWaving size={16} weight="fill" className="shrink-0 text-sys-green" /> : <TagIcon size={15} weight="fill" className="shrink-0 text-sys-blue" />}
              <span className="truncate">{toque ? GOAL_LABEL[toque.now.goal] : p.esCierre ? 'Parece un cierre de charla' : INTENCION[p.intencion ?? ''] ?? 'Consulta sin responder'}</span>
              {p.compras > 0 && <span className="shrink-0 rounded-full bg-[color-mix(in_srgb,var(--green)_18%,transparent)] px-1.5 py-px text-[11px] font-semibold text-sys-green">Ya compró · {usd(p.gastadoUsd)}</span>}
            </p>
            <p className="truncate text-[13px] leading-[18px] text-wa-text-2 lg:text-[12.5px]">
              {contexto?.texto ?? p.resumen ?? (p.compras > 0 ? `Compró ${p.compras === 1 ? '1 vez' : `${p.compras} veces`}` : 'Cliente nuevo')}
            </p>
          </div>
          {!toque && ventana.tipo === 'cerrada' && <span className="shrink-0 rounded-full bg-[color-mix(in_srgb,var(--orange)_18%,transparent)] px-2 py-0.5 text-[11.5px] font-semibold text-sys-orange">Vencida</span>}
        </div>
      </header>

      <div ref={scroller} className={cn('relative z-0 min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain', fondo && 'overflow-hidden')}>
        <ol ref={lista} className="flex min-h-full flex-col justify-end px-3.5 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+92px)] lg:px-5 lg:pb-24">
          {p.hilo.map((m, i) => {
            const prev = p.hilo[i - 1]
            const next = p.hilo[i + 1]
            const nuevoDia = !prev || dayKey(prev.created_at) !== dayKey(m.created_at)
            const primero = nuevoDia || i === espera || !prev || prev.direction !== m.direction
            const ultimo = !next || next.direction !== m.direction || i + 1 === espera
            const sale = m.direction === 'outbound'
            const h = hora(m.created_at)
            return (
              <Fragment key={m.id}>
                {nuevoDia && <li className="flex justify-center py-2"><span className="wa-date-chip">{dayLabel(m.created_at)}</span></li>}
                {i === espera && <li className="flex justify-center py-2"><span className="wa-date-chip !font-semibold !text-sys-orange">Sin responder</span></li>}
                <li className={cn('flex', sale ? 'justify-end' : 'justify-start', primero ? 'mt-2' : 'mt-[3px]')}>
                  <div className={cn('wa-bubble', ultimo ? (sale ? 'wa-bubble-out' : 'wa-bubble-in') : sale ? 'wa-fill-out' : 'wa-fill-in')}>
                    {!fondo && <Attachment m={{ ...m, media_meta: null }} interactive={false} />}
                    <div className={cn('relative', !fondo && m.media_url && (m.type === 'image' || m.type === 'video') && 'w-0 min-w-full')}>
                      <p className={cn('whitespace-pre-wrap', sale && 'line-clamp-4')}>
                        <WaText text={m.body ?? ''} links={false} />
                        <span className={cn('wa-spacer', sale && 'wa-spacer-out')} data-hora={h} aria-hidden />
                      </p>
                      <span className={cn('wa-meta', sale ? 'wa-meta-out' : 'wa-meta-in')}>{h}{sale && <Ticks status={m.status} />}</span>
                    </div>
                  </div>
                </li>
              </Fragment>
            )
          })}

          {/* La respuesta: una burbuja por salir. */}
          {toque && <li className="flex justify-center pt-3"><span className="wa-date-chip !font-semibold">No contestó</span></li>}
          {toque && borrador?.mejorNo && !texto ? (
            <li className="flex flex-col items-center gap-2.5 pt-4">
              <p className="wa-date-chip max-w-[21rem] !rounded-2xl !py-2.5 text-center !text-[13px] !leading-[18px]">Mejor no insistir: {borrador.mejorNo.charAt(0).toLowerCase() + borrador.mejorNo.slice(1).replace(/\.$/, '')}. Deslizá a la izquierda y no le escribimos más.</p>
              <Chip onClick={onEditar} icon={<PencilSimple size={14} weight="bold" />}>Escribirle igual</Chip>
            </li>
          ) : !toque && ventana.tipo === 'cerrada' ? (
            <li className="flex justify-center pt-4">
              <p className="wa-date-chip max-w-[21rem] !rounded-2xl !py-2.5 text-center !text-[13px] !leading-[18px]">
                Pasaron más de 24 horas desde su último mensaje: {p.plataforma === 'instagram' ? 'Instagram ya no deja contestar desde acá.' : 'WhatsApp sólo deja mandarle una plantilla, desde el chat.'}
              </p>
            </li>
          ) : !toque && p.esCierre && !borrador ? (
            <li className="flex flex-col items-center gap-2.5 pt-4">
              <p className="wa-date-chip max-w-[21rem] !rounded-2xl !py-2.5 text-center !text-[13px] !leading-[18px]">No hace falta responder: deslizá a la izquierda para marcarla como lista.</p>
              <Chip onClick={onEditar} icon={<PencilSimple size={14} weight="bold" />}>Responder igual</Chip>
            </li>
          ) : (
            <li className="flex flex-col items-end pt-3">
              {texto || escribiendo ? (
                <div className={cn('wa-bubble wa-fill-out w-fit max-w-[90%] min-w-[11rem] ring-1 ring-[color-mix(in_srgb,var(--wa-accent)_55%,transparent)] lg:max-w-[84%]', escribiendo ? 'pr-borrador-vivo' : 'shadow-[0_12px_32px_-14px_color-mix(in_srgb,var(--wa-accent)_70%,transparent)]')}>
                  <div className="mb-1 flex min-h-6 items-center gap-1.5 text-[12.5px] font-medium text-[var(--wa-meta-out)]">
                    {borrador?.editado ? <PencilSimple size={13} weight="bold" /> : <Sparkle size={13} weight="fill" className={escribiendo ? 'animate-[pulse-dot_1.2s_ease-in-out_infinite]' : undefined} />}
                    <span className="min-w-0 truncate">{etiqueta}</span>
                    {!escribiendo && !fondo && canal !== 'template' && (
                      <button type="button" data-sin-arrastre="" onClick={() => onAjuste('otra')} className="pressable -my-1 -mr-1.5 ml-auto flex h-7 shrink-0 items-center gap-1 rounded-full px-2 font-semibold text-[var(--wa-accent-strong)]">
                        <ArrowsClockwise size={13} weight="bold" /> Otra
                      </button>
                    )}
                  </div>
                  <button type="button" onClick={onEditar} disabled={fondo || canal === 'template'} className="block w-full text-left">
                    <span className="block whitespace-pre-wrap">{texto}{escribiendo && <span aria-hidden className="pr-cursor" />}</span>
                  </button>
                  <div className="mt-1.5 flex items-center justify-end gap-3 text-[11.5px] leading-4 text-[var(--wa-meta-out)]">
                    {canal === 'manual' || canal === 'template' ? (
                      <span className="mr-auto min-w-0 text-left">{canal === 'manual' ? 'Pasaron 24 h: sale desde tu teléfono' : 'Pasaron 24 h: sale como plantilla'}</span>
                    ) : (
                      <span className={cn('nums flex items-center gap-1', ventana.tipo === 'abierta' && ventana.porCerrar && 'font-semibold text-sys-orange')}><Clock size={12} weight="bold" /> {textoVentana(ventana)}</span>
                    )}
                    {!escribiendo && canal !== 'template' && (
                      <button type="button" data-sin-arrastre="" onClick={onEditar} disabled={fondo} className="pressable -my-1.5 -mr-1.5 flex h-7 items-center gap-1 rounded-full px-2 font-semibold text-[var(--wa-accent-strong)]">
                        <PencilSimple size={12} weight="bold" /> Editar
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <button type="button" onClick={onEditar} disabled={fondo} className="w-[88%] rounded-2xl border border-dashed border-[var(--wa-chip-border)] px-4 py-3 text-center text-[15px] text-wa-text-2">
                  Tocá para escribir la respuesta
                </button>
              )}
              {!toque && !escribiendo && texto && !fondo && (
                <div data-sin-arrastre="" className="no-scrollbar mt-2 flex max-w-full gap-1.5 overflow-x-auto">
                  <Chip onClick={() => onAjuste('mas_corta')}>Más corta</Chip>
                  <Chip onClick={() => onAjuste('mas_calida')}>Más cálida</Chip>
                  <Chip onClick={() => onAjuste('cerrar')}>Cerrar la venta</Chip>
                </div>
              )}
              {borrador?.error && <p className="mt-1.5 max-w-[88%] text-right text-[12.5px] leading-4 text-sys-orange">{borrador.error}</p>}
            </li>
          )}
        </ol>
      </div>

      {/* La barra de abajo: cada acción del lado al que se desliza. */}
      <div
        aria-hidden={fondo}
        // En las cartas de atrás la barra no se ve: asomaba por debajo de la de adelante.
        className={cn(
          'pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-[linear-gradient(to_top,color-mix(in_srgb,var(--wa-wallpaper-base)_96%,transparent),color-mix(in_srgb,var(--wa-wallpaper-base)_60%,transparent)_60%,transparent)] pt-7 transition-opacity duration-200',
          fondo && 'invisible opacity-0',
        )}
      >
        <div className="pointer-events-auto flex items-center justify-between gap-3 px-3 pt-2 pb-[max(10px,env(safe-area-inset-bottom))] lg:px-4 lg:pb-3.5">
          <div className="flex h-12 items-center rounded-full bg-[var(--wa-date-chip)] p-1 shadow-[0_10px_28px_-12px_rgba(0,0,0,0.5)] ring-1 ring-[var(--wa-divider)] lg:h-11">
            <button type="button" onClick={onListo} className="pressable flex h-full items-center gap-1.5 rounded-full px-4 whitespace-nowrap text-[15px] font-medium lg:px-3.5 lg:text-[13.5px]">
              {toque ? <><Prohibit size={17} weight="bold" /> No seguir</> : <><Check size={17} weight="bold" /> Listo</>}
              {!toque && <kbd className="hidden rounded border border-[var(--wa-divider)] px-1 font-sans text-[10.5px] leading-4 text-wa-text-3 lg:inline">←</kbd>}
            </button>
            <span aria-hidden className="h-5 w-px shrink-0 bg-[var(--wa-divider)]" />
            <button type="button" onClick={onDespues} className="pressable flex h-full items-center gap-1.5 rounded-full px-4 whitespace-nowrap text-[15px] font-medium lg:px-3.5 lg:text-[13.5px]">
              <Clock size={17} weight="bold" /> <span className={toque ? 'max-[429px]:sr-only' : 'max-[379px]:sr-only'}>{toque ? 'Más tarde' : 'Después'}</span>
              {!toque && <kbd className="hidden rounded border border-[var(--wa-divider)] px-1 font-sans text-[10.5px] leading-4 text-wa-text-3 lg:inline">↓</kbd>}
            </button>
          </div>
          <button
            type="button"
            onClick={onDerecha}
            className={cn('pressable flex h-12 shrink-0 items-center gap-2 rounded-full bg-wa-accent pr-4 pl-5 text-[16px] font-semibold text-wa-on-accent shadow-[0_14px_30px_-12px_color-mix(in_srgb,var(--wa-accent)_90%,transparent)] lg:h-11 lg:pr-3.5 lg:pl-4 lg:text-[14px]', accion === 'esperar' && 'opacity-50')}
          >
            {accion === 'chat' ? 'Abrir chat' : accion === 'escribir' ? 'Escribir' : accion === 'telefono' ? 'Mandar' : 'Enviar'}
            {accion === 'telefono' ? (p.plataforma === 'instagram' ? <InstagramLogo size={19} weight="bold" /> : <WhatsappLogo size={19} weight="fill" />) : accion === 'escribir' ? <PencilSimple size={18} weight="bold" /> : accion === 'chat' ? <ChatCircleText size={19} weight="fill" /> : <PaperPlaneRight size={19} weight="fill" />}
            <kbd className="hidden rounded border border-black/20 px-1 font-sans text-[10.5px] leading-4 opacity-70 lg:inline">→</kbd>
          </button>
        </div>
      </div>
    </article>
  )
}

export function PorResponder({
  pilas, toques, ahora, loading, onVolver, onAbrirChat,
}: {
  pilas: Pilas
  /** Los seguimientos que hay que mandar ahora. */
  toques: FollowUp[]
  ahora: number
  loading: boolean
  onVolver: () => void
  onAbrirChat: (id: string) => void
}) {
  const { send, markHandled, snooze } = useChatActions()
  const { drafts, request, edit } = useDrafts()
  const { org } = useOrg()
  const cfg = useFollowUpConfig()
  const seguir = useFollowUpActions()
  const sinCanal = useOffline()
  const textos = useTouchDrafts()
  const [telefono, setTelefono] = useState<FollowUp | null>(null)
  const ctx = useDraftContext()
  const mazo = useRef<MazoRef>(null)
  const [fuera, setFuera] = useState<Set<string>>(() => new Set())
  const [hechas, setHechas] = useState(0)
  const [editando, setEditando] = useState<{ id: string; texto: string } | null>(null)

  // Primero quien espera, después los toques, y al final lo que no apura.
  const toquePorId = useMemo(() => new Map(toques.map((f) => [claveToque(f), f])), [toques])
  const todas = useMemo(() => [...pilas.paraResponder, ...pilas.cierres, ...pilas.vencidas], [pilas])
  const porId = useMemo(() => new Map([...todas.map((p) => [p.id, p] as const), ...toques.map((f) => [claveToque(f), f.chat] as const)]), [todas, toques])
  const ids = useMemo(
    () => [...pilas.paraResponder.map((p) => p.id), ...toques.map(claveToque), ...pilas.cierres.map((p) => p.id), ...pilas.vencidas.map((p) => p.id)].filter((id) => !fuera.has(id)),
    [pilas, toques, fuera],
  )
  const borradorDe = useCallback(
    (id: string) => { const f = toquePorId.get(id); return f ? textos.drafts[f.id] : drafts[id] },
    [drafts, textos.drafts, toquePorId],
  )
  const accionDe = useCallback(
    (id: string): Accion => {
      const f = toquePorId.get(id)
      if (f) return accionToque(f, textos.drafts[f.id])
      const p = porId.get(id)
      return p ? accionDerecha(p, drafts[id], ahora) : 'esperar'
    },
    [ahora, drafts, porId, textos.drafts, toquePorId],
  )
  const arriba = ids[0] ? porId.get(ids[0]) ?? null : null
  const total = hechas + ids.length

  // El borrador se pide cuando la tarjeta llega arriba (y la de atrás, para que ya esté).
  useEffect(() => {
    for (const id of ids.slice(0, 2)) {
      const f = toquePorId.get(id)
      if (f) {
        void textos.request(f)
        continue
      }
      const p = porId.get(id)
      if (!p || p.esCierre || estadoVentana(p, ahora).tipo === 'cerrada') continue
      void request({
        id: p.id,
        nombrePila: p.nombrePila,
        waiting: p.loQueEspera.map((m) => m.body ?? '').filter(Boolean),
        alreadyTalking: p.hilo.some((m) => m.direction === 'outbound' && ahora - Date.parse(m.created_at) < 12 * 3_600_000),
        saved: p.borradorGuardado,
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids[0], ids[1]])

  const contextoDe = useCallback(
    (p: Pendiente, f?: FollowUp): Contexto | null => {
      const e = findInCatalog(ctx.catalog, f ? (f.product ?? '') : p.loQueEspera.map((m) => m.body ?? '').join(' '))[0]
      if (!e) return null
      // Corto, para que entre entero: que es un iPhone y en qué colores está ya lo dice la foto.
      const donde = e.inStock > 0 ? 'en el local' : 'a pedido'
      return { equipo: e, texto: `${e.label.replace(/^iPhone (?=\d)/, '')} · USD ${num(e.priceUsd)}${ctx.fxRate > 0 ? ` · $ ${num(usdToArs(e.priceUsd, ctx.fxRate))}` : ''} · ${donde}` }
    },
    [ctx.catalog, ctx.fxRate],
  )

  const puedeSoltar = useCallback(
    (id: string, dir: Direccion) => {
      if (dir !== 'derecha') return true
      return accionDe(id) !== 'esperar'
    },
    [accionDe],
  )

  const onSoltada = useCallback(
    (id: string, dir: Direccion) => {
      const p = porId.get(id)
      if (!p) return
      const sacar = () => { setFuera((s) => new Set(s).add(id)); setHechas((n) => n + 1) }
      const devolver = () => setFuera((s) => { const n = new Set(s); n.delete(id); return n })
      const f = toquePorId.get(id)
      if (f) {
        const quien = p.nombrePila ?? p.nombre
        if (dir === 'derecha') {
          const a = accionDe(id)
          if (a === 'telefono') return setTelefono(f)
          if (a === 'escribir') return setEditando({ id, texto: textos.drafts[f.id]?.texto ?? '' })
          haptic('success')
          void seguir.send(f, textos.drafts[f.id]!.texto).then((ok) => { if (ok) avisarEnvio(`Toque enviado a ${quien}`, p.plataforma, sinCanal(p.plataforma)); else devolver() })
        } else if (dir === 'izquierda') {
          haptic('tick')
          void seguir.stop(f.id).then((ok) => { if (ok) toast(`No le escribimos más a ${quien}`, { description: 'Si vuelve a escribir, te aparece como siempre.' }); else devolver() })
        } else {
          let at = laterAt(cfg, org.timezone, 3)
          // Si para entonces cierran las 24 h de Meta, se avisa un rato antes: después ya no sale desde acá.
          const cierra = Date.parse(p.puedeResponderHasta ?? '') - 20 * 60_000
          const pierde = f.now.channel === 'direct' && at > cierra
          if (pierde && cierra - Date.now() > 30 * 60_000) at = cierra
          const detalle = pierde && at !== cierra ? `${p.nombre} · para entonces sale desde tu teléfono` : p.nombre
          void seguir.plan(f.conversation_id, at).then((ok) => { if (ok) toast(`Te lo recordamos ${cuando(at, Date.now())}`, { description: detalle }); else devolver() })
        }
        return sacar()
      }
      if (dir === 'derecha') {
        const a = accionDerecha(p, drafts[id], ahora)
        if (a === 'chat') return onAbrirChat(id)
        if (a === 'escribir') return setEditando({ id, texto: drafts[id]?.texto ?? '' })
        haptic('success')
        void send(id, drafts[id]!.texto).then((ok) => {
          if (ok) avisarEnvio(`Enviado a ${p.nombrePila ?? p.nombre}`, p.plataforma, sinCanal(p.plataforma))
          // Si no salió, la tarjeta vuelve al mazo: nadie se queda sin respuesta.
          else devolver()
        })
      } else if (dir === 'izquierda') {
        haptic('tick')
        void markHandled(id)
      } else {
        void snooze(id, 60)
        toast('Vuelve en 1 hora', { description: p.nombre })
      }
      sacar()
    },
    [accionDe, ahora, cfg, drafts, markHandled, onAbrirChat, org.timezone, porId, seguir, send, sinCanal, snooze, textos.drafts, toquePorId],
  )

  const derecha = useCallback(() => {
    const id = ids[0]
    if (!id || !arriba) return
    const a = accionDe(id)
    if (a === 'chat') onAbrirChat(arriba.id)
    else if (a === 'telefono') setTelefono(toquePorId.get(id) ?? null)
    else if (a === 'escribir') setEditando({ id, texto: borradorDe(id)?.texto ?? '' })
    else mazo.current?.lanzar('derecha')
  }, [accionDe, arriba, borradorDe, ids, onAbrirChat, toquePorId])

  const ajustar = useCallback(
    (p: Pendiente, a: AjusteBorrador) =>
      void request(
        { id: p.id, nombrePila: p.nombrePila, waiting: p.loQueEspera.map((m) => m.body ?? '').filter(Boolean), alreadyTalking: p.hilo.some((m) => m.direction === 'outbound') },
        { adjust: a, previous: drafts[p.id]?.texto },
      ),
    [drafts, request],
  )

  const guardar = ({ id, texto }: { id: string; texto: string }) => {
    const f = toquePorId.get(id)
    if (f) textos.edit(f.id, texto)
    else edit(id, texto)
  }

  // Teclado en la compu: ← listo · ↓ después · → enviar · E editar.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (editando || telefono || !arriba) return
      if ((e.target as HTMLElement).closest('input, textarea, [contenteditable]')) return
      if (e.key === 'ArrowRight') { e.preventDefault(); derecha() }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); mazo.current?.lanzar('izquierda') }
      else if (e.key === 'ArrowDown') { e.preventDefault(); mazo.current?.lanzar('abajo') }
      else if (e.key.toLowerCase() === 'e') { e.preventDefault(); setEditando({ id: ids[0], texto: borradorDe(ids[0])?.texto ?? '' }) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [arriba, borradorDe, derecha, editando, ids, telefono])

  return (
    <div className="relative flex h-full flex-col bg-wa-bg lg:items-center lg:justify-center lg:bg-[var(--wa-wallpaper-base)] lg:p-6">
      {loading && ids.length === 0 ? (
        <div className="m-auto h-[70%] w-[88%] max-w-[420px] animate-pulse rounded-[30px] bg-fill-4" />
      ) : ids.length === 0 ? (
        <div className="m-auto flex max-w-[320px] flex-col items-center px-6 text-center animate-rise">
          <span className="grid size-20 place-items-center rounded-full bg-[color-mix(in_srgb,var(--wa-accent)_16%,transparent)] text-wa-accent">
            <CheckCircle size={46} weight="fill" />
          </span>
          <p className="t-title2 mt-5 text-wa-text">Todo respondido</p>
          <p className="mt-1.5 text-[15px] leading-5 text-wa-text-2">
            {hechas > 0 ? `Atendiste ${hechas} ${hechas === 1 ? 'conversación' : 'conversaciones'}. ` : ''}Cuando un cliente escriba y nadie le conteste, va a aparecer acá con una respuesta sugerida.
          </p>
          {!cfg.enabled && (
            <Link href="/ajustes?s=seguimientos" className="pressable mt-5 flex items-center gap-3 rounded-[18px] bg-wa-field px-4 py-3 text-left">
              <ClockCountdown size={26} weight="fill" className="shrink-0 text-wa-accent" />
              <span className="text-[14px] leading-[18px] text-wa-text-2"><span className="block font-semibold text-wa-text">¿Y los que no contestaron más?</span>Prendé los seguimientos y el bot les hace un toque.</span>
            </Link>
          )}
          <Button variant="wa" className="mt-6" icon={<ChatsCircle size={18} weight="fill" />} onClick={onVolver}>Volver a los chats</Button>
        </div>
      ) : (
        <>
          <Mazo
            ref={mazo}
            ids={ids}
            puedeSoltar={puedeSoltar}
            onSoltada={onSoltada}
            onUmbral={() => haptic('soft')}
            className="h-full w-full lg:h-[min(780px,100%)] lg:w-[440px]"
            render={(id, pos) => {
              const p = porId.get(id)
              if (!p) return null
              const f = toquePorId.get(id)
              return (
                <Tarjeta
                  p={p}
                  toque={f}
                  ahora={ahora}
                  borrador={borradorDe(id)}
                  fondo={pos > 0}
                  progreso={{ total, actual: hechas + pos }}
                  contexto={contextoDe(p, f)}
                  onVolver={onVolver}
                  onEditar={() => setEditando({ id, texto: borradorDe(id)?.texto ?? '' })}
                  onAjuste={(a) => (f ? void textos.request(f, { again: textos.drafts[f.id]?.texto || 'otra' }) : ajustar(p, a))}
                  onVerChat={() => onAbrirChat(p.id)}
                  onListo={() => mazo.current?.lanzar('izquierda')}
                  onDespues={() => mazo.current?.lanzar('abajo')}
                  onDerecha={derecha}
                />
              )
            }}
          />
          <p className="mt-4 hidden text-[12.5px] text-wa-text-3 lg:block">
            Deslizá o usá el teclado: <kbd className="font-sans">←</kbd> {toquePorId.has(ids[0]) ? 'no seguir' : 'listo'} · <kbd className="font-sans">↓</kbd> {toquePorId.has(ids[0]) ? 'más tarde' : 'después'} · <kbd className="font-sans">→</kbd> enviar · <kbd className="font-sans">E</kbd> editar
          </p>
        </>
      )}

      <Sheet
        open={!!editando}
        onOpenChange={(o) => !o && setEditando(null)}
        title={editando && toquePorId.has(editando.id) ? 'Tu mensaje' : 'Tu respuesta'}
        description={editando ? porId.get(editando.id)?.nombre : undefined}
        footer={
          <div className="flex gap-2">
            <Button variant="gray" block onClick={() => { if (editando) { guardar(editando); setEditando(null) } }}>Guardar</Button>
            <Button
              variant="wa"
              block
              disabled={!editando?.texto.trim()}
              iconRight={<PaperPlaneRight size={17} weight="fill" />}
              onClick={() => {
                if (!editando) return
                guardar(editando)
                const f = toquePorId.get(editando.id)
                setEditando(null)
                // Desde el teléfono se abre su hoja: no hay nada que deslizar.
                if (f?.now.channel === 'manual') setTelefono(f)
                else requestAnimationFrame(() => mazo.current?.lanzar('derecha'))
              }}
            >
              Enviar
            </Button>
          </div>
        }
      >
        <Textarea
          autoFocus
          rows={6}
          value={editando?.texto ?? ''}
          onChange={(e) => setEditando((s) => (s ? { ...s, texto: e.target.value } : s))}
          placeholder={editando && toquePorId.has(editando.id) ? 'Escribí el mensaje…' : 'Escribí la respuesta…'}
        />
      </Sheet>
      <ToqueSheet
        f={telefono}
        text={telefono ? textos.drafts[telefono.id]?.texto : undefined}
        onOpenChange={(o) => !o && setTelefono(null)}
        onDone={(f) => { setFuera((s) => new Set(s).add(claveToque(f))); setHechas((n) => n + 1) }}
      />
    </div>
  )
}
