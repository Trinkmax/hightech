import Vista from './vista'

// La pantalla se arma en el navegador (los datos salen de Supabase con la
// sesión del dispositivo): no hay espera del servidor que validar.
export const instant = false

export default function Page() {
  return <Vista />
}
