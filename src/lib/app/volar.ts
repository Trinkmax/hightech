'use client'

// El equipo que se toca viaja hasta el ticket: se ve adónde fue a parar sin
// leer nada. Es un clon que se anima solo con transform (el navegador lo hace
// en la placa) y desaparece; si la persona pidió menos movimiento, no hay vuelo.

/** El lugar donde aterriza (el ticket de la compu o la bolsa de la barra del celular). */
export const TICKET = { 'data-ticket': '' } as const

export function volarAlTicket(from: Element | null | undefined) {
  if (!from || typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const a = from.getBoundingClientRect()
  if (!a.width) return
  const ghost = from.cloneNode(true) as HTMLElement
  // La barra del celular aparece con la primera línea: se la espera dos cuadros.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const target = [...document.querySelectorAll('[data-ticket]')].find((el) => el.getBoundingClientRect().width > 0)
    if (!target) return
    const b = target.getBoundingClientRect()
    const dx = b.left + b.width / 2 - (a.left + a.width / 2)
    const dy = b.top + Math.min(b.height / 2, 40) - (a.top + a.height / 2)
    ghost.removeAttribute('id')
    ghost.setAttribute('aria-hidden', 'true')
    Object.assign(ghost.style, {
      position: 'fixed', left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px`, margin: '0', zIndex: '95',
      pointerEvents: 'none', transform: 'none', willChange: 'transform, opacity',
    })
    document.body.append(ghost)
    const fly = ghost.animate(
      [
        { transform: 'translate(0, 0) scale(1)', opacity: 1 },
        // Un arco corto: sube apenas antes de caer en el ticket.
        { transform: `translate(${dx * 0.52}px, ${dy * 0.52 - Math.min(70, Math.abs(dx) * 0.12 + 24)}px) scale(1.12)`, opacity: 1, offset: 0.46 },
        { transform: `translate(${dx}px, ${dy}px) scale(${Math.min(0.5, 34 / Math.max(a.width, 1))})`, opacity: 0.15 },
      ],
      { duration: 460, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
    )
    const done = () => ghost.remove()
    fly.finished.then(done, done)
    // La bolsa del celular acusa recibo; el ticket de la compu, no (es media pantalla).
    if (b.width < 90) target.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.16)' }, { transform: 'scale(1)' }], { duration: 240, delay: 340, easing: 'ease-out' })
  }))
}
