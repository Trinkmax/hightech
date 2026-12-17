// La política de privacidad de cada local, en /privacidad/<clave>: la dirección
// que se carga en su app de Meta. Las claves están en ../politica.tsx.

import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { negocio, NEGOCIOS, PoliticaDePrivacidad } from '../politica'

type Props = { params: Promise<{ negocio: string }> }

export function generateStaticParams() {
  return Object.keys(NEGOCIOS).map((clave) => ({ negocio: clave }))
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const n = negocio((await params).negocio)
  if (!n) return {}
  return {
    title: `Política de privacidad de ${n.nombre}`,
    description: 'Qué datos guardamos cuando nos escribís, para qué los usamos y cómo pedir que los borremos.',
    robots: { index: true, follow: true },
  }
}

export default async function Privacidad({ params }: Props) {
  const n = negocio((await params).negocio)
  if (!n) notFound()
  return <PoliticaDePrivacidad negocio={n} />
}
