'use client'

// Agregar stock. Lo más rápido es elegir el equipo de las listas de hoy: ya trae
// modelo, proveedor y costo, el precio sale con el margen de la organización y
// la pertenencia con lo que se arregló con ese proveedor. Después sólo faltan
// el color y los IMEI: cada renglón es una unidad.
//
// La pantalla monta esta hoja con una `key` nueva en cada apertura: el
// formulario siempre arranca limpio (o con la semilla de «cargar otro color»).

import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/ui/controls'
import { Sheet } from '@/components/ui/sheet'
import { useOrg } from '@/lib/app/providers'
import { useOffers, useStock, useSuppliers } from '@/lib/data/business'
import { useFxRate } from '@/lib/data/core'
import { useStockActions, type NewStockRow } from '@/lib/data/stock-finance'
import type { Offer, StockItem } from '@/lib/db/types'
import { variantKey, type Category } from '@/lib/domain/price-list-parser'
import { arsToUsd, publicPriceUsd } from '@/lib/domain/pricing'
import { haptic } from '@/lib/haptics'
import { errorMessage } from '@/lib/supabase/client'
import { fold, plural } from '@/lib/utils'
import {
  AccessoryFields, DeviceFields, emptyAccessory, emptyDevice, OfferPicker, type AccessoryDraft, type DeviceDraft,
} from './add-stock-forms'
import { ACCESSORY_CATEGORIES, capitalize, checkImeis, composeTitle, guessCategory, modelRank } from './stock-lib'

export interface AddResult {
  message: string
  description?: string
  /** Para seguir con el mismo equipo en otro color: el formulario ya completo, sin color ni IMEI. */
  again: DeviceDraft | null
}

export function AddStockSheet({
  open, onOpenChange, seed, onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  seed: DeviceDraft | null
  onSaved: (result: AddResult) => void
}) {
  const { org } = useOrg()
  const pricing = org.settings.pricing
  const fx = useFxRate()
  const { data: stock } = useStock()
  const { data: supplierRows } = useSuppliers()
  const { data: offers } = useOffers()
  const actions = useStockActions()

  const [tab, setTab] = useState<'device' | 'accessory'>('device')
  const [device, setDevice] = useState<DeviceDraft>(() => seed ?? emptyDevice())
  const [accessory, setAccessory] = useState<AccessoryDraft>(emptyAccessory)
  const [imeiTouched, setImeiTouched] = useState(false)
  const [tried, setTried] = useState(false)
  const [saving, setSaving] = useState(false)
  const top = useRef<HTMLDivElement>(null)

  const suppliers = useMemo(() => supplierRows ?? [], [supplierRows])
  const supplierMap = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers])
  const inStock = useMemo(() => new Set((stock ?? []).flatMap((s) => (s.imei ? [s.imei] : []))), [stock])
  const accessories = useMemo(() => (stock ?? []).filter((s) => s.kind === 'accessory'), [stock])
  const models = useMemo(() => {
    const set = new Set<string>()
    for (const o of offers ?? []) if (o.model && !ACCESSORY_CATEGORIES.includes(o.category)) set.add(o.model)
    for (const s of stock ?? []) if (s.model && s.kind === 'device') set.add(s.model)
    return [...set].sort((a, b) => modelRank(b) - modelRank(a) || a.localeCompare(b, 'es'))
  }, [offers, stock])

  // Al pasar de elegir a completar (o cambiar de pestaña) la hoja vuelve arriba.
  const step = tab === 'device' ? device.step : 'accessory'
  useLayoutEffect(() => {
    top.current?.parentElement?.scrollTo(0, 0)
  }, [step])

  // ── Equipo ─────────────────────────────────────────────────────────────────
  const offer = device.offer
  const dCategory = offer?.category ?? guessCategory(device.model)
  const dModel = (offer ? offer.model ?? offer.variant_label : device.model).trim()
  // Si la lista no separó el modelo, la etiqueta ya trae la capacidad: no se repite.
  const dStorage = (offer ? (offer.model ? offer.storage : null) : device.storage) || null
  const usedLike = device.condition === 'used' || device.condition === 'cpo'
  const battery = Number(device.battery)
  const check = useMemo(() => checkImeis(device.imeis, inStock), [device.imeis, inStock])
  const units = Math.max(1, check.imeis.length)
  const priceFor = (cost: number, d: Pick<DeviceDraft, 'condition' | 'offer' | 'model'>) =>
    publicPriceUsd(cost, { condition: d.condition, category: d.offer?.category ?? guessCategory(d.model) }, pricing)

  const colorChoices = useMemo(() => {
    if (offer) return offer.colors.map(capitalize)
    // A mano: los colores en los que ese modelo aparece hoy en las listas.
    const m = fold(device.model.trim())
    if (!m) return []
    const set = new Set<string>()
    for (const o of offers ?? []) if (fold(o.model ?? '') === m) for (const c of o.colors) set.add(capitalize(c))
    return [...set].slice(0, 8)
  }, [offer, device.model, offers])

  const patchDevice = (changes: Partial<DeviceDraft>) =>
    setDevice((d) => {
      const next = { ...d, ...changes }
      // Mientras nadie toque el precio, sigue al costo con el margen de la organización.
      if (!next.priceTouched && ('cost' in changes || 'condition' in changes)) next.price = priceFor(next.cost, next)
      return next
    })

  const ownershipOf = (supplierId: string) => (supplierId ? supplierMap.get(supplierId)?.default_ownership ?? 'consignment' : 'own')

  const pick = (o: Offer) => {
    haptic('soft')
    const cost = o.price_usd ?? arsToUsd(o.price_ars ?? 0, fx)
    const price = publicPriceUsd(cost, { condition: o.condition, category: o.category }, pricing)
    const ownership = ownershipOf(o.supplier_id)
    // AirPods y accesorios se cuentan por cantidad, aunque vengan en una lista.
    if (ACCESSORY_CATEGORIES.includes(o.category)) {
      setAccessory({
        name: o.variant_label, category: o.category, model: o.model, variantKey: o.variant_key, qty: 1, cost, price,
        priceTouched: false, supplierId: o.supplier_id, ownership,
      })
      setTab('accessory')
      return
    }
    setDevice({
      step: 'form', offer: o, model: o.model ?? o.variant_label, storage: o.storage ?? '',
      color: o.colors.length === 1 ? capitalize(o.colors[0]) : '', condition: o.condition,
      battery: o.battery ? String(o.battery) : '', imeis: '', supplierId: o.supplier_id, ownership, cost, price, priceTouched: false,
    })
  }

  const deviceError =
    !dModel ? 'Escribí el modelo.'
    : check.problems.length > 0 ? 'Revisá los IMEI: hay renglones para corregir.'
    : usedLike && device.battery && !(battery >= 1 && battery <= 100) ? 'La batería va de 1 a 100.'
    : device.ownership === 'consignment' && !device.supplierId ? 'Elegí de qué proveedor es la consignación.'
    : device.ownership === 'consignment' && device.cost <= 0 ? 'Poné el costo: es lo que le vas a deber al proveedor.'
    : device.price <= 0 ? 'Poné el precio de venta.'
    : null

  // ── Accesorio ──────────────────────────────────────────────────────────────
  const findAccessory = (name: string): StockItem | null => {
    const k = fold(name.trim())
    return k ? accessories.find((x) => fold(x.title) === k) ?? null : null
  }
  const existing = findAccessory(accessory.name)
  const aCategory = accessory.variantKey ? accessory.category : guessCategory(accessory.name) === 'airpods' ? 'airpods' : 'accessory'

  const patchAccessory = (changes: Partial<AccessoryDraft>) =>
    setAccessory((a) => {
      const next = { ...a, ...changes }
      if (!next.priceTouched && 'cost' in changes) next.price = publicPriceUsd(next.cost, { condition: 'new', category: aCategory }, pricing)
      // Si escribió el nombre de uno que ya tiene y no cargó números, vienen los de ese.
      if ('name' in changes && next.cost === 0 && next.price === 0) {
        const same = findAccessory(next.name)
        if (same) Object.assign(next, { cost: same.cost_usd, price: same.price_usd, priceTouched: true })
      }
      return next
    })

  const accessoryError =
    !accessory.name.trim() ? 'Escribí el nombre del accesorio.'
    : accessory.price <= 0 ? 'Poné el precio de venta.'
    : !existing && accessory.supplierId && accessory.ownership === 'consignment' && accessory.cost <= 0 ? 'Poné el costo: es lo que le vas a deber al proveedor.'
    : null

  // ── Guardar ────────────────────────────────────────────────────────────────
  const run = async (write: () => Promise<AddResult>) => {
    setSaving(true)
    try {
      const result = await write()
      onSaved(result)
      onOpenChange(false)
    } catch (err) {
      haptic('warning')
      toast.error((err as { code?: string } | null)?.code === '23505' ? 'Uno de esos IMEI ya está cargado en el stock.' : errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const saveDevice = () => {
    setTried(true)
    setImeiTouched(true)
    if (deviceError) return haptic('warning')
    const color = capitalize(device.color) || null
    const title = composeTitle(dModel, dStorage, color)
    const base: NewStockRow = {
      kind: 'device', category: dCategory, title, model: dModel, storage: dStorage, color, condition: device.condition,
      variant_key: offer?.variant_key ?? variantKey(dCategory as Category, dModel, dStorage),
      battery_health: usedLike && battery >= 1 ? battery : null, qty: 1, supplier_id: device.supplierId || null,
      ownership: device.supplierId ? device.ownership : 'own', cost_usd: device.cost, price_usd: device.price,
    }
    const rows = check.imeis.length > 0 ? check.imeis.map((imei) => ({ ...base, imei })) : [base]
    void run(async () => {
      await actions.add(rows)
      return {
        message: rows.length > 1 ? `${rows.length} equipos cargados` : 'Equipo cargado',
        description: title,
        again: { ...device, color: '', battery: '', imeis: '' },
      }
    })
  }

  const saveAccessory = () => {
    setTried(true)
    if (accessoryError) return haptic('warning')
    const name = accessory.name.trim()
    void run(async () => {
      if (existing) {
        // Reponer: se suma al renglón que ya está, no se duplica.
        await actions.update(existing.id, {
          qty: existing.qty + accessory.qty,
          cost_usd: accessory.cost || existing.cost_usd,
          price_usd: accessory.price,
        })
        return { message: `Sumaste ${accessory.qty} a «${existing.title}»`, description: `Ahora hay ${existing.qty + accessory.qty}`, again: null }
      }
      await actions.add([{
        kind: 'accessory', category: aCategory, title: name, model: accessory.model,
        variant_key: accessory.variantKey ?? variantKey('accessory', null, null, name), condition: 'new', qty: accessory.qty,
        supplier_id: accessory.supplierId || null, ownership: accessory.supplierId ? accessory.ownership : 'own',
        cost_usd: accessory.cost, price_usd: accessory.price,
      }])
      return { message: 'Accesorio cargado', description: `${accessory.qty} × ${name}`, again: null }
    })
  }

  const error = tab === 'device' ? deviceError : accessoryError
  const footer =
    step === 'pick' ? undefined : (
      <>
        {tried && error && (
          <p role="alert" className="mb-2.5 text-center text-[13px] leading-[18px] text-sys-red">
            {error}
          </p>
        )}
        <Button block size="lg" loading={saving} onClick={tab === 'device' ? saveDevice : saveAccessory}>
          {tab === 'device'
            ? units > 1 ? `Guardar ${plural(units, 'equipo', 'equipos')}` : 'Guardar equipo'
            : existing ? `Sumar ${plural(accessory.qty, 'unidad', 'unidades')}` : 'Guardar accesorio'}
        </Button>
      </>
    )

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Agregar stock" tall footer={footer}>
      <div ref={top} className="space-y-4 pt-1 pb-3">
        <Segmented
          value={tab}
          onChange={(t) => {
            setTab(t)
            setTried(false)
          }}
          options={[
            { value: 'device', label: 'Equipo' },
            { value: 'accessory', label: 'Accesorio' },
          ]}
        />
        {tab === 'accessory' ? (
          <AccessoryFields
            a={accessory}
            patch={patchAccessory}
            suppliers={suppliers}
            accessories={accessories}
            existing={existing}
            suggested={publicPriceUsd(accessory.cost, { condition: 'new', category: aCategory }, pricing)}
            onRestock={(x) => {
              haptic('soft')
              setAccessory({
                name: x.title, category: x.category, model: x.model, variantKey: x.variant_key, qty: 1, cost: x.cost_usd,
                price: x.price_usd, priceTouched: true, supplierId: x.supplier_id ?? '',
                ownership: x.ownership === 'consignment' ? 'consignment' : 'own',
              })
            }}
            onSupplier={(id) => patchAccessory({ supplierId: id, ownership: ownershipOf(id) })}
          />
        ) : device.step === 'pick' ? (
          <OfferPicker
            suppliers={supplierMap}
            onPick={pick}
            onManual={(model) => {
              setTried(false)
              setDevice({ ...emptyDevice(), step: 'form', model: model ? capitalizeModel(model) : '' })
            }}
          />
        ) : (
          <DeviceFields
            d={device}
            patch={patchDevice}
            suppliers={suppliers}
            supplierMap={supplierMap}
            colorChoices={colorChoices}
            models={models}
            check={check}
            showImeiProblems={imeiTouched || tried}
            suggested={priceFor(device.cost, device)}
            onImeiBlur={() => setImeiTouched(true)}
            onBack={() => {
              setTried(false)
              setImeiTouched(false)
              setDevice(emptyDevice())
            }}
            onSupplier={(id) => patchDevice({ supplierId: id, ownership: ownershipOf(id) })}
          />
        )}
      </div>
    </Sheet>
  )
}

const BRAND_WORDS: Record<string, string> = {
  iphone: 'iPhone', ipad: 'iPad', macbook: 'MacBook', imac: 'iMac', airpods: 'AirPods', apple: 'Apple', watch: 'Watch',
  pro: 'Pro', max: 'Max', plus: 'Plus', air: 'Air', ultra: 'Ultra', mini: 'mini', se: 'SE',
}

/** «17 pro» → «iPhone 17 Pro»: lo que venía buscando, como arranque del modelo a mano. */
function capitalizeModel(text: string): string {
  const out = text.trim().split(/\s+/).map((w) => BRAND_WORDS[w.toLowerCase()] ?? w).join(' ')
  return /^\d{2}\b/.test(out) ? `iPhone ${out}` : out
}
