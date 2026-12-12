// =============================================================================
// ¿Este texto es una lista de precios? Primero las reglas (gratis e
// instantáneas) y, si casi no encuentran nada en un texto largo, la IA.
//
// No sabe nada de Anthropic: quien llama le pasa «cómo pedirle a la IA» (en
// fonos-ai, el SDK; en fonos-ingest, un pedido interno a fonos-ai). Así las
// funciones que sólo necesitan las reglas no cargan nada más.
// =============================================================================
import { hasPrice, type ListItem } from './lists.ts'
import { parsePriceList } from './price-list-parser.ts'

export interface Interpreted {
  /** Vacío = no es una lista (o no se pudo leer nada con precio). */
  items: ListItem[]
  parser: 'rules' | 'ai'
  /** Renglones que las reglas no reconocieron (sólo informativo). */
  ignored: number
}

/** ¿Tiene pinta de lista? Para no gastarle IA al dueño con cada mensaje largo de un grupo. */
function looksLikeList(text: string): boolean {
  const lines = text.split(/\r?\n/).filter((l) => l.trim()).length
  const prices = text.match(/(?<![\d.,])\d{3,}(?:[.,]\d{3})*(?![\d])/g)?.length ?? 0
  return lines >= 3 && prices >= 2
}

/**
 * `explicit` = quien llama afirma que ES una lista (la API de listas): alcanza
 * con un producto. Si no (un mensaje de chat de un proveedor), las reglas
 * tienen que encontrar tres para no tomar por lista un «el 15 pro te lo dejo
 * en 900», y a la IA sólo se le consulta si el texto tiene pinta de lista.
 *
 * `ai` devuelve los productos que leyó el modelo, o null si no hay IA
 * disponible (sin clave, falló): ahí vale lo que hayan encontrado las reglas.
 */
export async function interpretPriceList(
  text: string,
  opts: { explicit: boolean; ai?: (text: string) => Promise<ListItem[] | null> },
): Promise<Interpreted> {
  const rules = parsePriceList(text)
  const fromRules = rules.items.filter(hasPrice)
  const ignored = rules.ignored.length
  // Las reglas también guardan renglones con precio cuyo producto no reconocen
  // (confianza baja). En una lista sirven; en una charla («te transfiero 1200
  // hoy») no son productos. Para decidir si un mensaje ES una lista sólo
  // cuentan los reconocidos.
  const found = opts.explicit ? fromRules.length : fromRules.filter((i) => i.confidence >= 0.6).length
  if (found >= 3) return { items: fromRules, parser: 'rules', ignored }

  if (opts.ai && text.length > 200 && (opts.explicit || looksLikeList(text))) {
    const items = await opts.ai(text)
    if (items && items.length > (opts.explicit ? fromRules.length : 0)) return { items, parser: 'ai', ignored: 0 }
  }
  return { items: opts.explicit ? fromRules : [], parser: 'rules', ignored }
}
