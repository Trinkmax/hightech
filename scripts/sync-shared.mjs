// Copia el código puro que comparten la app y las Edge Functions: Deno no puede
// importar desde src/. Una sola fuente de verdad; la copia lleva un encabezado
// para que nadie la edite. Entre ellos se importan con extensión («./pending.ts»),
// así el mismo archivo anda en Next, en Node y en Deno.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const to = join(root, 'supabase/functions/_shared')
mkdirSync(to, { recursive: true })

// Sólo lo que usan las funciones (lo demás es de la app).
const SHARED = [
  'src/lib/domain/pricing.ts',
  'src/lib/domain/price-list-parser.ts',
  'src/lib/domain/list-owner.ts',
  'src/lib/chats/pending.ts',
  'src/lib/chats/followups.ts',
  'src/lib/domain/agenda.ts',
  // Presupuestos que arma y manda Tex solo (las mismas plantillas que la app).
  'src/lib/domain/presupuesto.ts',
  'src/lib/domain/quote-draw.ts',
  'src/lib/domain/quote-auto.ts',
  'src/lib/domain/sale-catalog.ts',
  'src/lib/domain/device-art.ts',
  'src/lib/domain/art-paint.ts',
  'src/lib/domain/devices.ts',
  'src/lib/domain/colors.ts',
  // Las fotos de los equipos: qué foto le toca a cada modelo y color.
  'src/lib/domain/photos.ts',
  'src/lib/domain/photos-data.ts',
]

for (const file of SHARED) {
  const body = readFileSync(join(root, file), 'utf8')
  const header = `// ⚠️ COPIA GENERADA de ${file} — no editar acá. Correr: npm run sync:shared\n`
  writeFileSync(join(to, basename(file)), header + body)
  console.log('→ _shared/' + basename(file))
}
