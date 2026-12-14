'use client'

// Chats: WhatsApp e Instagram en una sola bandeja.
// Celular: la lista ocupa la pantalla; el chat y «Por responder» entran desde la
// derecha como en iOS (y la barra inferior se esconde). Compu: tres columnas
// (lista · chat · ficha).

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AnimatePresence, motion } from 'motion/react'
import { ChatsCircle, Lightning } from '@phosphor-icons/react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useOrg } from '@/lib/app/providers'
import { useHideTabBar } from '@/lib/app/shell-store'
import { useUrlState, useVisualViewport } from '@/lib/app/url'
import { useConversation, usePending } from '@/lib/data/chats'
import { qk, useConversations } from '@/lib/data/core'
import { useFollowUps } from '@/lib/data/followups'
import { errorMessage, supabase } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/field'
import { Sheet, useIsDesktop } from '@/components/ui/sheet'
import { Ficha } from '@/components/chats/ficha'
import { Thread } from '@/components/chats/hilo'
import { ChatList } from '@/components/chats/lista'
import { PorResponder } from '@/components/chats/por-responder'

const PUSH = { type: 'tween', duration: 0.36, ease: [0.32, 0.72, 0, 1] } as const

function NewChat({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (id: string) => void }) {
  const { orgId } = useOrg()
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [saving, setSaving] = useState(false)
  const digits = phone.replace(/\D/g, '')

  async function create() {
    if (saving || digits.length < 8) return
    setSaving(true)
    try {
      const existing = await supabase.from('contacts').select('id').eq('org_id', orgId).eq('wa_id', digits).maybeSingle()
      let contactId = (existing.data as { id: string } | null)?.id
      if (!contactId) {
        const created = await supabase.from('contacts').insert({ org_id: orgId, name: name.trim() || null, phone: `+${digits}`, wa_id: digits }).select('id').single()
        if (created.error) throw created.error
        contactId = (created.data as { id: string }).id
      }
      const found = await supabase.from('conversations').select('id').eq('org_id', orgId).eq('contact_id', contactId).eq('platform', 'whatsapp').maybeSingle()
      let convId = (found.data as { id: string } | null)?.id
      if (!convId) {
        const conv = await supabase.from('conversations').insert({ org_id: orgId, contact_id: contactId, platform: 'whatsapp' }).select('id').single()
        if (conv.error) throw conv.error
        convId = (conv.data as { id: string }).id
      }
      await qc.invalidateQueries({ queryKey: qk.conversations(orgId) })
      setName('')
      setPhone('')
      onOpenChange(false)
      onCreated(convId)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Nuevo chat"
      description="Para escribirle a alguien que todavía no te escribió."
      footer={<Button variant="wa" block size="lg" loading={saving} disabled={digits.length < 8} onClick={create}>Abrir chat</Button>}
    >
      <div className="space-y-3 pb-2">
        <Field label="WhatsApp" hint="Con código de país y de área. Ej.: 54 9 351 555 1234">
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="off" placeholder="54 9 351 …" autoFocus onKeyDown={(e) => e.key === 'Enter' && void create()} />
        </Field>
        <Field label="Nombre" optional>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Como lo querés ver en la lista" onKeyDown={(e) => e.key === 'Enter' && void create()} />
        </Field>
        <p className="px-1 text-[13px] leading-[18px] text-ink-2">
          WhatsApp sólo deja iniciar una conversación con una plantilla aprobada; el texto libre se habilita cuando la persona te responde.
        </p>
      </div>
    </Sheet>
  )
}

export default function ChatsPage() {
  const router = useRouter()
  const desktop = useIsDesktop()
  const { params, push, replace, back } = useUrlState()
  const { data: conversations = [], isPending } = useConversations()
  const { pilas, now, loading: pendingLoading } = usePending()
  const { list: followUps, ready: toques } = useFollowUps()
  const [infoOpen, setInfoOpen] = useState(true)
  const [newChat, setNewChat] = useState(false)
  const [mobileInfo, setMobileInfo] = useState(false)
  useVisualViewport()

  const selectedId = params.get('c')
  const view = params.get('v')
  const { conversation, loading: opening } = useConversation(selectedId)
  const deck = view === 'responder' && !selectedId
  const overlay = !!conversation || deck
  useHideTabBar(overlay && !desktop)

  // Un chat que ya no existe (o de otra organización) no deja la pantalla colgada.
  useEffect(() => {
    if (selectedId && !isPending && !opening && !conversation) replace({ c: null })
  }, [selectedId, isPending, opening, conversation, replace])

  const open = (id: string) => (selectedId || deck ? replace({ c: id }) : push({ c: id }))
  const openPending = () => (overlay ? replace({ c: null, v: 'responder' }) : push({ v: 'responder' }))
  const close = () => back({ c: null, v: null })
  const sell = () => {
    if (conversation) router.push(`/vender?cliente=${conversation.contact_id}&chat=${conversation.id}`)
  }

  const list = (
    <ChatList
      conversations={conversations}
      followUps={followUps}
      toques={toques.length}
      loading={isPending}
      selectedId={selectedId}
      pilas={pilas}
      now={now}
      onOpen={open}
      onOpenPending={openPending}
      onNewChat={() => setNewChat(true)}
      pendingActive={deck}
    />
  )

  return (
    <div className="fixed inset-0 overflow-hidden bg-wa-bg lg:left-[var(--sidebar-w)]">
      {desktop ? (
        <div className="flex h-full">
          <div className="h-full w-[372px] shrink-0 border-r border-wa-divider">{list}</div>
          <div className="relative h-full min-w-0 flex-1">
            {conversation ? (
              <Thread key={conversation.id} conversation={conversation} onBack={close} onToggleInfo={() => setInfoOpen((v) => !v)} infoOpen={infoOpen} onSell={sell} />
            ) : deck ? (
              <PorResponder pilas={pilas} toques={toques} ahora={now} loading={pendingLoading} onVolver={close} onAbrirChat={open} />
            ) : (
              <div className="relative grid h-full place-items-center bg-[var(--wa-wallpaper-base)]">
                <div aria-hidden className="wa-wallpaper absolute inset-0 opacity-60" />
                <div className="relative flex max-w-[340px] flex-col items-center px-6 text-center animate-rise">
                  <span className="grid size-20 place-items-center rounded-full bg-[var(--wa-date-chip)] text-wa-accent"><ChatsCircle size={40} weight="fill" /></span>
                  <p className="t-title2 mt-5 text-wa-text">Tus chats, en un solo lugar</p>
                  <p className="mt-1.5 text-[14px] leading-[19px] text-wa-text-2">WhatsApp e Instagram juntos. Elegí una conversación o atendé lo que está esperando.</p>
                  {pilas.paraResponder.length + toques.length > 0 && (
                    <Button variant="wa" className="mt-5" icon={<Lightning size={17} weight="fill" />} onClick={openPending}>
                      Por responder · {pilas.paraResponder.length + toques.length}
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
          {conversation && infoOpen && (
            <div className="h-full w-[320px] shrink-0 border-l border-wa-divider animate-fade">
              <Ficha key={conversation.id} conversation={conversation} onSell={sell} onGone={close} />
            </div>
          )}
        </div>
      ) : (
        <>
          <motion.div
            className="h-full"
            animate={{ x: overlay ? '-28%' : '0%', opacity: overlay ? 0.6 : 1 }}
            transition={PUSH}
            style={{ pointerEvents: overlay ? 'none' : undefined }}
          >
            {list}
          </motion.div>
          <AnimatePresence initial={false}>
            {overlay && (
              <motion.div
                key={conversation ? `c-${conversation.id}` : 'deck'}
                className="fixed inset-x-0 z-50 shadow-[-20px_0_60px_-20px_rgba(0,0,0,0.5)]"
                style={{ top: 'var(--vvt, 0px)', height: 'var(--vvh, 100dvh)' }}
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={PUSH}
              >
                {conversation ? (
                  <Thread key={conversation.id} conversation={conversation} onBack={close} onToggleInfo={() => setMobileInfo(true)} infoOpen={false} onSell={sell} />
                ) : (
                  <PorResponder pilas={pilas} toques={toques} ahora={now} loading={pendingLoading} onVolver={close} onAbrirChat={open} />
                )}
              </motion.div>
            )}
          </AnimatePresence>
          {conversation && (
            <Sheet open={mobileInfo} onOpenChange={setMobileInfo} title="Ficha" tall flush>
              <Ficha key={conversation.id} conversation={conversation} onSell={sell} onGone={() => { setMobileInfo(false); close() }} className="!bg-transparent !pt-2 [--wa-field:var(--fill-3)]" />
            </Sheet>
          )}
        </>
      )}

      <NewChat open={newChat} onOpenChange={setNewChat} onCreated={open} />
    </div>
  )
}
