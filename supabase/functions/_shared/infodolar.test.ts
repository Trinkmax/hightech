// Pruebas del lector de InfoDolar. Corren con node, sin dependencias:
//
//   node --experimental-strip-types supabase/functions/_shared/infodolar.test.ts
//
// Los fragmentos de abajo son filas REALES de infodolar.com (11/dic/2026),
// recortadas. Para probar además contra páginas completas guardadas
// (infodolar_home.html e infodolar_blue.html), pasar la carpeta:
//
//   INFODOLAR_SAMPLES_DIR=/ruta node --experimental-strip-types …/infodolar.test.ts
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import process from 'node:process'
import {
  type FxReading,
  isPlausible,
  parseInfoDolar,
  parseMoney,
  parseNational,
  parseProvinces,
  parseQuoteTime,
  slugify,
} from './infodolar.ts'

const HOME_FIXTURE = `
<h1 class="superTitulo">Dólar hoy</h1>
<table class="cotizaciones" id="DolarPromedio">
<thead>
<tr>
<th class="dolar"></th>
<th class="dolar">Compra</th>
<th class="dolar">Venta</th>
<th class="dolar">Variación</th>
<th class="dolar">Spread</th>
<th class="dolar"><i class="far fa-clock"></i></th>
</tr>
</thead>
<tr>
<td class="colNombre">
<span class="nombre"><a href="/cotizacion-dolar-blue.aspx">Dólar Blue</a></span>
</td>
<td class="colCompraVenta" data-order="1660.00">
$ 1.660,00
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 10,00</span></span>
</td>
<td class="colCompraVenta" data-order="1680.00">
$ 1.680,00
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 10,00</span></span>
</td>
<td class="colVariacion">
<span class="variacion"><span class="alza"><i class="fa fa-arrow-up"></i> 0,60 %</span></span>
</td>
<td class="colSpread">
$ 20,00
</td>
<td class="colFecha">
<abbr class="timeago date" itemprop="datePublished" datetime="2026-12-11T18:00:00-03:00" title="2026-12-11T18:00:00-03:00">viernes, 11 de diciembre de 2026 18:00 Argentina</abbr>
</td>
</tr>
<tr>
<td class="colNombre">
<span class="nombre"><a href="/cotizacion-dolar-mep.aspx">Dólar MEP</a></span>
</td>
<td class="colCompraVenta" data-order="1660.56">
$ 1.660,56
<span class="variacionCompraVenta"><span class="baja"><i class="fa fa-arrow-down"></i> -$ 4,27</span></span>
</td>
<td class="colCompraVenta" data-order="1661.41">
$ 1.661,41
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 38,34</span></span>
</td>
<td class="colVariacion">
<span class="variacion"><span class="alza"><i class="fa fa-arrow-up"></i> 2,36 %</span></span>
</td>
<td class="colSpread">
$ 0,85
</td>
<td class="colFecha">
<abbr class="timeago date" itemprop="datePublished" datetime="2026-12-11T18:00:00-03:00" title="2026-12-11T18:00:00-03:00">viernes, 11 de diciembre de 2026 18:00 Argentina</abbr>
</td>
</tr>
<tr>
<td class="colNombre">
<a href="/cotizacion-dolar-entidad-fiwind.aspx"><img src="/shared/images/entidades/fiwind.svg" alt="Dólar Fiwind" /></a><span class="nombre">Fiwind</span>
</td>
<td class="colCompraVenta" data-order="1644.40">
$ 1.644,40
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 4,70</span></span>
</td>
<td class="colCompraVenta" data-order="1673.93">
$ 1.673,93
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 7,58</span></span>
</td>
<td class="colVariacion">
<span class="variacion"><span class="alza"><i class="fa fa-arrow-up"></i> 0,46 %</span></span>
</td>
<td class="colSpread">
$ 29,53
</td>
<td class="colFecha">
<span class="boton"><a id="exclusiva-1-289-1-23785723" href="https://www.fiwind.io/" target="_blank" rel="nofollow" class="buttonPro orange">Operar</a></span>
<abbr class="timeago date" itemprop="datePublished" datetime="2026-12-11T18:00:00-03:00" title="2026-12-11T18:00:00-03:00">viernes, 11 de diciembre de 2026 18:00 Argentina</abbr>
</td>
</tr>
<tr>
<td class="colNombre">
<span class="nombre"><a href="/cotizacion-dolar-ccl.aspx">Dólar CCL</a></span>
</td>
<td class="colCompraVenta" data-order="1760.97">
$ 1.760,97
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 7,22</span></span>
</td>
<td class="colCompraVenta" data-order="1763.76">
$ 1.763,76
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 8,71</span></span>
</td>
<td class="colVariacion">
<span class="variacion"><span class="alza"><i class="fa fa-arrow-up"></i> 0,50 %</span></span>
</td>
<td class="colSpread">
$ 2,79
</td>
<td class="colFecha">
<abbr class="timeago date" itemprop="datePublished" datetime="2026-12-11T18:01:00-03:00" title="2026-12-11T18:01:00-03:00">viernes, 11 de diciembre de 2026 18:01 Argentina</abbr>
</td>
</tr>
<tr>
<td class="colNombre">
<span class="nombre"><a href="#cotizaciones">Dólar promedio</a></span>
</td>
<td class="colCompraVenta" data-order="1614.68">
$ 1.614,68
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 1,79</span></span>
</td>
<td class="colCompraVenta" data-order="1664.18">
$ 1.664,18
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 1,62</span></span>
</td>
<td class="colVariacion">
<span class="variacion"><span class="alza"><i class="fa fa-arrow-up"></i> 0,10 %</span></span>
</td>
<td class="colSpread">
$ 49,51
</td>
<td class="colFecha">
<abbr class="timeago date" itemprop="datePublished" datetime="2026-12-11T18:00:00-03:00" title="2026-12-11T18:00:00-03:00">viernes, 11 de diciembre de 2026 18:00 Argentina</abbr>
</td>
</tr>
<tr>
<td class="colNombre">
<span class="nombre">Dólar tarjeta</span>
</td>
<td class="colCompraVenta" data-order="">
<span class="variacionCompraVenta"></span>
</td>
<td class="colCompraVenta" data-order="2163.44">
$ 2.163,44
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 2,11</span></span>
</td>
<td class="colVariacion">
<span class="variacion"><span class="alza"><i class="fa fa-arrow-up"></i> 0,10 %</span></span>
</td>
<td class="colSpread">
$ 49,51
</td>
<td class="colFecha">
<abbr class="timeago date" itemprop="datePublished" datetime="2026-12-11T18:00:00-03:00" title="2026-12-11T18:00:00-03:00">viernes, 11 de diciembre de 2026 18:00 Argentina</abbr>
</td>
</tr>
<tr>
<td class="colNombre">
<span class="nombre"><a href="/cotizacion-dolar-turista-extranjeros.aspx">Dólar turista extranjeros</a></span>
</td>
<td class="colCompraVenta" data-order="">
<span class="variacionCompraVenta"></span>
</td>
<td class="colCompraVenta" data-order="1553.91">
$ 1.553,91
<span class="variacionCompraVenta"><span class="igual"> = $ 0,00</span></span>
</td>
<td class="colVariacion">
<span class="variacion"><span class="igual"> = 0,00 %</span></span>
</td>
<td class="colSpread">
</td>
<td class="colFecha">
<abbr class="timeago date" itemprop="datePublished" datetime="2026-12-11T17:50:00-03:00" title="2026-12-11T17:50:00-03:00">viernes, 11 de diciembre de 2026 17:50 Argentina</abbr>
</td>
</tr>
<tr>
<td class="colNombre">
<span class="nombre"><a href="/cotizacion-dolar-mayorista.aspx">Dólar mayorista</a></span>
</td>
<td class="colCompraVenta" data-order="1620.00">
$ 1.620,00
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 1,00</span></span>
</td>
<td class="colCompraVenta" data-order="1629.00">
$ 1.629,00
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 1,00</span></span>
</td>
<td class="colVariacion">
<span class="variacion"><span class="alza"><i class="fa fa-arrow-up"></i> 0,06 %</span></span>
</td>
<td class="colSpread">
$ 9,00
</td>
<td class="colFecha">
<abbr class="timeago date" itemprop="datePublished" datetime="2026-12-11T15:50:00-03:00" title="2026-12-11T15:50:00-03:00">viernes, 11 de diciembre de 2026 15:50 Argentina</abbr>
</td>
</tr>
</table>
<table class="destacadas" id="destacadas"><tr><td class="colNombre">Otra tabla</td><td class="colCompraVenta">$ 1,00</td></tr></table>
`

const BLUE_FIXTURE = `
<table class="cotizaciones" id="CompraVenta"><tr><td class="colNombre">Otra tabla</td><td class="colCompraVenta">$ 9.999,00</td><td class="colCompraVenta">$ 9.999,00</td><td class="colFecha"><abbr class="timeago date" title="2026-12-11T18:01:00">x</abbr></td></tr></table>
<h2 class="superTitulo">D&#243;lar Blue por provincia</h2>
<table class="cotizaciones" id="cotizacionesBlueProvincias">
<div class="centrado"></div>
<thead>
<tr>
<th class="dolar-blue">Provincia</th>
<th class="dolar-blue">Compra</th>
<th class="dolar-blue">Venta</th>
<th class="dolar-blue">Variación</th>
<th class="dolar-blue">Spread</th>
<th class="dolar-blue"><i class="far fa-clock"></i></th>
</tr>
</thead>
<tr>
<td class="colNombre">
<a href="/cotizacion-dolar-provincia-buenos-aires.aspx">Buenos Aires</a>
</td>
<td class="colCompraVenta" data-order="$ 1.669,00">
$ 1.669,00
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 10,00</span></span>
</td>
<td class="colCompraVenta" data-order="$ 1.697,00">
$ 1.697,00
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 10,00</span></span>
</td>
<td class="colVariacion">
<span class="variacion"><span class="alza"><i class="fa fa-arrow-up"></i> 0,59 %</span></span>
</td>
<td class="colSpread">
$ 28,00
</td>
<td class="colFecha">
<abbr class="timeago date" title="2026-12-11T18:01:00">viernes, 11 de diciembre de 2026 18:01</abbr>
</td>
</tr>
<tr>
<td class="colNombre">
<a href="/cotizacion-dolar-provincia-capital-federal.aspx">Capital Federal</a>
</td>
<td class="colCompraVenta" data-order="$ 1.660,00">
$ 1.660,00
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 10,00</span></span>
</td>
<td class="colCompraVenta" data-order="$ 1.680,00">
$ 1.680,00
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 10,00</span></span>
</td>
<td class="colVariacion">
<span class="variacion"><span class="alza"><i class="fa fa-arrow-up"></i> 0,60 %</span></span>
</td>
<td class="colSpread">
$ 20,00
</td>
<td class="colFecha">
<abbr class="timeago date" title="2026-12-11T18:01:00">viernes, 11 de diciembre de 2026 18:01</abbr>
</td>
</tr>
<tr>
<td class="colNombre">
<a href="/cotizacion-dolar-provincia-cordoba.aspx">Córdoba</a>
</td>
<td class="colCompraVenta" data-order="$ 1.665,00">
$ 1.665,00
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 10,00</span></span>
</td>
<td class="colCompraVenta" data-order="$ 1.697,00">
$ 1.697,00
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 10,00</span></span>
</td>
<td class="colVariacion">
<span class="variacion"><span class="alza"><i class="fa fa-arrow-up"></i> 0,59 %</span></span>
</td>
<td class="colSpread">
$ 32,00
</td>
<td class="colFecha">
<abbr class="timeago date" title="2026-12-11T18:01:00">viernes, 11 de diciembre de 2026 18:01</abbr>
</td>
</tr>
<tr>
<td class="colNombre">
<a href="/cotizacion-dolar-provincia-santiago-del-estero.aspx">Santiago del Estero</a>
</td>
<td class="colCompraVenta" data-order="$ 1.660,00">
$ 1.660,00
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 10,00</span></span>
</td>
<td class="colCompraVenta" data-order="$ 1.680,00">
$ 1.680,00
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 10,00</span></span>
</td>
<td class="colVariacion">
<span class="variacion"><span class="alza"><i class="fa fa-arrow-up"></i> 0,60 %</span></span>
</td>
<td class="colSpread">
$ 20,00
</td>
<td class="colFecha">
<abbr class="timeago date" title="2026-12-11T18:01:00">viernes, 11 de diciembre de 2026 18:01</abbr>
</td>
</tr>
<tr>
<td class="colNombre">
<a href="/cotizacion-dolar-provincia-tucuman.aspx">Tucumán</a>
</td>
<td class="colCompraVenta" data-order="$ 1.660,00">
$ 1.660,00
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 10,00</span></span>
</td>
<td class="colCompraVenta" data-order="$ 1.689,00">
$ 1.689,00
<span class="variacionCompraVenta"><span class="alza"><i class="fa fa-arrow-up"></i> $ 10,00</span></span>
</td>
<td class="colVariacion">
<span class="variacion"><span class="alza"><i class="fa fa-arrow-up"></i> 0,60 %</span></span>
</td>
<td class="colSpread">
$ 29,00
</td>
<td class="colFecha">
<abbr class="timeago date" title="2026-12-11T18:01:00">viernes, 11 de diciembre de 2026 18:01</abbr>
</td>
</tr>
</table>
`

let failed = 0
function test(name: string, fn: () => void): void {
  try {
    fn()
    console.log(`ok   ${name}`)
  } catch (err) {
    failed++
    console.error(`FAIL ${name}\n     ${err instanceof Error ? err.message : String(err)}`)
  }
}

function find(rows: FxReading[], kind: string, region: string): FxReading {
  const hit = rows.filter((r) => r.kind === kind && r.region === region)
  assert.equal(hit.length, 1, `esperaba una sola lectura ${kind}/${region}, hay ${hit.length}`)
  return hit[0]
}

test('parseMoney entiende el formato argentino y toma el primer importe', () => {
  assert.equal(parseMoney('$ 1.665,00'), 1665)
  assert.equal(parseMoney('$ 1.660,56'), 1660.56)
  assert.equal(parseMoney('$ 950,5'), 950.5)
  assert.equal(parseMoney('1.665'), 1665)
  assert.equal(parseMoney('1665.50'), 1665.5)
  assert.equal(parseMoney('$ 12.345.678,90'), 12345678.9)
  assert.equal(parseMoney('$ 1.697,00 $ 10,00'), 1697)
  assert.equal(parseMoney(''), null)
  assert.equal(parseMoney('$ 0,00'), null)
  assert.equal(parseMoney('sin dato'), null)
})

test('parseQuoteTime: sin desplazamiento es hora argentina (UTC-3, sin horario de verano)', () => {
  assert.equal(parseQuoteTime('2026-12-11T18:01:00'), '2026-12-11T21:01:00.000Z')
  assert.equal(parseQuoteTime('2026-06-11T18:01:00'), '2026-06-11T21:01:00.000Z')
  assert.equal(parseQuoteTime('2026-12-11T18:00:00-03:00'), '2026-12-11T21:00:00.000Z')
  assert.equal(parseQuoteTime('2026-12-11T21:00:00Z'), '2026-12-11T21:00:00.000Z')
  assert.equal(parseQuoteTime('2026-12-11 23:30'), '2026-12-12T02:30:00.000Z')
  assert.equal(parseQuoteTime('hace 5 minutos'), null)
  assert.equal(parseQuoteTime(''), null)
})

test('slugify arma la región', () => {
  assert.equal(slugify('Córdoba'), 'cordoba')
  assert.equal(slugify('Buenos Aires'), 'buenos-aires')
  assert.equal(slugify('Capital Federal'), 'capital-federal')
  assert.equal(slugify('Entre Ríos'), 'entre-rios')
  assert.equal(slugify('Santiago del Estero'), 'santiago-del-estero')
  assert.equal(slugify('  Tucumán '), 'tucuman')
})

test('portada: cotizaciones nacionales con compra, venta y hora', () => {
  const rows = parseNational(HOME_FIXTURE)
  assert.deepEqual(rows.map((r) => r.kind).sort(), ['blue', 'ccl', 'mayorista', 'mep', 'promedio', 'tarjeta'])
  assert.ok(rows.every((r) => r.region === 'nacional' && r.source === 'infodolar'))

  const blue = find(rows, 'blue', 'nacional')
  assert.equal(blue.buy, 1660)
  assert.equal(blue.sell, 1680)
  assert.equal(blue.quoted_at, '2026-12-11T21:00:00.000Z')

  const mep = find(rows, 'mep', 'nacional')
  assert.equal(mep.buy, 1660.56)
  assert.equal(mep.sell, 1661.41)

  const ccl = find(rows, 'ccl', 'nacional')
  assert.equal(ccl.buy, 1760.97)
  assert.equal(ccl.sell, 1763.76)
  assert.equal(ccl.quoted_at, '2026-12-11T21:01:00.000Z')

  const mayorista = find(rows, 'mayorista', 'nacional')
  assert.equal(mayorista.buy, 1620)
  assert.equal(mayorista.sell, 1629)
  assert.equal(mayorista.quoted_at, '2026-12-11T18:50:00.000Z')
})

test('portada: la compra vacía queda en null y no se confunde con la variación', () => {
  const tarjeta = find(parseNational(HOME_FIXTURE), 'tarjeta', 'nacional')
  assert.equal(tarjeta.buy, null)
  assert.equal(tarjeta.sell, 2163.44)

  const soloVariacion = parseNational(`<table id="DolarPromedio"><tr>
    <td class="colNombre"><span class="nombre">Dólar Blue</span></td>
    <td class="colCompraVenta" data-order=""><span class="variacionCompraVenta"><span class="alza">$ 10,00</span></span></td>
    <td class="colCompraVenta" data-order="1680.00">$ 1.680,00 <span class="variacionCompraVenta"><span class="alza">$ 10,00</span></span></td>
    <td class="colFecha"><abbr class="timeago date" title="2026-12-11T18:00:00-03:00">x</abbr></td></tr></table>`)
  assert.equal(soloVariacion.length, 1)
  assert.equal(soloVariacion[0].buy, null)
  assert.equal(soloVariacion[0].sell, 1680)
})

test('portada: se saltean las marcas y lo que no reconocemos', () => {
  const rows = parseNational(HOME_FIXTURE)
  assert.equal(rows.length, 6)
  assert.ok(HOME_FIXTURE.includes('Fiwind') && HOME_FIXTURE.includes('turista'))
  assert.ok(!rows.some((r) => r.sell === 1673.93), 'Fiwind no es una cotización genérica')
  assert.ok(!rows.some((r) => r.sell === 1553.91), 'el dólar turista no está entre los tipos que guardamos')
})

test('blue por provincia: Córdoba 1665 / 1697', () => {
  const rows = parseProvinces(BLUE_FIXTURE)
  assert.deepEqual(
    rows.map((r) => r.region),
    ['buenos-aires', 'capital-federal', 'cordoba', 'santiago-del-estero', 'tucuman'],
  )
  assert.ok(rows.every((r) => r.kind === 'blue'))

  const cba = find(rows, 'blue', 'cordoba')
  assert.equal(cba.buy, 1665)
  assert.equal(cba.sell, 1697)
  assert.equal(cba.quoted_at, '2026-12-11T21:01:00.000Z')

  const caba = find(rows, 'blue', 'capital-federal')
  assert.equal(caba.buy, 1660)
  assert.equal(caba.sell, 1680)

  const ba = find(rows, 'blue', 'buenos-aires')
  assert.equal(ba.buy, 1669)
  assert.equal(ba.sell, 1697)
})

test('cada parser lee sólo su tabla', () => {
  assert.deepEqual(parseProvinces(HOME_FIXTURE), [])
  assert.deepEqual(parseNational(BLUE_FIXTURE), [])
  assert.ok(!parseProvinces(BLUE_FIXTURE).some((r) => r.sell === 9999))
  assert.equal(parseInfoDolar({ home: HOME_FIXTURE, blue: BLUE_FIXTURE }).length, 11)
  assert.deepEqual(parseInfoDolar({ home: '<html>mantenimiento</html>', blue: null }), [])
})

test('filas raras: entidades, sin hora, sin precios, repetidas', () => {
  const html = `<TABLE class="cotizaciones" id='cotizacionesBlueProvincias'>
    <tr><td class="colNombre"><a href="#">C&#243;rdoba</a></td><td class="colCompraVenta">$ 1.665,00</td><td class="colCompraVenta">$ 1.697,00</td><td class="colFecha"><abbr class="timeago date" title="2026-12-11T18:01:00">x</abbr></td></tr>
    <tr><td class="colNombre"><a href="#">C&oacute;rdoba</a></td><td class="colCompraVenta">$ 1.665,00</td><td class="colCompraVenta">$ 1.697,00</td><td class="colFecha"><abbr class="timeago date" title="2026-12-11T18:01:00">x</abbr></td></tr>
    <tr><td class="colNombre">Salta</td><td class="colCompraVenta">$ 1.660,00</td><td class="colCompraVenta">$ 1.697,00</td><td class="colFecha">sin hora</td></tr>
    <tr><td class="colNombre">Jujuy</td><td class="colCompraVenta"></td><td class="colCompraVenta"></td><td class="colFecha"><abbr title="2026-12-11T18:01:00">x</abbr></td></tr>
    <tr><td class="colNombre">Chaco</td><td class="colCompraVenta">$ 1.660,00</td><td class="colCompraVenta">$ 1.680,00</td><td class="colFecha"><abbr datetime="2026-12-11T18:05:00-03:00">x</abbr></td></tr>
  </TABLE>`
  const rows = parseProvinces(html)
  assert.deepEqual(rows.map((r) => r.region), ['cordoba', 'chaco'])
  assert.equal(rows[1].quoted_at, '2026-12-11T21:05:00.000Z')
})

test('isPlausible descarta fechas futuras, viejas y valores absurdos', () => {
  const now = Date.parse('2026-12-11T21:10:00Z')
  const base: FxReading = { source: 'infodolar', kind: 'blue', region: 'cordoba', buy: 1665, sell: 1697, quoted_at: '2026-12-11T21:01:00.000Z' }
  assert.equal(isPlausible(base, now), true)
  assert.equal(isPlausible({ ...base, buy: null }, now), true)
  assert.equal(isPlausible({ ...base, quoted_at: '2027-01-01T00:00:00.000Z' }, now), false)
  assert.equal(isPlausible({ ...base, quoted_at: '2026-11-01T00:00:00.000Z' }, now), false)
  assert.equal(isPlausible({ ...base, sell: 0.5 }, now), false)
  assert.equal(isPlausible({ ...base, buy: null, sell: null }, now), false)
})

// Páginas completas, si están a mano (no viajan con el repo).
const samplesDir = process.env.INFODOLAR_SAMPLES_DIR ?? ''
const homePath = `${samplesDir}/infodolar_home.html`
const bluePath = `${samplesDir}/infodolar_blue.html`
if (samplesDir && existsSync(homePath) && existsSync(bluePath)) {
  test('páginas completas guardadas: nacional 1660/1680, Córdoba 1665/1697, 24 provincias', () => {
    const home = readFileSync(homePath, 'utf8')
    const blue = readFileSync(bluePath, 'utf8')
    const rows = parseInfoDolar({ home, blue })

    const nacional = find(rows, 'blue', 'nacional')
    assert.equal(nacional.buy, 1660)
    assert.equal(nacional.sell, 1680)
    assert.equal(nacional.quoted_at, '2026-12-11T21:00:00.000Z')

    const cba = find(rows, 'blue', 'cordoba')
    assert.equal(cba.buy, 1665)
    assert.equal(cba.sell, 1697)
    assert.equal(cba.quoted_at, '2026-12-11T21:01:00.000Z')

    const provincias = rows.filter((r) => r.region !== 'nacional')
    assert.equal(provincias.length, 24)
    assert.ok(provincias.every((r) => r.kind === 'blue' && /^[a-z-]+$/.test(r.region)))
    assert.deepEqual(
      rows.filter((r) => r.region === 'nacional').map((r) => r.kind).sort(),
      ['blue', 'ccl', 'mayorista', 'mep', 'promedio', 'tarjeta'],
    )
    const now = Date.parse('2026-12-11T21:10:00Z')
    assert.ok(rows.every((r) => isPlausible(r, now)))
  })
} else {
  console.log('--   páginas completas: sin INFODOLAR_SAMPLES_DIR (se saltea)')
}

if (failed > 0) {
  console.error(`\n${failed} prueba(s) fallaron`)
  process.exit(1)
}
console.log('\ntodo ok')
