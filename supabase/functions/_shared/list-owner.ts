// ⚠️ COPIA GENERADA de src/lib/domain/list-owner.ts — no editar acá. Correr: npm run sync:shared
// ¿De qué proveedor es esta lista? Las que se reenvían desde una comunidad o un
// grupo llegan todas del mismo celular: no hay remitente que lo diga. Se deduce
// del texto, sin IA: por el nombre (si la firma) o por el formato, comparándola
// con las listas anteriores de cada uno (el mismo proveedor escribe casi los
// mismos renglones todos los días; sólo cambian los precios).
//
// Si no hay certeza devuelve null y decide una persona: atribuirle precios al
// proveedor equivocado es peor que preguntar. Código puro, compartido con
// fonos-ingest (npm run sync:shared).

export interface ListOwner {
  id: string
  name: string
  /** El texto de sus últimas listas (dos o tres alcanzan). */
  lists: string[]
}

export interface OwnerGuess {
  id: string
  /** nombre: la lista lo nombra · formato: se parece a las que ya mandó. */
  by: 'nombre' | 'formato'
}

/** Minúsculas, sin acentos, sin formato de WhatsApp, emojis ni puntuación. */
function plain(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

// Palabras que están en el nombre de medio rubro: solas no identifican a nadie.
const GENERIC = new Set(
  ('apple iphone iphones ipad mac import imports importados importaciones importadora importador distribuidora distribuidor mayorista ' +
    'mayoristas store stock shop tienda tech tecno cell celulares cel phone phones mobile electronica digital oficial argentina arg ' +
    'cordoba cba buenos aires caba rosario mendoza proveedor lista precios grupo group srl sa sas de del la el los las y').split(' '),
)

/** Dónde firma la gente: los primeros renglones y los últimos. */
function edges(text: string): string {
  const lines = text.split(/\r?\n/).map(plain).filter(Boolean)
  return ` ${[...lines.slice(0, 8), ...lines.slice(-5)].join(' | ')} `
}

/** Qué tan seguro es que la lista nombra a este proveedor: el nombre entero (2) o su palabra propia (1). */
function nameScore(where: string, name: string): number {
  const full = plain(name)
  if (full.length < 3) return 0
  const words = full.split(' ')
  const own = words.filter((w) => w.length >= 4 && !GENERIC.has(w))
  if (where.includes(` ${full} `)) return own.length || words.length > 1 ? 2 : 0
  return own.length > 0 && own.every((w) => where.includes(` ${w} `)) ? 1 : 0
}

const STORAGE = new Set(['64', '128', '256', '512', '1024'])

/**
 * El «molde» de cada renglón: con sus emojis y separadores, pero sin los
 * precios (que cambian todos los días). «📱 16 128GB ➡️ U$S 815» → «📱 16 128gb ➡️ u$s #».
 */
function shapes(text: string): Set<string> {
  const out = new Set<string>()
  for (const line of text.split(/\r?\n/)) {
    const s = line
      .toLowerCase()
      .replace(/[*_~`]/g, '')
      .replace(/\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?/g, '#')
      .replace(/\d[\d.,]*/g, (n) => {
        const digits = n.replace(/\D/g, '')
        return digits.length >= 3 && !STORAGE.has(digits) ? '#' : n
      })
      .replace(/\s+/g, ' ')
      .trim()
    // Un renglón de dos letras o un separador no dice nada de quién la escribió.
    if (s.replace(/[^\p{L}\p{N}]/gu, '').length >= 4) out.add(s)
  }
  return out
}

/** Cuántos renglones comparten, sobre la más corta de las dos (una puede traer sólo los usados). */
function likeness(a: Set<string>, b: Set<string>): number {
  if (a.size < 4 || b.size < 4) return 0
  let same = 0
  for (const s of a) if (b.has(s)) same++
  return same < 4 ? 0 : same / Math.min(a.size, b.size)
}

const ENOUGH = 0.4
/** Cuánto más se tiene que parecer al primero que al segundo. */
const CLEAR = 0.2

export function guessOwner(text: string, owners: ListOwner[]): OwnerGuess | null {
  if (!text.trim() || owners.length === 0) return null

  const where = edges(text)
  const named = owners.map((o) => ({ id: o.id, score: nameScore(where, o.name) })).filter((x) => x.score > 0)
  const best = Math.max(0, ...named.map((x) => x.score))
  const top = named.filter((x) => x.score === best)
  if (top.length === 1) return { id: top[0].id, by: 'nombre' }

  // Si nombra a dos (o a nadie), desempata el formato; si nombra a dos, sólo entre ellos.
  const mine = shapes(text)
  const among = top.length > 1 ? owners.filter((o) => top.some((t) => t.id === o.id)) : owners
  const ranked = among
    .map((o) => ({ id: o.id, like: Math.max(0, ...o.lists.map((l) => likeness(mine, shapes(l)))) }))
    .sort((a, b) => b.like - a.like)
  if (!ranked.length || ranked[0].like < ENOUGH) return null
  if (ranked.length > 1 && ranked[0].like - ranked[1].like < CLEAR) return null
  return { id: ranked[0].id, by: 'formato' }
}
