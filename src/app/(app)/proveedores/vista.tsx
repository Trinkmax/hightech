'use client'

// Proveedores: los precios de hoy comparados, los proveedores con su cuenta
// corriente y los pedidos. La pestaña elegida vive en la URL (?v=…): se puede
// linkear desde otras secciones y sobrevive a una recarga.

import { useCallback, useEffect, useState } from 'react'
import { Plus } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useCart } from '@/lib/app/order-cart'
import { useOrg } from '@/lib/app/providers'
import { useOffers, useOrders } from '@/lib/data/business'
import type { BoardFilter } from '@/lib/data/suppliers'
import type { LooseList, SupplierBalance } from '@/lib/db/types'
import { Screen } from '@/components/shell/screen'
import { GlassButton } from '@/components/ui/button'
import { Segmented } from '@/components/ui/controls'
import { CargarLista } from '@/components/proveedores/cargar-lista'
import { Comunidades, SinDueno } from '@/components/proveedores/comunidades'
import { useHoja } from '@/components/proveedores/comun'
import { HojaProveedor } from '@/components/proveedores/hoja-proveedor'
import { FormProveedor, ListaProveedores } from '@/components/proveedores/lista-proveedores'
import { ArmarPedido, CapsulaPedido } from '@/components/proveedores/pedido'
import { HojaPedido, Pedidos } from '@/components/proveedores/pedidos'
import { FILTROS_INICIALES, Precios } from '@/components/proveedores/precios'
import { Rendir } from '@/components/proveedores/rendir'

const PESTANAS = ['precios', 'proveedores', 'pedidos'] as const
type Pestana = (typeof PESTANAS)[number]

// La URL se lee de window.location y se escribe con history.replaceState (Next
// lo integra con su router). No se usa useSearchParams: obligaría a suspender
// toda la pantalla al prerenderizar.
function leerPestana(): Pestana {
  if (typeof window === 'undefined') return 'precios'
  const v = new URLSearchParams(window.location.search).get('v')
  return PESTANAS.find((p) => p === v) ?? 'precios'
}

function escribirUrl(changes: Record<string, string | null>) {
  const params = new URLSearchParams(window.location.search)
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) params.delete(key)
    else params.set(key, value)
  }
  const qs = params.toString()
  window.history.replaceState(null, '', qs ? `?${qs}` : window.location.pathname)
}

export default function Vista() {
  const { orgId } = useOrg()
  const [view, setViewState] = useState<Pestana>(leerPestana)
  const [filtros, setFiltros] = useState<BoardFilter>(FILTROS_INICIALES)
  const [pedido, setPedido] = useState(false)
  const cargar = useHoja<{ supplierId: string | null; loose?: LooseList }>()
  const [comunidades, setComunidades] = useState(false)
  const proveedor = useHoja<string>()
  const form = useHoja<{ supplier: SupplierBalance | null }>()
  const rendir = useHoja<string>()
  const orden = useHoja<string>()

  const setView = useCallback((next: Pestana) => {
    setViewState(next)
    escribirUrl({ v: next === 'precios' ? null : next })
  }, [])

  // Atajos para llegar desde otras secciones: ?p=<proveedor> abre su hoja,
  // ?a=cargar abre «Cargar lista» y ?a=comunidades explica cómo reenviarlas.
  // Se consumen: recargar no los repite.
  const { show: abrirProveedor } = proveedor
  const { show: abrirCargar } = cargar
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const p = params.get('p')
    const a = params.get('a')
    if (!p && !a) return
    if (p) abrirProveedor(p)
    if (a === 'cargar') abrirCargar({ supplierId: p })
    // Se abre al llegar por un enlace: es una reacción a la URL, no estado derivado.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (a === 'comunidades') setComunidades(true)
    escribirUrl({ p: null, a: null })
  }, [abrirProveedor, abrirCargar])

  // El pedido en armado se guarda en el dispositivo y los precios cambian todos
  // los días: cuando llegan las ofertas vigentes, se lo pone al día.
  const offers = useOffers()
  useEffect(() => {
    if (!offers.data || offers.isFetching) return
    const changed = useCart.getState().reconcile(orgId, offers.data)
    if (changed > 0) {
      toast.message(changed === 1 ? 'Cambió un precio de tu pedido' : `Cambiaron ${changed} precios de tu pedido`, {
        description: 'Lo actualizamos con las listas de hoy.',
      })
    }
  }, [offers.data, offers.isFetching, orgId])

  // Pedidos que todavía esperan algo del proveedor.
  const orders = useOrders()
  const enCurso = (orders.data ?? []).filter((o) => o.status === 'sent' || o.status === 'confirmed').length

  return (
    <Screen
      title="Proveedores"
      trailing={
        view === 'proveedores' ? (
          <GlassButton tinted label="Nuevo proveedor" onClick={() => form.show({ supplier: null })}>
            <Plus size={20} weight="bold" />
          </GlassButton>
        ) : undefined
      }
      toolbar={
        <Segmented<Pestana>
          value={view}
          onChange={setView}
          options={[
            { value: 'precios', label: 'Precios' },
            { value: 'proveedores', label: 'Proveedores' },
            { value: 'pedidos', label: 'Pedidos', badge: enCurso || undefined },
          ]}
          className="lg:max-w-[440px]"
        />
      }
    >
      <div key={view} className="animate-fade">
        {view === 'precios' && <SinDueno onOpen={(loose) => cargar.show({ supplierId: null, loose })} />}
        {view === 'precios' && (
          <Precios
            filtros={filtros}
            onFiltros={setFiltros}
            onCargar={(supplierId) => cargar.show({ supplierId: supplierId ?? null })}
            onProveedor={proveedor.show}
            onComunidades={() => setComunidades(true)}
          />
        )}
        {view === 'proveedores' && <ListaProveedores onOpen={proveedor.show} onNuevo={() => form.show({ supplier: null })} />}
        {view === 'pedidos' && (
          <Pedidos onOpen={orden.show} onArmar={() => setPedido(true)} onIrAPrecios={() => setView('precios')} />
        )}
      </div>

      <CapsulaPedido onOpen={() => setPedido(true)} />

      <ArmarPedido open={pedido} onOpenChange={setPedido} onIrAPrecios={() => setView('precios')} />
      <HojaPedido orderId={orden.target} open={orden.open} onOpenChange={orden.onOpenChange} />
      <HojaProveedor
        supplierId={proveedor.target}
        open={proveedor.open}
        onOpenChange={proveedor.onOpenChange}
        onRendir={rendir.show}
        onEditar={(supplier) => form.show({ supplier })}
        onCargar={(supplierId) => cargar.show({ supplierId })}
        onComunidades={() => setComunidades(true)}
      />
      {/* Estas se abren también desde la hoja del proveedor: quedan por encima. */}
      <Rendir supplierId={rendir.target} open={rendir.open} onOpenChange={rendir.onOpenChange} />
      <FormProveedor
        open={form.open}
        onOpenChange={form.onOpenChange}
        supplier={form.target?.supplier ?? null}
        // Un proveedor recién creado se abre: lo que sigue es conectar su lista.
        onSaved={(supplierId) => {
          if (!form.target?.supplier) proveedor.show(supplierId)
        }}
      />
      <CargarLista
        open={cargar.open}
        onOpenChange={cargar.onOpenChange}
        preset={cargar.target?.supplierId ?? null}
        loose={cargar.target?.loose ?? null}
        onComunidades={() => setComunidades(true)}
      />
      <Comunidades open={comunidades} onOpenChange={setComunidades} onPegar={() => cargar.show({ supplierId: null })} />
    </Screen>
  )
}
