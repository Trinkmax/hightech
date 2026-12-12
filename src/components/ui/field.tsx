'use client'

import {
  forwardRef, useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import { CaretUpDown, MagnifyingGlass, XCircle } from '@phosphor-icons/react'
import { cn, num, parseMoney } from '@/lib/utils'

const BOX =
  'w-full rounded-[14px] bg-fill-3 px-4 text-ink outline-none transition-[box-shadow,background-color] duration-200 placeholder:text-ink-3 focus:bg-fill-4 focus:shadow-[0_0_0_2px_color-mix(in_srgb,var(--tint)_65%,transparent)] disabled:opacity-50 lg:rounded-[10px] lg:px-3'

export function Field({
  label, hint, error, children, className, optional,
}: {
  label?: ReactNode
  hint?: ReactNode
  error?: ReactNode
  children: ReactNode
  className?: string
  optional?: boolean
}) {
  return (
    <label className={cn('block min-w-0', className)}>
      {label && (
        <span className="mb-1.5 flex items-baseline gap-1.5 px-1 text-[13px] leading-[18px] font-medium text-ink-2 lg:text-[12px]">
          {label}
          {optional && <span className="font-normal text-ink-3">opcional</span>}
        </span>
      )}
      {children}
      {error ? (
        <span className="mt-1.5 block px-1 text-[13px] leading-[18px] text-sys-red lg:text-[12px]">{error}</span>
      ) : (
        hint && <span className="mt-1.5 block px-1 text-[13px] leading-[18px] text-ink-2 lg:text-[12px]">{hint}</span>
      )}
    </label>
  )
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...rest },
  ref,
) {
  return <input ref={ref} className={cn(BOX, 'h-12 lg:h-9 lg:text-[14px]', className)} {...rest} />
})

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, rows = 3, ...rest }, ref) {
    return (
      <textarea
        ref={ref}
        rows={rows}
        className={cn(BOX, 'resize-none py-3 leading-[22px] lg:py-2 lg:text-[14px] lg:leading-5', className)}
        {...rest}
      />
    )
  },
)

export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { className, children, ...rest },
  ref,
) {
  return (
    <span className="relative block">
      <select
        ref={ref}
        className={cn(BOX, 'h-12 appearance-none pr-10 lg:h-9 lg:text-[14px]', className)}
        {...rest}
      >
        {children}
      </select>
      <CaretUpDown size={15} weight="bold" className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-ink-3" />
    </span>
  )
})

/** Un monto: se tipea libre («1250», «1.250», «1250,5») y al salir se ordena. */
export function MoneyInput({
  value, onChange, currency = 'USD', placeholder = '0', className, autoFocus, big, disabled, onEnter,
}: {
  value: number
  onChange: (v: number) => void
  currency?: string
  placeholder?: string
  className?: string
  autoFocus?: boolean
  big?: boolean
  disabled?: boolean
  onEnter?: () => void
}) {
  const [text, setText] = useState(value ? num(value) : '')
  const focused = useRef(false)

  // Si el valor cambia desde afuera (otro campo lo recalcula), se refleja.
  useEffect(() => {
    if (!focused.current) setText(value ? num(value) : '')
  }, [value])

  return (
    <span
      className={cn(
        'flex items-center gap-2 rounded-[14px] bg-fill-3 px-4 transition-[box-shadow,background-color] duration-200 focus-within:bg-fill-4 focus-within:shadow-[0_0_0_2px_color-mix(in_srgb,var(--tint)_65%,transparent)] lg:rounded-[10px] lg:px-3',
        big ? 'h-16 lg:h-14' : 'h-12 lg:h-9',
        disabled && 'opacity-50',
        className,
      )}
    >
      <span className={cn('shrink-0 font-medium text-ink-2', big ? 'text-[17px]' : 'text-[15px] lg:text-[13px]')}>
        {currency === 'ARS' ? '$' : currency}
      </span>
      <input
        inputMode="decimal"
        autoComplete="off"
        autoFocus={autoFocus}
        disabled={disabled}
        value={text}
        placeholder={placeholder}
        onFocus={(e) => {
          focused.current = true
          e.currentTarget.select()
        }}
        onBlur={() => {
          focused.current = false
          setText(value ? num(value) : '')
        }}
        onChange={(e) => {
          const t = e.target.value.replace(/[^\d.,]/g, '')
          setText(t)
          onChange(parseMoney(t))
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onEnter?.()
        }}
        className={cn(
          'nums min-w-0 flex-1 bg-transparent text-right font-rounded font-semibold text-ink outline-none placeholder:text-ink-4',
          big ? 'text-[30px] tracking-[-0.02em]' : 'text-[17px] lg:text-[14px]',
        )}
      />
    </span>
  )
}

/** El buscador de iOS: pastilla gris con lupa y una «x» para limpiar. */
export function SearchField({
  value, onChange, placeholder = 'Buscar', className, autoFocus, tone, right,
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  className?: string
  autoFocus?: boolean
  tone?: 'wa'
  right?: ReactNode
}) {
  return (
    <span
      className={cn(
        'flex h-10 items-center gap-2 rounded-full px-3.5 transition-shadow duration-200 focus-within:shadow-[0_0_0_2px_color-mix(in_srgb,var(--tint)_50%,transparent)] lg:h-8 lg:px-3',
        tone === 'wa' ? 'bg-wa-field' : 'bg-fill-3',
        className,
      )}
    >
      <MagnifyingGlass size={17} weight="bold" className="shrink-0 text-ink-3" />
      <input
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        autoFocus={autoFocus}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="min-w-0 flex-1 bg-transparent text-[17px] text-ink outline-none placeholder:text-ink-3 lg:text-[14px] [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button type="button" aria-label="Borrar" onClick={() => onChange('')} className="pressable -mr-1 shrink-0 text-ink-3">
          <XCircle size={18} weight="fill" />
        </button>
      )}
      {right}
    </span>
  )
}
