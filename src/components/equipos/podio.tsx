'use client'

// El podio de lo más vendido: los equipos parados en su escalón. El alto del
// escalón es la posición y el número, cuántos salieron; del cuarto en adelante,
// en renglones.

import type { DeviceCategory } from '@/lib/domain/devices'
import { guessCategory } from '@/lib/domain/devices'
import { readDevice } from '@/lib/domain/photos'
import { cn, num, usd } from '@/lib/utils'
import { DevicePhoto, DeviceTile } from './device-photo'

export interface TopItem {
  title: string
  units: number
  total_usd: number
}

const MEDAL = ['var(--yellow)', 'var(--gray)', 'var(--brown)']
/** Alto del escalón y del equipo, por puesto. */
const STEP = [74, 52, 36]
const TALL = [132, 116, 106]

function split(title: string): { top: string; rest: string } {
  const d = readDevice(title)
  if (!d) return { top: title, rest: '' }
  const rest = title.replace(/^iphone\s+/i, '').slice(d.model.replace(/^iPhone /, '').length).trim()
  return { top: d.model.replace(/^iPhone (?=\d)/, ''), rest: rest.replace(/(\d)\s*(GB|TB)/i, '$1 $2') }
}

function Escalon({ item, place }: { item: TopItem | undefined; place: number }) {
  if (!item) return <span />
  const d = readDevice(item.title)
  const category = guessCategory(item.title)
  const phone = category === 'iphone' || category === 'android'
  const h = phone ? TALL[place] : 72
  return (
    <div className="flex min-w-0 flex-col items-center" title={item.title}>
      <DevicePhoto
        model={d?.model ?? item.title} color={d?.color} category={category as DeviceCategory} cover view="back" h={h}
        className={cn('relative z-10 w-auto', phone && 'rounded-[16%/8%] shadow-[0_10px_22px_-10px_rgba(0,0,0,0.5)]')}
        // El dibujo de los AirPods trae aire abajo: sin esto flotan sobre el escalón.
        style={{ height: h, marginBottom: category === 'airpods' ? -9 : 0 }}
      />
      <div
        className="flex w-full flex-col items-center justify-center rounded-t-[14px] bg-[linear-gradient(180deg,var(--fill-2),var(--fill-4))]"
        style={{ height: STEP[place], boxShadow: `inset 0 2px 0 ${MEDAL[place]}` }}
      >
        <span className="nums font-rounded text-[24px] leading-7 font-semibold tracking-[-0.02em]">{num(item.units)}</span>
        {place < 2 && <span className="text-[11.5px] leading-[14px] text-ink-2">{item.units === 1 ? 'vendido' : 'vendidos'}</span>}
      </div>
    </div>
  )
}

function Nombre({ item }: { item: TopItem | undefined }) {
  if (!item) return <span />
  const { top, rest } = split(item.title)
  return (
    <div className="min-w-0 px-0.5 pt-2 text-center">
      <p className={cn('text-[14px] leading-[18px] font-semibold lg:text-[13.5px]', rest ? 'truncate' : 'line-clamp-2')}>{top}</p>
      {rest && <p className="truncate text-[12px] leading-4 text-ink-2">{rest}</p>}
      <p className="nums mt-0.5 text-[12.5px] leading-4 text-ink-2">{usd(Number(item.total_usd))}</p>
    </div>
  )
}

export function Podio({ items }: { items: TopItem[] }) {
  const [a, b, c] = items
  const rest = items.slice(3)
  return (
    <>
      {/* Como en un podio: el segundo a la izquierda y el primero en el medio. Los tres comparten piso. */}
      <div className="px-4 pt-5 pb-3.5">
        <div className="grid grid-cols-3 items-end gap-2 border-b border-line">
          <Escalon item={b} place={1} />
          <Escalon item={a} place={0} />
          <Escalon item={c} place={2} />
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Nombre item={b} />
          <Nombre item={a} />
          <Nombre item={c} />
        </div>
      </div>
      {rest.map((t, i) => {
        const d = readDevice(t.title)
        return (
          <div key={t.title} className="flex items-center gap-3 px-4 py-2" style={{ '--row-inset': '92px' } as React.CSSProperties}>
            <span className="nums w-5 shrink-0 text-center font-rounded text-[16px] font-semibold text-ink-3">{i + 4}</span>
            <DeviceTile model={d?.model ?? t.title} color={d?.color} category={guessCategory(t.title)} size={36} />
            <span className="min-w-0 flex-1 truncate text-[15.5px] font-medium lg:text-[14px]">{t.title}</span>
            <span className="nums shrink-0 text-[13px] text-ink-2">{num(t.units)} u.</span>
            <span className="nums w-[84px] shrink-0 text-right text-[15px] font-semibold lg:text-[13.5px]">{usd(Number(t.total_usd))}</span>
          </div>
        )
      })}
    </>
  )
}
