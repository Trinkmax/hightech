import { AppShell } from '@/components/shell/app-shell'

// Las pantallas se arman en el navegador (la sesión vive en el dispositivo):
// no hay nada del servidor que validar para la navegación instantánea.
export const instant = false

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>
}
