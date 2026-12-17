/* eslint-disable @typescript-eslint/no-explicit-any */
// Las Edge Functions, simuladas para el modo demo: mandar un mensaje, el
// borrador de respuesta (por reglas, «escrito» letra a letra como el de la IA),
// interpretar una lista y etiquetar. Nada sale de la pestaña.

import { followUpConfig, productIn, touchText } from '@/lib/chats/followups'
import { nombreDePila } from '@/lib/chats/pending'
import { agendaConfig, encodeAction, freeSlots, serviceOf, slotTitle, TURNO_TEXT, whenText } from '@/lib/domain/agenda'
import { buildCatalog } from '@/lib/domain/catalog'
import { parsePriceList } from '@/lib/domain/price-list-parser'
import { quickClassify, suggestReply } from '@/lib/domain/quick-draft'
import { demoDb } from './fake-client'
import { DEMO_USER_ID } from './fixtures'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function draftFor(conversationId: string, adjust?: string | null): string | null {
  const db = demoDb()
  const t = db.t
  const conv = t.conversations.find((c) => c.id === conversationId)
  if (!conv) return null
  const org = t.organizations.find((o) => o.id === conv.org_id)
  const contact = t.contacts.find((c) => c.id === conv.contact_id)
  const thread = t.messages.filter((m) => m.conversation_id === conv.id).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at))
  const since = conv.waiting_since ? Date.parse(conv.waiting_since) : 0
  const waiting = thread.filter((m) => m.direction === 'inbound' && Date.parse(m.created_at) >= since - 1000 && m.body).map((m) => m.body as string)
  const fx = db.rows('fx_daily').length ? (t.fx_readings.filter((r) => r.region === 'cordoba').sort((a, b) => Date.parse(b.quoted_at) - Date.parse(a.quoted_at))[0]?.sell ?? 0) : 0
  const firstName = (contact?.name ?? '').trim().split(/\s+/)[0] || null
  let text = suggestReply({
    firstName,
    waiting,
    alreadyTalking: thread.some((m) => m.direction === 'outbound' && Date.now() - Date.parse(m.created_at) < 12 * 3_600_000),
    catalog: buildCatalog(t.stock_items as any, db.rows('supplier_offers') as any, org?.settings?.pricing ?? {}),
    fxRate: Number(fx),
    plans: t.payment_plans as any,
    business: org?.settings?.business ?? {},
    promos: t.promotions.filter((p) => p.is_active).map((p) => p.description ?? p.name),
  })
  if (adjust === 'mas_corta') text = text.split(/(?<=[.?!])\s+/).slice(0, 2).join(' ')
  if (adjust === 'mas_calida') text = text.replace(/^Hola/, 'Hola, cómo va').replace(/\.$/, ' 🙌')
  if (adjust === 'cerrar') text = `${text.replace(/[^.!?]*\?$/, '').trim()} Si querés, coordinamos un turno para hoy.`
  if (adjust === 'otra') text = text.replace('Si querés, coordinamos un turno para que lo pases a buscar.', 'Querés que coordinemos un turno para que pases a verlo?').replace('Gracias por escribirnos. ', '')
  return text
}

function stream(text: string, signal?: AbortSignal): Response {
  const words = text.match(/\S+\s*/g) ?? [text]
  const enc = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      await new Promise((r) => setTimeout(r, 420))
      for (const w of words) {
        if (signal?.aborted) break
        controller.enqueue(enc.encode(w))
        await new Promise((r) => setTimeout(r, 26 + Math.random() * 30))
      }
      controller.close()
    },
  })
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
}

export async function demoFunction(name: string, body: Record<string, any>, signal?: AbortSignal): Promise<Response> {
  const db = demoDb()
  await new Promise((r) => setTimeout(r, 120))

  if (name === 'fonos-send') {
    const conv = db.t.conversations.find((c) => c.id === body.conversation_id)
    const text = String(body.body ?? '').trim()
    const media = (body.media ?? null) as { mime?: string; filename?: string; size?: number; width?: number; height?: number; demo_url?: string } | null
    if (!conv || (!text && !media)) return json({ code: 'invalido', message: 'El mensaje está vacío.' }, 400)
    const mime = String(media?.mime ?? '')
    const type = !media ? 'text' : mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : 'document'
    // Un reintento llega con el mismo id: es el mismo mensaje, no otro.
    const existing = body.client_id ? db.t.messages.find((x) => x.id === body.client_id) : null
    if (existing) {
      existing.status = 'sent'
      existing.error = null
      db.emit('messages', 'UPDATE', existing)
    }
    const row = existing ?? db.insert('messages', {
      ...(body.client_id ? { id: body.client_id } : {}),
      org_id: conv.org_id, conversation_id: conv.id, direction: 'outbound', type, body: text || null, status: 'sent',
      sender: 'user', sent_by: DEMO_USER_ID, reply_to_id: body.reply_to_id ?? null,
      ...(media
        ? { media_url: media.demo_url ?? null, media_mime: mime, media_meta: { filename: media.filename, size: media.size, width: media.width, height: media.height } }
        : {}),
    })[0]
    // Como en WhatsApp: al ratito pasa a entregado y después a leído.
    for (const [status, ms] of [['delivered', 900], ['read', 2600]] as const) {
      setTimeout(() => {
        const m = db.t.messages.find((x) => x.id === row.id)
        if (!m) return
        m.status = status
        db.emit('messages', 'UPDATE', m)
        const c = db.t.conversations.find((x) => x.id === m.conversation_id)
        if (c && c.last_message_at === m.created_at) {
          c.last_message_status = status
          db.emit('conversations', 'UPDATE', c)
        }
      }, ms)
    }
    return json({ ok: true, simulated: true, message: row })
  }

  if (name === 'fonos-ai') {
    if (body.action === 'draft') {
      const text = draftFor(body.conversation_id, body.adjust)
      if (!text) return json({ code: 'no_encontrada', message: 'No encontramos esa conversación.' }, 404)
      return stream(text, signal)
    }
    if (body.action === 'parse_list') return json({ items: parsePriceList(String(body.text ?? '')).items })
    if (body.action === 'classify') {
      const conv = db.t.conversations.find((c) => c.id === body.conversation_id)
      const texts = db.t.messages.filter((m) => m.conversation_id === body.conversation_id && m.direction === 'inbound' && m.body).slice(-4).map((m) => m.body as string)
      const res = quickClassify(texts)
      if (conv) {
        for (const slug of res.tags) {
          const tag = db.t.tags.find((g) => g.slug === slug)
          if (tag && !db.t.conversation_tags.some((x) => x.conversation_id === conv.id && x.tag_id === tag.id)) {
            db.insert('conversation_tags', { conversation_id: conv.id, tag_id: tag.id, org_id: conv.org_id, source: 'ai' })
          }
        }
      }
      return json({ ...res, summary: texts.at(-1)?.slice(0, 120) ?? '' })
    }
  }

  if (name === 'fonos-followup') {
    const f = db.t.follow_ups.find((x) => x.id === body.id && x.status === 'active')
    const conv = f && db.t.conversations.find((c) => c.id === f.conversation_id)
    if (!f || !conv) return json({ code: 'no_encontrada', message: 'No encontramos ese seguimiento.' }, 404)
    const org = db.t.organizations.find((o) => o.id === f.org_id)!
    const contact = db.t.contacts.find((c) => c.id === conv.contact_id)
    const sent = db.t.messages.filter((m) => m.conversation_id === conv.id && m.direction === 'outbound').map((m) => m.body as string | null).reverse()
    if (body.action === 'draft') {
      await new Promise((r) => setTimeout(r, 700))
      const step = followUpConfig(org.settings.followups).steps[f.step]
      return json({
        ok: true, send: true, origin: 'ia',
        text: touchText({ goal: step?.goal ?? 'seen', text: step?.text, firstName: nombreDePila(contact?.name), product: productIn(...sent, conv.summary), seed: `${f.id}${f.step}${body.previous ?? ''}` }),
      })
    }
    if (body.action === 'send') {
      if (f.step !== body.step) return json({ code: 'invalido', message: 'Ese toque ya salió o se cortó.' }, 400)
      Object.assign(f, { step: f.step + 1, claimed_at: new Date().toISOString() })
      return demoFunction('fonos-send', { conversation_id: conv.id, body: body.text })
    }
    return json({ ok: true, orgs: 1, sent: 0, closed: 0, skipped: 0 })
  }

  if (name === 'fonos-agenda') return demoAgenda(body)

  if (name === 'fonos-tick') {
    // En el demo no se sale a internet: una planilla no se puede leer de verdad.
    if (body.action === 'sheet') return json({ ok: false, items: 0, message: 'En el modo demo las planillas no se leen. Con tu cuenta se sincronizan solas cada 30 minutos.' })
    return json({ ok: true, scraped: 0, inserted: 0, skipped: true, last: null, sheets: { background: true } })
  }
  if (name === 'fonos-connect') {
    const channel = db.t.channels.find((c) => c.id === body.channel_id)
    if (!channel) return json({ code: 'no_encontrada', message: 'No encontramos ese canal.' }, 404)
    return json({
      ok: true,
      message: null,
      checks: [
        { key: 'numero', state: 'ok', text: `${channel.display_id ?? channel.name} · HighTech` },
        { key: 'avisos', state: 'ok', text: 'Meta le avisa a fonOS de cada mensaje' },
        { key: 'firma', state: 'ok', text: 'La clave secreta es la de tu app' },
        { key: 'clave', state: 'ok', text: 'La clave no vence' },
      ],
    })
  }
  return json({ code: 'no_disponible', message: 'En el modo demo esto no está disponible.' }, 404)
}

// ── Turnos ───────────────────────────────────────────────────────────────────
const TZ = 'America/Argentina/Cordoba'
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Un mensaje que sale o entra en el chat del demo, igual que lo guardaría la base. */
function say(conversationId: string, direction: 'inbound' | 'outbound', body: string, meta: Record<string, unknown> | null = null, type = 'text') {
  const db = demoDb()
  const conv = db.t.conversations.find((c) => c.id === conversationId)
  if (!conv) return null
  const row = db.insert('messages', {
    org_id: conv.org_id, conversation_id: conv.id, direction, type, body, status: direction === 'inbound' ? 'received' : 'sent',
    sender: direction === 'inbound' ? 'customer' : 'user', sent_by: direction === 'inbound' ? null : DEMO_USER_ID, media_meta: meta,
  })[0]
  if (direction === 'outbound') {
    setTimeout(() => {
      row.status = 'read'
      db.emit('messages', 'UPDATE', row)
    }, 1800)
  }
  return row
}

function texts(a: Record<string, any>) {
  const db = demoDb()
  const org = db.t.organizations.find((o) => o.id === a.org_id)
  const cfg = agendaConfig(org?.settings?.agenda)
  const contact = db.t.contacts.find((c) => c.id === a.contact_id)
  return {
    cfg,
    t: {
      firstName: nombreDePila(contact?.name ?? a.customer_name), when: whenText(Date.parse(a.starts_at), TZ, Date.now()),
      service: serviceOf(cfg, a.service).name, org: org?.name ?? 'el local', address: org?.settings?.business?.address ?? null,
    },
  }
}

const BUTTONS = (id: string) => ({ interactive: { kind: 'buttons', buttons: [{ id: encodeAction({ kind: 'ok', id }), title: 'Confirmo' }, { id: encodeAction({ kind: 'change', id }), title: 'Cambiar horario' }] } })

async function demoAgenda(body: Record<string, any>): Promise<Response> {
  const db = demoDb()
  if (body.action === 'notify') {
    const a = db.t.appointments.find((x) => x.id === body.appointment_id)
    if (!a) return json({ code: 'no_encontrada', message: 'No encontramos ese turno.' }, 404)
    const { t } = texts(a)
    const kind = String(body.kind)
    const text = kind === 'moved' ? TURNO_TEXT.moved(t) : kind === 'cancelled' ? TURNO_TEXT.cancelled(t) : kind === 'confirmed' ? TURNO_TEXT.confirmed(t)
      : kind === 'remind' ? TURNO_TEXT.remindDay(t) : TURNO_TEXT.booked(t)
    if (!a.conversation_id) return json({ ok: true, sent: false, manual: true, text })
    await wait(350)
    say(a.conversation_id, 'outbound', text, kind === 'cancelled' || kind === 'confirmed' ? null : BUTTONS(a.id), kind === 'cancelled' || kind === 'confirmed' ? 'text' : 'interactive')
    Object.assign(a, { notified_at: new Date().toISOString() })
    db.emit('appointments', 'UPDATE', a)
    return json({ ok: true, sent: true, text })
  }

  if (body.action === 'offer') {
    const conv = db.t.conversations.find((c) => c.id === body.conversation_id)
    if (!conv) return json({ code: 'no_encontrada', message: 'No encontramos ese chat.' }, 404)
    const org = db.t.organizations.find((o) => o.id === conv.org_id)
    const cfg = agendaConfig(org?.settings?.agenda)
    const service = serviceOf(cfg, body.service || 'visita')
    const now = Date.now()
    const slots = freeSlots(cfg, TZ, db.t.appointments as never, now, { minutes: service.minutes })
    if (!slots.length) return json({ ok: true, sent: false, manual: true, text: TURNO_TEXT.none() })
    const rows = slots.map((x) => ({ id: encodeAction({ kind: 'pick', at: x.at, service: service.key }), title: slotTitle(x.at, TZ, now), description: `${service.name} · ${service.minutes} min` }))
    say(conv.id, 'outbound', TURNO_TEXT.offer(), { interactive: { kind: 'list', button: 'Ver horarios', rows } }, 'interactive')

    // El demo muestra el circuito entero: el cliente elige, confirma y el turno aparece solo.
    void (async () => {
      await wait(5200)
      const pick = slots[Math.min(1, slots.length - 1)]
      const contact = db.t.contacts.find((c) => c.id === conv.contact_id)
      say(conv.id, 'inbound', slotTitle(pick.at, TZ, Date.now()), { reply_id: rows[Math.min(1, rows.length - 1)].id }, 'interactive')
      const a = db.insert('appointments', {
        org_id: conv.org_id, contact_id: conv.contact_id, conversation_id: conv.id, service: service.key, status: 'pending', source: 'customer',
        starts_at: new Date(pick.at).toISOString(), ends_at: new Date(pick.at + service.minutes * 60_000).toISOString(),
        hold_until: new Date(Date.now() + 15 * 60_000).toISOString(), customer_name: contact?.name ?? null,
      })[0]
      await wait(900)
      const { t } = texts(a)
      say(conv.id, 'outbound', TURNO_TEXT.picked(t), { interactive: { kind: 'buttons', buttons: [{ id: encodeAction({ kind: 'ok', id: a.id }), title: 'Confirmar' }, { id: encodeAction({ kind: 'change', id: a.id }), title: 'Elegir otro' }] } }, 'interactive')
      await wait(4200)
      say(conv.id, 'inbound', 'Confirmar', { reply_id: encodeAction({ kind: 'ok', id: a.id }) }, 'interactive')
      const old = { ...a }
      const approve = cfg.customerBooking === 'approve'
      Object.assign(a, approve ? { hold_until: null, customer_confirmed_at: new Date().toISOString() } : { status: 'confirmed', hold_until: null, customer_confirmed_at: new Date().toISOString() })
      db.emit('appointments', 'UPDATE', a, old)
      await wait(700)
      say(conv.id, 'outbound', approve ? TURNO_TEXT.waiting() : TURNO_TEXT.confirmed(texts(a).t))
    })()
    return json({ ok: true, sent: true, slots: slots.length })
  }
  return json({ code: 'no_disponible', message: 'En el modo demo esto no está disponible.' }, 404)
}
