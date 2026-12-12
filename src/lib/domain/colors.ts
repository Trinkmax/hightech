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
