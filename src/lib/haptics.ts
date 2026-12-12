// Respuesta táctil. Android vibra con la API estándar. Safari de iOS no la
// tiene, pero un <input type="checkbox" switch> hace el «tic» del sistema al
// cambiar: se lo dispara con un label oculto (funciona desde iOS 17.4).

let label: HTMLLabelElement | null = null

function iosTick() {
  if (typeof document === 'undefined') return
  if (!label) {
    label = document.createElement('label')
    label.setAttribute('aria-hidden', 'true')
    label.style.cssText = 'position:fixed;left:-100px;top:-100px;width:1px;height:1px;opacity:0;pointer-events:none'
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.setAttribute('switch', '')
    input.tabIndex = -1
    label.appendChild(input)
    document.body.appendChild(label)
  }
  label.click()
}

const isIOS = () =>
  typeof navigator !== 'undefined' &&
  (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))

export function haptic(kind: 'tick' | 'soft' | 'success' | 'warning' = 'tick') {
  try {
    if (typeof navigator === 'undefined') return
    if ('vibrate' in navigator && !isIOS()) {
      navigator.vibrate(kind === 'success' ? [8, 40, 12] : kind === 'warning' ? [14, 50, 14] : kind === 'soft' ? 4 : 8)
      return
    }
    if (isIOS()) {
      iosTick()
      if (kind === 'success' || kind === 'warning') setTimeout(iosTick, 90)
    }
  } catch {
    // Sin respuesta táctil no pasa nada.
  }
}
