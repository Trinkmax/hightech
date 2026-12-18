#!/usr/bin/env python3
"""
Las fotos de los equipos: de la carpeta que pasa el local a lo que usa fonOS.

    python3 scripts/fotos/procesar.py ~/Downloads/fotos_iphone

Espera estas carpetas (los archivos se llaman «Modelo - Color.ext»):

    iPhones por color …        par dorso + frente, sobre blanco   (la base: todos los modelos)
    iPhones dorso por color …  el dorso entero, sobre blanco      (si está, se usa; si no, se completa)

y deja en public/equipos/<modelo>/<color>-<vista>-<tamaño>.webp, sin fondo:

    duo      dorso y frente juntos, como salen en la foto
    back     sólo el dorso
    front    sólo el frente, con la pantalla prendida

más src/lib/domain/photos-data.ts (modelos, colores con su tono real, medidas),
que es lo que lee photos.ts. Para sumar modelos: agregar sus fotos a la carpeta,
sus medidas a MODELOS y volver a correrlo. Necesita Pillow, numpy, scipy y
opencv-python.

El dorso del 16e en adelante no venía entero (el frente tapa un tercio): se
completa con la misma foto, siguiendo su luz. Si algún día llega la foto del
dorso entero, alcanza con ponerla en su carpeta: gana sobre la completada.

Cómo recorta un iPhone blanco sobre fondo blanco: en un mismo modelo todos los
colores están fotografiados en el mismo lugar, así que la silueta se saca del
color más oscuro (contraste perfecto) y se aplica a los demás.
"""
import hashlib
import json
import os
import re
import sys
import unicodedata

import cv2
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

RAIZ = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SALIDA = os.path.join(RAIZ, 'public', 'equipos')
DATOS = os.path.join(RAIZ, 'src', 'lib', 'domain', 'photos-data.ts')

# Alto de cada tamaño en px (l: el de la foto, hasta este tope).
TAMANOS = {'s': 144, 'm': 380, 'l': 1000}
CALIDAD = {'s': 86, 'm': 88, 'l': 90}

# Medidas reales en mm (ancho, alto).
MODELOS = {
    'iPhone 13 mini': (64.2, 131.5), 'iPhone 13': (71.5, 146.7), 'iPhone 13 Pro': (71.5, 146.7), 'iPhone 13 Pro Max': (78.1, 160.8),
    'iPhone 14': (71.5, 146.7), 'iPhone 14 Plus': (78.1, 160.8), 'iPhone 14 Pro': (71.5, 147.5), 'iPhone 14 Pro Max': (77.6, 160.7),
    'iPhone 15': (71.6, 147.6), 'iPhone 15 Plus': (77.8, 160.9), 'iPhone 15 Pro': (70.6, 146.6), 'iPhone 15 Pro Max': (76.7, 159.9),
    'iPhone 16': (71.6, 147.6), 'iPhone 16 Plus': (77.8, 160.9), 'iPhone 16 Pro': (71.5, 149.6), 'iPhone 16 Pro Max': (77.6, 163.0),
    'iPhone 16e': (71.5, 146.7), 'iPhone 17': (71.5, 149.6), 'iPhone Air': (74.7, 156.2), 'iPhone 17 Pro': (71.9, 150.0),
    'iPhone 17 Pro Max': (78.0, 163.4), 'iPhone 17e': (71.5, 146.7), 'iPhone 18 Pro': (71.9, 150.0), 'iPhone 18 Pro Max': (78.0, 163.4),
    'iPhone Duo': None,  # plegable: una sola foto, abierto
}
# Los que no tienen foto del dorso entero: dónde está la cámara (lo que no se puede espejar) y qué
# pieza no se ve porque la tapa el frente. Todo en anchos del equipo.
#   lentes: (x, y, radio con su sombra) · caja: (x, y0, y1) de un módulo alargado · logo: entre qué filas está
#   roza: el logo llega casi hasta el frente (se recorta más cerca)
#   lisa: una fila sin cámara, para copiar de ahí el costado derecho en las filas que sí la tienen
PRO = {'lentes': [(0.20, 0.205, 0.135), (0.20, 0.47, 0.135)], 'piezas': [('flash', 0.805, 0.205), ('micro', 0.805, 0.337), ('lidar', 0.805, 0.47)]}
MAX = {'lentes': [(0.185, 0.185, 0.128), (0.185, 0.43, 0.128)], 'piezas': [('flash', 0.815, 0.185), ('micro', 0.815, 0.307), ('lidar', 0.815, 0.43)]}
UNA = {'lentes': [(0.185, 0.185, 0.125)], 'lisa': 0.4, 'logo': (0.84, 1.18)}
DORSO = {
    'iPhone 16e': UNA, 'iPhone 17e': UNA,
    'iPhone 17': {'lentes': [(0.195, 0.195, 0.165), (0.195, 0.44, 0.17)], 'caja': (0.03, 0.195, 0.44), 'lisa': 0.72, 'logo': (0.87, 1.23)},
    'iPhone Air': {'lentes': [(0.22, 0.21, 0.14)], 'piezas': [('micro', 0.69, 0.21), ('flash', 0.785, 0.21)], 'logo': (0.86, 1.21)},
    'iPhone 17 Pro': {**PRO, 'logo': (1.13, 1.52)}, 'iPhone 18 Pro': {**PRO, 'logo': (1.06, 1.46)},
    'iPhone 17 Pro Max': {**MAX, 'logo': (1.13, 1.5), 'roza': True}, 'iPhone 18 Pro Max': {**MAX, 'logo': (1.06, 1.46)},
}

# El plegable no muestra el dorso en su foto: el tono se tomó de la imagen de la familia.
TONO_DUO = {'blanco-estelar': '#ddd8d2', 'cielo-nocturno': '#2c3441'}

nfc = lambda s: unicodedata.normalize('NFC', s)


def slug(s):
    s = unicodedata.normalize('NFD', s)
    return re.sub(r'[^a-z0-9]+', '-', ''.join(c for c in s if not unicodedata.combining(c)).lower()).strip('-')


# ── Leer ─────────────────────────────────────────────────────────────────────
def carpeta(base, empieza):
    for d in sorted(os.listdir(base)):
        if nfc(d).lower().startswith(empieza) and os.path.isdir(os.path.join(base, d)):
            return os.path.join(base, d)
    return None


def listar(raiz, extension):
    """{modelo: {color: ruta}}"""
    out = {}
    for r, _, fs in os.walk(raiz):
        for f in sorted(fs):
            nombre, ext = os.path.splitext(nfc(f))
            if ext.lower() == extension and ' - ' in nombre:
                modelo, color = nombre.split(' - ', 1)
                out.setdefault(modelo, {})[color] = os.path.join(r, f)
    return out


def leer(p):
    return np.array(Image.open(p).convert('RGB')).astype(np.float32)


# ── Recortar ─────────────────────────────────────────────────────────────────
def lejos_del_blanco(a):
    return 255 - a.min(axis=2)


def contraste(a):
    """Cuánto se separa del blanco el contorno: el color con más contraste da la silueta."""
    d = lejos_del_blanco(a)
    m = d > 14
    adentro = cv2.erode(m.astype(np.uint8), np.ones((7, 7))) > 0
    return float(d[m & ~adentro].mean())


def mayor(m):
    lab, n = ndi.label(m)
    if n <= 1:
        return m
    return lab == 1 + int(np.argmax(ndi.sum(m, lab, range(1, n + 1))))


def silueta(a, x=4, nivel=0.5, suave=1.6):
    """Alfa (0..1) con bordes suaves: el contorno a mitad de camino entre el blanco y el equipo, a 4 veces el tamaño."""
    d = lejos_del_blanco(a)
    adentro = cv2.erode((d > 60).astype(np.uint8), np.ones((5, 5))) > 0
    aro = (d > 60) & ~adentro
    borde = np.percentile(d[aro], 60) if aro.any() else 180
    m = cv2.resize(d, None, fx=x, fy=x, interpolation=cv2.INTER_CUBIC) > borde * nivel
    m = ndi.binary_fill_holes(mayor(m))
    m = (ndi.gaussian_filter(m.astype(np.float32), suave) > 0.5).astype(np.float32)
    h, w = d.shape
    return m.reshape(h, x, w, x).mean(axis=(1, 3))


def sin_sombra(alfa):
    """El dorso viene con una sombra apoyada abajo: la esquina de abajo es la de arriba, espejada."""
    m = alfa > 0.5
    ys, xs = np.where(m)
    arriba, x0, x1 = ys.min(), xs.min(), xs.max()
    cols = np.arange(x0, x1 + 1)
    techo = np.array([np.argmax(m[:, c]) for c in cols])
    piso = np.array([m.shape[0] - 1 - np.argmax(m[::-1, c]) for c in cols])
    caida = techo - arriba
    # Sólo en la curva (lejos de la sombra): ahí el piso es limpio.
    curva = (caida > 28) & (caida < 90)
    abajo = int(round(np.median(piso[curva] + caida[curva])))
    out = alfa.copy()
    espejo = alfa[arriba:arriba + 140][::-1]
    out[abajo - 139:abajo + 1] = np.minimum(out[abajo - 139:abajo + 1], espejo)
    out[abajo + 1:] = 0
    return out


def limpiar_borde(rgb, alfa, solido=0.985):
    """Los píxeles del borde están mezclados con el blanco del fondo: se les saca, sin salirse de los tonos de adentro."""
    adentro = ndi.binary_erosion(alfa >= solido, iterations=1)
    idx = ndi.distance_transform_edt(~adentro, return_distances=False, return_indices=True)
    vecino = rgb[idx[0], idx[1]]
    a = np.clip(alfa, 0.02, 1)[..., None]
    puro = (rgb - (1 - a) * 255) / a
    lo = ndi.minimum_filter(np.where(adentro[..., None], rgb, 255), size=(5, 5, 1))
    hi = ndi.maximum_filter(np.where(adentro[..., None], rgb, 0), size=(5, 5, 1))
    puro = np.where(hi >= lo, np.clip(puro, lo, hi), vecino)
    peso = np.clip((alfa - 0.35) / 0.4, 0, 1)[..., None]
    return np.where(adentro[..., None], rgb, vecino * (1 - peso) + puro * peso)


def apagar_botones(rgb, alfa):
    """Los botones que sobresalen toman el tono del marco: su brillo, recortado, parecería una mancha blanca."""
    m = alfa > 0.5
    H, W = m.shape
    ys, xs = np.where(m)
    y0, y1 = ys.min(), ys.max()
    filas = slice(y0 + int((y1 - y0) * 0.55), y0 + int((y1 - y0) * 0.85))
    izq = int(np.median([np.argmax(f) for f in m[filas]]))
    der = W - 1 - int(np.median([np.argmax(f[::-1]) for f in m[filas]]))
    out = rgb.copy()
    for cols, borde, paso in ((range(0, izq), izq, 1), (range(der + 1, W), der, -1)):
        marco = np.median([rgb[:, borde + paso * k] for k in range(0, 4)], axis=0)
        for c in cols:
            f = m[:, c] | (alfa[:, c] > 0.02)
            out[f, c] = np.minimum(out[f, c], marco[f] * 1.06)
    return out


def rgba(rgb, alfa):
    return np.dstack([np.clip(rgb, 0, 255), np.clip(alfa, 0, 1) * 255]).round().astype(np.uint8)


def caja(alfa, t=0.02):
    ys, xs = np.where(alfa > t)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def alinear(a, forma, caja_ref):
    """Una foto suelta con otro encuadre se lleva al de su modelo."""
    m = lejos_del_blanco(a) > 14
    ys, xs = np.where(m)
    x0, y0, x1, y1 = xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
    X0, Y0, X1, Y1 = caja_ref
    rec = cv2.resize(a[y0:y1, x0:x1], (X1 - X0, Y1 - Y0), interpolation=cv2.INTER_AREA)
    out = np.full((*forma, 3), 255, np.float32)
    out[Y0:Y1, X0:X1] = rec
    return out


# ── Separar el frente del dorso ──────────────────────────────────────────────
def cuerpo(alfa_duo, ancho):
    """La silueta del equipo sin botones, del ancho pedido, armada con las esquinas limpias (la izquierda del dorso)."""
    x0, y0, x1, y1 = caja(alfa_duo, 0.5)
    H = y1 - y0
    # El borde recto del costado izquierdo, sin contar los botones (sobresalen 2 o 3 px).
    izq = np.array([np.argmax(alfa_duo[y] > 0.5) for y in range(y0 + int(H * 0.55), y0 + int(H * 0.85))])
    bx = int(np.median(izq))
    W = int(round(ancho))
    mitad = W // 2
    esq = alfa_duo[y0:y0 + H // 2, bx:bx + mitad].copy()
    cuarto = esq[:130]
    m = np.ones((H, W), np.float32)
    m[:130, :mitad] = cuarto
    m[:130, W - mitad:] = cuarto[:, ::-1]
    m[H - 130:] = m[:130][::-1]
    # Los costados rectos, con el suavizado del borde izquierdo.
    col = np.median(alfa_duo[y0 + int(H * 0.55):y0 + int(H * 0.85), bx - 1:bx + 3], axis=0)
    m[130:H - 130, 0] = col[1]
    m[130:H - 130, W - 1] = col[1]
    return m, (bx, y0)


def buscar_frente(gris, m, y0, x_estimado):
    """Dónde cae el borde izquierdo del frente sobre el dorso: donde la silueta coincide con el cambio más fuerte."""
    gx = np.abs(cv2.Sobel(gris, cv2.CV_32F, 1, 0, ksize=3))
    H, W = m.shape
    filas = np.arange(int(H * 0.12), int(H * 0.9))
    mejor = (-1, 0)
    for x in range(int(x_estimado) - 7, int(x_estimado) + 8):
        # El marco del frente es una línea fina y clara u oscura: se suma el cambio de sus dos lados.
        v = float(np.median(gx[y0 + filas, x]) + np.median(gx[y0 + filas, x + 1]))
        if v > mejor[0]:
            mejor = (v, x)
    return mejor[1]


# ── Completar el dorso ───────────────────────────────────────────────────────
def deshacer_sombra(rgb, frente, filas, x_borde):
    """El frente le hace una sombra suave al dorso: se mide en las filas lisas y se saca."""
    ancho = 34
    refs = rgb[filas][:, x_borde - 64:x_borde - 36].mean(axis=1, keepdims=True)
    antes = rgb[filas][:, x_borde - 100:x_borde - 72].mean(axis=1, keepdims=True)
    paso = (refs - antes) / 36
    xs = np.arange(x_borde - ancho, x_borde)
    esperado = refs + paso * (xs - (x_borde - 50))[None, :, None]
    s = np.median(rgb[filas][:, xs] / np.clip(esperado, 1, None), axis=0)
    s = np.clip(ndi.uniform_filter1d(s, 3, axis=0), 0.3, 1.02)
    dist = ndi.distance_transform_edt(frente < 0.02)
    out = rgb.copy()
    for k in range(3):
        perfil = np.concatenate([[1.0], s[::-1, k]])  # perfil[d]: a d px del frente
        f = np.interp(dist, np.arange(len(perfil)), perfil, right=1.0)
        f = np.where(dist < 1, 1, f)
        out[..., k] = rgb[..., k] / np.clip(f, 0.3, 1.05)
    return out


def completar(rgb, sil, frente, x0, y0, cfg, partes):
    """
    El dorso entero. A la izquierda va la foto tal cual; el tercio que tapaba el
    frente es superficie lisa: se arma espejando el lado izquierdo y siguiendo la
    luz de la foto. Donde el espejo traería una lente, se espeja sólo el borde.
    """
    H, W = sil.shape
    foto = rgb[y0:y0 + H, x0:x0 + W]
    tapa = frente[y0:y0 + H, x0:x0 + W] > 0.02
    borde = np.array([np.argmax(tapa[y]) if tapa[y].any() else W for y in range(H)])
    margen = np.full(H, 16)
    logo = None
    if 'logo' in cfg:
        logo = (int(cfg['logo'][0] * W), int(cfg['logo'][1] * W))
        if cfg.get('roza'):
            margen[logo[0]:logo[1]] = 3
    corte = np.where(borde < W, borde - margen, W)
    # El tono de la foto justo antes del corte (en las filas del logo, el de arriba y el de abajo).
    ult = np.stack([foto[y, max(0, borde[y] - 26):max(1, borde[y] - 16)].mean(axis=0) for y in range(H)])
    if logo:
        a, b = logo[0] - 6, logo[1] + 6
        k = np.linspace(0, 1, b - a)[:, None]
        ult[a:b] = ult[a - 8:a].mean(axis=0) * (1 - k) + ult[b:b + 8].mean(axis=0) * k
    ult = ndi.gaussian_filter1d(ult, 1.5, axis=0)
    # Cuánto se puede espejar en cada fila sin traer la cámara.
    libre = np.full(H, float(W))
    for cx, cy, r in cfg.get('lentes', []):
        dy = np.arange(H) - cy * W
        toca = np.abs(dy) < r * W
        libre = np.where(toca, np.minimum(libre, cx * W - np.sqrt(np.clip((r * W) ** 2 - dy ** 2, 0, None))), libre)
    if 'caja' in cfg:
        bx, ba, bb = cfg['caja']
        libre[int(ba * W):int(bb * W)] = np.minimum(libre[int(ba * W):int(bb * W)], bx * W)
    espejo = foto[:, ::-1]
    out = foto.copy()
    lisa_y = int(cfg['lisa'] * W) if 'lisa' in cfg else None
    for y in range(H):
        a = corte[y]
        if a >= W:
            continue
        xs = np.arange(a, W)
        if lisa_y and 0.17 * W < y < lisa_y:
            # El costado es igual de arriba abajo: se copia de una fila sin cámara, con la luz de ésta.
            out[y, xs] = espejo[lisa_y, xs] * np.clip(ult[y] / np.clip(ult[lisa_y], 1, None), 0.8, 1.25)
            continue
        n = W - a
        m = int(min(n, max(4, libre[y])))
        ref = None
        if lisa_y and libre[y] < W:
            # En la esquina (con la cámara al lado) sólo se espeja el filo: lo de adentro sigue el tono de la foto.
            m = int(min(n, W - np.where(sil[y] > 0.5)[0].max() + 8))
            ref = ult[y]
        desde = W - m
        # Corrección para empalmar con la foto: total en el corte, nada en el borde.
        if ref is None:
            ref = espejo[y, desde:desde + 8].mean(axis=0)
        if m >= n:
            t = (xs - a) / max(1, n - 1)
            out[y, xs] = espejo[y, xs] + (ult[y] - ref) * ((1 - t) ** 1.4)[:, None]
        else:
            k = np.clip((xs - a) / max(1, desde - a), 0, 1)
            k = (k * k * (3 - 2 * k))[:, None]
            lisa = ult[y] * (1 - k) + ref * k
            w = np.clip((xs - desde) / 6, 0, 1)[:, None]
            out[y, xs] = lisa * (1 - w) + espejo[y, xs] * w
    # Se funde apenas de arriba abajo en lo completado, lejos de los bordes: no se ve dónde cambia el método.
    nuevo = np.arange(W)[None, :] >= corte[:, None]
    adentro = ndi.distance_transform_edt(np.pad(sil > 0.5, 1))[1:-1, 1:-1]
    w = np.clip((adentro - 15) / 8, 0, 1) * nuevo
    # …salvo en las líneas de la foto (el filo de la cámara, el del vidrio), que tienen que seguir nítidas.
    linea = np.abs(ult - ndi.gaussian_filter1d(ult, 5, axis=0)).max(axis=1)
    w = w * np.clip(1 - linea / 5, 0, 1)[:, None]
    out = out * (1 - w[..., None]) + ndi.gaussian_filter(out, (4, 1.5, 0)) * w[..., None]
    return sumar_piezas(out, cfg.get('piezas', []), partes)


def sumar_piezas(a, lista, partes):
    """Flash, LiDAR y micrófono: lo único del dorso que la foto no muestra. Salen de la foto del 16 Pro."""
    H, W = a.shape[:2]
    out = a.copy()
    yy, xx = np.mgrid[0:H, 0:W]
    clara = np.median(a[int(H * 0.7):int(H * 0.8), int(W * 0.3):int(W * 0.6)]) > 110
    for pieza, fx, fy in lista:
        cx, cy = fx * W, fy * W
        d = np.hypot(xx - cx, yy - cy)
        if pieza == 'micro':
            out = out * (1 - np.clip(0.0085 * W - d + 0.5, 0, 1)[..., None] * 0.7)
            continue
        img = partes[pieza]['clara' if clara else 'oscura']
        r = 0.0455 * W
        n = int(round(r * 2)) | 1
        rec = cv2.resize(img, (n, n), interpolation=cv2.INTER_AREA)
        ly, lx = np.mgrid[0:n, 0:n]
        w = np.clip(r - np.hypot(lx - (n - 1) / 2, ly - (n - 1) / 2) + 0.3, 0, 1)[..., None]
        px, py = int(round(cx - n / 2)), int(round(cy - n / 2))
        out[py:py + n, px:px + n] = out[py:py + n, px:px + n] * (1 - w) + rec * w
    return out


def piezas(dorsos):
    """El flash y el LiDAR, de los dorsos del 16 Pro (1000×1500, en detalle)."""
    out = {'flash': {}, 'lidar': {}}
    for tipo, color in (('clara', 'Titanio blanco'), ('oscura', 'Titanio negro')):
        a = leer(dorsos['iPhone 16 Pro'][color])
        for pieza, cx, cy, r in (('flash', 469, 184, 29), ('lidar', 469, 420, 28)):
            out[pieza][tipo] = a[cy - r:cy + r + 1, cx - r:cx + r + 1]
    return out


# ── Guardar ──────────────────────────────────────────────────────────────────
def achicar(im, alto):
    """Con alfa premultiplicado: el borde no se ensucia al reducir."""
    a = im.astype(np.float32)
    al = a[..., 3:] / 255
    pre = np.dstack([a[..., :3] * al, a[..., 3:]])
    h, w = im.shape[:2]
    if alto >= h:
        return im
    n = cv2.resize(pre, (max(1, round(w * alto / h)), alto), interpolation=cv2.INTER_AREA)
    al = np.clip(n[..., 3:] / 255, 1e-4, 1)
    return np.dstack([np.clip(n[..., :3] / al, 0, 255), n[..., 3:]]).round().astype(np.uint8)


def guardar(im, carpeta_modelo, color, vista, tamanos):
    """Devuelve el alto con que quedó el tamaño grande."""
    os.makedirs(carpeta_modelo, exist_ok=True)
    for t in tamanos:
        Image.fromarray(achicar(im, TAMANOS[t])).save(
            os.path.join(carpeta_modelo, f'{color}-{vista}-{t}.webp'), 'WEBP', quality=CALIDAD[t], alpha_quality=92, method=6)
    return min(im.shape[0], TAMANOS['l'])


def tono(rgb, sil):
    """El color del equipo, medido en la tapa (abajo del logo, lejos de los bordes)."""
    H, W = sil.shape
    z = rgb[int(H * 0.68):int(H * 0.86), int(W * 0.2):int(W * 0.6)].reshape(-1, 3)
    alto = rgb[int(H * 0.30):int(H * 0.40), int(W * 0.15):int(W * 0.45)].reshape(-1, 3)
    c = (np.median(z, axis=0) + np.median(alto, axis=0)) / 2
    return '#' + ''.join(f'{int(round(v)):02x}' for v in c)


def main(base, solo=None):
    duos = listar(carpeta(base, 'iphones por color'), '.jpg')
    dorsos = listar(carpeta(base, 'iphones dorso por color'), '.png')
    partes = piezas(dorsos)
    datos = {}
    for modelo, medidas in MODELOS.items():
        if modelo not in duos or (solo and modelo not in solo):
            continue
        fotos = {c: leer(p) for c, p in duos[modelo].items()}
        forma = max((f.shape[:2] for f in fotos.values()), key=lambda s: list(f.shape[:2] for f in fotos.values()).count(s))
        ref = max((c for c in fotos if fotos[c].shape[:2] == forma), key=lambda c: contraste(fotos[c]))
        alfa = silueta(fotos[ref])
        marco = caja(alfa)
        for c in fotos:
            if fotos[c].shape[:2] != forma:
                fotos[c] = alinear(fotos[c], forma, caja(alfa, 0.5))
        dir_modelo = os.path.join(SALIDA, slug(modelo))
        X0, Y0, X1, Y1 = marco
        info = {'colores': [], 'duo': round((X1 - X0) / (Y1 - Y0), 4)}

        sil = frente_alfa = None
        if medidas:
            bx0, by0, bx1, by1 = caja(alfa, 0.5)
            ancho = (by1 - by0) * medidas[0] / medidas[1]
            sil, (bx, by) = cuerpo(alfa, ancho)
            H, W = sil.shape
            # El frente está pegado al borde derecho (descontando los botones).
            der = [alfa.shape[1] - 1 - np.argmax(alfa[y][::-1] > 0.5) for y in range(by + int(H * 0.55), by + int(H * 0.85))]
            fx = int(np.median(der)) + 1 - W
            frente_alfa = np.zeros_like(alfa)
            frente_alfa[by:by + H, fx:fx + W] = sil
            # Los botones de la derecha son del frente.
            frente_alfa[:, fx + W // 2:] = alfa[:, fx + W // 2:]
            # Dónde arranca el frente dentro del par (fracción del ancho) y el alto real, para poner modelos a escala.
            info['split'] = round((fx - X0) / (X1 - X0), 4)
            info['mm'] = medidas[1]

        # El dorso entero: de su foto si la hay; si no, completado desde el par.
        sil_dorso = None
        if modelo in dorsos:
            enteros = {c: leer(p) for c, p in dorsos[modelo].items()}
            ref_d = max(enteros, key=lambda c: contraste(enteros[c]))
            sil_dorso = sin_sombra(silueta(enteros[ref_d], suave=2.2))

        for color in sorted(fotos):
            cs = slug(color)
            rgb = fotos[color]
            par = rgba(limpiar_borde(rgb, alfa), alfa)[Y0:Y1, X0:X1]
            altos = {'duo': guardar(par, dir_modelo, cs, 'duo', ('s', 'm', 'l'))}
            hexa = TONO_DUO.get(cs)
            if medidas:
                fr = rgba(limpiar_borde(rgb, frente_alfa), frente_alfa)
                x0, y0, x1, y1 = caja(frente_alfa)
                altos['front'] = guardar(fr[y0:y1, x0:x1], dir_modelo, cs, 'front', ('s', 'm', 'l'))
                otro = 'Morado' if color == 'Púrpura' else color
                if sil_dorso is not None and otro in enteros:
                    d = enteros[otro]
                    x0, y0, x1, y1 = caja(sil_dorso)
                    img = rgba(apagar_botones(limpiar_borde(d, sil_dorso), sil_dorso), sil_dorso)[y0:y1, x0:x1]
                    hexa = tono(d[y0:y1, x0:x1], sil_dorso[y0:y1, x0:x1])
                else:
                    filas = by + np.concatenate([np.arange(int(H * 0.30), int(H * 0.40)), np.arange(int(H * 0.74), int(H * 0.88))])
                    limpia = deshacer_sombra(rgb, frente_alfa, filas, fx)
                    entero = completar(limpia, sil, frente_alfa, bx, by, DORSO[modelo], partes)
                    img = rgba(limpiar_borde(entero, sil), sil)
                    hexa = tono(entero, sil)
                altos['back'] = guardar(img, dir_modelo, cs, 'back', ('s', 'm', 'l'))
                info['back'] = round(img.shape[1] / img.shape[0], 4)
                info['front'] = round((caja(frente_alfa)[2] - caja(frente_alfa)[0]) / (caja(frente_alfa)[3] - caja(frente_alfa)[1]), 4)
            info['px'] = [altos.get(v, altos['duo']) for v in ('duo', 'back', 'front')]
            info['colores'].append({'slug': cs, 'nombre': color, 'tono': hexa})
        datos[modelo] = info
        print(f'{modelo:20s} {len(fotos)} colores · silueta de «{ref}»')
    return datos


def escribir(datos):
    """El archivo de datos, con una versión que cambia si cambia alguna foto (para que nadie vea una vieja guardada)."""
    h = hashlib.sha1()
    for r, ds, fs in sorted(os.walk(SALIDA)):
        ds.sort()
        for f in sorted(fs):
            if f.endswith('.webp'):
                h.update(f.encode())
                h.update(open(os.path.join(r, f), 'rb').read())
    def js(v):
        return json.dumps(v, ensure_ascii=False).replace('"', "'")
    filas = []
    for modelo, i in datos.items():
        medidas = ', '.join(f'{k}: {i[k]}' for k in ('duo', 'back', 'front', 'split', 'mm', 'px') if k in i)
        colores = ',\n'.join(f"      [{js(c['slug'])}, {js(c['nombre'])}, {js(c['tono'])}]" for c in i['colores'])
        filas.append(f"  {js(modelo)}: {{\n    slug: {js(slug(modelo))}, {medidas},\n    colors: [\n{colores},\n    ],\n  }},")
    open(DATOS, 'w').write(f"""// Generado por scripts/fotos/procesar.py: no editar a mano.

export interface PhotoData {{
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
}}

/** Cambia cuando cambia alguna foto: va en la dirección, así nadie queda con una vieja guardada. */
export const PHOTOS_VERSION = '{h.hexdigest()[:8]}'

export const PHOTOS: Record<string, PhotoData> = {{
{chr(10).join(filas)}
}}
""")


if __name__ == '__main__':
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    elegidos = set(sys.argv[2:]) or None
    d = main(sys.argv[1], elegidos)
    if elegidos:
        print('Prueba de algunos modelos: no se tocó', os.path.relpath(DATOS, RAIZ))
    else:
        escribir(d)
        print('Listo:', os.path.relpath(DATOS, RAIZ))
