'use client'

// Las piezas del alta de stock: el buscador de ofertas de hoy y los campos de
// un equipo y de un accesorio. El estado vive en la hoja (add-stock-sheet).

import { useDeferredValue, useId, useMemo, useState, type CSSProperties } from 'react'
import { ListMagnifyingGlass, PencilSimple } from '@phosphor-icons/react'
import { Button } from '@/components/ui/button'
import { Chips, Pill, Segmented, Stepper } from '@/components/ui/controls'
import { Field, Input, MoneyInput, SearchField, Select, Textarea } from '@/components/ui/field'
import { SkeletonRows } from '@/components/ui/list'
import { useIsDesktop } from '@/components/ui/sheet'
import { ColorStage, DeviceTile, sameColor } from '@/components/equipos/device-photo'
import { useOffers } from '@/lib/data/business'
import { useFxRate } from '@/lib/data/core'
import type { Condition, Offer, StockItem, SupplierBalance } from '@/lib/db/types'
import { guessCategory, type DeviceCategory } from '@/lib/domain/devices'
import { photoOf } from '@/lib/domain/photos'
import { margin, usdToArs } from '@/lib/domain/pricing'
import { ars, cn, matches, plural, usd } from '@/lib/utils'
import { Battery, pctPlain, SupplierTag, Swatch } from './parts'
import { Group, Labeled, TONE_TEXT } from './shared'
import {
  categoryRank, CONDITION_LABEL, modelRank, OWNERSHIP_META, storageGb, tidyImeiInput, type ImeiCheck,
} from './stock-lib'

export interface DeviceDraft {
  step: 'pick' | 'form'
  /** La oferta de proveedor de la que salió (null = cargado a mano). */
  offer: Offer | null
  model: string
  storage: string
  color: string
  condition: Condition
  battery: string
  /** Un IMEI por renglón: cada renglón es una unidad. */
  imeis: string
  supplierId: string
  ownership: 'consignment' | 'own'
  cost: number
  price: number
  /** El precio lo tocó la persona: ya no se recalcula solo con el margen. */
  priceTouched: boolean
}

export interface AccessoryDraft {
  name: string
  category: string
  model: string | null
  variantKey: string | null
  qty: number
  cost: number
  price: number
  priceTouched: boolean
  supplierId: string
  ownership: 'consignment' | 'own'
}

export const emptyDevice = (): DeviceDraft => ({
  step: 'pick', offer: null, model: '', storage: '', color: '', condition: 'new', battery: '', imeis: '', supplierId: '',
  ownership: 'own', cost: 0, price: 0, priceTouched: false,
})

export const emptyAccessory = (): AccessoryDraft => ({
  name: '', category: 'accessory', model: null, variantKey: null, qty: 1, cost: 0, price: 0, priceTouched: false,
  supplierId: '', ownership: 'own',
})

const STORAGES = ['64GB', '128GB', '256GB', '512GB', '1TB'].map((s) => ({ value: s, label: s }))
// Para un equipo cargado a mano del que no hay lista: los colores más comunes.
const COMMON_COLORS = ['Negro', 'Blanco', 'Azul', 'Natural', 'Desierto', 'Rosa', 'Verde', 'Plata']
const OTHER = '__otro'

const offerCost = (o: Offer) => o.price_usd ?? Number.POSITIVE_INFINITY

// ── Elegir de las listas de hoy ──────────────────────────────────────────────
export function OfferPicker({
  suppliers, onPick, onManual,
}: {
  suppliers: Map<string, SupplierBalance>
  onPick: (offer: Offer) => void
  /** A mano; si venía buscando algo, arranca con ese texto como modelo. */
  onManual: (model?: string) => void
}) {
  const desktop = useIsDesktop()
  const offers = useOffers()
  const [q, setQ] = useState('')
  const dq = useDeferredValue(q)
  const searching = dq.trim().length > 0

  const found = useMemo(() => {
    const priced = (offers.data ?? []).filter((o) => o.price_usd !== null || o.price_ars !== null)
    const name = (o: Offer) => o.model ?? o.variant_label
    if (!searching) {
      return priced.sort(
        (a, b) =>
          categoryRank(a.category) - categoryRank(b.category) ||
          modelRank(name(b)) - modelRank(name(a)) ||
          storageGb(a.storage) - storageGb(b.storage) ||
          offerCost(a) - offerCost(b),
      )
    }
    return priced
      .filter((o) =>
        matches(`${o.variant_label} ${o.colors.join(' ')} ${CONDITION_LABEL[o.condition]} ${suppliers.get(o.supplier_id)?.name ?? ''}`, dq),
      )
      // Buscando «17 pro», el 17 Pro va antes que el 17 Pro Max: gana el nombre más corto.
      .sort((a, b) => name(a).length - name(b).length || storageGb(a.storage) - storageGb(b.storage) || offerCost(a) - offerCost(b))
  }, [offers.data, searching, dq, suppliers])

  const shown = found.slice(0, 40)
  const total = offers.data?.length ?? 0

  return (
    <div className="space-y-3">
      <SearchField value={q} onChange={setQ} placeholder="Buscá en las listas: 17 pro 256" autoFocus={desktop} />

      <div className="flex items-end justify-between gap-3 px-1">
        <p className="text-[13px] leading-[18px] font-medium text-ink-2 lg:text-[12px]">
          {searching ? plural(found.length, 'resultado', 'resultados') : 'Elegí de las listas de hoy'}
        </p>
        <button type="button" onClick={() => onManual()} className="pressable -my-3.5 flex items-center gap-1 py-3.5 text-[14px] leading-none font-medium text-tint lg:text-[13px]">
          <PencilSimple size={15} weight="bold" />
          Cargar a mano
        </button>
      </div>

      {offers.isPending ? (
        <Group>
          <SkeletonRows rows={5} avatar={false} />
        </Group>
      ) : shown.length === 0 ? (
        <div className="flex flex-col items-center rounded-[18px] bg-fill-4 px-6 py-9 text-center">
          <ListMagnifyingGlass size={30} className="text-ink-3" />
          <p className="mt-3 text-[16px] leading-[21px] font-semibold lg:text-[14px]">
            {total === 0 ? 'Hoy todavía no hay listas' : `Nada con «${dq.trim()}» en las listas de hoy`}
          </p>
          <p className="mt-1 max-w-[30ch] text-[13px] leading-[18px] text-ink-2">
            {total === 0
              ? 'Cuando un proveedor mande su lista vas a poder elegir el equipo desde acá, con el costo ya cargado.'
              : 'Puede ser un equipo propio o de un proveedor que hoy no mandó lista.'}
          </p>
          <Button variant="tinted" className="mt-4" onClick={() => onManual(total === 0 ? undefined : dq.trim())}>
            Cargar a mano
          </Button>
        </div>
      ) : (
        <>
          <Group>
            {shown.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => onPick(o)}
                className="flex w-full items-center gap-3 px-3 py-2.5 text-left outline-offset-[-2px] transition-colors duration-150 active:bg-fill-3 hoverable:hover:bg-fill-3 lg:py-2"
                style={{ '--row-inset': '66px' } as CSSProperties}
              >
                <DeviceTile model={o.model ?? o.variant_label} color={o.colors[0]} colors={o.colors} category={o.category as DeviceCategory} size={42} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="truncate text-[16px] leading-[21px] font-medium lg:text-[14px] lg:leading-5">{o.variant_label}</span>
                    {o.condition !== 'new' && <Pill color="orange">{CONDITION_LABEL[o.condition]}</Pill>}
                    {!!o.battery && <Battery pct={o.battery} className="text-[12px]" />}
                  </span>
                  <span className="mt-0.5 flex items-center gap-2 text-[13px] leading-[18px] text-ink-2 lg:text-[12px] lg:leading-4">
                    <SupplierTag supplier={suppliers.get(o.supplier_id)} className="shrink-0" />
                    {o.colors.length > 0 && <span className="truncate">{o.colors.join(', ')}</span>}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="nums block text-[16px] leading-[21px] font-semibold lg:text-[14px] lg:leading-5">
                    {o.price_usd !== null ? usd(o.price_usd) : ars(o.price_ars)}
                  </span>
                  <span className="block text-[11.5px] leading-4 text-ink-3">costo</span>
                </span>
              </button>
            ))}
          </Group>
          {found.length > shown.length && (
            <p className="px-1 text-center text-[13px] leading-[18px] text-ink-2">
              Hay {found.length - shown.length} más: escribí el modelo para encontrarlo.
            </p>
          )}
        </>
      )}
    </div>
  )
}

// ── Costo, precio y lo que deja ──────────────────────────────────────────────
function CostAndPrice({
  cost, price, touched, suggested, ownership, units, onCost, onPrice, onSuggested,
}: {
  cost: number
  price: number
  touched: boolean
  /** El precio que sale del costo con el margen de la organización. */
  suggested: number
  ownership: 'consignment' | 'own'
  units: number
  onCost: (v: number) => void
  onPrice: (v: number) => void
  onSuggested: () => void
}) {
  const fx = useFxRate()
  const m = margin(price, cost)
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-3">
        <Field label={ownership === 'consignment' ? 'Costo del proveedor' : 'Costo'}>
          <MoneyInput value={cost} onChange={onCost} />
        </Field>
        <Field label="Precio de venta">
          <MoneyInput value={price} onChange={onPrice} />
        </Field>
      </div>
      {(price > 0 || cost > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
          <p className="nums">
            Margen{' '}
            <span className={cn('font-semibold', m.usd > 0 ? TONE_TEXT.green : m.usd < 0 ? TONE_TEXT.red : 'text-ink')}>{usd(m.usd)}</span>
            {price > 0 && ` (${pctPlain(m.pct)})`}
            {units > 1 && ' por unidad'}
            {fx > 0 && price > 0 && ` · en pesos ${ars(usdToArs(price, fx))}`}
          </p>
          {touched && suggested > 0 && suggested !== price && (
            <button type="button" onClick={onSuggested} className="pressable -my-3 py-3 font-medium text-tint">
              Usar el sugerido: {usd(suggested)}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

function SupplierAndOwnership({
  supplierId, ownership, suppliers, optional, onSupplier, onOwnership,
}: {
  supplierId: string
  ownership: 'consignment' | 'own'
  suppliers: SupplierBalance[]
  optional?: boolean
  onSupplier: (id: string) => void
  onOwnership: (o: 'consignment' | 'own') => void
}) {
  return (
    <>
      <Field label="Proveedor" optional={optional}>
        <Select value={supplierId} onChange={(e) => onSupplier(e.target.value)}>
          <option value="">Sin proveedor</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      </Field>
      {/* Sin proveedor no hay consignación posible: es propio y no se pregunta. */}
      {supplierId && (
        <Labeled label="¿De quién es?" hint={OWNERSHIP_META[ownership].hint}>
          <Segmented
            value={ownership}
            onChange={onOwnership}
            options={[
              { value: 'consignment', label: 'Consignación' },
              { value: 'own', label: 'Propio' },
            ]}
          />
        </Labeled>
      )}
    </>
  )
}

// ── Equipo ───────────────────────────────────────────────────────────────────
export function DeviceFields({
  d, patch, suppliers, supplierMap, colorChoices, models, check, showImeiProblems, suggested, onImeiBlur, onBack, onSupplier,
}: {
  d: DeviceDraft
  patch: (changes: Partial<DeviceDraft>) => void
  suppliers: SupplierBalance[]
  supplierMap: Map<string, SupplierBalance>
  /** Los colores para elegir con un toque (los de la oferta, o los de ese modelo en las listas). */
  colorChoices: string[]
  /** Modelos conocidos, para completar al escribir a mano. */
  models: string[]
  check: ImeiCheck
  showImeiProblems: boolean
  suggested: number
  onImeiBlur: () => void
  onBack: () => void
  onSupplier: (id: string) => void
}) {
  const listId = useId()
  const [otherColor, setOtherColor] = useState(false)
  // De una lista: los colores que ofrece ese proveedor. A mano: los de ese modelo en las listas y, después, los de siempre.
  const choices = d.offer && colorChoices.length > 0
    ? colorChoices
    : [...colorChoices, ...COMMON_COLORS.filter((c) => !colorChoices.includes(c))].slice(0, 9)
  const category = (d.offer?.category ?? guessCategory(d.model)) as DeviceCategory
  // Con fotos de ese modelo, el color se elige tocando el equipo.
  const photo = photoOf(d.model, d.color, { cover: true })
  const known = choices.find((c) => c.toLowerCase() === d.color.trim().toLowerCase() || (!!photo && sameColor(d.model, c, d.color)))
  const typing = otherColor || (!!d.color && !known && !(photo && photoOf(d.model, d.color)?.known))
  const units = Math.max(1, check.imeis.length)
  const used = d.condition === 'used' || d.condition === 'cpo'
  const battery = Number(d.battery)
  const lines = d.imeis.split('\n').length

  return (
    <div className="space-y-5">
      {d.offer ? (
        <div className="flex items-center gap-3 rounded-[18px] bg-fill-4 py-2.5 pr-2 pl-4 lg:rounded-[14px]">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[16px] leading-[21px] font-semibold lg:text-[14px] lg:leading-5">{d.offer.variant_label}</p>
            <p className="mt-0.5 flex items-center gap-2 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
              <SupplierTag supplier={supplierMap.get(d.offer.supplier_id)} />
              <span className="shrink-0">de la lista de hoy</span>
            </p>
          </div>
          <Button variant="plain" className="px-3 lg:px-3" onClick={onBack}>
            Cambiar
          </Button>
        </div>
      ) : (
        <>
          <div>
            <Field label="Modelo">
              <Input
                list={listId}
                value={d.model}
                onChange={(e) => patch({ model: e.target.value })}
                placeholder="iPhone 16 Pro"
                autoCapitalize="words"
                autoComplete="off"
              />
            </Field>
            <datalist id={listId}>
              {models.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            <button type="button" onClick={onBack} className="pressable -mb-2 px-1 py-3.5 text-[13px] leading-none font-medium text-tint lg:text-[12px]">
              Mejor lo elijo de las listas de hoy
            </button>
          </div>
          <Labeled label="Capacidad">
            <Chips value={d.storage} onChange={(v) => patch({ storage: d.storage === v ? '' : v })} options={STORAGES} />
          </Labeled>
        </>
      )}

      <Labeled label="Color">
        {photo && (
          <ColorStage
            model={d.model}
            category={category}
            value={d.color}
            only={d.offer && colorChoices.length > 0 ? colorChoices : undefined}
            onChange={(name) => {
              setOtherColor(false)
              patch({ color: name ?? '' })
            }}
          />
        )}
        {photo && !typing && (
          <button type="button" onClick={() => setOtherColor(true)} className="pressable px-1 pt-2.5 text-[13px] leading-none font-medium text-tint lg:text-[12px]">
            Es otro color
          </button>
        )}
        {!photo && <Chips
          value={typing ? OTHER : known ?? ''}
          onChange={(v) => {
            if (v === OTHER) {
              setOtherColor(true)
              if (known) patch({ color: '' })
            } else {
              setOtherColor(false)
              patch({ color: known === v ? '' : v })
            }
          }}
          options={[
            ...choices.map((c) => ({ value: c, label: c, icon: <Swatch color={c} size={14} /> })),
            { value: OTHER, label: 'Otro…' },
          ]}
        />}
        {typing && (
          <Input
            aria-label="Otro color"
            className="mt-2"
            value={d.color}
            onChange={(e) => patch({ color: e.target.value })}
            placeholder="Escribí el color"
            autoCapitalize="words"
            autoComplete="off"
          />
        )}
      </Labeled>

      <Labeled label="Estado">
        <Segmented
          value={d.condition}
          onChange={(condition) => patch({ condition })}
          options={[
            { value: 'new' as Condition, label: 'Sellado' },
            { value: 'used' as Condition, label: 'Usado' },
            { value: 'openbox' as Condition, label: 'Open box' },
            // «Reacondicionado» sólo aparece si la lista lo trajo así.
            ...(d.condition === 'cpo' ? [{ value: 'cpo' as Condition, label: 'Reacond.' }] : []),
          ]}
        />
      </Labeled>

      {used && (
        <Field label="Batería" error={d.battery && !(battery >= 1 && battery <= 100) ? 'Va de 1 a 100.' : undefined}>
          <span className="flex items-center gap-3">
            <Input
              inputMode="numeric"
              autoComplete="off"
              maxLength={3}
              value={d.battery}
              onChange={(e) => patch({ battery: e.target.value.replace(/\D/g, '') })}
              placeholder="89"
              className="w-24 text-center"
            />
            {battery >= 1 && battery <= 100 ? (
              <Battery pct={battery} className="text-[15px]" />
            ) : (
              <span className="text-[13px] leading-[18px] text-ink-2">El porcentaje que marca Ajustes › Batería.</span>
            )}
          </span>
        </Field>
      )}

      <Field
        label={
          <>
            IMEI
            <span className="nums ml-auto font-normal">
              {check.imeis.length > 0 ? plural(check.imeis.length, 'equipo', 'equipos') : 'Sin IMEI: 1 equipo'}
            </span>
          </>
        }
        error={
          showImeiProblems && check.problems.length > 0
            ? `${check.problems[0]}${check.problems.length > 1 ? ` (y ${check.problems.length - 1} más)` : ''}`
            : undefined
        }
        hint="Un IMEI por renglón: cada renglón es un equipo. Vacío carga uno solo, sin IMEI."
      >
        <Textarea
          rows={Math.min(8, Math.max(3, lines))}
          inputMode="numeric"
          autoComplete="off"
          spellCheck={false}
          value={d.imeis}
          placeholder={'356789104512873\n356789104518266'}
          onChange={(e) => patch({ imeis: tidyImeiInput(e.target.value, d.imeis, e.target.selectionStart === e.target.value.length) })}
          onBlur={onImeiBlur}
          className="font-mono tracking-[-0.01em]"
        />
      </Field>

      <SupplierAndOwnership
        supplierId={d.supplierId}
        ownership={d.ownership}
        suppliers={suppliers}
        onSupplier={onSupplier}
        onOwnership={(ownership) => patch({ ownership })}
      />

      <CostAndPrice
        cost={d.cost}
        price={d.price}
        touched={d.priceTouched}
        suggested={suggested}
        ownership={d.ownership}
        units={units}
        onCost={(cost) => patch({ cost })}
        onPrice={(price) => patch({ price, priceTouched: true })}
        onSuggested={() => patch({ price: suggested, priceTouched: false })}
      />
    </div>
  )
}

// ── Accesorio ────────────────────────────────────────────────────────────────
export function AccessoryFields({
  a, patch, suppliers, accessories, existing, suggested, onRestock, onSupplier,
}: {
  a: AccessoryDraft
  patch: (changes: Partial<AccessoryDraft>) => void
  suppliers: SupplierBalance[]
  /** Los accesorios que ya están en el stock. */
  accessories: StockItem[]
  /** El que se llama igual a lo que se está cargando: se le suma en vez de duplicar. */
  existing: StockItem | null
  suggested: number
  onRestock: (item: StockItem) => void
  onSupplier: (id: string) => void
}) {
  const desktop = useIsDesktop()
  const quick = useMemo(
    () => accessories.filter((x) => (a.name.trim() ? matches(x.title, a.name) : true)).slice(0, 8),
    [accessories, a.name],
  )
  return (
    <div className="space-y-5">
      <div>
        <Field label="Nombre">
          <Input
            value={a.name}
            onChange={(e) => patch({ name: e.target.value, model: null, variantKey: null })}
            placeholder="Cargador 20W original"
            autoComplete="off"
            autoFocus={desktop}
          />
        </Field>
        {existing ? (
          <p className="mt-2 rounded-[14px] bg-[color-mix(in_srgb,var(--tint)_12%,transparent)] px-3.5 py-2.5 text-[13px] leading-[18px] text-ink lg:rounded-[10px] lg:text-[12px]">
            Ya tenés <span className="nums font-semibold">{existing.qty}</span> de «{existing.title}». Lo que cargues se suma a ese renglón.
          </p>
        ) : (
          quick.length > 0 && (
            <div className="mt-2.5">
              <p className="mb-1.5 px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">O reponé uno que ya tenés</p>
              <div className="flex flex-wrap gap-2">
                {quick.map((x) => (
                  <button
                    key={x.id}
                    type="button"
                    onClick={() => onRestock(x)}
                    className="pressable flex h-[34px] max-w-full items-center gap-1.5 rounded-full bg-fill-3 px-3.5 text-[15px] leading-none font-medium text-ink-2 hoverable:hover:text-ink lg:h-8 lg:px-3 lg:text-[13px]"
                  >
                    <span className="truncate">{x.title}</span>
                    <span className="nums opacity-70">{x.qty}</span>
                  </button>
                ))}
              </div>
            </div>
          )
        )}
      </div>

      <Labeled label={existing ? 'Cuántos sumás' : 'Cantidad'}>
        <Stepper value={a.qty} min={1} max={999} onChange={(qty) => patch({ qty })} className="h-12 w-[132px] justify-between lg:h-9 lg:w-[112px]" />
      </Labeled>

      <CostAndPrice
        cost={a.cost}
        price={a.price}
        touched={a.priceTouched}
        suggested={suggested}
        ownership={a.ownership}
        units={a.qty}
        onCost={(cost) => patch({ cost })}
        onPrice={(price) => patch({ price, priceTouched: true })}
        onSuggested={() => patch({ price: suggested, priceTouched: false })}
      />

      {!existing && (
        <SupplierAndOwnership
          supplierId={a.supplierId}
          ownership={a.ownership}
          suppliers={suppliers}
          optional
          onSupplier={onSupplier}
          onOwnership={(ownership) => patch({ ownership })}
        />
      )}
    </div>
  )
}
