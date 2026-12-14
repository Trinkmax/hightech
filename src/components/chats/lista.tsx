'use client'

// La lista de chats: la de WhatsApp para iPhone, con WhatsApp e Instagram
// juntos. Arriba, los botones de vidrio y el título grande que se achica al
// scrollear; después el buscador, los filtros, «Por responder» y las filas.

import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ContextMenu } from 'radix-ui'
import {
  Archive, ArrowCounterClockwise, BellSlash, ChatCircleDots, Check, ClockCountdown, DotsThree, Envelope, EnvelopeOpen, Lightning, Plus, PushPin, PushPinSlash, Tag as TagIcon, Truck,
} from '@phosphor-icons/react'
import type { Pilas } from '@/lib/chats/pending'
import { resumenDePilas } from '@/lib/chats/pending'
import { useChatActions, useOlderConversations } from '@/lib/data/chats'
import { useTags } from '@/lib/data/core'
import { useChannels } from '@/lib/data/settings'
import type { Conversation, Tag } from '@/lib/db/types'
import { chatListTime, cn, matches, plural } from '@/lib/utils'
import type { FollowUp } from '@/lib/data/followups'
import { Avatar, Menu, MenuItem, MenuSeparator } from '@/components/ui/bits'
import { GlassButton, Spinner } from '@/components/ui/button'
import { Chips } from '@/components/ui/controls'
import { SearchField } from '@/components/ui/field'
import { Empty, SkeletonRows } from '@/components/ui/list'
import { nameOf, previewOf, TagPills, Ticks } from './piezas'
import { cuando } from './seguimiento'

const ITEM =
  'flex h-11 cursor-default items-center gap-3 rounded-[14px] px-3 text-[17px] outline-none select-none data-[highlighted]:bg-fill-3 lg:h-8 lg:rounded-[10px] lg:px-2.5 lg:text-[13.5px]'

function CtxItem({ children, icon, onSelect, destructive }: { children: React.ReactNode; icon?: React.ReactNode; onSelect: () => void; destructive?: boolean }) {
  return (
    <ContextMenu.Item onSelect={onSelect} className={cn(ITEM, destructive && 'text-sys-red')}>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {icon && <span className={cn('shrink-0', !destructive && 'text-ink-2')}>{icon}</span>}
    </ContextMenu.Item>
  )
}

const Row = memo(function Row({
  c, selected, tags, meta, onOpen,
}: {
  c: Conversation
  /** Reemplaza a las etiquetas: en «En seguimiento», cuándo es el próximo toque. */
  meta?: string
  selected: boolean
  tags: Tag[]
  onOpen: (id: string) => void
}) {
  const { patch, toggleTag } = useChatActions()
  const unread = c.unread_count > 0
  const { icon, text } = previewOf(c)
  const out = c.last_message_dir === 'outbound'
  const own = c.tags ?? []

  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>
        <button
          type="button"
          onClick={() => onOpen(c.id)}
          className={cn(
            // Con cientos de chats, lo que no está en pantalla no se dibuja.
            'group flex w-full items-stretch gap-3 pl-4 text-left outline-offset-[-2px] [contain-intrinsic-size:auto_76px] [content-visibility:auto] transition-colors duration-100 [-webkit-touch-callout:none] active:bg-[var(--wa-selected)] lg:pl-3',
            selected ? 'bg-[var(--wa-selected)]' : 'hoverable:hover:bg-[color-mix(in_srgb,var(--wa-selected)_55%,transparent)]',
          )}
        >
          <span className="flex items-center py-2">
            <Avatar name={nameOf(c)} src={c.contact?.avatar_url} size={54} platform={c.platform} group={c.kind === 'supplier'} className="lg:!size-[46px]" />
          </span>
          <span className="flex min-w-0 flex-1 flex-col justify-center border-b border-wa-divider py-[9px] pr-4 group-last:border-b-0 lg:py-2 lg:pr-3">
            <span className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate text-[17px] leading-[22px] font-semibold text-wa-text lg:text-[15px] lg:leading-5">
                {nameOf(c)}
              </span>
              <span className={cn('nums shrink-0 text-[14px] leading-5 lg:text-[12px]', unread ? 'font-medium text-wa-accent' : 'text-wa-text-2')}>
                {chatListTime(c.last_message_at)}
              </span>
            </span>
            <span className="mt-px flex items-start gap-1.5">
              <span className={cn('min-w-0 flex-1 text-[15px] leading-5 text-wa-text-2 lg:text-[13px] lg:leading-[18px]', own.length > 0 ? 'truncate' : 'line-clamp-2 min-h-5 lg:line-clamp-1')}>
                {out && <Ticks status={c.last_message_status} className="mr-1 inline-block -translate-y-px align-middle" />}
                {icon && <span className="mr-1 align-middle">{icon}</span>}
                {text || <span className="italic opacity-70">Sin mensajes</span>}
              </span>
              <span className="flex shrink-0 items-center gap-1.5 pt-0.5 text-wa-text-3">
                {c.muted && <BellSlash size={15} weight="fill" />}
                {c.pinned && <PushPin size={15} weight="fill" />}
                {unread && (
                  <span className="nums grid h-5 min-w-5 place-items-center rounded-full bg-wa-accent px-1.5 text-[12px] leading-none font-semibold text-wa-on-accent">
                    {c.unread_count > 99 ? '99+' : c.unread_count}
                  </span>
                )}
              </span>
            </span>
            {meta ? (
              <span className="mt-1 flex items-center gap-1 text-[13px] leading-[17px] font-medium text-wa-accent lg:text-[12px]">
                <ClockCountdown size={14} weight="fill" className="shrink-0" /> <span className="truncate">{meta}</span>
              </span>
            ) : (
              own.length > 0 && <TagPills tags={own} className="mt-1" />
            )}
          </span>
        </button>
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className="glass glass-thick z-[70] min-w-[250px] overflow-hidden rounded-[22px] p-1.5 text-ink outline-none data-[state=open]:animate-[menu-in_0.2s_var(--ease-out)_both] lg:min-w-[220px] lg:rounded-[16px]">
          <CtxItem icon={unread ? <EnvelopeOpen size={17} /> : <Envelope size={17} />} onSelect={() => void patch(c.id, { unread_count: unread ? 0 : 1 })}>
            {unread ? 'Marcar como leído' : 'Marcar como no leído'}
          </CtxItem>
          <CtxItem icon={c.pinned ? <PushPinSlash size={17} /> : <PushPin size={17} />} onSelect={() => void patch(c.id, { pinned: !c.pinned })}>
            {c.pinned ? 'Desfijar' : 'Fijar'}
          </CtxItem>
          <CtxItem icon={<BellSlash size={17} />} onSelect={() => void patch(c.id, { muted: !c.muted })}>
            {c.muted ? 'Activar avisos' : 'Silenciar'}
          </CtxItem>
          {tags.length > 0 && (
            <ContextMenu.Sub>
              <ContextMenu.SubTrigger className={ITEM}>
                <span className="min-w-0 flex-1 truncate">Etiquetar</span>
                <TagIcon size={17} className="shrink-0 text-ink-2" />
              </ContextMenu.SubTrigger>
              <ContextMenu.Portal>
                <ContextMenu.SubContent className="glass glass-thick z-[71] min-w-[220px] overflow-hidden rounded-[22px] p-1.5 text-ink outline-none lg:rounded-[16px]" sideOffset={6}>
                  {tags.map((t) => {
                    const on = own.some((x) => x.tag.id === t.id)
                    return (
                      <ContextMenu.Item key={t.id} onSelect={() => void toggleTag(c, t)} className={ITEM}>
                        <span className="size-2.5 shrink-0 rounded-full" style={{ background: `var(--${t.color})` }} />
                        <span className="min-w-0 flex-1 truncate">{t.name}</span>
                        {on && <Check size={15} weight="bold" className="shrink-0 text-tint" />}
                      </ContextMenu.Item>
                    )
                  })}
                </ContextMenu.SubContent>
              </ContextMenu.Portal>
            </ContextMenu.Sub>
          )}
          <ContextMenu.Separator className="mx-3 my-1.5 h-px bg-line" />
          <CtxItem icon={c.archived ? <ArrowCounterClockwise size={17} /> : <Archive size={17} />} onSelect={() => void patch(c.id, { archived: !c.archived })}>
            {c.archived ? 'Desarchivar' : 'Archivar'}
          </CtxItem>
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
})

/** Mientras llegan los chats que ya estaban en el celular. */
function PhoneHistory() {
  const { data: channels = [] } = useChannels()
  const running = channels.find((c) => c.history_status === 'running')
  if (!running) return null
  const pct = Math.max(3, Math.min(100, running.history_progress))
  return (
    <div className="mx-4 mt-3 animate-fade rounded-[16px] bg-wa-field px-3.5 py-3 lg:mx-3" role="status">
      <p className="flex items-baseline justify-between gap-3 text-[14.5px] leading-[19px] font-medium text-wa-text lg:text-[13px]">
        Trayendo los chats del celular <span className="nums text-wa-text-2">{running.history_progress} %</span>
      </p>
      <span className="mt-2 block h-1 overflow-hidden rounded-full bg-[var(--wa-divider)]">
        <span className="block h-full origin-left rounded-full bg-wa-accent transition-transform duration-700 ease-[var(--ease-out)]" style={{ transform: `scaleX(${pct / 100})` }} />
      </span>
      <p className="mt-2 text-[12.5px] leading-4 text-wa-text-2">Dejá WhatsApp Business abierto en ese celular hasta que termine.</p>
    </div>
  )
}

/** El final de la lista: al acercarse, pide los chats anteriores. */
function LoadMore({ onNear }: { onNear: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const call = useRef(onNear)
  useEffect(() => { call.current = onNear })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) call.current() }, { rootMargin: '600px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return <div ref={ref} className="grid h-16 place-items-center text-wa-text-3"><Spinner size={20} /></div>
}

export function ChatList({
  conversations, followUps, loading, selectedId, pilas, toques, now, onOpen, onOpenPending, onNewChat, pendingActive,
}: {
  conversations: Conversation[]
  /** Los seguimientos en curso, y cuántos hay que mandar ahora. */
  followUps: FollowUp[]
  toques: number
  loading: boolean
  selectedId: string | null
  pilas: Pilas
  now: number
  onOpen: (id: string) => void
  onOpenPending: () => void
  onNewChat: () => void
  pendingActive: boolean
}) {
  const { data: tags = [] } = useTags()
  const { patch } = useChatActions()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('todos')
  const [showArchived, setShowArchived] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const scroller = useRef<HTMLDivElement>(null)
  const sentinel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = sentinel.current
    const root = scroller.current
    if (!el || !root) return
    const io = new IntersectionObserver(([e]) => setCollapsed(!e.isIntersecting), { root, rootMargin: '-52px 0px 0px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])

  const router = useRouter()
  const following = useMemo(() => new Map(followUps.map((f) => [f.conversation_id, f])), [followUps])
  const { visible, counts, archivedCount } = useMemo(() => {
    const active = conversations.filter((c) => !c.archived)
    const archived = conversations.filter((c) => c.archived)
    const base = showArchived ? archived : active
    const usedTags = new Map<string, number>()
    for (const c of active) for (const t of c.tags ?? []) usedTags.set(t.tag.id, (usedTags.get(t.tag.id) ?? 0) + 1)
    const list = base
      .filter((c) => {
        if (filter === 'no_leidos') return c.unread_count > 0
        if (filter === 'seguimiento') return following.has(c.id)
        if (filter === 'clientes') return c.kind === 'customer'
        if (filter === 'proveedores') return c.kind === 'supplier'
        if (filter === 'whatsapp' || filter === 'instagram') return c.platform === filter
        if (filter.startsWith('tag:')) return (c.tags ?? []).some((t) => t.tag.id === filter.slice(4))
        return true
      })
      .filter((c) => matches(`${nameOf(c)} ${c.contact?.phone ?? ''} ${c.contact?.ig_username ?? ''} ${c.contact?.wa_username ?? ''} ${c.last_message_preview ?? ''}`, query))
      .sort((a, b) => (filter === 'seguimiento' ? (following.get(a.id)?.plan?.at ?? Infinity) - (following.get(b.id)?.plan?.at ?? Infinity) : 0) || Number(b.pinned) - Number(a.pinned) || Date.parse(b.last_message_at ?? b.created_at) - Date.parse(a.last_message_at ?? a.created_at))
    return {
      visible: list,
      archivedCount: archived.length,
      counts: {
        unread: active.filter((c) => c.unread_count > 0).length,
        suppliers: active.filter((c) => c.kind === 'supplier').length,
        instagram: active.filter((c) => c.platform === 'instagram').length,
        tags: usedTags,
      },
    }
  }, [conversations, filter, following, query, showArchived])

  // Los que la lista no trae: al buscar, en toda la base; si no, al llegar al final.
  const { older, busy, more, loadMore } = useOlderConversations(showArchived ? '' : query)
  const extra = useMemo(() => {
    if (showArchived || filter !== 'todos') return []
    const here = new Set(conversations.map((c) => c.id))
    return older.filter((c) => !here.has(c.id) && !c.archived)
  }, [conversations, filter, older, showArchived])

  const waiting = pilas.paraResponder.length + toques
  const resumen = toques === 0
    ? resumenDePilas(pilas, now)
    : pilas.paraResponder.length === 0
      ? `${plural(toques, 'toque', 'toques')} para mandar`
      : `${plural(pilas.paraResponder.length, 'persona espera', 'personas esperan')} · ${plural(toques, 'toque', 'toques')}`
  const metaDe = (id: string) => {
    const f = filter === 'seguimiento' ? following.get(id) : undefined
    if (!f) return undefined
    if (f.status === 'paused') return 'En pausa'
    return f.plan ? `Toque ${f.plan.step + 1} de ${Math.max(f.plan.total, f.plan.step + 1)} · ${cuando(f.plan.at, now)}` : `${plural(f.touches, 'toque hecho', 'toques hechos')}, sin respuesta`
  }
  const chips = [
    { value: 'todos', label: 'Todos' },
    { value: 'no_leidos', label: 'No leídos', count: counts.unread > 99 ? '99+' : counts.unread },
    ...(following.size ? [{ value: 'seguimiento', label: 'En seguimiento', count: following.size }] : []),
    { value: 'clientes', label: 'Clientes' },
    ...(counts.suppliers ? [{ value: 'proveedores', label: 'Proveedores', count: counts.suppliers }] : []),
    ...(counts.instagram ? [{ value: 'instagram', label: 'Instagram' }, { value: 'whatsapp', label: 'WhatsApp' }] : []),
    ...tags.filter((t) => counts.tags.has(t.id)).map((t) => ({ value: `tag:${t.id}`, label: t.name, count: counts.tags.get(t.id) })),
  ]

  return (
    <div ref={scroller} className="relative h-full overflow-y-auto overscroll-contain bg-wa-bg" style={{ '--edge-color': 'var(--wa-bg)', '--avatar-ring': 'var(--wa-bg)' } as React.CSSProperties}>
      {/* Barra de arriba: botones de vidrio y el título chico cuando el grande ya pasó. */}
      <div className="pointer-events-none sticky top-0 z-20 h-0">
        <div aria-hidden className={cn('scroll-edge-top absolute inset-x-0 top-0 h-[calc(env(safe-area-inset-top,0px)+84px)] transition-opacity duration-300', collapsed ? 'opacity-100' : 'opacity-0')} />
        <div aria-hidden className={cn('scroll-edge-blur absolute inset-x-0 top-0 h-[calc(env(safe-area-inset-top,0px)+70px)] transition-opacity duration-300', collapsed ? 'opacity-100' : 'opacity-0')} />
        <div className="relative mt-[env(safe-area-inset-top,0px)] flex h-[52px] items-center gap-2 px-4 lg:h-[58px] lg:px-3">
          <Menu
            align="start"
            trigger={
              <GlassButton label="Opciones" className="pointer-events-auto lg:order-2">
                <DotsThree size={24} weight="bold" />
              </GlassButton>
            }
          >
            <MenuItem
              icon={<EnvelopeOpen size={17} />}
              onSelect={() => conversations.filter((c) => c.unread_count > 0).forEach((c) => void patch(c.id, { unread_count: 0 }))}
            >
              Marcar todos como leídos
            </MenuItem>
            <MenuItem icon={<Archive size={17} />} onSelect={() => setShowArchived((v) => !v)}>
              {showArchived ? 'Volver a los chats' : 'Ver archivados'}
            </MenuItem>
            <MenuSeparator />
            <MenuItem icon={<Truck size={17} />} onSelect={() => setFilter('proveedores')}>
              Chats de proveedores
            </MenuItem>
            <MenuItem icon={<ClockCountdown size={17} />} onSelect={() => router.push('/ajustes?s=automatizaciones')}>
              Automatizaciones
            </MenuItem>
          </Menu>
          {/* Compu: el título va en la misma línea que los botones, como en las demás pantallas. */}
          <h1 className="t-title2 hidden min-w-0 flex-1 truncate text-wa-text lg:order-1 lg:block">{showArchived ? 'Archivados' : 'Chats'}</h1>
          <p
            aria-hidden
            className={cn(
              't-headline absolute inset-x-28 truncate text-center text-wa-text transition-[opacity,transform] duration-300 ease-[var(--ease-out)] lg:hidden',
              collapsed ? 'translate-y-0 opacity-100' : 'translate-y-1.5 opacity-0',
            )}
          >
            {showArchived ? 'Archivados' : 'Chats'}
          </p>
          <span className="flex-1 lg:hidden" />
          <GlassButton label="Por responder" onClick={onOpenPending} className="pointer-events-auto relative lg:order-3">
            <Lightning size={20} weight="fill" className={waiting > 0 ? 'text-wa-accent' : undefined} />
            {waiting > 0 && (
              <span className="nums absolute -top-1 -right-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-wa-accent px-1 text-[11px] leading-none font-semibold text-wa-on-accent">
                {waiting > 99 ? '99+' : waiting}
              </span>
            )}
          </GlassButton>
          <GlassButton label="Nuevo chat" onClick={onNewChat} tinted className="pointer-events-auto lg:order-4" style={{ '--glass-tint': 'var(--wa-accent)', color: 'var(--wa-on-accent)' } as React.CSSProperties}>
            <Plus size={22} weight="bold" />
          </GlassButton>
        </div>
      </div>

      <div className="px-4 pt-[calc(env(safe-area-inset-top,0px)+56px)] lg:px-3 lg:pt-[58px]">
        <h1 className="t-large text-wa-text lg:hidden">{showArchived ? 'Archivados' : 'Chats'}</h1>
        <div ref={sentinel} aria-hidden className="h-px" />
        <SearchField value={query} onChange={setQuery} placeholder="Buscar" tone="wa" className="mt-2 lg:mt-0" />
        <Chips tone="wa" value={filter} onChange={setFilter} options={chips} className="mt-3 lg:-mx-3 lg:px-3" />
      </div>

      {!showArchived && <PhoneHistory />}
      <div className="mt-2 pb-[var(--tabbar-space)] lg:pb-4">
        {!showArchived && filter === 'todos' && !query && (
          <>
            <button
              type="button"
              onClick={onOpenPending}
              className={cn(
                'flex w-full items-stretch gap-3 pl-4 text-left transition-colors duration-100 active:bg-[var(--wa-selected)] lg:pl-3',
                pendingActive ? 'bg-[var(--wa-selected)]' : 'hoverable:hover:bg-[color-mix(in_srgb,var(--wa-selected)_55%,transparent)]',
              )}
            >
              <span className="flex items-center py-2">
                <span
                  className="grid size-[54px] place-items-center rounded-full text-white lg:size-[46px]"
                  style={{ background: waiting > 0 ? 'linear-gradient(150deg,#34d27b,#128c4b)' : 'var(--fill)' }}
                >
                  <ChatCircleDots size={27} weight="fill" />
                </span>
              </span>
              <span className="flex min-w-0 flex-1 items-center gap-2 border-b border-wa-divider py-[9px] pr-4 lg:pr-3">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[17px] leading-[22px] font-semibold text-wa-text lg:text-[15px] lg:leading-5">Por responder</span>
                  <span className="mt-px block truncate text-[15px] leading-5 text-wa-text-2 lg:text-[13px] lg:leading-[18px]">{resumen}</span>
                </span>
                {waiting > 0 && (
                  <span className="nums grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-wa-accent px-2 text-[13px] leading-none font-semibold text-wa-on-accent">
                    {waiting}
                  </span>
                )}
              </span>
            </button>
            {archivedCount > 0 && (
              <button
                type="button"
                onClick={() => setShowArchived(true)}
                className="flex h-12 w-full items-center gap-3 pl-4 text-left text-wa-text-2 active:bg-[var(--wa-selected)] lg:h-10 lg:pl-3"
              >
                <span className="grid w-[54px] place-items-center lg:w-[46px]"><Archive size={20} /></span>
                <span className="flex h-full min-w-0 flex-1 items-center border-b border-wa-divider pr-4 text-[16px] font-medium lg:text-[13.5px]">
                  <span className="flex-1">Archivados</span>
                  <span className="nums text-[14px] lg:text-[12px]">{archivedCount}</span>
                </span>
              </button>
            )}
          </>
        )}

        {loading ? (
          <SkeletonRows rows={8} />
        ) : visible.length + extra.length === 0 ? (
          query && busy ? <SkeletonRows rows={4} /> : <Empty
            icon={<ChatCircleDots size={30} weight="fill" />}
            title={query ? 'Sin resultados' : showArchived ? 'No hay chats archivados' : 'Todavía no hay chats'}
            text={query ? 'Probá con otro nombre o número.' : showArchived ? undefined : 'Cuando conectes WhatsApp e Instagram, los mensajes de tus clientes van a aparecer acá.'}
          />
        ) : (
          <>
            {visible.map((c) => <Row key={c.id} c={c} selected={c.id === selectedId} tags={tags} meta={metaDe(c.id)} onOpen={onOpen} />)}
            {extra.map((c) => <Row key={c.id} c={c} selected={c.id === selectedId} tags={tags} onOpen={onOpen} />)}
            {more && !showArchived && filter === 'todos' && !query && <LoadMore key={older.length} onNear={loadMore} />}
          </>
        )}
      </div>
    </div>
  )
}
