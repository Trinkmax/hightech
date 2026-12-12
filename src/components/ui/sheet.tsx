'use client'

// La hoja de iOS 26. En el celular sube desde abajo, flota separada de los
// bordes con las esquinas bien redondas y se arrastra para cerrar (vaul). En la
// compu es una hoja centrada que aparece con un «pop» corto (Radix Dialog).

import { useSyncExternalStore, type ReactNode } from 'react'
import { Dialog } from 'radix-ui'
import { Drawer } from 'vaul'
import { X } from '@phosphor-icons/react'
import { cn } from '@/lib/utils'

function subscribe(cb: () => void) {
  const mq = window.matchMedia('(min-width: 1024px)')
  mq.addEventListener('change', cb)
  return () => mq.removeEventListener('change', cb)
}

export function useIsDesktop() {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia('(min-width: 1024px)').matches,
    () => false,
  )
}

export interface SheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  /** Acciones fijas abajo (el botón principal). */
  footer?: ReactNode
  /** A la izquierda del título (por ejemplo «Atrás»). */
  leading?: ReactNode
  children: ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl'
  /** Sin relleno: para listas a sangre. */
  flush?: boolean
  /** La hoja ocupa casi toda la pantalla en el celular. */
  tall?: boolean
  className?: string
}

const WIDTHS = { sm: 'lg:w-[400px]', md: 'lg:w-[500px]', lg: 'lg:w-[640px]', xl: 'lg:w-[860px]' }

function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Cerrar"
      className="pressable grid size-[30px] shrink-0 place-items-center rounded-full bg-fill-3 text-ink-2 hoverable:hover:bg-fill-2"
    >
      <X size={15} weight="bold" />
    </button>
  )
}

export function Sheet({
  open, onOpenChange, title, description, footer, leading, children, size = 'md', flush, tall, className,
}: SheetProps) {
  const desktop = useIsDesktop()

  if (desktop) {
    return (
      <Dialog.Root open={open} onOpenChange={onOpenChange}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[80] bg-[var(--scrim)] data-[state=closed]:animate-[fade_0.16s_ease_reverse_both] data-[state=open]:animate-[fade_0.2s_ease_both]" />
          <Dialog.Content
            aria-describedby={undefined}
            className={cn(
              'fixed top-1/2 left-1/2 z-[81] flex max-h-[min(86dvh,860px)] w-[92vw] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[28px] bg-surface text-ink shadow-[0_40px_100px_-20px_rgba(0,0,0,0.55),0_0_0_0.5px_var(--line)] outline-none',
              'data-[state=open]:animate-[sheet-pop_0.26s_var(--ease-out)_both] data-[state=closed]:animate-[sheet-pop_0.14s_ease_reverse_both]',
              WIDTHS[size],
              className,
            )}
          >
            <header className="flex shrink-0 items-center gap-3 px-6 pt-5 pb-3">
              {leading}
              <div className="min-w-0 flex-1">
                <Dialog.Title className="t-title3 truncate">{title}</Dialog.Title>
                {description && <p className="mt-0.5 text-[13px] leading-[18px] text-ink-2">{description}</p>}
              </div>
              <CloseButton onClick={() => onOpenChange(false)} />
            </header>
            <div className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain', !flush && 'px-6 pb-6')}>{children}</div>
            {footer && <footer className="shrink-0 border-t border-line bg-surface px-6 py-4">{footer}</footer>}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    )
  }

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange} repositionInputs={false}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-[80] bg-[var(--scrim)]" />
        <Drawer.Content
          aria-describedby={undefined}
          className={cn(
            'fixed inset-x-0 bottom-0 z-[81] flex flex-col rounded-t-[36px] bg-surface text-ink outline-none',
            'shadow-[0_-12px_50px_-12px_rgba(0,0,0,0.45),inset_0_0.5px_0_0_var(--glass-top)]',
            tall ? 'h-[94dvh]' : 'max-h-[94dvh]',
            className,
          )}
        >
          <div aria-hidden className="mx-auto mt-[7px] h-[5px] w-9 shrink-0 rounded-full bg-ink-4" />
          <header className="flex shrink-0 items-center gap-3 px-5 pt-3 pb-2">
            {leading}
            <div className="min-w-0 flex-1">
              <Drawer.Title className="t-title3 truncate">{title}</Drawer.Title>
              {description && <p className="mt-0.5 text-[14px] leading-[19px] text-ink-2">{description}</p>}
            </div>
            <CloseButton onClick={() => onOpenChange(false)} />
          </header>
          <div
            className={cn(
              'min-h-0 flex-1 overflow-y-auto overscroll-contain',
              !flush && 'px-4',
              !footer && 'pb-[max(20px,env(safe-area-inset-bottom))]',
            )}
          >
            {children}
          </div>
          {footer && (
            <footer className="shrink-0 px-4 pt-3 pb-[max(14px,env(safe-area-inset-bottom))]">{footer}</footer>
          )}
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  )
}

/** Confirmación corta (la alerta de iOS): título, texto y dos botones. */
export function Confirm({
  open, onOpenChange, title, message, confirmLabel = 'Confirmar', cancelLabel = 'Cancelar', destructive, onConfirm, loading,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  message?: ReactNode
  confirmLabel?: string
  /** Cuando la acción misma es «cancelar» algo, el botón de no hacer nada se llama distinto. */
  cancelLabel?: string
  destructive?: boolean
  onConfirm: () => void
  loading?: boolean
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-[var(--scrim)] data-[state=open]:animate-[fade_0.2s_ease_both]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="glass glass-thick fixed top-1/2 left-1/2 z-[91] w-[min(300px,86vw)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-[28px] text-center outline-none data-[state=open]:animate-[sheet-pop_0.24s_var(--ease-out)_both]"
        >
          <div className="px-5 pt-5 pb-4">
            <Dialog.Title className="t-headline">{title}</Dialog.Title>
            {message && <div className="mt-1 text-[13px] leading-[18px] text-ink-2">{message}</div>}
          </div>
          <div className="grid grid-cols-2 gap-2 px-3 pb-3">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="pressable h-11 rounded-full bg-fill-3 text-[16px] font-medium text-ink lg:h-9 lg:text-[14px]"
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={onConfirm}
              className={cn(
                'pressable h-11 rounded-full text-[16px] font-semibold disabled:opacity-50 lg:h-9 lg:text-[14px]',
                destructive ? 'bg-sys-red text-white' : 'bg-tint text-on-tint',
              )}
            >
              {confirmLabel}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
