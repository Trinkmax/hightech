'use client'

// Tex, el asistente de IA de studiOS: un globo de diálogo azul en pixel art.
// En fonOS aparece donde actúa la IA: cuando sugiere una respuesta (y habla
// mientras la escribe), cuando tasa un usado, cuando agenda un turno y en los
// estados vacíos. Nunca tapa el trabajo: es chico y se corre.

import { useEffect, useState, type ReactNode } from 'react'
import { useReducedMotion } from 'motion/react'
import { cn } from '@/lib/utils'

export type TexPose = 'saluda' | 'soporte' | 'trofeo' | 'analiza'

const POSE: Record<TexPose, { src: string; ratio: number; alt: string }> = {
  saluda: { src: '/tex/tex.webp', ratio: 360 / 285, alt: 'Tex saludando' },
  soporte: { src: '/tex/tex-soporte.webp', ratio: 360 / 324, alt: 'Tex con auriculares, listo para ayudarte' },
  trofeo: { src: '/tex/tex-trofeo.webp', ratio: 360 / 282, alt: 'Tex con un trofeo' },
  analiza: { src: '/tex/tex-analiza.webp', ratio: 360 / 290, alt: 'Tex con anteojos, mirando números' },
}

const FACE = ['/tex/tex-habla-1.webp', '/tex/tex-habla-2.webp', '/tex/tex-habla-3.webp']
const FACE_RATIO = 360 / 256

/**
 * La cara de Tex (el globo). Mientras `talking`, abre y cierra la boca; quieto,
 * parpadea de vez en cuando. Las tres imágenes están siempre cargadas: cambiar
 * de cuadro es cambiar cuál se ve, sin parpadeos.
 */
export function TexFace({ size = 20, talking = false, className, label }: { size?: number; talking?: boolean; className?: string; label?: string }) {
  const still = useReducedMotion() ?? false
  const [frame, setFrame] = useState(0)

  useEffect(() => {
    if (still) return
    if (talking) {
      const t = setInterval(() => setFrame((f) => (f === 2 ? 0 : 2)), 150)
      return () => {
        clearInterval(t)
        setFrame(0)
      }
    }
    let blink: ReturnType<typeof setTimeout> | undefined
    const t = setInterval(() => {
      if (Math.random() < 0.07) {
        setFrame(1)
        blink = setTimeout(() => setFrame(0), 140)
      }
    }, 260)
    return () => {
      clearInterval(t)
      clearTimeout(blink)
    }
  }, [talking, still])

  const width = Math.round(size * FACE_RATIO)
  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn('relative inline-block shrink-0 align-middle', className)}
      style={{ width, height: size }}
    >
      {FACE.map((src, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={src}
          src={src}
          alt=""
          draggable={false}
          width={width}
          height={size}
          className="tex-img absolute inset-0 size-full object-contain"
          style={{ opacity: (still ? 0 : frame) === i ? 1 : 0 }}
        />
      ))}
    </span>
  )
}

/** Tex de cuerpo entero, con su pose. Flota apenas (salvo con «reducir movimiento»). */
export function Tex({ pose = 'saluda', size = 96, className, idle = true, decorative }: { pose?: TexPose; size?: number; className?: string; idle?: boolean; decorative?: boolean }) {
  const p = POSE[pose]
  return (
    <span className={cn('tex-pop relative inline-block shrink-0', idle && 'tex-float', className)} style={{ width: Math.round(size * p.ratio), height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={p.src} alt={decorative ? '' : p.alt} aria-hidden={decorative || undefined} draggable={false} className="tex-img size-full object-contain" />
    </span>
  )
}

/** «Tex» con su carita: la firma de lo que hace la IA («Tex sugiere», «Tex tasó»). */
export function TexTag({ children, talking, className }: { children: ReactNode; talking?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5', className)}>
      <TexFace size={13} talking={talking} />
      <span>{children}</span>
    </span>
  )
}

/**
 * Tex dice algo: la mascota y un globo con el texto. Para estados vacíos,
 * celebraciones y consejos cortos. El globo es una superficie del sistema, con
 * una colita escalonada como el pixel art de Tex.
 */
export function TexSays({
  pose = 'saluda', size = 72, children, action, className, align = 'left',
}: {
  pose?: TexPose
  size?: number
  children: ReactNode
  action?: ReactNode
  className?: string
  align?: 'left' | 'center'
}) {
  return (
    <div className={cn('flex items-end gap-2.5', align === 'center' && 'flex-col items-center gap-3 text-center', className)}>
      <Tex pose={pose} size={size} decorative />
      <div className={cn('tex-bubble relative min-w-0 rounded-[20px] bg-surface px-4 py-3 text-[15px] leading-5 text-ink shadow-[0_8px_28px_-16px_rgba(0,0,0,0.45),0_0_0_0.5px_var(--line)] lg:text-[13.5px] lg:leading-[18px]', align === 'center' ? 'tex-bubble-top' : 'tex-bubble-left mb-3')}>
        {children}
        {action && <div className="mt-2.5">{action}</div>}
      </div>
    </div>
  )
}
