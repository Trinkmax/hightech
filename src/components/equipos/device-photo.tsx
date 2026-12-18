'use client'

// La foto real de un equipo (o su dibujo, si de ese modelo no hay foto) y las
// formas de mostrarla:
//  · DevicePhoto — la foto sola, recortada, del tamaño que haga falta;
//  · DeviceThumb — un equipo chiquito y entero, para una línea o una pastilla;
//  · DeviceTile  — la bandeja de las listas: asoma la mitad de arriba del
//    equipo, que es donde se lo reconoce (la cámara dice el modelo; el resto,
//    el color);
//  · PhoneFan    — un abanico con los colores de un modelo; se toca uno y pasa
//    adelante;
//  · ColorStage / ColorPhones — elegir el color tocando el equipo, no leyendo
//    una lista (en un escenario o en una fila).

import { memo, useState, type CSSProperties } from 'react'
import { swatch } from '@/lib/domain/colors'
import { luminance, type ArtSpec } from '@/lib/domain/device-art'
import { guessCategory } from '@/lib/domain/devices'
import { hueOf, modelColors, photoOf, photoPath, photoRatio, photoSrcSet, readDevice, toneOf, type PhotoView } from '@/lib/domain/photos'
import { haptic } from '@/lib/haptics'
import { cn } from '@/lib/utils'
import { DeviceArt } from './device-art'

interface DeviceProps {
  model?: string | null
  color?: string | null
  category?: ArtSpec['category']
}

/**
 * La foto, sin fondo. `h` es el alto con que se ve (px de pantalla): con eso el
 * navegador baja el archivo justo. Si no hay foto (o no cargó), el dibujo.
 */
export const DevicePhoto = memo(function DevicePhoto({
  model, color, category, view = 'duo', h, cover, className, style, label, eager,
}: DeviceProps & {
  view?: PhotoView
  h: number
  /** Sin color: el de presentación del modelo en vez de uno neutro. */
  cover?: boolean
  className?: string
  style?: CSSProperties
  label?: string
  /** Arriba de todo: no esperar a que esté a la vista. */
  eager?: boolean
}) {
  const photo = photoOf(model, color, { cover })
  const src = photo ? photoPath(photo, view, 's') : null
  const [failed, setFailed] = useState<string | null>(null)
  const alt = label ?? [model, color].filter(Boolean).join(' ')
  if (!photo || !src || failed === src) {
    return <DeviceArt spec={{ model, category, color: swatch(color), view: view === 'front' ? 'front' : 'back' }} className={className} style={style} label={alt} />
  }
  const w = Math.round(h * photoRatio(photo, view))
  return (
    // Archivos propios, ya en sus tres tamaños: el optimizador de Next no suma nada.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      srcSet={photoSrcSet(photo, view)}
      sizes={`${w}px`}
      width={w}
      height={Math.round(h)}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
      onError={() => setFailed(src)}
      className={cn('block select-none', className)}
      style={style}
    />
  )
})

const PX: [RegExp, number][] = [[/\bh-\[(\d+)px\]/, 1], [/\bh-(\d+(?:\.5)?)\b/, 4]]

/** Un equipo chiquito y entero, de atrás y en su color. El alto va en la clase (`h-10`). */
export function DeviceThumb({ model, color, category, className, view = 'back', cover }: DeviceProps & { className?: string; view?: 'back' | 'front'; cover?: boolean }) {
  const hit = PX.map(([re, k]) => Number(re.exec(className ?? '')?.[1] ?? 0) * k).find((n) => n > 0)
  return <DevicePhoto model={model} color={color} category={category} view={view} h={hit ?? 40} cover={cover} className={cn('h-10 w-auto object-contain', className)} label={model ?? undefined} />
}

// ── Fondos ───────────────────────────────────────────────────────────────────
/** El tono para un fondo: los equipos negros se apoyan sobre un gris, si no se pierden. */
export function stageTone(model?: string | null, color?: string | null): string {
  const tone = toneOf(model, color) ?? photoOf(model, color, { cover: true })?.tone ?? '#8e8e93'
  return luminance(tone) < 0.09 ? '#8e8e93' : tone
}

/** El escenario de un equipo en grande: la luz de su color, cayendo desde arriba. */
export const stageBackground = (tone: string): string =>
  `radial-gradient(120% 90% at 50% 0%, color-mix(in srgb, ${tone} 38%, transparent), transparent 72%), var(--fill-4)`

const isPhone = (model?: string | null, category?: string | null) =>
  category === 'iphone' || category === 'android' || (!category && !!model && ['iphone', 'android'].includes(guessCategory(model)))

/**
 * La bandeja: el equipo asoma desde abajo, como en su caja. En 44 px se
 * distinguen el modelo (por la cámara) y el color; un teléfono entero en ese
 * lugar sería una rayita. Lo que no es un teléfono va entero.
 */
export const DeviceTile = memo(function DeviceTile({
  model, color, colors, category, size = 44, cover, className,
}: DeviceProps & {
  /** Viene en varios colores: asoman hasta tres. */
  colors?: string[]
  size?: number
  cover?: boolean
  className?: string
}) {
  const phone = isPhone(model, category)
  const several = phone && colors && colors.length > 1
    ? colors.filter((c, i) => photoOf(model, c)?.known !== false && colors.findIndex((x) => sameColor(model, x, c)) === i).slice(0, 3)
    : []
  if (several.length > 1) return <ManyTile model={model} colors={several} category={category} size={size} className={className} />
  const tone = stageTone(model, color)
  const photo = photoOf(model, color, { cover })
  const folded = !!photo && photo.ratio.back === null
  // Sin saber el color, la foto va apagada: es «un 16 Pro», no «el negro».
  const vague = !!photo && !photo.known && !cover
  return (
    <span
      className={cn('relative block shrink-0 overflow-hidden', className)}
      style={{
        width: size, height: size, borderRadius: size * 0.27,
        background: `linear-gradient(170deg, color-mix(in srgb, ${tone} 34%, var(--surface-2)), color-mix(in srgb, ${tone} 14%, var(--surface-2)))`,
        boxShadow: 'inset 0 0 0 0.5px var(--line)',
      }}
    >
      {phone && !folded ? (
        <DevicePhoto
          model={model} color={color} category={category} view="back" h={size * 1.52} cover={cover} label=""
          className={cn('absolute left-1/2 h-auto max-w-none -translate-x-1/2 rounded-t-[17%]', vague && 'opacity-70 grayscale')}
          style={{ top: size * 0.14, width: size * 0.74, boxShadow: `0 ${size * 0.03}px ${size * 0.16}px rgba(0,0,0,0.28)` }}
        />
      ) : (
        <DevicePhoto
          model={model} color={color} category={category} view="duo" h={size * 0.72} cover={cover} label=""
          className="absolute inset-0 m-auto h-auto max-h-[74%] w-auto max-w-[80%]"
        />
      )}
    </span>
  )
})

/** La bandeja de algo que sólo guarda su título («iPhone 15 Pro 256GB Natural», «Funda MagSafe»). */
export function TitleTile({ title, color, size, className }: { title: string; color?: string | null; size?: number; className?: string }) {
  const d = readDevice(title)
  return <DeviceTile model={d?.model ?? title} color={color ?? d?.color} category={guessCategory(title)} size={size} className={className} />
}

/** Lo que se llevó en una venta: el primero, y cuántos más. */
export function SoldTile({ titles, size = 46, className }: { titles: string[]; size?: number; className?: string }) {
  return (
    <span className={cn('relative block shrink-0', className)}>
      <TitleTile title={titles[0] ?? ''} size={size} />
      {titles.length > 1 && (
        <span className="nums absolute -right-1.5 -bottom-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-ink px-1 text-[11px] leading-none font-semibold text-canvas ring-2 ring-surface">+{titles.length - 1}</span>
      )}
    </span>
  )
}

/** Varios colores en la misma bandeja: el primero adelante, los otros asomando a los costados. */
function ManyTile({ model, colors, category, size, className }: DeviceProps & { colors: string[]; size: number; className?: string }) {
  const w = size * (colors.length > 2 ? 0.46 : 0.52)
  const step = (size * 0.86 - w) / (colors.length - 1)
  const start = size * 0.07
  return (
    <span
      className={cn('relative block shrink-0 overflow-hidden', className)}
      style={{ width: size, height: size, borderRadius: size * 0.27, background: 'var(--fill-3)', boxShadow: 'inset 0 0 0 0.5px var(--line)' }}
    >
      {colors.map((c, i) => (
        <DevicePhoto
          key={c} model={model} color={c} category={category} view="back" h={w * 2.06} label=""
          className="absolute h-auto max-w-none rounded-t-[17%]"
          style={{ left: start + i * step, top: size * (0.17 + i * 0.035), width: w, zIndex: colors.length - i, boxShadow: `0 0 ${size * 0.1}px rgba(0,0,0,0.3)` }}
        />
      ))}
    </span>
  )
}

// ── El abanico ───────────────────────────────────────────────────────────────
export interface FanItem {
  key: string
  model?: string | null
  color?: string | null
  category?: ArtSpec['category']
  label?: string
  /** De ese color no hay en el local: va apagado. */
  dim?: boolean
}

/**
 * Los colores de un modelo, parados uno detrás de otro como en la foto de
 * familia de Apple. El elegido queda adelante; los demás se acomodan a los
 * costados. Se reparte solo en el ancho que haya (unidades de contenedor).
 */
export function PhoneFan({
  items, active, onPick, h, className, eager,
}: {
  items: FanItem[]
  active?: string | null
  onPick?: (key: string) => void
  /** Alto de cada equipo, en px. */
  h: number
  className?: string
  eager?: boolean
}) {
  const n = items.length
  const found = items.findIndex((i) => i.key === active)
  // Sin elegir ninguno, quedan todos parejos (el del medio adelante).
  const at = found >= 0 ? found : (n - 1) / 2
  const pw = h * 0.49
  return (
    <div className={cn('relative w-full [container-type:inline-size]', className)} style={{ height: h * 1.06 }}>
      {items.map((it, i) => {
        const away = Math.round(Math.abs(i - at))
        const on = i === found
        // El paso entre equipos: suelto si hay lugar; si no, lo que entre.
        const step = n > 1 ? `min(${pw * 0.74}px, calc((100cqw - ${pw * 1.06}px) / ${n - 1}))` : '0px'
        const body = (
          <DevicePhoto
            model={it.model} color={it.color} category={it.category} view="back" h={h} eager={eager} label={it.label}
            className="h-full w-auto rounded-[16%/8%] transition-[filter] duration-300"
            style={{
              boxShadow: on ? '0 14px 30px -10px rgba(0,0,0,0.5)' : '0 8px 18px -8px rgba(0,0,0,0.45)',
              // Los de atrás, apenas en sombra; los que no están en el local, apagados (nunca transparentes: se vería el de atrás).
              filter: it.dim ? `saturate(0.85) brightness(${on ? 0.92 : 0.68})` : on || found < 0 ? undefined : `brightness(${1 - Math.min(0.16, away * 0.06)})`,
            }}
          />
        )
        const style: CSSProperties = {
          height: h, zIndex: 20 - away, left: `calc(50% + (${i - (n - 1) / 2}) * ${step})`,
          transform: `translateX(-50%) scale(${on ? 1 : found < 0 ? 0.95 : Math.max(0.86, 0.95 - away * 0.025)})`,
        }
        const cls = 'absolute bottom-0 origin-bottom transition-transform duration-300 ease-[var(--ease-out)]'
        if (!onPick) return <span key={it.key} className={cls} style={style}>{body}</span>
        return (
          <button
            key={it.key}
            type="button"
            aria-pressed={on}
            aria-label={it.label}
            title={it.label}
            onClick={(e) => { e.stopPropagation(); haptic('soft'); onPick(it.key) }}
            className={cls}
            style={style}
          >
            {body}
          </button>
        )
      })}
    </div>
  )
}

// ── Elegir el color ──────────────────────────────────────────────────────────
/** ¿Son el mismo color en ese modelo? («Azul» y «Azul profundo» en un 17 Pro) */
export function sameColor(model: string | null | undefined, a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  if (a.trim().toLowerCase() === b.trim().toLowerCase()) return true
  const pa = photoOf(model, a)
  const pb = photoOf(model, b)
  return pa && pb ? pa.known && pb.known && pa.color === pb.color : hueOf(a) !== null && hueOf(a) === hueOf(b)
}

/** Los colores para elegir: los que ofrece un proveedor (con los nombres que usa él) o todos los del modelo. */
const colorNames = (model: string | null | undefined, only?: string[]) => (only?.length ? only : modelColors(model).map((c) => c.name))

/**
 * El escenario donde se elige el color: el abanico del modelo, con la luz del
 * que está adelante y su nombre abajo. Es el mismo gesto en toda la app.
 */
export function ColorStage({
  model, category, value, onChange, only, h = 150, hint = 'Elegí el color', className,
}: {
  model: string | null | undefined
  category?: ArtSpec['category']
  value: string | null
  onChange: (name: string | null) => void
  only?: string[]
  h?: number
  hint?: string
  className?: string
}) {
  const names = colorNames(model, only)
  const active = names.find((n) => sameColor(model, n, value)) ?? null
  if (!names.length) return null
  return (
    <div className={cn('overflow-hidden rounded-[22px] px-4 pt-5 pb-3 lg:rounded-[18px]', className)} style={{ background: stageBackground(stageTone(model, active ?? names[0])) }}>
      <PhoneFan
        h={h}
        eager
        active={active}
        onPick={(key) => onChange(key === active ? null : key)}
        items={names.map((name) => ({ key: name, model, color: name, category, label: name }))}
      />
      <p key={active ?? '-'} className={cn('mt-3 animate-fade text-center text-[15px] leading-5 lg:text-[13.5px]', active ? 'font-semibold' : 'text-ink-2')}>{active ?? hint}</p>
    </div>
  )
}

/**
 * Los colores de un modelo, como equipos para tocar. `only`: los que ofrece un
 * proveedor (con los nombres que usa él); si no, todos los del modelo.
 * Devuelve null si no hay ninguno para mostrar (se escribe a mano).
 */
export function ColorPhones({
  model, category, value, onChange, only, className,
}: {
  model: string | null | undefined
  category?: ArtSpec['category']
  value: string | null
  /** El nombre elegido, o null si se tocó el que ya estaba. */
  onChange: (name: string | null) => void
  only?: string[]
  className?: string
}) {
  const names = colorNames(model, only)
  if (!names.length) return null
  return (
    <div role="group" aria-label="Color" className={cn('no-scrollbar -mx-4 flex snap-x scroll-px-4 gap-1.5 overflow-x-auto px-4 py-0.5 lg:-mx-1 lg:flex-wrap lg:px-1', className)}>
      {names.map((name) => {
        const on = sameColor(model, name, value)
        return (
          <button
            key={name}
            type="button"
            aria-pressed={on}
            onClick={() => { haptic('soft'); onChange(on ? null : name) }}
            className={cn(
              'pressable group flex w-[70px] shrink-0 snap-start flex-col items-center gap-1.5 rounded-[16px] px-0.5 pt-2 pb-1.5 text-center transition-[background-color,box-shadow] duration-200',
              on ? 'bg-surface shadow-[0_0_0_2px_var(--tint)]' : 'bg-fill-4 hoverable:hover:bg-fill-3',
            )}
          >
            <DevicePhoto
              model={model} color={name} category={category} view="back" h={64} label=""
              className={cn('h-[64px] w-auto rounded-[16%/8%] shadow-[0_6px_14px_-6px_rgba(0,0,0,0.4)] transition-transform duration-200 ease-[var(--ease-out)]', on ? '-translate-y-0.5 scale-[1.04]' : value ? 'opacity-80' : '')}
            />
            <span className={cn('line-clamp-2 flex min-h-[26px] items-center text-[11.5px] leading-[13px]', on ? 'font-semibold text-ink' : 'font-medium text-ink-2')}>{name.replace(/^Titanio (color )?/, '').replace(/^./, (c) => c.toUpperCase())}</span>
          </button>
        )
      })}
    </div>
  )
}
