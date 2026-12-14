'use client'

// La ficha del contacto: quién es, qué quiere (lo que entendió la IA), sus
// etiquetas, lo que ya compró y las acciones a mano. En la compu es la columna
// de la derecha; en el celular, una hoja.

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { CaretRight, Check, CurrencyDollar, InstagramLogo, Plus, Receipt, Sparkle, Truck, WhatsappLogo } from '@phosphor-icons/react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useOrg } from '@/lib/app/providers'
import { useSales, useSuppliers } from '@/lib/data/business'
import { forgetContact, useChatActions } from '@/lib/data/chats'
import { qk, useTags } from '@/lib/data/core'
import type { Conversation } from '@/lib/db/types'
import { errorMessage, supabase } from '@/lib/supabase/client'
import { cn, dateTime, formatPhone, usd, waLink } from '@/lib/utils'
import { Avatar } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/field'
import { Confirm } from '@/components/ui/sheet'
import { nameOf } from './piezas'
import { SeguimientoPanel } from './seguimiento'

const INTENCION: Record<string, string> = {
  consulta_precio: 'Consulta de precio', compra: 'Quiere comprar', canje: 'Plan canje', cuotas: 'Pregunta por cuotas',
  soporte: 'Servicio técnico', seguimiento: 'Seguimiento', otro: 'Conversación',
}

/** Se monta con `key={conversation.id}`: el nombre y las notas arrancan con los de ese contacto. */
export function Ficha({ conversation, onSell, onGone, className }: { conversation: Conversation; onSell: () => void; /** Se borró a la persona: esta charla ya no existe. */ onGone: () => void; className?: string }) {
  const { orgId, isAdmin } = useOrg()
  const qc = useQueryClient()
  const { data: tags = [] } = useTags()
  const { data: sales = [] } = useSales()
  const { data: suppliers = [] } = useSuppliers()
  const { toggleTag, patch } = useChatActions()
  const contact = conversation.contact
  const name = nameOf(conversation)
  const [editing, setEditing] = useState(false)
  const [draftName, setDraftName] = useState(contact?.name ?? '')
  const [notes, setNotes] = useState(contact?.notes ?? '')
  const [forgetting, setForgetting] = useState(false)
  const [busy, setBusy] = useState(false)

  const own = conversation.tags ?? []
  const purchases = useMemo(
    () => sales.filter((s) => s.status === 'completed' && contact && s.contact_id === contact.id),
    [sales, contact],
  )
  const spent = purchases.reduce((a, s) => a + s.total_usd, 0)
  const supplier = suppliers.find((s) => s.id === conversation.supplier_id)

  async function saveContact(changes: { name?: string; notes?: string }) {
    if (!contact) return
    const { error } = await supabase.from('contacts').update(changes).eq('id', contact.id)
    if (error) return void toast.error(errorMessage(error))
    void qc.invalidateQueries({ queryKey: qk.conversations(orgId) })
  }

  async function forget() {
    if (!contact || busy) return
    setBusy(true)
    try {
      await forgetContact(contact.id)
      setForgetting(false)
      toast.success(`Borramos los datos de ${name}`)
      onGone()
      for (const key of [qk.conversations(orgId), qk.contacts(orgId), qk.pending(orgId), qk.followUps(orgId), qk.sales(orgId)]) void qc.invalidateQueries({ queryKey: key })
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={cn('h-full overflow-y-auto overscroll-contain bg-wa-bg px-4 pt-6 pb-8 text-wa-text', className)}>
      <div className="flex flex-col items-center text-center">
        <Avatar name={name} src={contact?.avatar_url} size={92} platform={conversation.platform} group={conversation.kind === 'supplier'} />
        {editing ? (
          <form
            className="mt-3 flex w-full items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              setEditing(false)
              if (draftName.trim() && draftName.trim() !== contact?.name) void saveContact({ name: draftName.trim() })
            }}
          >
            <input autoFocus value={draftName} onChange={(e) => setDraftName(e.target.value)} className="h-10 min-w-0 flex-1 rounded-[12px] bg-wa-field px-3 text-center text-[17px] font-semibold outline-none" />
            <button type="submit" aria-label="Guardar" className="pressable grid size-10 shrink-0 place-items-center rounded-full bg-wa-accent text-wa-on-accent"><Check size={18} weight="bold" /></button>
          </form>
        ) : (
          <button type="button" onClick={() => setEditing(true)} className="t-title3 mt-3 max-w-full truncate" title="Cambiar el nombre">{name}</button>
        )}
        <p className="mt-0.5 flex items-center gap-1.5 text-[14px] text-wa-text-2 lg:text-[13px]">
          {conversation.platform === 'instagram' ? <InstagramLogo size={15} weight="bold" /> : <WhatsappLogo size={15} weight="fill" />}
          {conversation.platform === 'instagram' ? (contact?.ig_username ? `@${contact.ig_username}` : 'Instagram') : formatPhone(contact?.phone) || (contact?.wa_username ? `@${contact.wa_username}` : 'WhatsApp')}
        </p>
      </div>

      {conversation.kind === 'customer' ? (
        <div className="mt-5 grid grid-cols-2 gap-2">
          <Button variant="wa" block icon={<CurrencyDollar size={18} weight="bold" />} onClick={onSell}>Venderle</Button>
          {contact?.phone ? (
            <a href={waLink(contact.phone)} target="_blank" rel="noreferrer" className="pressable inline-flex h-11 items-center justify-center gap-2 rounded-full bg-fill-3 text-[16px] font-semibold lg:h-9 lg:text-[14px]">
              <WhatsappLogo size={18} weight="fill" /> Abrir
            </a>
          ) : contact?.ig_username ? (
            <a href={`https://ig.me/m/${contact.ig_username}`} target="_blank" rel="noreferrer" className="pressable inline-flex h-11 items-center justify-center gap-2 rounded-full bg-fill-3 text-[16px] font-semibold lg:h-9 lg:text-[14px]">
              <InstagramLogo size={18} weight="bold" /> Abrir
            </a>
          ) : (
            <Button variant="gray" block disabled>Abrir</Button>
          )}
        </div>
      ) : (
        <div className="mt-5 rounded-[18px] bg-wa-field p-3.5">
          <p className="flex items-center gap-2 text-[15px] font-semibold lg:text-[14px]"><Truck size={18} weight="fill" className="text-sys-orange" /> {conversation.reads_lists ? 'Chat de listas' : 'Chat de proveedor'}</p>
          <p className="mt-1 text-[13.5px] leading-[18px] text-wa-text-2 lg:text-[12.5px]">
            {conversation.reads_lists
              ? 'Las listas que se reenvían acá se leen solas. Reconocemos de qué proveedor es cada una.'
              : supplier ? `Las listas que manda ${supplier.name} por acá se leen solas y actualizan los precios del día.` : 'Vinculalo a un proveedor para que sus listas se lean solas.'}
          </p>
          <Link href="/proveedores" className="pressable mt-2.5 flex items-center justify-between rounded-[12px] bg-fill-4 px-3 py-2 text-[14.5px] font-medium lg:text-[13px]">
            {supplier ? `Ver ${supplier.name}` : 'Ir a Proveedores'} <CaretRight size={14} weight="bold" className="text-wa-text-3" />
          </Link>
          <button type="button" onClick={() => void patch(conversation.id, { kind: 'customer', supplier_id: null, reads_lists: false })} className="mt-2 text-[13px] text-wa-text-2 underline">{conversation.reads_lists ? 'No leer más listas acá' : 'No es un proveedor'}</button>
        </div>
      )}

      {conversation.kind === 'customer' && (conversation.summary || conversation.intent) && (
        <section className="mt-5 rounded-[18px] bg-wa-field p-3.5">
          <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-wa-accent"><Sparkle size={13} weight="fill" /> Lo que entendió la IA</p>
          <p className="mt-1 text-[15px] leading-5 font-medium lg:text-[13.5px]">{INTENCION[conversation.intent ?? 'otro'] ?? 'Conversación'}</p>
          {conversation.summary && <p className="mt-0.5 text-[14px] leading-[19px] text-wa-text-2 lg:text-[12.5px]">{conversation.summary}</p>}
        </section>
      )}

      <SeguimientoPanel conversation={conversation} />

      <section className="mt-5">
        <h3 className="mb-2 px-1 text-[13px] font-medium text-wa-text-2">Etiquetas</h3>
        <div className="flex flex-wrap gap-1.5">
          {tags.map((t) => {
            const on = own.some((x) => x.tag.id === t.id)
            return (
              <button
                key={t.id}
                type="button"
                aria-pressed={on}
                onClick={() => void toggleTag(conversation, t)}
                className="pressable flex h-8 items-center gap-1.5 rounded-full px-3 text-[14px] font-medium transition-colors duration-150 lg:h-7 lg:text-[12.5px]"
                style={
                  on
                    ? { background: `color-mix(in srgb, var(--${t.color}) 22%, transparent)`, color: `color-mix(in srgb, var(--${t.color}) 78%, var(--wa-text))` }
                    : { background: 'var(--wa-field)', color: 'var(--wa-text-2)' }
                }
              >
                {on ? <Check size={13} weight="bold" /> : <Plus size={12} weight="bold" />}
                {t.name}
              </button>
            )
          })}
        </div>
      </section>

      {conversation.kind === 'customer' && (
        <section className="mt-5">
          <h3 className="mb-2 flex items-baseline justify-between px-1 text-[13px] font-medium text-wa-text-2">
            Compras {purchases.length > 0 && <span className="nums font-semibold text-sys-green">{usd(spent)}</span>}
          </h3>
          {purchases.length === 0 ? (
            <p className="rounded-[16px] bg-wa-field px-3.5 py-3 text-[14px] text-wa-text-2 lg:text-[13px]">Todavía no compró. Cuando le vendas desde acá, queda en su historial.</p>
          ) : (
            <ul className="overflow-hidden rounded-[16px] bg-wa-field">
              {purchases.slice(0, 5).map((s) => (
                <li key={s.id} className="flex items-center gap-3 border-b border-wa-divider px-3.5 py-2.5 last:border-b-0">
                  <Receipt size={20} className="shrink-0 text-wa-text-2" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14.5px] font-medium lg:text-[13px]">{s.items[0]?.title ?? `Venta #${s.number}`}{s.items.length > 1 ? ` +${s.items.length - 1}` : ''}</span>
                    <span className="block text-[12.5px] text-wa-text-2">{dateTime(s.occurred_at)}</span>
                  </span>
                  <span className="nums shrink-0 text-[14.5px] font-semibold lg:text-[13px]">{usd(s.total_usd)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="mt-5">
        <h3 className="mb-2 px-1 text-[13px] font-medium text-wa-text-2">Notas</h3>
        <Textarea
          rows={3}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => { if (notes !== (contact?.notes ?? '')) void saveContact({ notes }) }}
          placeholder="Algo para acordarte de esta persona…"
          className="!bg-wa-field"
        />
      </section>

      {isAdmin && contact && conversation.kind === 'customer' && (
        <button type="button" onClick={() => setForgetting(true)} className="pressable mt-4 flex h-11 items-center px-1 text-[14px] font-medium text-sys-red lg:h-8 lg:text-[13px]">
          Borrar los datos de esta persona
        </button>
      )}
      <Confirm
        open={forgetting}
        onOpenChange={setForgetting}
        title={`¿Borrar los datos de ${name}?`}
        message="Se borran para siempre su ficha, la charla entera y sus archivos. Si te compró, la venta queda en tu historial."
        confirmLabel="Borrar"
        destructive
        loading={busy}
        onConfirm={() => void forget()}
      />
    </div>
  )
}
