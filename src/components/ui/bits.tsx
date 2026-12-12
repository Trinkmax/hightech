'use client'

// Piezas chicas: avatar, número animado, menú contextual de vidrio, logos.

import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { DropdownMenu } from 'radix-ui'
import { useMotionValueEvent, useSpring } from 'motion/react'
import { InstagramLogo, WhatsappLogo } from '@phosphor-icons/react'
import { cn, hash, initials, num } from '@/lib/utils'

// ── Avatar ───────────────────────────────────────────────────────────────────
const GRADIENTS: [string, string][] = [
  ['#ffb340', '#ff6b4a'],
  ['#5ad27a', '#1fa2a0'],
  ['#62c4ff', '#3f7bff'],
  ['#c58bff', '#7a5cff'],
  ['#ff8fb1', '#ff4d7a'],
  ['#7ee0d0', '#2fa8e0'],
  ['#ffd35a', '#ff9a3c'],
  ['#9aa6b8', '#5d6878'],
]

export function Avatar({
  name, src, size = 48, platform, className, group,
}: {
  name: string | null | undefined
  src?: string | null
  size?: number
  platform?: 'whatsapp' | 'instagram' | null
  className?: string
  group?: boolean
}) {
  const label = name?.trim() || '?'
  const [a, b] = GRADIENTS[hash(label) % GRADIENTS.length]
  const badge = Math.max(15, Math.round(size * 0.36))
  return (
    <span className={cn('relative inline-block shrink-0', className)} style={{ width: size, height: size }}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" loading="lazy" draggable={false} className="size-full rounded-full object-cover" />
      ) : (
        <span
          aria-hidden
          className="grid size-full place-items-center rounded-full font-rounded font-semibold text-white select-none"
          style={{
            background: group ? 'linear-gradient(160deg,#5f5a8f,#2b2a52)' : `linear-gradient(150deg, ${a}, ${b})`,
            fontSize: Math.round(size * 0.38),
            letterSpacing: '-0.02em',
          }}
        >
          {initials(label)}
        </span>
      )}
      {platform && (
        <span
          className="absolute -right-0.5 -bottom-0.5 grid place-items-center rounded-full text-white ring-2 ring-[var(--avatar-ring,var(--canvas))]"
          style={{
            width: badge,
            height: badge,
            background:
              platform === 'whatsapp'
                ? '#25d366'
                : 'radial-gradient(circle at 30% 107%, #fdf497 0%, #fd5949 45%, #d6249f 60%, #285AEB 90%)',
          }}
        >
          {platform === 'whatsapp' ? (
            <WhatsappLogo size={badge * 0.7} weight="fill" />
          ) : (
            <InstagramLogo size={badge * 0.72} weight="bold" />
          )}
        </span>
      )}
    </span>
  )
}

// ── Número que «cuenta» hasta su valor ───────────────────────────────────────
export function AnimatedNumber({
  value, format = num, className, style, intro,
}: {
  value: number
  format?: (n: number) => string
  className?: string
  style?: CSSProperties
  /** Arranca desde cero la primera vez (para los números protagonistas). */
  intro?: boolean
}) {
  const ref = useRef<HTMLSpanElement>(null)
  const spring = useSpring(intro ? 0 : value, { stiffness: 110, damping: 22, mass: 0.9 })

  const target = useRef(value)

  useEffect(() => {
    target.current = value
    spring.set(value)
  }, [spring, value])

  useMotionValueEvent(spring, 'change', (v) => {
    // El resorte tarda en recorrer el último tramo: cuando ya casi llegó se muestra
    // el número final, para que no quede «17.472» un segundo antes de «17.473».
    const goal = target.current
    const close = Math.abs(v - goal) <= Math.max(1, Math.abs(goal) * 0.0005)
    if (ref.current) ref.current.textContent = format(close ? goal : v)
  })

  return (
    <span ref={ref} className={cn('nums', className)} style={style}>
      {format(intro ? 0 : value)}
    </span>
  )
}

// ── Menú contextual (el de iOS 26: vidrio, texto a la izquierda, ícono a la derecha) ──
export function Menu({
  trigger, children, align = 'end', side = 'bottom',
}: {
  trigger: ReactNode
  children: ReactNode
  align?: 'start' | 'center' | 'end'
  side?: 'top' | 'bottom'
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>{trigger}</DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={align}
          side={side}
          sideOffset={8}
          collisionPadding={12}
          className="glass glass-thick z-[88] min-w-[230px] origin-[var(--radix-dropdown-menu-content-transform-origin)] overflow-hidden rounded-[22px] p-1.5 text-ink outline-none data-[state=closed]:animate-[menu-in_0.12s_ease_reverse_both] data-[state=open]:animate-[menu-in_0.2s_var(--ease-out)_both] lg:min-w-[210px] lg:rounded-[16px]"
        >
          {children}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}

export function MenuItem({
  children, icon, onSelect, destructive, disabled, checked,
}: {
  children: ReactNode
  icon?: ReactNode
  onSelect?: () => void
  destructive?: boolean
  disabled?: boolean
  checked?: boolean
}) {
  return (
    <DropdownMenu.Item
      disabled={disabled}
      onSelect={onSelect}
      className={cn(
        'flex h-11 cursor-default items-center gap-3 rounded-[14px] px-3 text-[17px] outline-none select-none data-[disabled]:opacity-40 data-[highlighted]:bg-fill-3 lg:h-8 lg:rounded-[10px] lg:px-2.5 lg:text-[13.5px]',
        destructive && 'text-sys-red',
        checked && 'font-semibold',
      )}
    >
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {icon && <span className={cn('shrink-0', !destructive && 'text-ink-2')}>{icon}</span>}
    </DropdownMenu.Item>
  )
}

export function MenuSeparator() {
  return <DropdownMenu.Separator className="mx-3 my-1.5 h-px bg-line" />
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return <DropdownMenu.Label className="px-3 pt-2 pb-1 text-[12px] leading-4 text-ink-2">{children}</DropdownMenu.Label>
}

// ── Logo de fonOS ────────────────────────────────────────────────────────────
export function Logo({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <span
      className={cn('relative inline-grid shrink-0 place-items-center overflow-hidden text-white', className)}
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.28,
        background: 'linear-gradient(135deg, #3b9bff 0%, #0a62ff 50%, #5a3df5 100%)',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,.45), inset 0 -1px 0 rgba(0,0,0,.18)',
      }}
    >
      <svg viewBox="0 0 512 512" width={size} height={size} aria-hidden>
        {/* un teléfono con su isla: el mismo dibujo del ícono de la app */}
        <rect x="169" y="99" width="174" height="314" rx="50" fill="none" stroke="currentColor" strokeWidth="26" />
        <rect x="223" y="136" width="66" height="22" rx="11" fill="currentColor" />
        <circle cx="256" cy="288" r="35" fill="currentColor" />
      </svg>
      <span aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(120%_80%_at_30%_-10%,rgba(255,255,255,.4),transparent_55%)]" />
    </span>
  )
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('font-rounded text-[19px] leading-none font-bold tracking-[-0.03em]', className)}>
      fon<span className="text-tint">OS</span>
    </span>
  )
}
