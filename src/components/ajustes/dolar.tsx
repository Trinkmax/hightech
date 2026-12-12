'use client'

// Ajustes → Dólar. El número grande es el dólar con el que fonOS pasa todo a
// pesos; mientras se toca algo muestra cómo QUEDARÍA, calculado igual que
// fonos.fx_current, para que nadie guarde a ciegas algo que mueve todos los
// precios.

import { useMemo, type CSSProperties } from 'react'
import { ArrowsClockwise } from '@phosphor-icons/react'
import { toast } from 'sonner'
import { useNow } from '@/lib/app/now'
import { useOrg } from '@/lib/app/providers'
import { useFx, useFxDaily } from '@/lib/data/core'
import { useFxMarket, useFxSync, useSettingsActions } from '@/lib/data/settings'
import type { FxSettings } from '@/lib/db/types'
import { ars, cn, hora, num, pct, plural, timeAgo } from '@/lib/utils'
import { AnimatedNumber } from '@/components/ui/bits'
import { Spinner } from '@/components/ui/button'
import { Sparkline, type ChartPoint } from '@/components/ui/charts'
import { Segmented } from '@/components/ui/controls'
import { Field, MoneyInput, Select } from '@/components/ui/field'
import { Row } from '@/components/ui/list'
import { Sheet } from '@/components/ui/sheet'
import { useAction, useSettingsForm } from './forms'
import { FX_KINDS, FX_REGIONS, fxKindLabel, fxName, quoteDayLabel, regionLabel, type FxMode } from './labels'
import { Fields, Group, Labeled, Note, ReadOnlyNote, SaveButton, type SectionProps } from './parts'

interface Draft {
  mode: FxMode
  kind: string
  /** La plaza del blue. Los demás tipos sólo cotizan a nivel país. */
  plaza: string
  adjust_pct: number
  adjust_abs: number
  manual: number
}

const regionOf = (d: Pick<Draft, 'kind' | 'plaza'>) => (d.kind === 'blue' ? d.plaza : 'nacional')
const round2 = (n: number) => Math.round(n * 100) / 100

function toSettings(d: Draft): FxSettings {
  const manual = d.mode === 'manual'
  return {
    mode: d.mode,
    kind: d.kind,
    region: regionOf(d),
    // En manual, lo que se escribe ES el dólar: sin ajustes encima.
    adjust_pct: manual ? 0 : d.adjust_pct,
    adjust_abs: manual ? 0 : d.adjust_abs,
    manual: manual ? d.manual : null,
  }
}

export function DolarSheet({ open, onOpenChange }: SectionProps) {
  const { org, isAdmin, updateSettings } = useOrg()
  const fx = useFx()
  const daily = useFxDaily()
  const market = useFxMarket()
  const sync = useFxSync()
  const clock = useNow(60_000)
  const { refreshFx } = useSettingsActions()
  const refreshing = useAction()

  const saved = org.settings.fx ?? {}
  const savedKind = saved.kind ?? 'blue'
  const savedRegion = saved.region ?? 'cordoba'
  const hasQuotes = (kind: string, region: string) => (market.data ?? []).some((r) => r.kind === kind && r.region === region)

  const form = useSettingsForm<Draft>({
    initial: () => ({
      mode: saved.mode ?? 'max_dia',
      kind: savedKind,
      plaza: savedKind === 'blue' ? savedRegion : 'cordoba',
      adjust_pct: Number(saved.adjust_pct) || 0,
      adjust_abs: Number(saved.adjust_abs) || 0,
      manual: Number(saved.manual) || 0,
    }),
    valid: (d) => {
      if (d.mode === 'manual') return d.manual > 0
      if (d.adjust_pct > 100) return false
      // Guardar un tipo sin cotización dejaría a toda la app sin dólar.
      return !market.isSuccess || hasQuotes(d.kind, regionOf(d))
    },
    save: (d) => updateSettings({ fx: toSettings(d) }),
    saved: 'Dólar actualizado',
    what: 'el dólar',
    canEdit: isAdmin,
    onOpenChange,
  })
  const d = form.draft
  const kind = d.kind
  const region = regionOf(d)
  const manual = d.mode === 'manual'

  // Lo guardado se lee de fx_current; otra combinación, de las cotizaciones recientes.
  const isSaved = kind === savedKind && region === savedRegion
  const rows = useMemo(
    () => (market.data ?? []).filter((r) => r.kind === kind && r.region === region),
    [market.data, kind, region],
  )
  const latest = rows.at(-1) ?? null
  const now = isSaved ? fx.data : null
  const dayMax = now?.day_max ?? latest?.max_sell ?? null
  const last = now?.last ?? latest?.close_sell ?? null
  const lastAt = now?.last_at ?? latest?.last_at ?? null
  const quoteDay = now?.quote_day ?? latest?.day ?? null
  const readings = now?.readings ?? latest?.readings ?? null
  const noQuotes = !manual && market.isSuccess && !hasQuotes(kind, region)

  const base = manual ? (d.manual > 0 ? d.manual : null) : d.mode === 'ultimo' ? last : dayMax
  const preview = base === null ? null : round2(base * (1 + (manual ? 0 : d.adjust_pct) / 100) + (manual ? 0 : d.adjust_abs))
  const current = fx.data?.rate ?? null
  const shown = form.dirty ? preview : (current ?? preview)
  const loading = fx.isPending && shown === null
  const adjusted = !manual && (d.adjust_pct > 0 || d.adjust_abs > 0)
  // Cuánto se movió contra el día anterior (no aplica si el valor lo fijó una persona).
  const delta = isSaved && !form.dirty && !manual && now?.day_max && now.prev_close ? ((now.day_max - now.prev_close) / now.prev_close) * 100 : 0

  const series = isSaved ? (daily.data ?? rows) : rows
  const points: ChartPoint[] = series
    .filter((r) => r.max_sell !== null)
    .map((r) => ({ label: quoteDayLabel(r.day, clock), value: r.max_sell as number, note: plural(r.readings, 'lectura', 'lecturas') }))
  const chartLoading = isSaved ? daily.isPending && market.isPending : market.isPending

  const regions = useMemo(() => {
    const extra = new Set((market.data ?? []).filter((r) => r.kind === 'blue').map((r) => r.region))
    for (const r of FX_REGIONS) extra.delete(r)
    extra.delete(d.plaza)
    const rest = [...extra].sort((a, b) => regionLabel(a).localeCompare(regionLabel(b), 'es'))
    return [...new Set([...FX_REGIONS, d.plaza]), ...rest]
  }, [market.data, d.plaza])
  const kinds = FX_KINDS.some((k) => k.value === kind) ? FX_KINDS : [...FX_KINDS, { value: kind, label: fxKindLabel(kind) }]

  const modeHelp = manual
    ? 'Lo ponés vos y queda fijo hasta que lo cambies. No se actualiza solo.'
    : d.mode === 'ultimo'
      ? `Usa la última cotización que llegó${last ? `: ${ars(last)}` : ''}${lastAt ? ` (${hora(lastAt)} h)` : ''}. Sube y baja durante el día.`
      : `Usa el valor más alto que marcó InfoDolar en el día${dayMax ? `: ${ars(dayMax)}` : ''}. Es el que más te cubre.`

  const refresh = () =>
    refreshing.run(async () => {
      const result = await refreshFx()
      toast.success(result === 'updated' ? 'Dólar actualizado' : result === 'fresh' ? 'Ya estaba al día' : 'Sin novedades: InfoDolar no cambió')
    })

  return (
    <Sheet
      open={open}
      onOpenChange={form.onSheetChange}
      title="Dólar"
      tall
      footer={isAdmin ? <SaveButton form={form.formId} busy={form.busy} disabled={!form.canSave} /> : undefined}
    >
      <form id={form.formId} onSubmit={form.submit} className="space-y-5 pt-1 pb-4">
        {/* El dólar de hoy (o cómo quedaría) */}
        <div className="rounded-[22px] bg-surface-2 p-4" style={{ '--chart-surface': 'var(--surface-2)' } as CSSProperties}>
          <div className="flex items-baseline justify-between gap-3 text-[13px] leading-[18px] text-ink-2">
            <span className="min-w-0 truncate">
              {manual ? 'Dólar manual' : `${fxName(kind)}${kind === 'blue' ? ` · ${regionLabel(region)}` : ''}`}
            </span>
            {delta !== 0 && (
              <span className={cn('nums shrink-0 font-semibold', delta > 0 ? 'text-sys-green' : 'text-sys-red')}>{pct(delta)}</span>
            )}
          </div>
          <p className="nums mt-1 font-rounded text-[46px] leading-[50px] font-bold tracking-[-0.035em] lg:text-[40px] lg:leading-[46px]">
            {loading ? (
              <span aria-hidden className="skeleton inline-block h-9 w-44 align-middle" />
            ) : shown === null ? (
              <span className="text-ink-3">—</span>
            ) : (
              <AnimatedNumber value={shown} format={(v) => `$ ${shown % 1 ? num(v, true) : num(Math.round(v))}`} />
            )}
          </p>
          <p aria-live="polite" className="nums mt-1 min-h-[18px] text-[13px] leading-[18px] text-ink-2">
            {shown === null ? (
              loading ? '' : 'Todavía no hay cotización'
            ) : form.dirty ? (
              <>
                <span className="font-semibold text-tint">Así va a quedar</span>
                {current !== null && current !== preview && <> · hoy usás {ars(current)}</>}
              </>
            ) : adjusted && base !== null ? (
              <>
                InfoDolar {ars(base)}
                {d.adjust_pct > 0 && <> + {num(d.adjust_pct)} %</>}
                {d.adjust_abs > 0 && <> + {ars(d.adjust_abs)}</>}
              </>
            ) : manual ? (
              'Lo fijaste vos'
            ) : (
              'Con este valor se pasan a pesos todos los precios'
            )}
          </p>
          {chartLoading ? (
            <span aria-hidden className="skeleton mt-3 block h-14" />
          ) : (
            <Sparkline data={points} format={(n) => ars(n)} height={56} className="mt-3" />
          )}
        </div>

        <Group
          footer={`${sync.data?.ok ? `Consultado ${timeAgo(sync.data.checked_at, clock)}. ` : ''}fonOS revisa InfoDolar solo, cada 15 minutos.`}
        >
          <Row
            title={<span className="text-tint">Actualizar ahora</span>}
            subtitle={`Fuente: InfoDolar${quoteDay ? ` · ${quoteDayLabel(quoteDay, clock)}` : ''}${readings ? ` · ${plural(readings, 'lectura', 'lecturas')}` : ''}`}
            right={refreshing.busy ? <Spinner className="text-ink-2" /> : <ArrowsClockwise size={18} className="shrink-0 text-tint" />}
            onClick={refreshing.busy ? undefined : () => void refresh()}
          />
        </Group>
        {sync.data?.ok === false && (
          <Note tone="warn" title="La última consulta a InfoDolar falló">
            {sync.data.message ? `${sync.data.message} ` : ''}Se sigue usando la última cotización que llegó bien.
          </Note>
        )}

        <Fields locked={!isAdmin}>
          {!isAdmin && <ReadOnlyNote />}

          <Labeled label="Qué valor usar" hint={modeHelp}>
            <Segmented<FxMode>
              value={d.mode}
              onChange={(mode) =>
                // Al pasar a manual se arranca del valor de hoy, no de cero.
                form.patch({ mode, ...(mode === 'manual' && !d.manual && shown ? { manual: Math.round(shown) } : {}) })
              }
              options={[
                {
                  value: 'max_dia',
                  label: (
                    <>
                      El más alto<span className="hidden sm:inline"> del día</span>
                    </>
                  ),
                },
                { value: 'ultimo', label: 'Último valor' },
                { value: 'manual', label: 'Manual' },
              ]}
            />
          </Labeled>

          {manual ? (
            <Field label="Valor del dólar" error={d.manual > 0 ? undefined : 'Poné a cuánto querés tomar el dólar.'}>
              <MoneyInput value={d.manual} onChange={(v) => form.patch({ manual: v })} currency="ARS" big disabled={!isAdmin} />
            </Field>
          ) : (
            <>
              <div className="grid gap-5 lg:grid-cols-2 lg:gap-3">
                <Field label="Tipo de dólar">
                  <Select value={kind} onChange={(e) => form.patch({ kind: e.target.value })}>
                    {kinds.map((k) => (
                      <option key={k.value} value={k.value}>{k.label}</option>
                    ))}
                  </Select>
                </Field>
                {kind === 'blue' && (
                  <Field label="Plaza">
                    <Select value={d.plaza} onChange={(e) => form.patch({ plaza: e.target.value })}>
                      {regions.map((r) => (
                        <option key={r} value={r}>{regionLabel(r)}</option>
                      ))}
                    </Select>
                  </Field>
                )}
              </div>
              {noQuotes && (
                <Note tone="warn" title={`Todavía no hay cotización del ${fxName(kind).replace('Dólar', 'dólar')}${kind === 'blue' ? ` en ${regionLabel(region)}` : ''}`}>
                  Elegí otro, o pasá a «Manual» y cargá el valor vos.
                </Note>
              )}

              <div>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Sumarle %">
                    <MoneyInput value={d.adjust_pct} onChange={(v) => form.patch({ adjust_pct: v })} currency="%" disabled={!isAdmin} />
                  </Field>
                  <Field label="Sumarle pesos">
                    <MoneyInput value={d.adjust_abs} onChange={(v) => form.patch({ adjust_abs: v })} currency="ARS" disabled={!isAdmin} />
                  </Field>
                </div>
                <p className={cn('mt-1.5 px-1 text-[13px] leading-[18px] lg:text-[12px]', d.adjust_pct > 100 ? 'text-sys-red' : 'text-ink-2')}>
                  {d.adjust_pct > 100
                    ? 'El porcentaje no puede pasar de 100.'
                    : 'Para cubrirte: tu dólar queda un poco arriba del que publica InfoDolar. Dejalos vacíos si no querés ajuste.'}
                </p>
              </div>
            </>
          )}
        </Fields>
      </form>
    </Sheet>
  )
}
