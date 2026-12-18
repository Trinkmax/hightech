// ⚠️ COPIA GENERADA de src/lib/domain/colors.ts — no editar acá. Correr: npm run sync:shared
// El color de un equipo como muestra en pantalla («Desierto» → un arena).
// Los tonos siguen los de Apple, apenas más saturados para que se distingan
// en un círculo de 14 px.

const MAP: Record<string, string> = {
  negro: '#1f1f21', medianoche: '#232a36', 'negro espacial': '#2b2a2c', grafito: '#55524f', 'gris espacial': '#59575a', gris: '#8e8e93',
  blanco: '#f4f3ee', 'blanco estelar': '#efe9df', estelar: '#efe9df', plata: '#dfe0e2', plateado: '#dfe0e2',
  natural: '#bdb6aa', 'titanio natural': '#bdb6aa', desierto: '#c9a886', 'titanio desierto': '#c9a886', dorado: '#ecd9b4', oro: '#ecd9b4',
  azul: '#4b74b8', celeste: '#a9cdec', ultramar: '#7f97ff', sierra: '#a5c1dc', pacifico: '#31597a',
  rosa: '#f7bfd0', verde: '#a8dcc5', salvia: '#b4c4a8', amarillo: '#f5df72', rojo: '#d92b33', coral: '#ff7f6b',
  violeta: '#a99be0', lavanda: '#cbbfee', lila: '#cbbfee', purpura: '#5b4d7a', naranja: '#f08a3e',
  // Los nombres compuestos de Apple ganan a su palabra suelta («titanio negro» no es negro puro).
  'titanio negro': '#3c3c3e', 'titanio blanco': '#f0efea', 'titanio azul': '#3f4a5c', 'verde noche': '#4e5a50', 'verde alpino': '#56685a',
  'azul sierra': '#a5c1dc', 'azul pacifico': '#31597a', 'morado oscuro': '#5a4f66', 'verde azulado': '#a9d3cf', 'azul niebla': '#aabdd6',
  'blanco nube': '#f3f3f0', 'oro claro': '#eee0c2', 'azul profundo': '#2f3e5c', 'naranja cosmico': '#e8773a', 'oro rosa': '#ecc9c0',
  burdeos: '#5f3138', borgona: '#5f3138', bordo: '#5f3138', glacial: '#a9b9d2', glaciar: '#a9b9d2', 'azul glacial': '#a9b9d2',
  morado: '#a99be0', 'purpura profundo': '#5a4f66', 'rosa palo': '#fbe6e5', 'cielo nocturno': '#2c3441', 'azul cielo': '#dbe8f2',
}

const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

/** Devuelve un color CSS para el nombre, o null si no se reconoce. */
export function swatch(name: string | null | undefined): string | null {
  if (!name) return null
  const key = fold(name)
  if (MAP[key]) return MAP[key]
  const word = key.split(/\s+/).find((w) => MAP[w])
  return word ? MAP[word] : null
}
