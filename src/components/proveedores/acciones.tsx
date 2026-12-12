'use client'

// Lo que se hace con un precio: sumarlo al pedido o copiarlo para un cliente.
// Lo comparten la lista del celular y la tabla de la compu. Cada precio se
// suscribe sólo a su propia cantidad en el pedido (useCartQty): sumar un
// producto no vuelve a dibujar la lista entera.

import { toast } from 'sonner'
import { useCart } from '@/lib/app/order-cart'
import type { OfferCell, VariantRow } from '@/lib/data/suppliers'
import { haptic } from '@/lib/haptics'
import { ars, usd } from '@/lib/utils'
import { copiar } from './comun'

/** Suma una unidad de esa oferta al pedido que se está armando. */
export function agregarAlPedido(orgId: string, cell: OfferCell) {
  haptic('tick')
  useCart.getState().add(orgId, cell.offer, cell.price)
}

/** «iPhone 17 Pro Max 256GB — USD 1.400 / $ 2.375.800», listo para pegar en un chat. */
export function lineaDeVenta(row: VariantRow): string {
  return `${row.quote} — ${usd(row.publicUsd)}${row.publicArs > 0 ? ` / ${ars(row.publicArs)}` : ''}`
}

export async function copiarPrecio(row: VariantRow) {
  const line = lineaDeVenta(row)
  const ok = await copiar(line)
  haptic('tick')
  if (ok) toast.success('Precio copiado', { description: line })
  else toast.error('No se pudo copiar el precio')
}

