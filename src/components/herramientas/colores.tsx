'use client'

// «¿Qué colores tenés?»: la pregunta de todos los días, contestada con una
// imagen. Se abre con el modelo del que habla el cliente y ya trae los colores
// que hay en el local y los que se pueden pedir hoy; se toca uno para sacarlo.
// Sale por el chat, se comparte o se descarga.

import { useEffect, useMemo, useState } from 'react'
import { Check, DownloadSimple, PaperPlaneRight, ShareNetwork } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useOrg } from '@/lib/app/providers'
import type { Tool } from '@/lib/app/tools'
import { showModels } from '@/lib/app/vitrina'
import { useOffers, useStock } from '@/lib/data/business'
import { useChatActions } from '@/lib/data/chats'
import { useOrgLogo, useQuoteLook } from '@/lib/data/presupuestos'
import type { DeviceCategory } from '@/lib/domain/devices'
import { photoOf } from '@/lib/domain/photos'
import { MAX_OPTIONS } from '@/lib/domain/presupuesto'
import { haptic } from '@/lib/haptics'
import { colorsBlob, fontsReady, renderColors, type ColorsInput, type QuoteOrg } from '@/lib/presupuestos/render'
import { errorMessage } from '@/lib/supabase/client'
import { cn, firstName, fold, matches, usd } from '@/lib/utils'
import { DevicePhoto, DeviceTile } from '@/components/equipos/device-photo'
import { storageGb } from '@/components/stock/stock-lib'
import { TexFace } from '@/components/tex/tex'
import { Button } from '@/components/ui/button'
import { Segmented, Switch } from '@/components/ui/controls'
import { SearchField } from '@/components/ui/field'
import { Sheet, useIsDesktop } from '@/components/ui/sheet'
import { useLogoImage } from './presupuesto'

type ColoresTool = Extract<Tool, { kind: 'colores' }>

const gb = (s: string) => s.replace(/(\d)\s*(GB|TB)/gi, '$1 $2')
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`)

/** «El iPhone 16 Pro lo tenemos en desierto y natural. En negro lo conseguimos a pedido. Desde USD 1.050.» */
function caption(model: string, colors: { name: string; here: boolean }[], from: number | null, name: string | null): string {
  const say = (here: boolean) => list(colors.filter((c) => c.here === here).map((c) => c.name.toLowerCase()))
  const here = say(true)
  const order = say(false)
  const body = here ? `El ${model} lo tenemos en ${here}.${order ? ` En ${order} lo conseguimos a pedido.` : ''}` : `El ${model} lo conseguimos a pedido en ${order}.`
  return `${name ? `${name}, mirá 👇\n` : ''}${body}${from ? ` Desde ${usd(from)}.` : ''}\n${colors.length > 1 ? '¿Cuál te gusta?' : '¿Te lo reservo?'}`
}

export function ColoresSheet({ tool, open, onOpenChange }: { tool: ColoresTool; open: boolean; onOpenChange: (o: boolean) => void }) {
  const desktop = useIsDesktop()
  const { org } = useOrg()
  const baseLook = useQuoteLook()
  const { data: stock } = useStock()
  const { data: offers } = useOffers()
  const { send } = useChatActions()
  const { url: logoUrl } = useOrgLogo()
  const logo = useLogoImage(logoUrl)
  const [title, setTitle] = useState<string | null>(tool.model ?? null)
  const [q, setQ] = useState('')
  const [size, setSize] = useState<string | null>(tool.storage ?? null)
  const [off, setOff] = useState<Set<string>>(new Set())
  const [showPrice, setShowPrice] = useState(true)
  const [dark, setDark] = useState(baseLook.template === 'keynote')
  const [busy, setBusy] = useState<null | 'send' | 'share'>(null)
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)

  const pricing = org.settings.pricing
  // Sólo lo nuevo: de un usado importa esa unidad, no en qué colores viene.
  const models = useMemo(
    () => showModels((stock ?? []).filter((s) => s.condition === 'new' && s.status === 'available'), (offers ?? []).filter((o) => o.condition === 'new'), pricing ?? {})
      .filter((m) => m.colors.some((c) => c.color)),
    [stock, offers, pricing],
  )
  const model = models.find((m) => fold(m.title) === fold(title ?? '')) ?? (title ? null : models[0]) ?? null
  const sizes = model ? [...new Set(model.units.map((u) => u.storage ?? ''))].filter(Boolean).sort((a, b) => storageGb(a) - storageGb(b)) : []
  const storage = size && sizes.includes(size) ? size : null
  const units = (model?.units ?? []).filter((u) => u.color && (!storage || u.storage === storage))
  const colors = (model?.colors ?? [])
    .filter((c) => c.color && units.some((u) => u.colorKey === c.key))
    .map((c) => ({ key: c.key, name: c.name, color: c.color as string, here: units.some((u) => u.colorKey === c.key && u.stock) }))
  const picked = colors.filter((c) => !off.has(c.key)).slice(0, MAX_OPTIONS)
  const lowest = Math.min(...units.filter((u) => picked.some((c) => c.key === u.colorKey) && u.priceUsd > 0).map((u) => u.priceUsd))
  const from = showPrice && Number.isFinite(lowest) ? lowest : null
  const price = from ? `${storage ? `${gb(storage)} ` : ''}desde ${usd(from)}` : null

  const b = org.settings.business ?? {}
  const orgInfo: QuoteOrg = { name: org.name, logo: logo.img, logoRatio: logo.ratio, address: b.address, hours: b.hours, instagram: b.instagram, phone: b.phone }
  const input: ColorsInput | null = model && picked.length
    ? { model: model.title, category: model.category, colors: picked.map((c) => ({ name: c.name, here: c.here })), price, org: orgInfo, look: { ...baseLook, template: dark ? 'keynote' : 'caja' } }
    : null
  const sig = JSON.stringify([input && { ...input, org: { ...orgInfo, logo: !!logo.img } }])
  useEffect(() => {
    if (!open || !canvas || !input) return
    let alive = true
    const t = setTimeout(() => {
      void fontsReady().then(() => {
        if (alive) void renderColors(canvas, input).catch((err) => console.warn('[colores]', err))
      })
    }, 60)
    return () => {
      alive = false
      clearTimeout(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, open, canvas])

  const name = firstName(tool.name)
  const text = model ? caption(`${model.title}${storage ? ` de ${gb(storage)}` : ''}`, picked, from, name) : ''
  const toggle = (key: string) => {
    haptic('soft')
    setOff((s) => {
      const next = new Set(s)
      if (next.has(key)) next.delete(key)
      else if (picked.length > 1) next.add(key)
      return next
    })
  }

  const sendToChat = async () => {
    if (!tool.conversationId || !input || busy) return
    setBusy('send')
    try {
      const { blob, width, height } = await colorsBlob(input)
      const ok = await send(tool.conversationId, text, 'user', {
        blob, kind: 'image', mime: 'image/png', filename: `${fold(input.model).replace(/\s+/g, '-')}-colores.png`, size: blob.size, previewUrl: URL.createObjectURL(blob), width, height,
      })
      if (ok) {
        haptic('success')
        toast.success('Colores enviados')
        onOpenChange(false)
      }
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  const share = async (how: 'share' | 'download') => {
    if (!input || busy) return
    setBusy('share')
    try {
      const { blob } = await colorsBlob(input)
      const file = new File([blob], `${fold(input.model).replace(/\s+/g, '-')}-colores.png`, { type: 'image/png' })
      if (how === 'share' && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], text }).catch(() => {})
      else {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(blob)
        a.download = file.name
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 4000)
        toast.success('Imagen descargada')
      }
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(null)
    }
  }

  // El modelo del que se habla, primero: los demás quedan a un deslizar (o con el buscador).
  const start = tool.model ? fold(tool.model) : null
  const found = models.filter((m) => !q.trim() || matches(m.title, q)).sort((a, b) => Number(fold(b.title) === start) - Number(fold(a.title) === start)).slice(0, 24)
  const editor = (
    <div className="space-y-5">
      <section>
        <SearchField value={q} onChange={setQ} placeholder="Buscar modelo: 17 pro, air…" />
        <div className="no-scrollbar -mx-4 mt-2.5 flex snap-x scroll-px-4 gap-1.5 overflow-x-auto px-4 py-1 [mask-image:linear-gradient(90deg,transparent,#000_14px,#000_calc(100%-28px),transparent)]">
          {found.map((m) => {
            const on = m.key === model?.key
            return (
              <button
                key={m.key}
                type="button"
                aria-pressed={on}
                onClick={() => { haptic('soft'); setTitle(m.title); setOff(new Set()); setSize(null) }}
                className={cn('pressable flex h-11 shrink-0 snap-start items-center gap-2 rounded-full pr-3.5 pl-1.5 text-[14px] font-semibold transition-colors duration-150 lg:h-9 lg:text-[13px]', on ? 'bg-ink text-canvas' : 'bg-fill-3 text-ink-2 hoverable:hover:text-ink')}
              >
                <DeviceTile model={m.title} colors={m.colors.map((c) => c.color).filter((c): c is string => !!c)} category={m.category as DeviceCategory} cover size={desktop ? 28 : 34} className="!rounded-full" />
                {m.title.replace(/^iPhone (?=\d)/, '')}
              </button>
            )
          })}
          {found.length === 0 && <p className="px-1 py-2 text-[14px] text-ink-2">Hoy no hay ninguno así, ni en el local ni en las listas.</p>}
        </div>
      </section>

      {model && (
        <section>
          <h3 className="mb-2 px-1 text-[15px] leading-5 font-semibold lg:text-[13.5px]">Qué colores van</h3>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {colors.map((c) => {
              const on = picked.some((x) => x.key === c.key)
              return (
                <button
                  key={c.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(c.key)}
                  className={cn('pressable relative flex flex-col items-center gap-1.5 rounded-[18px] px-1.5 pt-3 pb-2.5 text-center transition-[background-color,opacity] duration-200', on ? 'bg-fill-3' : 'bg-fill-4 opacity-55')}
                >
                  <span className={cn('absolute top-2 right-2 grid size-5 place-items-center rounded-full transition-colors duration-150', on ? 'bg-tint text-on-tint' : 'bg-fill-2')}>{on && <Check size={11} weight="bold" />}</span>
                  <DevicePhoto model={model.title} color={c.color} category={model.category as DeviceCategory} view="back" h={78} label="" className="h-[78px] w-auto max-w-full rounded-[16%/8%] shadow-[0_8px_16px_-8px_rgba(0,0,0,0.45)]" />
                  <span className="line-clamp-2 text-[12.5px] leading-[15px] font-semibold">{c.name}</span>
                  <span className={cn('text-[11.5px] leading-[14px]', c.here ? 'text-sys-green' : 'text-ink-2')}>{c.here ? 'En el local' : 'A pedido'}</span>
                </button>
              )
            })}
          </div>
          {!photoOf(model.title, null) && <p className="mt-2 px-1 text-[12.5px] leading-4 text-ink-2">De este modelo no hay foto: va su dibujo.</p>}
        </section>
      )}

      {sizes.length > 1 && (
        <section className="flex flex-wrap items-center gap-1.5">
          {[null, ...sizes].map((s) => (
            <button key={s ?? 'todas'} type="button" aria-pressed={storage === s} onClick={() => { haptic('soft'); setSize(s) }} className={cn('pressable h-9 rounded-full px-3.5 text-[14px] font-semibold lg:h-8 lg:text-[13px]', storage === s ? 'bg-ink text-canvas' : 'bg-fill-3 text-ink-2')}>
              {s ? gb(s) : 'Cualquier capacidad'}
            </button>
          ))}
        </section>
      )}

      <section className="card rows overflow-hidden !bg-fill-4">
        <label className="flex min-h-12 items-center justify-between gap-3 px-4 lg:min-h-10">
          <span className="text-[15px] lg:text-[13.5px]">Mostrar desde qué precio</span>
          <Switch checked={showPrice} onChange={setShowPrice} label="Mostrar desde qué precio" />
        </label>
        <div className="flex min-h-12 items-center justify-between gap-3 px-4 lg:min-h-10">
          <span className="text-[15px] lg:text-[13.5px]">Fondo</span>
          <Segmented value={dark ? 'oscuro' : 'claro'} onChange={(v) => setDark(v === 'oscuro')} options={[{ value: 'claro', label: 'Claro' }, { value: 'oscuro', label: 'Oscuro' }]} size="sm" className="w-[170px]" />
        </div>
      </section>
    </div>
  )

  const preview = (
    <div className="mx-auto w-full max-w-[420px]">
      <div className="overflow-hidden rounded-[22px] bg-fill-3 shadow-[0_24px_60px_-28px_rgba(0,0,0,0.55),0_0_0_0.5px_var(--line)]" style={{ aspectRatio: picked.length > 3 ? '1 / 1' : '4 / 5' }}>
        <canvas ref={setCanvas} className="block size-full" aria-label="Vista previa de los colores" />
      </div>
      {text && <p className="mt-3 rounded-[16px] bg-fill-4 px-3.5 py-2.5 text-[13.5px] leading-[19px] whitespace-pre-line text-ink-2 lg:text-[12.5px] lg:leading-[17px]">{text}</p>}
    </div>
  )

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Mostrar los colores"
      description={tool.name ? `Para ${tool.name}` : 'Una imagen con los equipos que hay'}
      size="xl"
      tall
      footer={
        <div className="flex items-center gap-2">
          <p className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] leading-4 text-ink-2"><TexFace size={14} /> <span className="truncate">{picked.length === 1 ? '1 color' : `${picked.length} colores`}{model ? ` · ${model.title}` : ''}</span></p>
          <Button variant="gray" size="lg" aria-label="Descargar" className="!px-4" disabled={!input || !!busy} onClick={() => void share('download')}><DownloadSimple size={19} weight="bold" /></Button>
          {tool.conversationId ? (
            <Button variant="wa" size="lg" icon={<PaperPlaneRight size={19} weight="fill" />} loading={busy === 'send'} disabled={!input || !!busy} onClick={() => void sendToChat()}>Mandar</Button>
          ) : (
            <Button size="lg" icon={<ShareNetwork size={19} weight="bold" />} loading={busy === 'share'} disabled={!input || !!busy} onClick={() => void share('share')}>Compartir</Button>
          )}
        </div>
      }
    >
      {desktop ? (
        <div className="grid grid-cols-[minmax(0,1fr)_360px] gap-6 pb-2">
          <div className="min-w-0">{editor}</div>
          <div className="sticky top-0 self-start">{preview}</div>
        </div>
      ) : (
        <div className="space-y-5 pb-4">
          <div className="px-6">{preview}</div>
          {editor}
        </div>
      )}
    </Sheet>
  )
}
