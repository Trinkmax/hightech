'use client'

// Ajustes → Presupuestos: el logo, el color de la marca y la plantilla de las
// imágenes que se mandan. Las plantillas se ven de verdad, dibujadas con el
// logo y el color del local, y se elige tocando la que gusta.

import { useEffect, useRef, useState } from 'react'
import { Check, ImageSquare, Trash, UploadSimple } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useNow } from '@/lib/app/now'
import { useOrg } from '@/lib/app/providers'
import { useFxRate, usePlans } from '@/lib/data/core'
import { useOrgLogo, useQuoteActions } from '@/lib/data/presupuestos'
import {
  FORMATS, optionTotals, pickPlans, quoteLook, quoteTotals, TEMPLATES, type QuoteDraft, type QuoteFormat, type QuoteMode, type QuoteSettings, type QuoteTemplate,
} from '@/lib/domain/presupuesto'
import { haptic } from '@/lib/haptics'
import { fontsReady, loadImage, renderQuote, TEMPLATE_ACCENT } from '@/lib/presupuestos/render'
import { errorMessage } from '@/lib/supabase/client'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Segmented, Switch } from '@/components/ui/controls'
import { Field, Input, Select } from '@/components/ui/field'
import { Row } from '@/components/ui/list'
import { Sheet } from '@/components/ui/sheet'
import { ACCENTS } from '@/components/herramientas/presupuesto'
import { TexFace } from '@/components/tex/tex'
import { useSettingsForm } from './forms'
import { Fields, Group, Labeled, ReadOnlyNote, SaveButton, Wrap, type SectionProps } from './parts'

const SAMPLE: QuoteDraft = {
  items: [{ key: 'm', title: 'iPhone 17 Pro 256GB', detail: 'Naranja cósmico · Sellado', category: 'iphone', model: 'iPhone 17 Pro', color: 'Naranja cósmico', condition: 'new', qty: 1, unitUsd: 1310 }],
  tradeIn: { title: 'iPhone 13 128GB', detail: 'Batería 87 % · Muy bueno', valueUsd: 305, model: 'iPhone 13', category: 'iphone', color: 'Medianoche' },
  discountUsd: 0,
  customerName: 'Martina',
  note: '',
}

const OPTIONS_SAMPLE: QuoteDraft = {
  mode: 'options',
  items: [
    { key: 'a', title: 'iPhone 16 Pro 256GB', category: 'iphone', model: 'iPhone 16 Pro', color: 'Titanio desierto', condition: 'new', qty: 1, unitUsd: 1290 },
    { key: 'b', title: 'iPhone 16 Pro 256GB', category: 'iphone', model: 'iPhone 16 Pro', color: 'Titanio negro', condition: 'used', battery: 91, qty: 1, unitUsd: 990, pick: true },
    { key: 'c', title: 'iPhone 16 Pro 512GB', category: 'iphone', model: 'iPhone 16 Pro', color: 'Titanio natural', condition: 'new', qty: 1, unitUsd: 1450 },
  ],
  tradeIn: null,
  discountUsd: 0,
  customerName: 'Martina',
  note: '',
}

/** El logo como imagen local, para dibujarlo en las vistas previas. */
function useLogo(url: string | null) {
  const [img, setImg] = useState<{ url: string; el: HTMLImageElement } | null>(null)
  useEffect(() => {
    if (!url) return
    let alive = true
    let local: string | null = null
    void fetch(url).then((r) => r.blob()).then(async (b) => {
      local = URL.createObjectURL(b)
      const el = await loadImage(local)
      if (alive) setImg({ url, el })
    }).catch(() => {})
    return () => {
      alive = false
      if (local) URL.revokeObjectURL(local)
    }
  }, [url])
  return url && img?.url === url ? img.el : null
}

/** Una plantilla dibujada en chiquito, con los datos de ejemplo. */
function Thumb({ template, settings, logo, onPick, on, mode }: { template: QuoteTemplate; settings: QuoteSettings; logo: HTMLImageElement | null; onPick: () => void; on: boolean; mode: QuoteMode }) {
  const { org } = useOrg()
  const fx = useFxRate()
  const { data: plans = [] } = usePlans()
  const now = useNow(60_000)
  const ref = useRef<HTMLCanvasElement>(null)
  const look = { ...quoteLook(settings), template }
  const t = TEMPLATES.find((x) => x.key === template)!
  const f = FORMATS.find((x) => x.key === look.format) ?? FORMATS[0]
  const sig = JSON.stringify([settings, template, !!logo, fx, mode])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let alive = true
    const chosen = pickPlans(plans.filter((p) => p.is_active), look.planIds)
    const usePlans = chosen.length ? chosen : [{ name: '12 cuotas', installments: 12, surcharge_pct: 65 }]
    const draft = mode === 'options' ? OPTIONS_SAMPLE : SAMPLE
    void fontsReady().then(() => {
      if (!alive) return
      const b = org.settings.business ?? {}
      void renderQuote(el, {
        draft, totals: quoteTotals(draft, fx || 1690, usePlans), options: mode === 'options' ? optionTotals(draft, fx || 1690, usePlans) : null, look,
        org: { name: org.name, logo, logoRatio: logo ? logo.naturalWidth / Math.max(1, logo.naturalHeight) : 1, address: b.address, instagram: b.instagram, phone: b.phone },
        number: 42, date: new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(now), validText: 'Precio válido hasta hoy a las 20:00', firstName: 'Martina',
      }, 0.32)
    })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig])
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={on}
      className={cn('pressable group flex flex-col items-stretch gap-2 text-left')}
    >
      <span
        className={cn('relative block overflow-hidden rounded-[16px] bg-fill-3 transition-shadow duration-200', on ? 'shadow-[0_0_0_3px_var(--tint)]' : 'shadow-[0_0_0_0.5px_var(--line)]')}
        style={{ aspectRatio: `${f.w} / ${f.h}` }}
      >
        <canvas ref={ref} className="block size-full" />
        {on && <span className="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-tint text-on-tint shadow"><Check size={13} weight="bold" /></span>}
      </span>
      <span>
        <span className="block text-[14px] leading-[18px] font-semibold lg:text-[13px]">{t.name}</span>
        <span className="block text-[12px] leading-4 text-ink-2">{t.hint}</span>
      </span>
    </button>
  )
}

interface Draft {
  template: QuoteTemplate
  format: QuoteFormat
  accent: string | null
  title: string
  show_ars: boolean
  show_cuotas: boolean
  valid_hours: number
  show_business: boolean
  footer: string
  auto_send: boolean
}

export function PresupuestosSheet({ open, onOpenChange }: SectionProps) {
  const { org, isAdmin, updateSettings } = useOrg()
  const { url: logoUrl } = useOrgLogo()
  const logo = useLogo(logoUrl)
  const { uploadLogo, removeLogo } = useQuoteActions()
  const [uploading, setUploading] = useState(false)
  const [sample, setSample] = useState<QuoteMode>('total')
  const file = useRef<HTMLInputElement>(null)

  const form = useSettingsForm<Draft>({
    initial: () => {
      const l = quoteLook(org.settings.quotes)
      return {
        template: l.template, format: l.format, accent: l.accent, title: l.title, show_ars: l.showArs, show_cuotas: l.showCuotas,
        valid_hours: l.validHours, show_business: l.showBusiness, footer: l.footer, auto_send: org.settings.quotes?.auto_send !== false,
      }
    },
    valid: (d) => d.title.trim().length > 0,
    save: async (d) => {
      await updateSettings({ quotes: { ...org.settings.quotes, ...d, title: d.title.trim(), footer: d.footer.trim() } })
    },
    saved: 'Presupuestos actualizados',
    what: 'los presupuestos',
    canEdit: isAdmin,
    onOpenChange,
  })
  const d = form.draft
  const settings: QuoteSettings = { ...org.settings.quotes, ...d }

  const pickLogo = async (f: File | undefined) => {
    if (!f) return
    setUploading(true)
    try {
      await uploadLogo(f)
      haptic('success')
      toast.success('Logo cargado')
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setUploading(false)
    }
  }

  return (
    <Sheet
      open={open}
      onOpenChange={form.onSheetChange}
      title="Presupuestos"
      description="Cómo se ven las imágenes que le mandás al cliente"
      size="xl"
      tall
      footer={isAdmin ? <SaveButton form={form.formId} busy={form.busy} disabled={!form.canSave} /> : undefined}
    >
      <form id={form.formId} onSubmit={form.submit} className="pt-1 pb-4">
        <Fields locked={!isAdmin}>
          {!isAdmin && <ReadOnlyNote />}

          <Group title="Logo" footer="Va arriba en cada presupuesto. Mejor un PNG sin fondo; si no tenés, se escribe el nombre del local.">
            <div className="flex items-center gap-4 px-4 py-3.5">
              <span className="grid h-16 w-28 shrink-0 place-items-center overflow-hidden rounded-[14px] bg-white shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.08)]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {logoUrl ? <img src={logoUrl} alt="Logo del local" className="max-h-12 max-w-24 object-contain" /> : <ImageSquare size={26} className="text-[#8e8e93]" />}
              </span>
              <span className="grid h-16 w-28 shrink-0 place-items-center overflow-hidden rounded-[14px] bg-black">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {logoUrl ? <img src={logoUrl} alt="" className="max-h-12 max-w-24 object-contain" /> : <span className="text-[13px] font-semibold text-white">{org.name}</span>}
              </span>
              <span className="flex min-w-0 flex-1 flex-col items-start gap-1.5">
                <Button variant="tinted" size="sm" icon={<UploadSimple size={15} weight="bold" />} loading={uploading} onClick={() => file.current?.click()}>
                  {logoUrl ? 'Cambiar' : 'Subir logo'}
                </Button>
                {logoUrl && (
                  <button type="button" onClick={() => void removeLogo().then(() => toast.success('Logo quitado')).catch((e) => toast.error(errorMessage(e)))} className="pressable flex items-center gap-1 px-1 text-[13px] font-medium text-sys-red">
                    <Trash size={13} /> Quitar
                  </button>
                )}
              </span>
              <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={(e) => { void pickLogo(e.target.files?.[0]); e.target.value = '' }} />
            </div>
          </Group>

          <Labeled label="Plantilla" hint="Así se ven, con tu logo y tu color. Se puede cambiar en cada presupuesto.">
            <Segmented
              value={sample}
              onChange={setSample}
              options={[{ value: 'total', label: 'Un equipo' }, { value: 'options', label: 'Con opciones' }]}
              className="mb-3 sm:max-w-[320px]"
            />
            <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-3 lg:grid-cols-5">
              {TEMPLATES.map((t) => (
                <Thumb key={t.key} template={t.key} mode={sample} settings={settings} logo={logo} on={d.template === t.key} onPick={() => { haptic('soft'); form.patch({ template: t.key }) }} />
              ))}
            </div>
          </Labeled>

          <Labeled label="Color de la marca">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => form.patch({ accent: null })} aria-pressed={d.accent === null} className={cn('pressable h-9 rounded-full px-3.5 text-[13.5px] font-semibold', d.accent === null ? 'bg-ink text-canvas' : 'bg-fill-3 text-ink-2')}>
                El de cada plantilla
              </button>
              {ACCENTS.map((c) => (
                <button key={c} type="button" aria-label={`Color ${c}`} aria-pressed={d.accent === c} onClick={() => form.patch({ accent: c })} className={cn('pressable size-9 rounded-full ring-offset-2 ring-offset-surface', d.accent === c ? 'ring-2 ring-tint' : 'ring-1 ring-line')} style={{ background: c }} />
              ))}
              <label className="pressable relative grid size-9 cursor-pointer place-items-center overflow-hidden rounded-full ring-1 ring-line" title="Otro color" style={{ background: 'conic-gradient(#ff375f, #ff9f0a, #ffd60a, #34c759, #0a84ff, #af52de, #ff375f)' }}>
                <input type="color" value={d.accent ?? TEMPLATE_ACCENT[d.template]} onChange={(e) => form.patch({ accent: e.target.value })} className="absolute inset-0 cursor-pointer opacity-0" aria-label="Elegir otro color" />
              </label>
            </div>
          </Labeled>

          <Labeled label="Formato">
            <Segmented value={d.format} onChange={(format) => form.patch({ format })} options={FORMATS.map((f) => ({ value: f.key, label: `${f.name} · ${f.w}×${f.h}` }))} />
          </Labeled>

          <Group title="Qué muestra">
            <Row title="Precio en pesos" subtitle="Al dólar del día" right={<Switch checked={d.show_ars} onChange={(show_ars) => form.patch({ show_ars })} label="Precio en pesos" />} />
            <Row title="Cuotas" subtitle={<Wrap>Las dos más largas de tus planes</Wrap>} right={<Switch checked={d.show_cuotas} onChange={(show_cuotas) => form.patch({ show_cuotas })} label="Cuotas" />} />
            <Row title="Datos del local" subtitle={<Wrap>Dirección, Instagram y teléfono (Ajustes → Datos del local)</Wrap>} right={<Switch checked={d.show_business} onChange={(show_business) => form.patch({ show_business })} label="Datos del local" />} />
          </Group>

          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Título"><Input value={d.title} onChange={(e) => form.patch({ title: e.target.value })} maxLength={28} placeholder="Presupuesto" /></Field>
            <Field label="Hasta cuándo vale el precio" hint="El dólar cambia: el precio vale hasta que cierra el local.">
              <Select value={String(d.valid_hours)} onChange={(e) => form.patch({ valid_hours: Number(e.target.value) })}>
                <option value="24">Hasta que cierra el local</option>
                <option value="48">Hasta mañana al cierre</option>
                <option value="0">No decirlo</option>
              </Select>
            </Field>
          </div>
          <Field label="Pie" optional hint="Una frase corta que va abajo de todo.">
            <Input value={d.footer} onChange={(e) => form.patch({ footer: e.target.value })} maxLength={140} placeholder="Garantía oficial Apple · Envíos a todo el país" />
          </Field>

          <Group
            title="Tex"
            footer={
              org.settings.ai?.mode === 'auto' && org.settings.ai?.enabled
                ? 'Cuando un cliente pide precio de algo que tenés en el catálogo, Tex completa esta plantilla con las opciones (nuevo, usado, otra capacidad) y la manda con su respuesta.'
                : 'Funciona cuando Tex responde solo (Ajustes → Tex). Mientras sólo sugiere, el presupuesto armado te aparece en el chat para mandarlo con un toque.'
            }
          >
            <Row
              icon={<span className="grid size-[30px] place-items-center rounded-[8px] bg-[linear-gradient(180deg,#e8f2ff,#cfe3ff)]"><TexFace size={15} /></span>}
              title={<Wrap>Que Tex mande el presupuesto</Wrap>}
              subtitle={<Wrap>En imagen, con tu plantilla, cuando le piden precio</Wrap>}
              right={<Switch checked={d.auto_send} onChange={(auto_send) => form.patch({ auto_send })} label="Que Tex mande el presupuesto" />}
            />
          </Group>
        </Fields>
      </form>
    </Sheet>
  )
}
