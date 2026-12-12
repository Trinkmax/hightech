'use client'

// Ajustes → Apariencia: lo que es de ESTE dispositivo y no de la organización.
// El tema (lo comparte con «Más») y la refracción del lente de la barra de
// abajo, que se guarda en localStorage y la barra lee al cargar.

import { useEffect, useRef, useState } from 'react'
import { useTheme, type ThemeChoice } from '@/lib/app/providers'
import { THEME_KEY } from '@/lib/app/theme'
import { Segmented, Switch } from '@/components/ui/controls'
import { Row } from '@/components/ui/list'
import { Sheet } from '@/components/ui/sheet'
import { THEME_OPTIONS } from './labels'
import { Group, Labeled, Wrap, type SectionProps } from './parts'

export interface ThemeProps {
  theme: ThemeChoice
  setTheme: (next: ThemeChoice) => void
}

/**
 * El tema elegido, al día. useTheme lo guarda por componente y las pantallas
 * quedan vivas (escondidas) al navegar: si se cambió en otra, al volver a ésta
 * se relee lo guardado para que el selector no muestre una elección vieja.
 */
export function useThemeChoice(): ThemeProps {
  const { theme, setTheme } = useTheme()
  const shown = useRef(theme)
  useEffect(() => {
    shown.current = theme
  }, [theme])

  // Corre al entrar y cada vez que la pantalla vuelve a mostrarse (no en cada
  // cambio: si el navegador no deja guardar, la elección igual tiene que quedar).
  useEffect(() => {
    try {
      const v = localStorage.getItem(THEME_KEY)
      const saved: ThemeChoice = v === 'light' || v === 'dark' ? v : 'system'
      if (saved !== shown.current) setTheme(saved)
    } catch {
      // sin acceso a lo guardado no hay nada que releer
    }
  }, [setTheme])

  return { theme, setTheme }
}

export function ThemePicker({ theme, setTheme, className }: ThemeProps & { className?: string }) {
  return <Segmented<ThemeChoice> value={theme} onChange={setTheme} options={[...THEME_OPTIONS]} className={className} />
}

// 'fonos-lens-fx': '1' la fuerza prendida, '0' apagada y sin valor decide el
// navegador (ver tab-bar.tsx: en Safari y iOS arranca apagada, porque WebKit
// dibuja peor los filtros SVG).
const LENS_KEY = 'fonos-lens-fx'

function isWebKit(): boolean {
  const ua = navigator.userAgent
  return (
    /iP(hone|ad|od)/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ||
    /^((?!chrome|chromium|android|edg|firefox).)*safari/i.test(ua)
  )
}

/** Cómo está HOY el efecto en este navegador: lo elegido o, si no se eligió, lo automático. */
function lensEffective(): boolean {
  if (typeof window === 'undefined') return false
  let pref: string | null = null
  try {
    pref = localStorage.getItem(LENS_KEY)
  } catch {
    // modo privado
  }
  if (pref === '1') return true
  if (pref === '0') return false
  return !isWebKit()
}

export function AparienciaSheet({ open, onOpenChange, theme, setTheme }: SectionProps & ThemeProps) {
  const [lens, setLens] = useState(lensEffective)
  const [changed, setChanged] = useState(false)

  const toggleLens = (on: boolean) => {
    setLens(on)
    setChanged(true)
    try {
      localStorage.setItem(LENS_KEY, on ? '1' : '0')
    } catch {
      // modo privado: queda sólo por esta vez
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Apariencia" size="sm">
      <div className="space-y-5 pt-1 pb-2">
        <Labeled
          label="Tema"
          hint={theme === 'system' ? 'Sigue el modo claro u oscuro de tu dispositivo.' : 'Queda así en este dispositivo.'}
        >
          <ThemePicker theme={theme} setTheme={setTheme} />
        </Labeled>

        <Group footer="En Safari y iPhone viene apagada: probala y dejala si se ve bien. Se aplica al recargar.">
          <Row
            title={<Wrap>Refracción en la lupa de la barra</Wrap>}
            right={<Switch checked={lens} onChange={toggleLens} label="Refracción en la lupa de la barra" />}
          />
          {changed && (
            <Row
              className="animate-fade"
              title={<span className="font-medium text-tint">Recargar ahora</span>}
              onClick={() => window.location.reload()}
              chevron={false}
            />
          )}
        </Group>
      </div>
    </Sheet>
  )
}
