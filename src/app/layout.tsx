import type { Metadata, Viewport } from 'next'
import { Inter, JetBrains_Mono } from 'next/font/google'
import { Providers } from '@/lib/app/providers'
import { THEME_SCRIPT } from '@/lib/app/theme'
import './globals.css'

// En Apple la letra es San Francisco (la del sistema). Inter queda de respaldo
// para Windows y Android; sin precarga, así en un iPhone ni se descarga.
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap', preload: false })
// La letra de máquina del ticket de los presupuestos (se baja sólo cuando se dibuja uno).
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jetbrains', display: 'swap', preload: false })

export const metadata: Metadata = {
  title: { default: 'fonOS', template: '%s · fonOS' },
  description: 'El sistema para casas de iPhone: chats, ventas, stock, proveedores y finanzas en un solo lugar.',
  applicationName: 'fonOS',
  appleWebApp: { capable: true, title: 'fonOS', statusBarStyle: 'black-translucent' },
  formatDetection: { telephone: false, email: false, address: false },
  // Es una app privada: no tiene nada para los buscadores.
  robots: { index: false, follow: false },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
  themeColor: '#000000',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-AR" data-theme="dark" suppressHydrationWarning className={`${inter.variable} ${mono.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  )
}
