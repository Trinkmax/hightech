'use client'

// Ajustes: la lista agrupada de iOS. Cada fila dice a la derecha cómo está hoy
// y abre su editor en una hoja. La hoja abierta vive en la URL (?s=dolar), así
// que se puede llegar directo desde cualquier pantalla (ver ajustes/route.ts).

import type { ComponentType, ReactNode } from 'react'
import {
  CalendarBlank, ChatTeardropText, CircleHalf, ClockCountdown, CreditCard, CurrencyDollar, Database, Key, Lightning, MapPin, Percent, Receipt, Scales,
  SealPercent, Storefront, Tag, UsersThree, WhatsappLogo,
} from '@phosphor-icons/react'
import { useNow } from '@/lib/app/now'
import { useMembers, useOrg } from '@/lib/app/providers'
import { useFx, usePlans, usePromos, useQuickReplies, useTags } from '@/lib/data/core'
import { useFollowUpConfig } from '@/lib/data/followups'
import { useApiKeys, useAutomations, useChannels } from '@/lib/data/settings'
import { ars, num, plural } from '@/lib/utils'
import { AgendaSheet } from '@/components/ajustes/agenda'
import { ApiSheet } from '@/components/ajustes/api'
import { AparienciaSheet, useThemeChoice } from '@/components/ajustes/apariencia'
import { AutomatizacionesSheet, SeguimientosSheet } from '@/components/ajustes/automatizaciones'
import { CanalesSheet } from '@/components/ajustes/canales'
import { CuotasSheet } from '@/components/ajustes/cuotas'
import { DatosSheet } from '@/components/ajustes/datos'
import { DolarSheet } from '@/components/ajustes/dolar'
import { EquipoSheet } from '@/components/ajustes/equipo'
import { EtiquetasSheet } from '@/components/ajustes/etiquetas'
import { IaSheet } from '@/components/ajustes/ia'
import { THEME_OPTIONS } from '@/components/ajustes/labels'
import { LOCAL_MAIN, LocalSheet } from '@/components/ajustes/local'
import { NegocioSheet } from '@/components/ajustes/negocio'
import { ReadOnlyNote, Short, StatusDot, type SectionProps } from '@/components/ajustes/parts'
import { PreciosSheet } from '@/components/ajustes/precios'
import { PresupuestosSheet } from '@/components/ajustes/presupuestos'
import { TasacionAjustesSheet } from '@/components/ajustes/tasacion'
import { promoLive, PromosSheet } from '@/components/ajustes/promos'
import { RespuestasSheet } from '@/components/ajustes/respuestas'
import { useSettingsRoute, type SettingKey } from '@/components/ajustes/route'
import { Screen } from '@/components/shell/screen'
import { TexFace } from '@/components/tex/tex'
import { IconTile, Row, Section } from '@/components/ui/list'
import { useAgendaConfig } from '@/lib/data/agenda'
import { useQuoteLook } from '@/lib/data/presupuestos'
import { TEMPLATES } from '@/lib/domain/presupuesto'

// Apariencia va aparte: recibe el tema de esta pantalla, para que la fila y la hoja digan lo mismo.
const SHEETS: Record<Exclude<SettingKey, 'apariencia'>, ComponentType<SectionProps>> = {
  negocio: NegocioSheet,
  local: LocalSheet,
  equipo: EquipoSheet,
  dolar: DolarSheet,
  precios: PreciosSheet,
  cuotas: CuotasSheet,
  promos: PromosSheet,
  canales: CanalesSheet,
  ia: IaSheet,
  etiquetas: EtiquetasSheet,
  respuestas: RespuestasSheet,
  automatizaciones: AutomatizacionesSheet,
  seguimientos: SeguimientosSheet,
  api: ApiSheet,
  datos: DatosSheet,
  agenda: AgendaSheet,
  presupuestos: PresupuestosSheet,
  tasacion: TasacionAjustesSheet,
}

/**
 * El valor de una fila que sale de una consulta: un trazo gris mientras viaja,
 * nada si no se pudo leer (mejor vacío que un «ninguno» falso) y, si hay datos
 * aunque sean de hace un rato, el resumen.
 */
function summary<T>(q: { data: T | undefined; isPending: boolean }, show: (data: T) => ReactNode): ReactNode {
  if (q.data === undefined) return q.isPending ? <span aria-hidden className="skeleton inline-block h-3.5 w-12 align-middle" /> : undefined
  return show(q.data)
}

export default function AjustesPage() {
  const route = useSettingsRoute()
  const { org, isAdmin } = useOrg()
  const { theme, setTheme } = useThemeChoice()
  const members = useMembers()
  const fx = useFx()
  const plans = usePlans()
  const promos = usePromos()
  const channels = useChannels()
  const tags = useTags()
  const replies = useQuickReplies()
  const automations = useAutomations()
  const followUps = useFollowUpConfig()
  const keys = useApiKeys(isAdmin)
  const now = useNow(60_000)
  const agenda = useAgendaConfig()
  const quoteLook = useQuoteLook()
  const tradeMargin = Number(org.settings.tradein?.margin_pct ?? 15)

  const business = org.settings.business ?? {}
  const missing = LOCAL_MAIN.filter((k) => !business[k]?.trim()).length
  const pricing = org.settings.pricing ?? {}
  const ai = org.settings.ai ?? {}
  const aiOn = ai.enabled === true

  const SheetFor = route.section && route.section !== 'apariencia' ? SHEETS[route.section] : null
  const onSheet = (open: boolean) => {
    if (!open) route.close()
  }

  return (
    <Screen title="Ajustes" narrow>
      <div className="stagger space-y-7 pt-2 lg:space-y-6">
        {!isAdmin && <ReadOnlyNote>Sólo el dueño o un administrador puede cambiar los ajustes. Vos podés verlos.</ReadOnlyNote>}

        <Section title="Tu negocio">
          <Row
            icon={<IconTile color="blue"><Storefront size={18} weight="fill" /></IconTile>}
            title="Organización"
            // Un nombre largo se corta él, no el título de la fila.
            value={<span className="inline-block max-w-[112px] truncate align-bottom sm:max-w-none">{org.name}</span>}
            onClick={() => route.show('negocio')}
          />
          <Row
            icon={<IconTile color="red"><MapPin size={18} weight="fill" /></IconTile>}
            title="Datos del local"
            value={missing === 0 ? 'Completo' : missing === LOCAL_MAIN.length ? 'Sin cargar' : `${missing === 1 ? 'Falta' : 'Faltan'} ${missing}`}
            onClick={() => route.show('local')}
          />
          <Row
            icon={<IconTile color="cyan"><UsersThree size={18} weight="fill" /></IconTile>}
            title="Equipo"
            value={summary(members, (list) => (list.length <= 1 ? 'Sólo vos' : plural(list.length, 'persona', 'personas')))}
            onClick={() => route.show('equipo')}
          />
        </Section>

        <Section title="Ventas">
          <Row
            icon={<IconTile color="green"><CurrencyDollar size={18} weight="bold" /></IconTile>}
            title="Dólar"
            value={summary(fx, (rate) => (rate?.rate ? ars(rate.rate, rate.rate % 1 !== 0) : 'Sin cotización'))}
            onClick={() => route.show('dolar')}
          />
          <Row
            icon={<IconTile color="teal"><Percent size={18} weight="bold" /></IconTile>}
            title="Precios y márgenes"
            value={
              pricing.markup_usd ? (
                <Short mobile={`USD ${num(pricing.markup_usd)}`}>
                  USD {num(pricing.markup_usd)}{pricing.markup_pct ? ` + ${num(pricing.markup_pct)} %` : ''}
                </Short>
              ) : pricing.markup_pct ? `${num(pricing.markup_pct)} %` : 'Sin margen'
            }
            onClick={() => route.show('precios')}
          />
          <Row
            icon={<IconTile color="indigo"><CreditCard size={18} weight="fill" /></IconTile>}
            title="Cuotas"
            value={summary(plans, (list) => {
              const active = list.filter((p) => p.is_active).length
              return active ? plural(active, 'plan', 'planes') : 'Sin planes'
            })}
            onClick={() => route.show('cuotas')}
          />
          <Row
            icon={<IconTile color="pink"><SealPercent size={18} weight="fill" /></IconTile>}
            title="Promos y descuentos"
            value={summary(promos, (list) => {
              const active = list.filter((p) => promoLive(p, now)).length
              return <Short mobile={active}>{active ? plural(active, 'activa', 'activas') : 'Ninguna'}</Short>
            })}
            onClick={() => route.show('promos')}
          />
        </Section>

        <Section title="Atención">
          <Row
            icon={<IconTile color="red"><CalendarBlank size={18} weight="fill" /></IconTile>}
            title="Turnos y recordatorios"
            value={<Short mobile={agenda.reminders.enabled ? 'Sí' : 'No'}>{agenda.reminders.enabled ? 'Recuerda solo' : 'Sin recordatorios'}</Short>}
            onClick={() => route.show('agenda')}
          />
          <Row
            icon={<IconTile color="orange"><Receipt size={18} weight="fill" /></IconTile>}
            title="Presupuestos"
            value={<Short mobile={org.logo_url ? 'Con logo' : '—'}>{`${TEMPLATES.find((t) => t.key === quoteLook.template)?.name ?? ''}${org.logo_url ? ' · con logo' : ' · sin logo'}`}</Short>}
            onClick={() => route.show('presupuestos')}
          />
          <Row
            icon={<IconTile color="teal"><Scales size={18} weight="fill" /></IconTile>}
            title="Tasación de usados"
            value={`Margen ${num(tradeMargin)} %`}
            onClick={() => route.show('tasacion')}
          />
        </Section>

        <Section title="Chats">
          <Row
            icon={<IconTile color="green"><WhatsappLogo size={19} weight="fill" /></IconTile>}
            title="WhatsApp e Instagram"
            value={summary(channels, (list) => {
              const connected = list.filter((c) => c.status === 'connected').length
              if (list.some((c) => c.status === 'error')) return <StatusDot color="red">Con error</StatusDot>
              if (connected) return <StatusDot color="green">{plural(connected, 'conectado', 'conectados')}</StatusDot>
              return <StatusDot color="gray">Sin conectar</StatusDot>
            })}
            onClick={() => route.show('canales')}
          />
          <Row
            icon={<span className="grid size-[30px] place-items-center rounded-[8px] bg-[linear-gradient(180deg,#e8f2ff,#cfe3ff)]"><TexFace size={15} /></span>}
            title="Tex · Inteligencia artificial"
            value={<Short mobile={aiOn ? 'Sí' : 'No'}>{aiOn ? (ai.mode === 'auto' ? 'Responde sola' : 'Sugiere respuestas') : 'Apagada'}</Short>}
            onClick={() => route.show('ia')}
          />
          <Row
            icon={<IconTile color="mint"><Tag size={18} weight="fill" /></IconTile>}
            title="Etiquetas"
            value={summary(tags, (list) => list.length)}
            onClick={() => route.show('etiquetas')}
          />
          <Row
            icon={<IconTile color="blue"><ChatTeardropText size={18} weight="fill" /></IconTile>}
            title="Respuestas rápidas"
            value={summary(replies, (list) => list.length)}
            onClick={() => route.show('respuestas')}
          />
          <Row
            icon={<IconTile color="green"><ClockCountdown size={18} weight="fill" /></IconTile>}
            title="Seguimientos"
            value={followUps.enabled ? <Short mobile="Prendidos">{followUps.mode === 'auto' ? 'Salen solos' : 'Con tu visto bueno'}</Short> : 'Apagados'}
            onClick={() => route.show('seguimientos')}
          />
          <Row
            icon={<IconTile color="orange"><Lightning size={18} weight="fill" /></IconTile>}
            title="Automatizaciones"
            value={summary(automations, (list) => {
              const active = list.filter((a) => a.is_active).length
              return <Short mobile={active}>{active ? plural(active, 'activa', 'activas') : 'Ninguna'}</Short>
            })}
            onClick={() => route.show('automatizaciones')}
          />
        </Section>

        <Section title="Conexiones" footer="Para que otros sistemas le manden datos a fonOS.">
          <Row
            icon={<IconTile color="gray"><Key size={18} weight="fill" /></IconTile>}
            title="Claves de API"
            // Sólo dueño y administradores pueden leerlas: al resto no se le muestra un número.
            value={isAdmin ? summary(keys, (list) => {
              const active = list.filter((k) => !k.revoked_at).length
              return active ? plural(active, 'clave', 'claves') : 'Ninguna'
            }) : undefined}
            onClick={() => route.show('api')}
          />
        </Section>

        <Section title="General">
          <Row
            icon={<IconTile color="indigo"><CircleHalf size={18} weight="fill" /></IconTile>}
            title="Apariencia"
            value={THEME_OPTIONS.find((t) => t.value === theme)?.label}
            onClick={() => route.show('apariencia')}
          />
          <Row
            icon={<IconTile color="gray"><Database size={18} weight="fill" /></IconTile>}
            title="Datos"
            onClick={() => route.show('datos')}
          />
        </Section>
      </div>

      {route.section === 'apariencia' ? (
        <AparienciaSheet key={route.n} open={route.open} onOpenChange={onSheet} theme={theme} setTheme={setTheme} />
      ) : (
        SheetFor && <SheetFor key={route.n} open={route.open} onOpenChange={onSheet} />
      )}
    </Screen>
  )
}
