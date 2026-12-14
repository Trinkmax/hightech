// Las listas de ejemplo de los proveedores, tal como llegan por WhatsApp o por
// una planilla de Google. Sin imports: las usan la carga de ejemplo en la base
// (lists.ts) y el modo demo en memoria (fixtures.ts).

const TECNO = `🍎 *TECNO IMPORT* 🍎
📅 Lista actualizada — precios en USD billete

*SELLADOS · GARANTÍA APPLE 1 AÑO*

📱 *IPHONE 17 PRO MAX*
256GB Plata / Naranja / Azul — U$S 1.340
512GB Plata / Naranja — U$S 1.540
1TB Plata — U$S 1.750

📱 *IPHONE 17 PRO*
256GB Azul / Naranja / Plata — U$S 1.240
512GB Azul — U$S 1.440

📱 *IPHONE 17*
256GB Negro / Azul / Lavanda / Verde — U$S 920
512GB Negro — U$S 1.110

📱 *IPHONE AIR*
256GB Celeste / Negro / Dorado — U$S 1.040

📱 *IPHONE 16 PRO MAX*
256GB Desierto / Natural — U$S 1.190

📱 *IPHONE 16 PRO*
128GB Natural / Negro — U$S 990
256GB Desierto / Negro — U$S 1.080

📱 *IPHONE 16*
128GB Negro / Blanco / Rosa / Ultramar — U$S 790
256GB Negro / Rosa — U$S 890

📱 *IPHONE 16e*
128GB Negro / Blanco — U$S 585

📱 *IPHONE 15*
128GB Negro / Azul / Rosa — U$S 700
256GB Negro — U$S 790

📱 *IPHONE 13*
128GB Medianoche / Blanco — U$S 520

💬 Consultas por privado. Transferencia +3%. ¡Buenas ventas! 🚀`

const IPOINT_CSV = `Producto,Capacidad,Color,Precio USD
iPhone 17 Pro Max,256GB,Plata / Naranja,1350
iPhone 17 Pro,256GB,Azul / Plata,1245
iPhone 17,256GB,Negro / Blanco,915
iPhone Air,256GB,Celeste / Blanco,1050
iPhone 16 Pro,256GB,Natural,1095
iPhone 16,128GB,Negro / Verde,795
iPhone 16e,128GB,Negro / Blanco,590
iPhone 15,128GB,Negro / Verde,705
"iPad 11"" A16",128GB,Plata / Azul,390
"iPad Air 11"" M3",128GB,Gris espacial,620
"MacBook Air 13"" M4",16GB/256GB,Medianoche,1050
Apple Watch SE 2 44mm,,Medianoche,260
Apple Watch Series 10 46mm,,Negro,420
Apple Watch Ultra 2 49mm,,Natural,780
AirPods 4,,,140
AirPods 4 ANC,,,185
AirPods Pro 2,,,215
AirPods Max USB-C,,Azul,520`

const CBA = `🔥 *CBA CELL — USADOS SELECCIONADOS* 🔥
Todos con batería informada, sin detalles y con cargador

iPhone 11 64gb blanco 🔋84% → 215
iPhone 11 128gb negro 🔋87% → 250
iPhone 12 128gb azul 🔋86% → 300
iPhone 13 128gb medianoche 🔋89% → 390
iPhone 13 128gb rosa 🔋91% → 400
iPhone 13 Pro 128gb grafito 🔋87% → 480
iPhone 14 128gb azul 🔋90% → 490
iPhone 14 Pro 128gb violeta 🔋90% → 610
iPhone 14 Pro Max 256gb dorado 🔋88% → 720
iPhone 15 128gb negro 🔋94% → 610
iPhone 15 Pro 256gb natural 🔋92% → 850
iPhone 15 Pro Max 256gb natural 🔋91% → 940
iPhone 16 Pro 128gb desierto 🔋98% → 900

Consultar por otros modelos 📲`

const ZONE = `*APPLE ZONE MAYORISTA* 🍏

SELLADOS
▪\ufe0fiPhone 17 Pro Max 256 gb (plata, naranja) $1345
▪\ufe0fiPhone 17 Pro 256 gb (azul, naranja) $1235
▪\ufe0fiPhone 17 256 gb (negro, lavanda, verde) $925
▪\ufe0fiPhone Air 256 gb (celeste, negro) $1050
▪\ufe0fiPhone 16 Pro Max 256 gb (desierto) $1190
▪\ufe0fiPhone 16 Pro 256 gb (desierto, natural) $1090
▪\ufe0fiPhone 16 128 gb (blanco, rosa) $785
▪\ufe0fiPhone 15 128 gb (negro, azul) $695
▪\ufe0fiPhone 13 128 gb (medianoche) $515

ACCESORIOS
▪\ufe0fAirPods Pro 2 $210
▪\ufe0fAirPods 4 $138
▪\ufe0fCargador 20W original $20
▪\ufe0fApple Watch Series 10 46mm GPS $415
▪\ufe0fPS5 Slim Digital $540

Transferencia +3% | Envíos a todo el país`

/** Una sin firma, de alguien que nunca mandó: la que pregunta «¿de quién es?». */
export const DEMO_UNKNOWN = `📲 *LISTA DEL DÍA* 📲
Equipos sellados, entrega inmediata

✅ iPhone 17 Pro Max 256gb naranja - USD 1335
✅ iPhone 17 Pro 256gb plata - USD 1230
✅ iPhone 17 256gb negro - USD 918
✅ iPhone 16 Pro 128gb natural - USD 985
✅ iPhone 16 128gb rosa - USD 788
✅ iPhone 16e 128gb blanco - USD 580
✅ iPhone 15 128gb azul - USD 698
✅ AirPods Pro 2 - USD 208

Pedidos hasta las 18 hs 🚚`

/** La lista de ayer: la misma con algunos precios distintos (para ver qué subió y qué bajó). */
function yesterday(text: string, changes: [string, string][]): string {
  return changes.reduce((t, [from, to]) => t.replace(from, to), text)
}

export interface DemoList {
  key: string
  origin: 'whatsapp' | 'sheet'
  /** El texto tal como llega (para una planilla, el CSV crudo). */
  text: string
  /** Minutos después de las 9:00 de hoy en que «llegó». */
  minute: number
  previous?: string
}

export const DEMO_LISTS: DemoList[] = [
  {
    key: 'tecno', origin: 'whatsapp', text: TECNO, minute: 62,
    previous: yesterday(TECNO, [['U$S 1.340', 'U$S 1.350'], ['U$S 920', 'U$S 910'], ['U$S 790\n256GB Negro / Rosa', 'U$S 800\n256GB Negro / Rosa'], ['U$S 585', 'U$S 590']]),
  },
  { key: 'ipoint', origin: 'sheet', text: IPOINT_CSV, minute: 35 },
  { key: 'cba', origin: 'whatsapp', text: CBA, minute: 95 },
  {
    key: 'zone', origin: 'whatsapp', text: ZONE, minute: 124,
    previous: yesterday(ZONE, [['$1235', '$1250'], ['$785', '$790'], ['$210', '$205']]),
  },
]
