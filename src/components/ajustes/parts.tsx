'use client'

// Las piezas que comparten las hojas de Ajustes. Todas se arman con el kit y
// sus tokens; existen porque dentro de una hoja hacen falta cosas que la lista
// de la pantalla no necesita: grupos que se despeguen del fondo de la hoja,
// volver atrás sin cerrar, filas con interruptor que además se abren, campos
// para secretos y cajas para copiar.

import {
  useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode,
} from 'react'
import { motion, useReducedMotion } from 'motion/react'
import {
  CaretLeft, Check, CheckCircle, Copy, Eye, EyeSlash, Info, LockSimple, Warning, X, type Icon,
} from '@phosphor-icons/react'
import { toast } from 'sonner'
import { findSecret, useSecrets, useSettingsActions } from '@/lib/data/settings'
import { haptic } from '@/lib/haptics'
import { errorMessage } from '@/lib/supabase/client'
import { cn, fold } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/controls'
import { Input } from '@/components/ui/field'
import { Row, SkeletonRows } from '@/components/ui/list'
import { Confirm } from '@/components/ui/sheet'
import { useAction } from './forms'
import { dayMonth } from './labels'

/** Lo que recibe cada hoja de Ajustes. Se monta de cero cada vez que se abre. */
export interface SectionProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** En la compu, las hojas con vistas adentro mantienen el alto: pasar de la lista al editor no las hace saltar. */
export const NAV_SHEET = 'lg:h-[min(86dvh,660px)]'

// ── Navegar dentro de la hoja ────────────────────────────────────────────────
/** «Atrás», gemelo del botón de cerrar del kit, con la zona táctil agrandada a 44 px. */
export function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Atrás"
      className="pressable relative grid size-[30px] shrink-0 place-items-center rounded-full bg-fill-3 text-ink-2 before:absolute before:-inset-[7px] before:content-[''] hoverable:hover:bg-fill-2"
    >
      <CaretLeft size={15} weight="bold" />
    </button>
  )
}

/** El primer ancestro que scrollea (el cuerpo de la hoja del kit). */
function scrollerOf(start: HTMLElement | null): HTMLElement | null {
  for (let el = start?.parentElement ?? null; el && el !== document.body; el = el.parentElement) {
    const overflow = getComputedStyle(el).overflowY
    if (overflow === 'auto' || overflow === 'scroll') return el
  }
  return null
}

/**
 * El contenido de una vista dentro de la hoja. Al cambiar de vista entra
 * deslizándose desde el lado que corresponde (más adentro: desde la derecha;
 * atrás: desde la izquierda) y el scroll acompaña.
 */
export function Pane({ id, depth, children, className }: { id: string; depth: number; children: ReactNode; className?: string }) {
  // De qué vista venimos: se deriva al renderizar, sin efectos.
  const [nav, setNav] = useState({ id, depth, from: depth, dir: 0 })
  if (nav.id !== id) setNav({ id, depth, from: nav.depth, dir: depth >= nav.depth ? 1 : -1 })
  const ref = useRef<HTMLDivElement>(null)
  const still = useReducedMotion()
  // Por dónde iba el scroll de la vista que se ve, y dónde quedó cada una al entrar más adentro.
  const here = useRef(0)
  const left = useRef<number[]>([])

  useEffect(() => {
    const scroller = scrollerOf(ref.current)
    if (!scroller) return
    const note = () => {
      here.current = scroller.scrollTop
    }
    scroller.addEventListener('scroll', note, { passive: true })
    return () => scroller.removeEventListener('scroll', note)
  }, [])

  // Como en iOS: al entrar a un detalle se arranca arriba; al volver, la lista
  // está donde se la dejó.
  useLayoutEffect(() => {
    if (nav.dir === 0) return
    const scroller = scrollerOf(ref.current)
    if (!scroller) return
    if (nav.dir > 0) {
      left.current[nav.from] = here.current
      scroller.scrollTop = 0
    } else {
      scroller.scrollTop = left.current[nav.depth] ?? 0
    }
    here.current = scroller.scrollTop
  }, [nav.id, nav.dir, nav.depth, nav.from])

  return (
    // El recorte evita que el deslizamiento asome una barra de scroll horizontal;
    // el margen negativo le deja lugar al aro de foco de los campos.
    <div ref={ref} className="-mx-1 overflow-x-clip px-1">
      <motion.div
        key={nav.id}
        initial={nav.dir === 0 || still ? false : { opacity: 0, x: 26 * nav.dir }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }}
        className={cn('space-y-5 pt-1 pb-4', className)}
      >
        {children}
      </motion.div>
    </div>
  )
}

// ── Grupos y avisos ──────────────────────────────────────────────────────────
/**
 * Un grupo de filas dentro de una hoja. La hoja ya es una superficie, así que
 * la tarjeta va un tono más arriba (como las listas agrupadas de iOS sobre una
 * hoja) y el título es el encabezado chico en mayúsculas.
 */
export function Group({
  title, footer, children, className,
}: {
  title?: ReactNode
  footer?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cn('min-w-0', className)}>
      {title && <h3 className="t-section mb-2 px-4">{title}</h3>}
      <div className="rows overflow-hidden rounded-[22px] bg-surface-2">{children}</div>
      {footer && <p className="mt-2 px-4 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">{footer}</p>}
    </section>
  )
}

/** Texto que puede ocupar más de un renglón adentro de una fila del kit (que corta con «…»). */
export function Wrap({ children }: { children: ReactNode }) {
  return <span className="whitespace-normal">{children}</span>
}

/**
 * El valor de la derecha de una fila. En una pantalla angosta el título y el
 * valor comparten el renglón y el valor no cede: si es largo, corta el título.
 * Por eso ahí va la versión mínima y, donde hay lugar, la frase entera.
 */
export function Short({ mobile, children }: { mobile: ReactNode; children: ReactNode }) {
  return (
    <>
      <span className="sm:hidden">{mobile}</span>
      <span className="hidden sm:inline">{children}</span>
    </>
  )
}

/** Un estado dicho con un punto de color; el texto se ve donde hay lugar y siempre lo lee el lector de pantalla. */
export function StatusDot({ color, children }: { color: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: `var(--${color})` }} />
      <span className="sr-only sm:not-sr-only">{children}</span>
    </span>
  )
}

const TONES: Record<'info' | 'warn' | 'ok' | 'lock', [color: string, icon: Icon]> = {
  info: ['blue', Info],
  warn: ['orange', Warning],
  ok: ['green', CheckCircle],
  lock: ['gray', LockSimple],
}

/** Un aviso corto: explica algo o advierte. El color va en el fondo y el ícono; el texto, siempre legible. */
export function Note({
  tone = 'info', title, children, className,
}: {
  tone?: keyof typeof TONES
  title?: ReactNode
  children?: ReactNode
  className?: string
}) {
  const [color, IconCmp] = TONES[tone]
  return (
    <div
      role={tone === 'warn' ? 'alert' : 'note'}
      className={cn('flex gap-2.5 rounded-[16px] px-3.5 py-3 text-[14px] leading-[19px] lg:text-[13px] lg:leading-[18px]', className)}
      style={{ background: `color-mix(in srgb, var(--${color}) 13%, transparent)` }}
    >
      <IconCmp size={18} weight="fill" className="mt-px shrink-0" style={{ color: `var(--${color})` }} />
      <div className="min-w-0 flex-1 text-ink">
        {title && <p className="font-semibold">{title}</p>}
        {children}
      </div>
    </div>
  )
}

/** La línea que ve un vendedor: puede mirar, no cambiar. */
export function ReadOnlyNote({ children }: { children?: ReactNode }) {
  return <Note tone="lock">{children ?? 'Sólo el dueño o un administrador puede cambiar esto.'}</Note>
}

export function LoadError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  return (
    <Note tone="warn" title="No pudimos cargar esto">
      {errorMessage(error)}{' '}
      <button
        type="button"
        onClick={onRetry}
        className="pressable relative font-semibold text-tint before:absolute before:-inset-x-2 before:-inset-y-[13px] before:content-['']"
      >
        Reintentar
      </button>
    </Note>
  )
}

export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="rounded-[22px] bg-surface-2 py-1">
      <SkeletonRows rows={rows} avatar={false} />
    </div>
  )
}

// ── Formularios ──────────────────────────────────────────────────────────────
/**
 * Los campos de un editor. Bloqueado (vendedores), todo lo de adentro queda
 * deshabilitado de una: campos, interruptores, segmentados y botones.
 */
export function Fields({ locked, children, className }: { locked?: boolean; children: ReactNode; className?: string }) {
  return (
    <fieldset
      disabled={locked}
      className={cn('m-0 min-w-0 space-y-5 border-0 p-0', locked && '[&_[role=tablist]]:opacity-55', className)}
    >
      {children}
    </fieldset>
  )
}

/**
 * Etiqueta arriba de un control compuesto (segmentado, chips, colores). El
 * Field del kit es un <label>: tocar el texto «apretaría» el primer botón de
 * adentro. Esto se ve igual pero es un grupo.
 */
export function Labeled({
  label, hint, error, optional, children, className,
}: {
  label?: ReactNode
  hint?: ReactNode
  error?: ReactNode
  optional?: boolean
  children: ReactNode
  className?: string
}) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={label ? id : undefined} className={cn('min-w-0', className)}>
      {label && (
        <p id={id} className="mb-1.5 flex items-baseline gap-1.5 px-1 text-[13px] leading-[18px] font-medium text-ink-2 lg:text-[12px]">
          {label}
          {optional && <span className="font-normal text-ink-3">opcional</span>}
        </p>
      )}
      {children}
      {error ? (
        <p className="mt-1.5 px-1 text-[13px] leading-[18px] text-sys-red lg:text-[12px]">{error}</p>
      ) : (
        hint && <p className="mt-1.5 px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">{hint}</p>
      )}
    </div>
  )
}

/** El botón principal de la hoja: va en el pie y manda el formulario (también con Enter). */
export function SaveButton({
  form, busy, disabled, children = 'Guardar',
}: {
  form: string
  busy?: boolean
  disabled?: boolean
  children?: ReactNode
}) {
  return (
    <Button type="submit" form={form} size="lg" block loading={busy} disabled={disabled}>
      {children}
    </Button>
  )
}

/** Palabras sueltas: se escribe y con Enter (o coma) queda la pastilla; tocarla la saca. */
export function ChipInput({
  value, onChange, placeholder, disabled,
}: {
  value: string[]
  onChange: (next: string[]) => void
  placeholder?: string
  disabled?: boolean
}) {
  const [text, setText] = useState('')

  const add = (raw: string) => {
    const seen = new Set(value.map(fold))
    const next = [...value]
    for (const part of raw.split(',')) {
      const word = part.trim().replace(/\s+/g, ' ')
      if (!word || seen.has(fold(word))) continue
      seen.add(fold(word))
      next.push(word)
    }
    if (next.length !== value.length) onChange(next)
    setText('')
  }

  return (
    <div
      className={cn(
        'flex min-h-12 flex-wrap items-center gap-1.5 rounded-[14px] bg-fill-3 px-2 py-2 transition-[box-shadow,background-color] duration-200 focus-within:bg-fill-4 focus-within:shadow-[0_0_0_2px_color-mix(in_srgb,var(--tint)_65%,transparent)] lg:min-h-9 lg:rounded-[10px] lg:py-1.5',
        disabled && 'opacity-50',
      )}
    >
      {value.map((word) => (
        <button
          key={word}
          type="button"
          disabled={disabled}
          aria-label={`Quitar «${word}»`}
          onClick={() => {
            haptic('soft')
            onChange(value.filter((w) => w !== word))
          }}
          className="pressable relative inline-flex h-8 max-w-full animate-pop items-center gap-1.5 rounded-full bg-surface pr-2 pl-3 text-[15px] leading-none font-medium text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)] before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-[''] lg:h-6 lg:text-[13px]"
        >
          <span className="truncate">{word}</span>
          <X size={12} weight="bold" className="shrink-0 text-ink-3" />
        </button>
      ))}
      <input
        value={text}
        disabled={disabled}
        placeholder={value.length ? '' : placeholder}
        enterKeyHint="done"
        autoComplete="off"
        autoCapitalize="none"
        onChange={(e) => (e.target.value.includes(',') ? add(e.target.value) : setText(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            // Enter acá suma la palabra: no manda el formulario.
            e.preventDefault()
            add(text)
          } else if (e.key === 'Backspace' && !text && value.length) {
            onChange(value.slice(0, -1))
          }
        }}
        // Lo que quedó escrito sin Enter también cuenta.
        onBlur={() => add(text)}
        className="h-8 min-w-[9ch] flex-1 bg-transparent px-2 text-ink outline-none placeholder:text-ink-3 lg:h-6 lg:text-[14px]"
      />
    </div>
  )
}

// ── Filas ────────────────────────────────────────────────────────────────────
/**
 * Una fila con interruptor que además se abre (un plan, una promo, una
 * automatización). La Row del kit es un botón entero y no puede llevar otro
 * botón adentro: acá el texto abre y el interruptor va al lado.
 */
export function ToggleRow({
  icon, title, subtitle, meta, checked, onToggle, onOpen, disabled, toggleLabel,
}: {
  icon?: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  meta?: ReactNode
  checked: boolean
  onToggle: (on: boolean) => void
  onOpen?: () => void
  disabled?: boolean
  toggleLabel: string
}) {
  const text = (
    <>
      {icon && <span className="flex shrink-0 items-center">{icon}</span>}
      <span className="min-w-0 flex-1 py-[11px] lg:py-2">
        <span className="block truncate text-[17px] leading-[22px] lg:text-[14px] lg:leading-5">{title}</span>
        {subtitle && (
          <span className="mt-px block text-[14px] leading-[19px] text-ink-2 lg:text-[12.5px] lg:leading-[17px]">{subtitle}</span>
        )}
        {meta && <span className="nums mt-0.5 block text-[12.5px] leading-4 text-ink-3 lg:text-[11.5px]">{meta}</span>}
      </span>
    </>
  )
  const area = 'flex min-w-0 flex-1 items-center gap-3 self-stretch pl-4 text-left'
  return (
    <div
      className="flex min-h-[48px] items-center gap-3 pr-4 transition-colors duration-150 has-[>button:first-child:active]:bg-fill-4 lg:min-h-[40px] hoverable:has-[>button:first-child:hover]:bg-fill-4"
      style={{ '--row-inset': `${icon ? 58 : 16}px` } as CSSProperties}
    >
      {onOpen ? (
        <button type="button" onClick={onOpen} className={cn(area, 'outline-offset-[-2px]')}>
          {text}
        </button>
      ) : (
        <div className={area}>{text}</div>
      )}
      <Switch checked={checked} onChange={onToggle} disabled={disabled} label={toggleLabel} />
    </div>
  )
}

/** La última fila de una lista: «Agregar…», en el color de acento (como «Añadir cuenta» en iOS). */
export function AddRow({ label, onClick, icon }: { label: string; onClick: () => void; icon?: ReactNode }) {
  return <Row icon={icon} title={<span className="font-medium text-tint">{label}</span>} onClick={onClick} chevron={false} />
}

/** Lo destructivo va al final del editor, solo y en rojo. */
export function DeleteRow({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Group>
      <Row destructive title={label} onClick={onClick} chevron={false} />
    </Group>
  )
}

// ── Copiar ───────────────────────────────────────────────────────────────────
function legacyCopy(text: string) {
  // Dentro de una hoja el foco está atrapado: el campo temporal va adentro.
  const host = document.activeElement?.closest('[role="dialog"]') ?? document.body
  const el = document.createElement('textarea')
  el.value = text
  el.setAttribute('readonly', '')
  el.style.cssText = 'position:fixed;left:-999px;top:0;opacity:0'
  host.appendChild(el)
  el.select()
  const ok = document.execCommand('copy')
  el.remove()
  if (!ok) throw new Error('copy')
}

export async function copyText(text: string, ok = 'Copiado'): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text)
    else legacyCopy(text)
  } catch {
    try {
      legacyCopy(text)
    } catch {
      toast.error('No se pudo copiar. Mantené apretado el texto y copialo a mano.')
      return false
    }
  }
  haptic('success')
  toast.success(ok)
  return true
}

/** Un texto para llevarse a otro lado (una URL, un ejemplo): se lee, se selecciona y se copia con un toque. */
export function CopyBox({ value, label, copied = 'Copiado', pre }: { value: string; label: string; copied?: string; pre?: boolean }) {
  const [done, setDone] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  return (
    <div className="flex items-start gap-1 rounded-[14px] bg-fill-3 py-1.5 pr-1.5 pl-4 lg:rounded-[10px] lg:pl-3">
      <code
        className={cn(
          'min-w-0 flex-1 py-2 font-mono text-[13px] leading-[19px] text-ink select-all lg:text-[12px] lg:leading-[17px]',
          pre ? 'overflow-x-auto whitespace-pre' : 'break-all',
        )}
      >
        {value}
      </code>
      <button
        type="button"
        aria-label={label}
        title={label}
        onClick={async () => {
          if (!(await copyText(value, copied))) return
          setDone(true)
          clearTimeout(timer.current)
          timer.current = setTimeout(() => setDone(false), 1600)
        }}
        className="pressable grid size-11 shrink-0 place-items-center rounded-full text-tint hoverable:hover:bg-fill-4 lg:size-8"
      >
        {done ? <Check size={18} weight="bold" className="animate-pop text-sys-green" /> : <Copy size={18} />}
      </button>
    </div>
  )
}

// ── Secretos ─────────────────────────────────────────────────────────────────
/**
 * El campo de un secreto (un token, una clave). Lo guardado NUNCA vuelve: sólo
 * se muestra la pista («•••• 4f2a · guardado el 12/12»). Lo que se escribe vive
 * en el estado de quien lo usa hasta guardar, y ahí se borra.
 *
 * Es un campo de texto enmascarado y no type="password": así el navegador no
 * ofrece guardarlo (ni pisa) como si fuera la contraseña de la cuenta.
 */
export function SecretField({
  label, name, value, onChange, help, placeholder = 'Pegalo acá', disabled, reveal, error, action, onRemoved,
}: {
  label: ReactNode
  /** El nombre del secreto en la base: «anthropic_api_key», «channel:<id>:token». */
  name: string
  value: string
  onChange: (v: string) => void
  help?: ReactNode
  placeholder?: string
  disabled?: boolean
  /** Lo recién generado se muestra sí o sí: hay que poder copiarlo. */
  reveal?: boolean
  error?: ReactNode
  /** Un botón al lado del campo («Generar»). */
  action?: ReactNode
  /** Después de quitar lo guardado (un canal sin token deja de estar conectado). */
  onRemoved?: () => unknown
}) {
  const id = useId()
  const secrets = useSecrets()
  const { saveSecret } = useSettingsActions()
  const { busy, run } = useAction()
  const [peek, setPeek] = useState(false)
  const [asking, setAsking] = useState(false)
  const saved = findSecret(secrets.data, name)
  const visible = reveal || peek

  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block px-1 text-[13px] leading-[18px] font-medium text-ink-2 lg:text-[12px]">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <span className="relative block min-w-0 flex-1">
          <Input
            id={id}
            type="text"
            value={value}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value)}
            placeholder={saved ? 'Pegá uno nuevo para reemplazarlo' : placeholder}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            data-1p-ignore
            data-lpignore="true"
            data-bwignore
            data-form-type="other"
            className={cn('pr-12 font-mono text-[15px] lg:pr-10 lg:text-[13px]', !visible && value && '[-webkit-text-security:disc]')}
          />
          {value && !reveal && (
            <button
              type="button"
              aria-label={peek ? 'Ocultar' : 'Mostrar lo que escribiste'}
              aria-pressed={peek}
              onClick={() => setPeek((p) => !p)}
              className="pressable absolute top-1/2 right-0.5 grid size-11 -translate-y-1/2 place-items-center rounded-full text-ink-3 lg:size-8"
            >
              {peek ? <EyeSlash size={18} /> : <Eye size={18} />}
            </button>
          )}
        </span>
        {action}
      </div>
      {error ? (
        <p className="mt-1.5 px-1 text-[13px] leading-[18px] text-sys-red lg:text-[12px]">{error}</p>
      ) : secrets.isPending ? (
        <span aria-hidden className="skeleton mt-2 ml-1 block h-3 w-40" />
      ) : (
        saved && (
          <p className="mt-1.5 flex items-center gap-1.5 px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">
            <CheckCircle size={14} weight="fill" className="shrink-0 text-sys-green" />
            <span className="nums min-w-0 truncate">
              {(saved.hint ?? '••••').replace(/^(•+)(?=[^•\s])/, '$1 ')} · guardado el {dayMonth(saved.updated_at)}
            </span>
            {!disabled && (
              <button
                type="button"
                onClick={() => setAsking(true)}
                className="pressable relative ml-auto shrink-0 font-medium text-sys-red before:absolute before:-inset-x-2 before:-inset-y-[13px] before:content-['']"
              >
                Quitar
              </button>
            )}
          </p>
        )
      )}
      {help && <p className="mt-1.5 px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">{help}</p>}
      <Confirm
        open={asking}
        onOpenChange={setAsking}
        title="¿Quitar lo guardado?"
        message="Se borra de fonOS y lo que dependa de esto deja de funcionar hasta que cargues uno nuevo."
        confirmLabel="Quitar"
        destructive
        loading={busy}
        onConfirm={async () => {
          await run(async () => {
            await saveSecret(name, '')
            await onRemoved?.()
          }, 'Listo, lo quitamos')
          setAsking(false)
        }}
      />
    </div>
  )
}
