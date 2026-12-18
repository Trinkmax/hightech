// ⚠️ COPIA GENERADA de src/lib/domain/devices.ts — no editar acá. Correr: npm run sync:shared
// =============================================================================
// Los equipos que se tasan y se dibujan: modelo, año, capacidades, colores y
// cómo es por fuera (dónde va la cámara, si tiene isla, muesca o botón).
//
// PURO y sin imports de la app. Los nombres son los mismos que escribe el
// intérprete de listas («iPhone 16 Pro Max», «iPad Air 11" M3»), así una
// tasación encuentra el usado del mismo modelo en las listas de los
// proveedores. Lo que no está acá (otra marca, un modelo nuevo) se escribe a
// mano y se dibuja con la silueta genérica de su categoría.
// =============================================================================

export type DeviceCategory = 'iphone' | 'ipad' | 'mac' | 'watch' | 'airpods' | 'console' | 'android' | 'accessory' | 'other'

/** Cómo es la cámara de atrás: decide la silueta de un iPhone. */
export type CameraLayout =
  | 'se' // una lente chica, sin módulo (SE)
  | 'single' // una lente en un módulo chico (16e)
  | 'dual-v' // dos lentes una arriba de otra (11, 12)
  | 'dual-d' // dos lentes en diagonal (13, 14, 15)
  | 'pill' // dos lentes en una cápsula vertical (16, 17)
  | 'pro' // tres lentes en un módulo cuadrado (11 Pro → 16 Pro)
  | 'bar' // meseta de lado a lado con una lente (Air)
  | 'plateau' // meseta de lado a lado con tres lentes (17 Pro en adelante)

/** Cómo es la pantalla: botón de inicio, muesca o isla. */
export type FrontLayout = 'home' | 'notch' | 'island'

export interface DeviceModel {
  name: string
  category: DeviceCategory
  year: number
  /** Capacidades («128GB», «1TB»; en Mac «16GB/512GB»; en relojes, el tamaño «46mm»). */
  storages: string[]
  /** Colores como los nombra Apple en castellano. Vacío si no los sabemos: se escribe a mano. */
  colors: string[]
  camera?: CameraLayout
  front?: FrontLayout
  /** mini · regular · max: el tamaño relativo del dibujo. */
  size?: 'mini' | 'regular' | 'max'
  /** Titanio o aluminio: el tono del marco. */
  frame?: 'titanium' | 'aluminum' | 'steel'
  biometric?: 'faceid' | 'touchid'
  /** Los de EE. UU. vienen sólo con eSIM (desde el 14). */
  esimOnlyUS?: boolean
}

const IPHONE = (
  name: string, year: number, storages: string[], colors: string[], camera: CameraLayout, front: FrontLayout,
  more: Partial<DeviceModel> = {},
): DeviceModel => ({
  name, category: 'iphone', year, storages, colors, camera, front, size: 'regular', biometric: front === 'home' ? 'touchid' : 'faceid',
  esimOnlyUS: year >= 2022 && front !== 'home', ...more,
})

const S64 = ['64GB', '128GB', '256GB']
const S128 = ['128GB', '256GB', '512GB']
const S128T = ['128GB', '256GB', '512GB', '1TB']
const S256T = ['256GB', '512GB', '1TB']

/** Del más nuevo al más viejo. */
export const IPHONES: DeviceModel[] = [
  IPHONE('iPhone 18 Pro Max', 2026, [...S256T, '2TB'], ['Negro', 'Plata', 'Azul glacial', 'Burdeos'], 'plateau', 'island', { size: 'max', frame: 'aluminum' }),
  IPHONE('iPhone 18 Pro', 2026, S256T, ['Negro', 'Plata', 'Azul glacial', 'Burdeos'], 'plateau', 'island', { frame: 'aluminum' }),
  IPHONE('iPhone Duo', 2026, S256T, ['Cielo nocturno', 'Blanco estelar'], 'bar', 'island', { size: 'max', frame: 'titanium' }),
  IPHONE('iPhone 17e', 2026, S128, ['Negro', 'Blanco', 'Rosa palo'], 'single', 'notch'),
  IPHONE('iPhone 17 Pro Max', 2025, [...S256T, '2TB'], ['Plata', 'Azul profundo', 'Naranja cósmico'], 'plateau', 'island', { size: 'max', frame: 'aluminum' }),
  IPHONE('iPhone 17 Pro', 2025, S256T, ['Plata', 'Azul profundo', 'Naranja cósmico'], 'plateau', 'island', { frame: 'aluminum' }),
  IPHONE('iPhone Air', 2025, S256T, ['Negro espacial', 'Blanco nube', 'Oro claro', 'Celeste'], 'bar', 'island', { size: 'max', frame: 'titanium' }),
  IPHONE('iPhone 17', 2025, ['256GB', '512GB'], ['Negro', 'Blanco', 'Azul niebla', 'Salvia', 'Lavanda'], 'pill', 'island'),
  IPHONE('iPhone 16e', 2025, S128, ['Negro', 'Blanco'], 'single', 'notch'),
  IPHONE('iPhone 16 Pro Max', 2024, S256T, ['Titanio negro', 'Titanio blanco', 'Titanio natural', 'Titanio desierto'], 'pro', 'island', { size: 'max', frame: 'titanium' }),
  IPHONE('iPhone 16 Pro', 2024, S128T, ['Titanio negro', 'Titanio blanco', 'Titanio natural', 'Titanio desierto'], 'pro', 'island', { frame: 'titanium' }),
  IPHONE('iPhone 16 Plus', 2024, S128, ['Negro', 'Blanco', 'Rosa', 'Verde azulado', 'Ultramar'], 'pill', 'island', { size: 'max' }),
  IPHONE('iPhone 16', 2024, S128, ['Negro', 'Blanco', 'Rosa', 'Verde azulado', 'Ultramar'], 'pill', 'island'),
  IPHONE('iPhone 15 Pro Max', 2023, S256T, ['Titanio negro', 'Titanio blanco', 'Titanio azul', 'Titanio natural'], 'pro', 'island', { size: 'max', frame: 'titanium' }),
  IPHONE('iPhone 15 Pro', 2023, S128T, ['Titanio negro', 'Titanio blanco', 'Titanio azul', 'Titanio natural'], 'pro', 'island', { frame: 'titanium' }),
  IPHONE('iPhone 15 Plus', 2023, S128, ['Negro', 'Azul', 'Verde', 'Amarillo', 'Rosa'], 'dual-d', 'island', { size: 'max' }),
  IPHONE('iPhone 15', 2023, S128, ['Negro', 'Azul', 'Verde', 'Amarillo', 'Rosa'], 'dual-d', 'island'),
  IPHONE('iPhone 14 Pro Max', 2022, S128T, ['Negro espacial', 'Plata', 'Oro', 'Morado oscuro'], 'pro', 'island', { size: 'max', frame: 'steel' }),
  IPHONE('iPhone 14 Pro', 2022, S128T, ['Negro espacial', 'Plata', 'Oro', 'Morado oscuro'], 'pro', 'island', { frame: 'steel' }),
  IPHONE('iPhone 14 Plus', 2022, S128, ['Medianoche', 'Blanco estelar', 'Azul', 'Violeta', 'Rojo', 'Amarillo'], 'dual-d', 'notch', { size: 'max' }),
  IPHONE('iPhone 14', 2022, S128, ['Medianoche', 'Blanco estelar', 'Azul', 'Violeta', 'Rojo', 'Amarillo'], 'dual-d', 'notch'),
  IPHONE('iPhone SE 3', 2022, S64, ['Medianoche', 'Blanco estelar', 'Rojo'], 'se', 'home', { size: 'mini' }),
  IPHONE('iPhone 13 Pro Max', 2021, S128T, ['Grafito', 'Oro', 'Plata', 'Azul sierra', 'Verde alpino'], 'pro', 'notch', { size: 'max', frame: 'steel' }),
  IPHONE('iPhone 13 Pro', 2021, S128T, ['Grafito', 'Oro', 'Plata', 'Azul sierra', 'Verde alpino'], 'pro', 'notch', { frame: 'steel' }),
  IPHONE('iPhone 13', 2021, S128, ['Medianoche', 'Blanco estelar', 'Azul', 'Rosa', 'Rojo', 'Verde'], 'dual-d', 'notch'),
  IPHONE('iPhone 13 mini', 2021, S128, ['Medianoche', 'Blanco estelar', 'Azul', 'Rosa', 'Rojo', 'Verde'], 'dual-d', 'notch', { size: 'mini' }),
  IPHONE('iPhone 12 Pro Max', 2020, S128, ['Grafito', 'Plata', 'Oro', 'Azul pacífico'], 'pro', 'notch', { size: 'max', frame: 'steel' }),
  IPHONE('iPhone 12 Pro', 2020, S128, ['Grafito', 'Plata', 'Oro', 'Azul pacífico'], 'pro', 'notch', { frame: 'steel' }),
  IPHONE('iPhone 12', 2020, S64, ['Negro', 'Blanco', 'Rojo', 'Verde', 'Azul', 'Violeta'], 'dual-v', 'notch'),
  IPHONE('iPhone 12 mini', 2020, S64, ['Negro', 'Blanco', 'Rojo', 'Verde', 'Azul', 'Violeta'], 'dual-v', 'notch', { size: 'mini' }),
  IPHONE('iPhone SE 2', 2020, S64, ['Negro', 'Blanco', 'Rojo'], 'se', 'home', { size: 'mini' }),
  IPHONE('iPhone 11 Pro Max', 2019, ['64GB', '256GB', '512GB'], ['Gris espacial', 'Plata', 'Oro', 'Verde noche'], 'pro', 'notch', { size: 'max', frame: 'steel' }),
  IPHONE('iPhone 11 Pro', 2019, ['64GB', '256GB', '512GB'], ['Gris espacial', 'Plata', 'Oro', 'Verde noche'], 'pro', 'notch', { frame: 'steel' }),
  IPHONE('iPhone 11', 2019, S64, ['Negro', 'Blanco', 'Verde', 'Amarillo', 'Violeta', 'Rojo'], 'dual-v', 'notch'),
]

const OTHER: DeviceModel[] = [
  // iPad
  { name: 'iPad Pro 13" M4', category: 'ipad', year: 2024, storages: S256T, colors: ['Negro espacial', 'Plata'] },
  { name: 'iPad Pro 11" M4', category: 'ipad', year: 2024, storages: S256T, colors: ['Negro espacial', 'Plata'] },
  { name: 'iPad Air 13" M3', category: 'ipad', year: 2025, storages: S128T, colors: ['Gris espacial', 'Azul', 'Violeta', 'Blanco estelar'] },
  { name: 'iPad Air 11" M3', category: 'ipad', year: 2025, storages: S128T, colors: ['Gris espacial', 'Azul', 'Violeta', 'Blanco estelar'] },
  { name: 'iPad Air 11" M2', category: 'ipad', year: 2024, storages: S128T, colors: ['Gris espacial', 'Azul', 'Violeta', 'Blanco estelar'] },
  { name: 'iPad 11" A16', category: 'ipad', year: 2025, storages: S128, colors: ['Plata', 'Azul', 'Rosa', 'Amarillo'] },
  { name: 'iPad 10', category: 'ipad', year: 2022, storages: ['64GB', '256GB'], colors: ['Plata', 'Azul', 'Rosa', 'Amarillo'] },
  { name: 'iPad 9', category: 'ipad', year: 2021, storages: ['64GB', '256GB'], colors: ['Gris espacial', 'Plata'] },
  { name: 'iPad mini 7', category: 'ipad', year: 2024, storages: S128, colors: ['Gris espacial', 'Azul', 'Violeta', 'Blanco estelar'] },
  { name: 'iPad mini 6', category: 'ipad', year: 2021, storages: ['64GB', '256GB'], colors: ['Gris espacial', 'Rosa', 'Violeta', 'Blanco estelar'] },
  // Mac
  { name: 'MacBook Air 13" M4', category: 'mac', year: 2025, storages: ['16GB/256GB', '16GB/512GB', '24GB/512GB'], colors: ['Celeste', 'Plata', 'Blanco estelar', 'Medianoche'] },
  { name: 'MacBook Air 15" M4', category: 'mac', year: 2025, storages: ['16GB/256GB', '16GB/512GB', '24GB/512GB'], colors: ['Celeste', 'Plata', 'Blanco estelar', 'Medianoche'] },
  { name: 'MacBook Air 13" M3', category: 'mac', year: 2024, storages: ['8GB/256GB', '16GB/256GB', '16GB/512GB'], colors: ['Gris espacial', 'Plata', 'Blanco estelar', 'Medianoche'] },
  { name: 'MacBook Air 15" M3', category: 'mac', year: 2024, storages: ['8GB/256GB', '16GB/512GB'], colors: ['Gris espacial', 'Plata', 'Blanco estelar', 'Medianoche'] },
  { name: 'MacBook Air 13" M2', category: 'mac', year: 2022, storages: ['8GB/256GB', '8GB/512GB', '16GB/512GB'], colors: ['Gris espacial', 'Plata', 'Blanco estelar', 'Medianoche'] },
  { name: 'MacBook Air 13" M1', category: 'mac', year: 2020, storages: ['8GB/256GB', '8GB/512GB', '16GB/512GB'], colors: ['Gris espacial', 'Plata', 'Oro'] },
  { name: 'MacBook Pro 14" M4', category: 'mac', year: 2024, storages: ['16GB/512GB', '16GB/1TB', '24GB/1TB'], colors: ['Negro espacial', 'Plata'] },
  { name: 'MacBook Pro 14" M3', category: 'mac', year: 2023, storages: ['8GB/512GB', '16GB/512GB', '18GB/512GB'], colors: ['Gris espacial', 'Plata', 'Negro espacial'] },
  { name: 'MacBook Pro 16" M4 Pro', category: 'mac', year: 2024, storages: ['24GB/512GB', '48GB/512GB'], colors: ['Negro espacial', 'Plata'] },
  // Apple Watch (el tamaño va en «storages»)
  { name: 'Apple Watch Ultra 3', category: 'watch', year: 2025, storages: ['49mm'], colors: ['Natural', 'Negro'] },
  { name: 'Apple Watch Ultra 2', category: 'watch', year: 2023, storages: ['49mm'], colors: ['Natural', 'Negro'] },
  { name: 'Apple Watch Series 11', category: 'watch', year: 2025, storages: ['42mm', '46mm'], colors: ['Negro', 'Plata', 'Oro rosa', 'Gris espacial'] },
  { name: 'Apple Watch Series 10', category: 'watch', year: 2024, storages: ['42mm', '46mm'], colors: ['Negro', 'Plata', 'Oro rosa'] },
  { name: 'Apple Watch Series 9', category: 'watch', year: 2023, storages: ['41mm', '45mm'], colors: ['Medianoche', 'Blanco estelar', 'Plata', 'Rosa', 'Rojo'] },
  { name: 'Apple Watch SE 2', category: 'watch', year: 2022, storages: ['40mm', '44mm'], colors: ['Medianoche', 'Blanco estelar', 'Plata'] },
  // AirPods
  { name: 'AirPods Pro 3', category: 'airpods', year: 2025, storages: [], colors: ['Blanco'] },
  { name: 'AirPods Pro 2', category: 'airpods', year: 2022, storages: [], colors: ['Blanco'] },
  { name: 'AirPods 4 ANC', category: 'airpods', year: 2024, storages: [], colors: ['Blanco'] },
  { name: 'AirPods 4', category: 'airpods', year: 2024, storages: [], colors: ['Blanco'] },
  { name: 'AirPods Max', category: 'airpods', year: 2020, storages: [], colors: ['Medianoche', 'Blanco estelar', 'Azul', 'Violeta', 'Naranja'] },
  // Consolas
  { name: 'PS5 Pro', category: 'console', year: 2024, storages: ['2TB'], colors: ['Blanco'] },
  { name: 'PS5 Slim con lectora', category: 'console', year: 2023, storages: ['1TB'], colors: ['Blanco'] },
  { name: 'PS5 Slim Digital', category: 'console', year: 2023, storages: ['1TB'], colors: ['Blanco'] },
  { name: 'PS5', category: 'console', year: 2020, storages: ['825GB'], colors: ['Blanco'] },
]

export const DEVICES: DeviceModel[] = [...IPHONES, ...OTHER]

export const CATEGORY_LABEL: Record<DeviceCategory, string> = {
  iphone: 'iPhone', ipad: 'iPad', mac: 'Mac', watch: 'Apple Watch', airpods: 'AirPods', console: 'Consola', android: 'Otra marca',
  accessory: 'Accesorio', other: 'Otro',
}

/** Las categorías que se pueden tasar, en el orden en que se muestran. */
export const TRADE_CATEGORIES: DeviceCategory[] = ['iphone', 'ipad', 'mac', 'watch', 'airpods', 'console', 'android']

const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** El modelo por su nombre, sin importar mayúsculas, tildes ni comillas. */
export function findModel(name: string | null | undefined): DeviceModel | null {
  if (!name) return null
  const key = fold(name)
  return DEVICES.find((d) => fold(d.name) === key) ?? null
}

/** La categoría de un nombre libre («Galaxy S24» → android, «PS5» → consola). */
export function guessCategory(name: string): DeviceCategory {
  const f = fold(name)
  if (/\biphone\b/.test(f)) return 'iphone'
  if (/\bipad\b/.test(f)) return 'ipad'
  if (/\bmac ?book|\bimac\b|\bmac mini\b/.test(f)) return 'mac'
  if (/\bwatch\b/.test(f)) return 'watch'
  if (/\bairpods?\b/.test(f)) return 'airpods'
  if (/\bps ?5\b|\bplay ?station\b|\bxbox\b|\bswitch\b/.test(f)) return 'console'
  if (/\b(samsung|galaxy|motorola|moto|xiaomi|redmi|poco|pixel|huawei|oppo|realme)\b/.test(f)) return 'android'
  return 'other'
}

/** Años desde que salió (para ordenar y para estimar). */
export function ageYears(model: DeviceModel, now = new Date()): number {
  return Math.max(0, now.getFullYear() - model.year)
}
