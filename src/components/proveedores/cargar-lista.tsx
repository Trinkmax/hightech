'use client'

// «Cargar lista»: se pega el texto tal como llegó por WhatsApp y se ve al
// instante qué se entendió, renglón por renglón, ANTES de guardar nada. Cada
// precio se puede corregir o sacar. Si las reglas no alcanzan, la IA la relee.
// La otra opción es conectar una planilla de Google, que después se lee sola.
// De quién es se deduce de la lista (domain/list-owner); si no se reconoce, se
// pregunta. Es también la hoja que resuelve las que llegaron sin dueño claro.
//
// Lo que se tipea vive acá arriba (no adentro de la hoja): si la hoja se cierra
// sin querer, al volver a abrirla el texto pegado sigue estando.

import { memo, useCallback, useId, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { ArrowBendUpRight, BatteryMedium, CaretRight, ClipboardText, Sparkle, X } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useOrg } from '@/lib/app/providers'
import { useOffers, useSources, useSuppliers } from '@/lib/data/business'
import { qk } from '@/lib/data/core'
import {
  addSource, createSupplier, ingestPriceList, isSheetUrl, nextSupplierColor, readListWithAi, settleLooseList, syncSheet, updateSource,
  updateSupplier, useInvalidate, useListOwners, type ListItemInput,
} from '@/lib/data/suppliers'
import type { LooseList } from '@/lib/db/types'
import type { DeviceCategory } from '@/lib/domain/devices'
import { guessOwner } from '@/lib/domain/list-owner'
import { csvToText, parsePriceList } from '@/lib/domain/price-list-parser'
import { haptic } from '@/lib/haptics'
import { errorMessage } from '@/lib/supabase/client'
import { cn, dateTime, daysAgo, fold, hora, num, plural } from '@/lib/utils'
import { AnimatedNumber } from '@/components/ui/bits'
import { Button, IconButton } from '@/components/ui/button'
import { DeviceTile } from '@/components/equipos/device-photo'
import { Pill, Segmented } from '@/components/ui/controls'
import { Field, Input, MoneyInput, Select, Textarea } from '@/components/ui/field'
import { Sheet, useIsDesktop } from '@/components/ui/sheet'
import { Aviso, CONDICION, Grupo, tinta, useDemorado } from './comun'

const NUEVO = '__nuevo__'
const entero = (n: number) => num(Math.round(n))

/**
 * Lo copiado de una planilla (celdas separadas por tabulaciones, o un CSV con
 * su fila de títulos) se pasa a renglones de texto. Un mensaje de WhatsApp se
 * deja como está: sus comas son de la lista, no separadores.
 */
function preparar(text: string): string {
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  if (lines.length === 0) return text
  const tabbed = lines.filter((l) => l.includes('\t')).length
  const head = lines[0]
  const csvHead =
    (head.match(/[,;]/g) ?? []).length >= 2 &&
    /precio|price|usd|u\$s/i.test(head) &&
    /producto|modelo|equipo|descrip|art[ií]culo|item/i.test(head)
  return tabbed >= lines.length / 2 || csvHead ? csvToText(text) : text
}

interface Fila {
  key: string
  item: ListItemInput
}

/** Una clave estable por renglón: lo corregido a mano sobrevive si se retoca el texto. */
function conClave(items: ListItemInput[]): Fila[] {
  const seen = new Map<string, number>()
  return items.map((item) => {
    const base = `${item.variant_key}|${item.condition}|${item.battery ?? ''}|${item.colors.join(',')}|${item.raw_line}`
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    return { key: n ? `${base}#${n}` : base, item }
  })
}

const monedaDe = (item: ListItemInput): 'USD' | 'ARS' => (item.price_usd !== null || item.price_ars === null ? 'USD' : 'ARS')

/** Cómo se llama el renglón. Si no se le pudo poner nombre, vale el texto original: nunca queda en blanco. */
const nombreDe = (item: ListItemInput) =>
  item.variant_label.trim() || (item.model ?? '').trim() || item.raw_line.replace(/[*_~]/g, '').trim() || 'Producto sin nombre'

const CAROS = ['iphone', 'ipad', 'mac', 'android']

/**
 * Renglones para mirar dos veces antes de guardar: los que el intérprete marcó
 * con poca confianza, los que quedaron sin nombre y los precios imposibles (un
 * iPhone a USD 3 es un «+3%» o un «1 año» que se coló, no un precio).
 */
function dudoso(item: ListItemInput, price: number): boolean {
  if (item.confidence < 0.6 || !item.variant_label.trim()) return true
  return monedaDe(item) === 'USD' && price > 0 && price < 50 && CAROS.includes(item.category)
}

const FilaPreview = memo(function FilaPreview({
  fila, price, onPrice, onRemove,
}: {
  fila: Fila
  price: number
  onPrice: (key: string, value: number) => void
  onRemove: (key: string) => void
}) {
  const it = fila.item
  const cond = CONDICION[it.condition]
  const doubt = dudoso(it, price)
  return (
    <div className="flex items-center gap-2 py-1.5 pr-1 pl-3 lg:py-2 lg:pr-1.5" style={{ '--row-inset': '60px' } as React.CSSProperties}>
      {/* El equipo que se entendió: si la lista decía otra cosa, salta a la vista. */}
      <DeviceTile model={it.model ?? nombreDe(it)} color={it.colors[0]} colors={it.colors} category={it.category as DeviceCategory} size={40} className="mr-1" />
      <div className="min-w-0 flex-1">
        {/* El nombre va entero (con su capacidad), aunque ocupe dos renglones: es lo que hay que verificar. */}
        <p className="flex min-w-0 items-baseline gap-1.5 text-[15px] leading-5 font-medium lg:text-[13.5px] lg:leading-[18px]">
          {doubt && (
            <span
              title="Revisá este renglón"
              aria-label="Revisá este renglón"
              className="size-1.5 shrink-0 -translate-y-[3px] rounded-full bg-sys-orange"
            />
          )}
          <span className="min-w-0 break-words">{nombreDe(it)}</span>
        </p>
        <p className="mt-1 flex min-w-0 items-center gap-1.5 text-[12.5px] leading-4 text-ink-2 lg:text-[12px]">
          <Pill color={cond.color}>{cond.label}</Pill>
          {it.battery !== null && (
            <span className="nums flex shrink-0 items-center gap-0.5">
              <BatteryMedium size={14} />
              {it.battery}%
            </span>
          )}
          <span className="truncate">{[it.colors.join(' · '), it.notes].filter(Boolean).join(' · ')}</span>
        </p>
        {/* Si hay dudas, se muestra lo que decía la lista para comparar. */}
        {doubt && it.raw_line && it.variant_label.trim() && (
          <p className="mt-1 truncate text-[12px] leading-4 text-ink-3">«{it.raw_line}»</p>
        )}
      </div>
      <MoneyInput
        currency={monedaDe(it)}
        value={price}
        onChange={(v) => onPrice(fila.key, v)}
        onEnter={() => (document.activeElement as HTMLElement | null)?.blur()}
        className="h-10 w-[124px] shrink-0 gap-1.5 px-2.5 lg:h-8 lg:w-[112px]"
      />
      <IconButton label="Sacar de la lista" tone="muted" className="size-11 lg:size-8" onClick={() => onRemove(fila.key)}>
        <X size={16} weight="bold" />
      </IconButton>
    </div>
  )
})

type Modo = 'texto' | 'planilla'
type Edicion = { removed?: boolean; price?: number }

export function CargarLista({
  open, onOpenChange, preset, loose, onComunidades,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** El proveedor con el que se abre (por ejemplo, desde «Sin lista hoy»). */
  preset?: string | null
  /** Una que ya llegó y no se supo de quién es: se abre con su texto. */
  loose?: LooseList | null
  /** «¿Te llegan por una comunidad?»: abre la explicación. */
  onComunidades: () => void
}) {
  const { orgId } = useOrg()
  const desktop = useIsDesktop()
  const invalidate = useInvalidate()
  const suppliers = useSuppliers()
  const offers = useOffers()
  const sources = useSources()
  const owners = useListOwners()
  const formId = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const abort = useRef<AbortController | null>(null)

  const [supplier, setSupplier] = useState('')
  const [newName, setNewName] = useState('')
  const [mode, setMode] = useState<Modo>('texto')
  const [text, setText] = useState('')
  const [url, setUrl] = useState('')
  const [edits, setEdits] = useState<Record<string, Edicion>>({})
  const [condition, setCondition] = useState<'new' | 'used' | null>(null)
  const [ai, setAi] = useState<{ source: string; items: ListItemInput[] } | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const [aiError, setAiError] = useState<{ code: string; message: string } | null>(null)
  const [sheetError, setSheetError] = useState<string | null>(null)
  /** La fuente que se creó en este intento: si la planilla falla y se corrige el link, no se duplica. */
  const [savedSource, setSavedSource] = useState<{ id: string; supplierId: string } | null>(null)
  const [busy, setBusy] = useState(false)
  /** De qué lista sin dueño es el texto que está puesto. */
  const [looseId, setLooseId] = useState<string | null>(null)

  const all = useMemo(() => suppliers.data ?? [], [suppliers.data])
  const active = useMemo(() => all.filter((s) => s.is_active), [all])

  // Sin uno elegido se propone el primero al que le falta la lista de hoy: a la
  // mañana se cargan todas, una atrás de la otra.
  const suggested =
    active.length === 1 ? active[0].id : active.find((s) => !s.last_list_at || daysAgo(s.last_list_at) > 0)?.id ?? ''
  const known = supplier === NUEVO || active.some((s) => s.id === supplier)

  // Con una lista pegada manda lo que dice la lista. Si no se la reconoce no se elige por nadie:
  // es preferible preguntar a cargarle los precios al proveedor equivocado.
  const source = useDemorado(text, 250)
  const reading = text !== source
  const guess = useMemo(() => (source.trim() && owners.length > 1 ? guessOwner(preparar(source), owners) : null), [source, owners])
  const hinted = looseId && loose?.supplier_id && active.some((s) => s.id === loose.supplier_id) ? loose.supplier_id : null
  const auto = !text.trim() || reading || active.length < 2 ? suggested : guess?.id ?? hinted ?? ''
  const choice = active.length === 0 && !suppliers.isPending ? NUEVO : known ? supplier : auto

  // Al abrir con un proveedor pedido (desde «Sin lista hoy», desde su hoja), queda elegido.
  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) {
      setAiError(null)
      setSheetError(null)
      if ((loose?.id ?? null) !== looseId) {
        // Entra una que ya había llegado (o se vuelve a la hoja vacía): se arranca de cero.
        limpiar()
        setLooseId(loose?.id ?? null)
        if (loose) setText(loose.raw_text)
        setMode('texto')
      }
      if (preset && preset !== choice) {
        setSupplier(preset)
        if (choice) {
          // Lo que había pegado era para otro proveedor: no se arrastra a este.
          setText('')
          setEdits({})
          setAi(null)
        }
      }
    }
  }
  const chosen = choice && choice !== NUEVO ? active.find((s) => s.id === choice) ?? null : null
  const cleanName = newName.trim().replace(/\s+/g, ' ')
  const hasSupplier = choice === NUEVO ? cleanName.length >= 2 : !!chosen
  const listToday = chosen?.last_list_at && daysAgo(chosen.last_list_at) === 0 ? chosen.last_list_at : null

  // Si la lista no aclara la condición, se toma la que ese proveedor suele mandar.
  const usual = useMemo<'new' | 'used'>(() => {
    const mine = (offers.data ?? []).filter((o) => o.supplier_id === choice)
    return mine.length >= 3 && mine.filter((o) => o.condition !== 'new').length / mine.length > 0.6 ? 'used' : 'new'
  }, [offers.data, choice])
  const defaultCondition = condition ?? usual

  // Lo que se entendió, mientras se tipea.
  const parsed = useMemo(
    () => (source.trim() ? parsePriceList(preparar(source), { defaultCondition }) : null),
    [source, defaultCondition],
  )
  const usingAi = ai !== null && ai.source === text
  const filas = useMemo(() => conClave(usingAi && ai ? ai.items : parsed?.items ?? []), [usingAi, ai, parsed])

  const visibles = filas.filter((f) => !edits[f.key]?.removed)
  const removed = filas.length - visibles.length
  const priceOf = (f: Fila) => edits[f.key]?.price ?? f.item.price_usd ?? f.item.price_ars ?? 0
  const listos = visibles.filter((f) => priceOf(f) > 0)
  const dudosos = listos.filter((f) => dudoso(f.item, priceOf(f))).length
  const ignored = usingAi ? [] : parsed?.ignored ?? []
  const sinPrecio = ignored.length + (visibles.length - listos.length)
  const currency = usingAi ? 'USD' : parsed?.stats.currency ?? 'none'

  const onPrice = useCallback((key: string, value: number) => setEdits((e) => ({ ...e, [key]: { ...e[key], price: value } })), [])
  const onRemove = useCallback((key: string) => {
    haptic('soft')
    setEdits((e) => ({ ...e, [key]: { ...e[key], removed: true } }))
  }, [])

  const canSave = mode === 'texto' ? hasSupplier && listos.length > 0 && !reading : hasSupplier && url.trim().length > 0

  function cerrar(next: boolean) {
    if (!next) abort.current?.abort()
    onOpenChange(next)
  }

  function limpiar() {
    setText('')
    setUrl('')
    setEdits({})
    setAi(null)
    setAiError(null)
    setSheetError(null)
    setCondition(null)
    setSupplier('')
    setNewName('')
    setSavedSource(null)
    setLooseId(null)
  }

  /** El proveedor elegido; si es nuevo, se crea recién acá (al guardar). */
  async function resolverProveedor(): Promise<{ id: string; name: string }> {
    if (chosen) return { id: chosen.id, name: chosen.name }
    // Si ya existe uno con ese nombre (aunque esté archivado), es ese.
    const same = all.find((s) => fold(s.name) === fold(cleanName))
    if (same) {
      if (!same.is_active) await updateSupplier(same.id, { is_active: true })
      setSupplier(same.id)
      setNewName('')
      await invalidate(qk.suppliers(orgId))
      return { id: same.id, name: same.name }
    }
    const created = await createSupplier(orgId, { name: cleanName, color: nextSupplierColor(all) })
    // Queda elegido: si lo que sigue falla, reintentar no lo crea dos veces.
    setSupplier(created.id)
    setNewName('')
    await invalidate(qk.suppliers(orgId))
    return { id: created.id, name: created.name }
  }

  async function guardar() {
    if (!canSave || busy) return
    setBusy(true)
    try {
      const items = listos.map((f) => {
        const price = priceOf(f)
        const usd = monedaDe(f.item) === 'USD'
        return { ...f.item, variant_label: nombreDe(f.item), price_usd: usd ? price : null, price_ars: usd ? null : price }
      })
      const { id, name } = await resolverProveedor()
      const held = looseId && loose?.id === looseId ? loose : null
      await ingestPriceList({
        orgId, supplierId: id, items, raw: preparar(text), parser: usingAi ? 'ai' : 'rules',
        ...(held ? { arrived: { at: held.received_at, messageId: held.message_id } } : {}),
      })
      if (held) {
        await settleLooseList(held.id, id)
        // Entró por un puente: ese chat ya queda atado a este proveedor.
        if (held.external_ref) await addSource({ orgId, supplierId: id, kind: 'api', external_ref: held.external_ref, label: held.chat_name ?? 'Puente de WhatsApp' })
      }
      void invalidate(qk.offers(orgId), qk.lists(orgId), qk.suppliers(orgId), qk.looseLists(orgId), qk.sources(orgId))
      haptic('success')
      toast.success(`Lista de ${name} cargada · ${plural(items.length, 'producto', 'productos')}`, {
        description: !guess && active.length > 1 ? 'La próxima la reconocemos sola.' : undefined,
      })
      limpiar()
      onOpenChange(false)
    } catch (err) {
      haptic('warning')
      toast.error('No se pudo guardar la lista', { description: errorMessage(err) })
    } finally {
      setBusy(false)
    }
  }

  async function descartar() {
    if (!looseId || busy) return
    setBusy(true)
    try {
      await settleLooseList(looseId, null)
      void invalidate(qk.looseLists(orgId))
      toast('Descartada')
      limpiar()
      onOpenChange(false)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function conectarPlanilla() {
    if (!canSave || busy) return
    const link = url.trim()
    if (!isSheetUrl(link)) {
      setSheetError('Ese link no es de una planilla de Google. Copialo desde «Compartir» en la planilla.')
      return
    }
    setBusy(true)
    setSheetError(null)
    try {
      const { id, name } = await resolverProveedor()
      const existing = (sources.data ?? []).find((x) => x.supplier_id === id && x.kind === 'sheet' && (x.sheet_url ?? '').trim() === link)
      let sourceId = existing?.id ?? null
      if (existing && !existing.is_active) await updateSource(existing.id, { is_active: true })
      if (!sourceId && savedSource?.supplierId === id) {
        sourceId = savedSource.id
        await updateSource(sourceId, { sheet_url: link })
      }
      if (!sourceId) {
        sourceId = (await addSource({ orgId, supplierId: id, kind: 'sheet', sheet_url: link, label: 'Planilla de Google' })).id
        setSavedSource({ id: sourceId, supplierId: id })
      }
      const result = await syncSheet(sourceId)
      void invalidate(qk.sources(orgId), qk.offers(orgId), qk.lists(orgId), qk.suppliers(orgId))
      if (!result.ok) {
        // El link quedó guardado en el proveedor: se puede corregir el permiso y reintentar.
        haptic('warning')
        setSheetError(result.message ?? 'No pudimos leer la planilla.')
        return
      }
      haptic('success')
      toast.success(
        result.items !== null
          ? `Planilla de ${name} conectada · ${plural(result.items, 'producto', 'productos')}`
          : `Planilla de ${name} conectada`,
        { description: result.items === null ? 'La vamos a leer en unos minutos.' : 'Se vuelve a leer sola cada media hora.' },
      )
      limpiar()
      onOpenChange(false)
    } catch (err) {
      haptic('warning')
      setSheetError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  async function mejorarConIa() {
    if (aiBusy || !text.trim()) return
    const controller = new AbortController()
    abort.current = controller
    const sent = text
    setAiBusy(true)
    setAiError(null)
    try {
      const res = await readListWithAi({
        orgId,
        supplierId: chosen?.id ?? null,
        text: preparar(sent),
        signal: controller.signal,
      })
      if (controller.signal.aborted) return
      if (!res.ok) {
        haptic('warning')
        setAiError({ code: res.code, message: res.message })
      } else if (res.items.length === 0) {
        setAiError({ code: 'vacio', message: 'La IA tampoco encontró productos con precio en ese texto.' })
      } else {
        haptic('success')
        setAi({ source: sent, items: res.items })
        setEdits({})
      }
    } catch (err) {
      if (!controller.signal.aborted) setAiError({ code: 'error', message: errorMessage(err) })
    } finally {
      setAiBusy(false)
    }
  }

  async function pegar() {
    try {
      const clip = await navigator.clipboard.readText()
      if (clip.trim()) {
        setText(clip)
        haptic('tick')
      } else toast.message('No hay texto copiado', { description: 'Copiá la lista en WhatsApp y volvé.' })
    } catch {
      toast.message('Pegala a mano', { description: 'Mantené apretado el cuadro de texto y elegí «Pegar».' })
    }
  }

  const hasText = text.trim().length > 0
  const guessed = guess ? active.find((s) => s.id === guess.id) ?? null : null
  const recognized = !known && !!guess && choice === guess.id
  const todayHint = listToday
    ? `Ya cargaste una lista suya hoy a las ${hora(listToday)}. Los precios que repita se actualizan; lo que no esté en esta se mantiene.`
    : null
  const ownerHint = recognized
    ? guess.by === 'nombre' ? 'La reconocimos: la lista lo nombra.' : 'La reconocimos por el formato: es como las que manda siempre.'
    : hasText && !reading && !choice ? 'No la reconocimos. Elegí de quién es y la próxima la reconocemos sola.' : null
  return (
    <Sheet
      open={open}
      onOpenChange={cerrar}
      title={looseId ? '¿De quién es esta lista?' : 'Cargar lista'}
      description={looseId && loose ? `${loose.chat_name ?? 'Reenviada por WhatsApp'} · ${dateTime(loose.received_at)}` : 'Nada se guarda hasta que lo revisás.'}
      size="lg"
      tall
      footer={
        <Button type="submit" form={formId} size="lg" block loading={busy} disabled={!canSave}>
          {mode === 'texto' ? 'Guardar lista' : 'Conectar planilla'}
        </Button>
      }
    >
      <form
        id={formId}
        ref={formRef}
        className="space-y-3.5"
        onSubmit={(e) => {
          e.preventDefault()
          void (mode === 'texto' ? guardar() : conectarPlanilla())
        }}
      >
        {suppliers.isPending ? (
          <div aria-hidden className="skeleton h-12 lg:h-9" />
        ) : (
          active.length > 0 && (
            <Field
              label="Proveedor"
              hint={[ownerHint, todayHint].filter(Boolean).join(' ') || undefined}
            >
              <Select value={choice} onChange={(e) => setSupplier(e.target.value)}>
                <option value="" disabled>
                  Elegí de quién es la lista
                </option>
                {active.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.last_list_at && daysAgo(s.last_list_at) === 0 ? ' · ya mandó hoy' : ''}
                  </option>
                ))}
                <option value={NUEVO}>Nuevo proveedor…</option>
              </Select>
            </Field>
          )
        )}
        {known && supplier !== NUEVO && guessed && guessed.id !== supplier && (
          <Aviso tone="orange" className="flex items-center gap-3">
            <span className="min-w-0 flex-1">Esta lista parece de {guessed.name}.</span>
            <button type="button" onClick={() => setSupplier(guessed.id)} className="pressable relative shrink-0 font-semibold before:absolute before:-inset-x-3 before:-inset-y-3.5 before:content-['']">
              Cambiar
            </button>
          </Aviso>
        )}
        {choice === NUEVO && (
          <Field label={active.length > 0 ? 'Nombre del proveedor nuevo' : '¿De quién es la lista?'} hint="Se crea al guardar.">
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Tecno Import"
              maxLength={80}
              autoComplete="off"
              autoCapitalize="words"
              autoFocus={active.length > 0}
            />
          </Field>
        )}

        {!looseId && (
          <Segmented<Modo>
            value={mode}
            onChange={setMode}
            options={[
              { value: 'texto', label: 'Texto' },
              { value: 'planilla', label: 'Planilla' },
            ]}
          />
        )}

        {mode === 'texto' ? (
          <div>
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                // Enter es un renglón más; ⌘/Ctrl + Enter guarda.
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault()
                  formRef.current?.requestSubmit()
                }
              }}
              rows={hasText ? 5 : 7}
              placeholder="Pegá acá la lista tal como te llegó por WhatsApp"
              aria-label="La lista del proveedor"
              autoFocus={desktop && choice !== NUEVO}
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
            />
            {!hasText && (
              <div className="mt-2 flex items-center gap-3">
                <p className="min-w-0 flex-1 px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
                  Con títulos, emojis y saludos: lo que no es un precio se ignora solo.
                </p>
                <Button variant="tinted" icon={<ClipboardText size={17} weight="bold" />} onClick={() => void pegar()}>
                  Pegar
                </Button>
              </div>
            )}
            {!hasText && (
              <button
                type="button"
                onClick={() => {
                  cerrar(false)
                  onComunidades()
                }}
                className="pressable mt-4 flex w-full items-center gap-3 rounded-[18px] bg-fill-4 px-4 py-3 text-left lg:rounded-[14px]"
              >
                <ArrowBendUpRight size={22} weight="bold" className="shrink-0 text-sys-green" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] leading-5 font-semibold lg:text-[13.5px]">¿Te llegan por una comunidad o un grupo?</span>
                  <span className="block text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">Reenvialas al WhatsApp del local y se cargan solas.</span>
                </span>
                <CaretRight size={14} weight="bold" className="shrink-0 text-ink-3" />
              </button>
            )}
            {looseId && (
              <button type="button" onClick={() => void descartar()} className="pressable mt-1 flex h-11 items-center px-1 text-[14px] font-medium text-sys-red lg:h-8 lg:text-[13px]">
                No sirve, descartarla
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <Field
              label="Link de la planilla de Google"
              hint="Compartila como «Cualquier persona con el enlace». La leemos ahora y después sola, cada media hora."
            >
              <Input
                type="url"
                inputMode="url"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value)
                  setSheetError(null)
                }}
                placeholder="https://docs.google.com/spreadsheets/d/…"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
              />
            </Field>
            {sheetError && (
              <Aviso tone="orange">
                {sheetError}
                {savedSource && ' El link quedó guardado en el proveedor: corregí lo que haga falta y probá de nuevo.'}
              </Aviso>
            )}
          </div>
        )}
      </form>

      {/* La vista previa va afuera del formulario: Enter en un precio no guarda la lista. */}
      {mode === 'texto' && hasText && (
        <div className="pt-4 pb-3">
          <div className="flex items-center gap-3 px-1">
            <p className="min-w-0 flex-1 text-[15px] leading-5 font-semibold lg:text-[13.5px]">
              {listos.length > 0 ? (
                <>
                  <AnimatedNumber value={listos.length} format={entero} intro />{' '}
                  {listos.length === 1 ? 'producto detectado' : 'productos detectados'}
                </>
              ) : reading ? (
                'Leyendo…'
              ) : (
                'No encontramos productos con precio'
              )}
              {sinPrecio > 0 && (
                <span className="font-normal text-ink-2"> · {plural(sinPrecio, 'línea sin precio', 'líneas sin precio')}</span>
              )}
              {dudosos > 0 && (
                <span className="font-normal" style={tinta('orange')}>
                  {' '}
                  · {dudosos} para revisar
                </span>
              )}
            </p>
            <Button
              variant="tinted"
              size="sm"
              className="h-11 px-4 lg:h-7 lg:px-3"
              icon={<Sparkle size={15} weight="fill" />}
              loading={aiBusy}
              disabled={usingAi}
              onClick={() => void mejorarConIa()}
            >
              Mejorar con IA
            </Button>
          </div>

          {(usingAi || removed > 0) && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
              {usingAi && (
                <span className="flex items-center gap-2">
                  <Pill color="purple">Leída con IA</Pill>
                  <button
                    type="button"
                    className="pressable -my-3.5 py-3.5 font-medium text-tint"
                    onClick={() => {
                      setAi(null)
                      setEdits({})
                    }}
                  >
                    Volver a las reglas
                  </button>
                </span>
              )}
              {removed > 0 && (
                <span className="flex items-center gap-2">
                  {plural(removed, 'renglón sacado', 'renglones sacados')}
                  <button
                    type="button"
                    className="pressable -my-3.5 py-3.5 font-medium text-tint"
                    onClick={() =>
                      setEdits((e) => Object.fromEntries(Object.entries(e).map(([k, v]) => [k, { ...v, removed: false }])))
                    }
                  >
                    Deshacer
                  </button>
                </span>
              )}
            </div>
          )}

          {aiError && (
            <Aviso tone={aiError.code === 'sin_clave' ? 'blue' : 'orange'} className="mt-3">
              {aiError.message}
              {aiError.code === 'sin_clave' && (
                <>
                  {' '}
                  <Link href="/ajustes?s=ia" className="font-semibold underline underline-offset-2">
                    Ir a Ajustes → IA
                  </Link>
                </>
              )}
            </Aviso>
          )}

          {!reading && listos.length === 0 && !aiError && (
            <Aviso tone="orange" className="mt-3">
              Revisá que hayas pegado la lista completa, con sus precios. Si está escrita de una forma rara, probá «Mejorar con IA».
            </Aviso>
          )}

          {visibles.length > 0 && (
            <>
              {!usingAi && (
                <div className="mt-3 flex items-center justify-between gap-3 px-1">
                  <span className="text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">Lo que la lista no aclara es</span>
                  <Segmented
                    className="w-[176px] shrink-0"
                    value={defaultCondition}
                    onChange={setCondition}
                    options={[
                      { value: 'new', label: 'Sellado' },
                      { value: 'used', label: 'Usado' },
                    ]}
                  />
                </div>
              )}
              <Grupo className={cn('mt-3 transition-opacity duration-200', (reading || aiBusy) && 'opacity-50')}>
                {visibles.map((f) => (
                  <FilaPreview key={f.key} fila={f} price={priceOf(f)} onPrice={onPrice} onRemove={onRemove} />
                ))}
              </Grupo>
              {(currency === 'ARS' || currency === 'mixed') && (
                <p className="mt-2 px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
                  Hay precios en pesos: en Precios se comparan convertidos al dólar del día.
                </p>
              )}
            </>
          )}

          {ignored.length > 0 && (
            <details className="group mt-3">
              <summary className="pressable flex h-11 cursor-pointer list-none items-center gap-1 px-1 text-[14px] leading-none font-medium text-tint select-none lg:h-8 lg:text-[13px] [&::-webkit-details-marker]:hidden">
                <CaretRight size={12} weight="bold" className="transition-transform duration-200 ease-[var(--ease-out)] group-open:rotate-90" />
                Ver lo que no se leyó ({ignored.length})
              </summary>
              <div className="rounded-[14px] bg-fill-4 px-3.5 py-3">
                <p className="mb-2 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
                  Títulos, saludos y renglones sin precio. Si acá quedó un producto, probá «Mejorar con IA».
                </p>
                <ul className="space-y-1 text-[13px] leading-[18px] text-ink-3 lg:text-[12px]">
                  {ignored.map((line, i) => (
                    <li key={i} className="break-words">
                      {line}
                    </li>
                  ))}
                </ul>
              </div>
            </details>
          )}
        </div>
      )}
    </Sheet>
  )
}
