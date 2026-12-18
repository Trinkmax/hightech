// ⚠️ COPIA GENERADA de src/lib/domain/photos-data.ts — no editar acá. Correr: npm run sync:shared
// Generado por scripts/fotos/procesar.py: no editar a mano.

export interface PhotoData {
  slug: string
  /** Ancho / alto de cada vista. */
  duo: number
  back?: number
  front?: number
  /** Dónde arranca el frente dentro del par (fracción del ancho). */
  split?: number
  /** Alto real en mm: para poner dos modelos a escala. */
  mm?: number
  /** Alto en px del tamaño grande de cada vista (par, dorso, frente). */
  px: number[]
  /** [archivo, nombre, tono medido en la foto] */
  colors: [slug: string, name: string, tone: string][]
}

/** Cambia cuando cambia alguna foto: va en la dirección, así nadie queda con una vieja guardada. */
export const PHOTOS_VERSION = 'e0eff5e5'

export const PHOTOS: Record<string, PhotoData> = {
  'iPhone 13 mini': {
    slug: 'iphone-13-mini', duo: 0.7526, back: 0.4958, front: 0.4931, split: 0.3448, mm: 131.5, px: [578, 1000, 578],
    colors: [
      ['azul', 'Azul', '#23607e'],
      ['blanco-estrella', 'Blanco estrella', '#f9f4f0'],
      ['medianoche', 'Medianoche', '#181f26'],
      ['product-red', 'Product Red', '#a00413'],
      ['rosa', 'Rosa', '#f7ddd7'],
      ['verde', 'Verde', '#374936'],
    ],
  },
  'iPhone 13': {
    slug: 'iphone-13', duo: 0.7376, back: 0.4954, front: 0.4922, split: 0.3326, mm: 146.7, px: [644, 1000, 644],
    colors: [
      ['azul', 'Azul', '#22607e'],
      ['blanco-estrella', 'Blanco estrella', '#f8f4ee'],
      ['medianoche', 'Medianoche', '#181e26'],
      ['product-red', 'Product Red', '#a00313'],
      ['rosa', 'Rosa', '#f8ddd7'],
      ['verde', 'Verde', '#364936'],
    ],
  },
  'iPhone 13 Pro': {
    slug: 'iphone-13-pro', duo: 0.7867, back: 0.495, front: 0.4907, split: 0.3772, mm: 146.7, px: [647, 1000, 646],
    colors: [
      ['azul-alpino', 'Azul alpino', '#96aec6'],
      ['grafito', 'Grafito', '#5a5956'],
      ['oro', 'Oro', '#f3e2cc'],
      ['plata', 'Plata', '#f0f0eb'],
      ['verde-alpino', 'Verde alpino', '#4f5f4e'],
    ],
  },
  'iPhone 13 Pro Max': {
    slug: 'iphone-13-pro-max', duo: 0.7553, back: 0.4927, front: 0.4879, split: 0.3558, mm: 160.8, px: [707, 1000, 705],
    colors: [
      ['azul-alpino', 'Azul alpino', '#96aec7'],
      ['grafito', 'Grafito', '#5a5956'],
      ['oro', 'Oro', '#f3e2cc'],
      ['plata', 'Plata', '#f0f1eb'],
      ['verde-alpino', 'Verde alpino', '#4e5e4e'],
    ],
  },
  'iPhone 14': {
    slug: 'iphone-14', duo: 0.7554, back: 0.4946, front: 0.4907, split: 0.3504, mm: 146.7, px: [646, 1000, 646],
    colors: [
      ['amarillo', 'Amarillo', '#fae470'],
      ['azul', 'Azul', '#9eb2c4'],
      ['blanco-estrella', 'Blanco estrella', '#f7f2ee'],
      ['medianoche', 'Medianoche', '#1a2228'],
      ['product-red', 'Product Red', '#ef0424'],
      ['purpura', 'Púrpura', '#e6ddec'],
    ],
  },
  'iPhone 14 Plus': {
    slug: 'iphone-14-plus', duo: 0.732, back: 0.492, front: 0.488, split: 0.3333, mm: 160.8, px: [709, 1000, 709],
    colors: [
      ['amarillo', 'Amarillo', '#fae470'],
      ['azul', 'Azul', '#9eb2c4'],
      ['blanco-estrella', 'Blanco estrella', '#f7f2ee'],
      ['medianoche', 'Medianoche', '#1b2228'],
      ['product-red', 'Product Red', '#f00424'],
      ['purpura', 'Púrpura', '#e6ddec'],
    ],
  },
  'iPhone 14 Pro': {
    slug: 'iphone-14-pro', duo: 0.8136, back: 0.492, front: 0.4884, split: 0.3996, mm: 147.5, px: [649, 1000, 649],
    colors: [
      ['morado-oscuro', 'Morado oscuro', '#5b5262'],
      ['negro-espacial', 'Negro espacial', '#42403e'],
      ['oro', 'Oro', '#f4e7ce'],
      ['plata', 'Plata', '#eef0f0'],
    ],
  },
  'iPhone 14 Pro Max': {
    slug: 'iphone-14-pro-max', duo: 0.7616, back: 0.4889, front: 0.4852, split: 0.363, mm: 160.7, px: [709, 1000, 709],
    colors: [
      ['morado-oscuro', 'Morado oscuro', '#5a5262'],
      ['negro-espacial', 'Negro espacial', '#43403e'],
      ['oro', 'Oro', '#f4e7ce'],
      ['plata', 'Plata', '#eef0f0'],
    ],
  },
  'iPhone 15': {
    slug: 'iphone-15', duo: 0.7615, back: 0.4923, front: 0.4878, split: 0.3594, mm: 147.6, px: [654, 1000, 654],
    colors: [
      ['amarillo', 'Amarillo', '#fcf8de'],
      ['azul', 'Azul', '#f2f6f6'],
      ['negro', 'Negro', '#4a4c4c'],
      ['rosa', 'Rosa', '#fce4e3'],
      ['verde', 'Verde', '#f1f4e6'],
    ],
  },
  'iPhone 15 Plus': {
    slug: 'iphone-15-plus', duo: 0.7493, back: 0.49, front: 0.4873, split: 0.3496, mm: 160.9, px: [710, 1000, 710],
    colors: [
      ['amarillo', 'Amarillo', '#fdf8de'],
      ['azul', 'Azul', '#f2f6f6'],
      ['negro', 'Negro', '#4b4c4d'],
      ['rosa', 'Rosa', '#fde4e3'],
      ['verde', 'Verde', '#f1f5e5'],
    ],
  },
  'iPhone 15 Pro': {
    slug: 'iphone-15-pro', duo: 0.8114, back: 0.4889, front: 0.4853, split: 0.4019, mm: 146.6, px: [647, 1000, 647],
    colors: [
      ['titanio-azul', 'Titanio azul', '#4f545e'],
      ['titanio-blanco', 'Titanio blanco', '#eceae6'],
      ['titanio-natural', 'Titanio natural', '#a9a59e'],
      ['titanio-negro', 'Titanio negro', '#4d4c4b'],
    ],
  },
  'iPhone 15 Pro Max': {
    slug: 'iphone-15-pro-max', duo: 0.8068, back: 0.487, front: 0.4838, split: 0.4003, mm: 159.9, px: [709, 1000, 709],
    colors: [
      ['titanio-azul', 'Titanio azul', '#505460'],
      ['titanio-blanco', 'Titanio blanco', '#ecece6'],
      ['titanio-natural', 'Titanio natural', '#aaa69e'],
      ['titanio-negro', 'Titanio negro', '#4e4d4c'],
    ],
  },
  'iPhone 16': {
    slug: 'iphone-16', duo: 0.818, back: 0.4916, front: 0.4899, split: 0.4011, mm: 147.6, px: [643, 1000, 643],
    colors: [
      ['azul-ultramar', 'Azul ultramar', '#91a4ea'],
      ['blanco', 'Blanco', '#f6f6f4'],
      ['negro', 'Negro', '#464647'],
      ['rosa', 'Rosa', '#eeaad6'],
      ['verde-azulado', 'Verde azulado', '#aad0ce'],
    ],
  },
  'iPhone 16 Plus': {
    slug: 'iphone-16-plus', duo: 0.8071, back: 0.4904, front: 0.4857, split: 0.3982, mm: 160.9, px: [700, 1000, 700],
    colors: [
      ['azul-ultramar', 'Azul ultramar', '#92a4ea'],
      ['blanco', 'Blanco', '#f6f6f4'],
      ['negro', 'Negro', '#464648'],
      ['rosa', 'Rosa', '#eea9d6'],
      ['verde-azulado', 'Verde azulado', '#aacfce'],
    ],
  },
  'iPhone 16 Pro': {
    slug: 'iphone-16-pro', duo: 0.8092, back: 0.4839, front: 0.4815, split: 0.4049, mm: 149.6, px: [650, 1000, 650],
    colors: [
      ['titanio-blanco', 'Titanio blanco', '#f0f0ef'],
      ['titanio-color-desierto', 'Titanio color desierto', '#e2d4c6'],
      ['titanio-natural', 'Titanio natural', '#d2cdc6'],
      ['titanio-negro', 'Titanio negro', '#646464'],
    ],
  },
  'iPhone 16 Pro Max': {
    slug: 'iphone-16-pro-max', duo: 0.7983, back: 0.482, front: 0.481, split: 0.3975, mm: 163.0, px: [709, 1000, 709],
    colors: [
      ['titanio-blanco', 'Titanio blanco', '#f0f0f0'],
      ['titanio-color-desierto', 'Titanio color desierto', '#e4d5c8'],
      ['titanio-natural', 'Titanio natural', '#d4cfc8'],
      ['titanio-negro', 'Titanio negro', '#636364'],
    ],
  },
  'iPhone 16e': {
    slug: 'iphone-16e', duo: 0.8232, back: 0.4867, front: 0.4898, split: 0.4049, mm: 146.7, px: [639, 639, 639],
    colors: [
      ['blanco', 'Blanco', '#f7f7f5'],
      ['negro', 'Negro', '#424244'],
    ],
  },
  'iPhone 17': {
    slug: 'iphone-17', duo: 0.8049, back: 0.4785, front: 0.4808, split: 0.4027, mm: 149.6, px: [651, 650, 651],
    colors: [
      ['azul-neblina', 'Azul neblina', '#b1c1d8'],
      ['blanco', 'Blanco', '#f8f6f4'],
      ['lavanda', 'Lavanda', '#ede1f2'],
      ['negro', 'Negro', '#626462'],
      ['verde-salvia', 'Verde salvia', '#bdc8a0'],
    ],
  },
  'iPhone Air': {
    slug: 'iphone-air', duo: 0.8053, back: 0.4786, front: 0.4823, split: 0.4011, mm: 156.2, px: [678, 677, 678],
    colors: [
      ['azul-cielo', 'Azul cielo', '#e5eef4'],
      ['blanco-nube', 'Blanco nube', '#f6f6f6'],
      ['dorado-claro', 'Dorado claro', '#f6f4ee'],
      ['negro-espacial', 'Negro espacial', '#40403e'],
    ],
  },
  'iPhone 17 Pro': {
    slug: 'iphone-17-pro', duo: 0.8083, back: 0.4801, front: 0.4831, split: 0.4023, mm: 150.0, px: [652, 652, 652],
    colors: [
      ['azul-oscuro', 'Azul oscuro', '#3c4152'],
      ['naranja-cosmico', 'Naranja cósmico', '#f78644'],
      ['plata', 'Plata', '#eaeae8'],
    ],
  },
  'iPhone 17 Pro Max': {
    slug: 'iphone-17-pro-max', duo: 0.7789, back: 0.4775, front: 0.4803, split: 0.3834, mm: 163.4, px: [710, 710, 710],
    colors: [
      ['azul-oscuro', 'Azul oscuro', '#3d4152'],
      ['naranja-cosmico', 'Naranja cósmico', '#f88644'],
      ['plata', 'Plata', '#ebebe9'],
    ],
  },
  'iPhone 17e': {
    slug: 'iphone-17e', duo: 0.8216, back: 0.4867, front: 0.4898, split: 0.4038, mm: 146.7, px: [639, 639, 639],
    colors: [
      ['blanco', 'Blanco', '#f7f7f5'],
      ['negro', 'Negro', '#424244'],
      ['rosa-palo', 'Rosa palo', '#feeeec'],
    ],
  },
  'iPhone 18 Pro': {
    slug: 'iphone-18-pro', duo: 0.828, back: 0.48, front: 0.4823, split: 0.4174, mm: 150.0, px: [651, 650, 651],
    colors: [
      ['azul-glacial', 'Azul glacial', '#aab6c8'],
      ['burdeos', 'Burdeos', '#4c2c32'],
      ['negro', 'Negro', '#202022'],
      ['plata', 'Plata', '#dadad8'],
    ],
  },
  'iPhone 18 Pro Max': {
    slug: 'iphone-18-pro-max', duo: 0.8183, back: 0.4775, front: 0.4803, split: 0.4131, mm: 163.4, px: [710, 710, 710],
    colors: [
      ['azul-glacial', 'Azul glacial', '#aab6c8'],
      ['burdeos', 'Burdeos', '#4c2d33'],
      ['negro', 'Negro', '#202022'],
      ['plata', 'Plata', '#dadad8'],
    ],
  },
  'iPhone Duo': {
    slug: 'iphone-duo', duo: 1.1389, px: [511, 511, 511],
    colors: [
      ['blanco-estelar', 'Blanco estelar', '#ddd8d2'],
      ['cielo-nocturno', 'Cielo nocturno', '#2c3441'],
    ],
  },
}
