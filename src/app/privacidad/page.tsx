// /privacidad es la de HighTech: es la dirección que quedó cargada en su app de
// Meta. Los demás locales tienen la suya en /privacidad/<clave> (ver politica.tsx).

import type { Metadata } from 'next'
import { NEGOCIOS, PoliticaDePrivacidad } from './politica'

export const metadata: Metadata = {
  title: 'Política de privacidad',
  description: 'Qué datos guardamos cuando nos escribís, para qué los usamos y cómo pedir que los borremos.',
  robots: { index: true, follow: true },
}

export default function Privacidad() {
  return <PoliticaDePrivacidad negocio={NEGOCIOS.hightech} />
}
