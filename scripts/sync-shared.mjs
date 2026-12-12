// Copia las librerías puras de dominio (src/lib/domain) a las Edge Functions
// (supabase/functions/_shared): Deno no puede importar desde src/. Una sola
// fuente de verdad; la copia lleva un encabezado para que nadie la edite.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const from = join(root, 'src/lib/domain')
const to = join(root, 'supabase/functions/_shared')
mkdirSync(to, { recursive: true })

// Sólo lo que usan las funciones (lo demás es de la app).
const SHARED = new Set(['pricing.ts', 'price-list-parser.ts'])

for (const file of readdirSync(from)) {
  if (!SHARED.has(file)) continue
  const body = readFileSync(join(from, file), 'utf8')
  const header = `// ⚠️ COPIA GENERADA de src/lib/domain/${file} — no editar acá. Correr: npm run sync:shared\n`
  writeFileSync(join(to, file), header + body)
  console.log('→ _shared/' + file)
}
