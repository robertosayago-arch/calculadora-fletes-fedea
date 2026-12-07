#!/usr/bin/env python3
"""Busca un cuadro tarifario nuevo de CATAC (cereales y oleaginosas), lo extrae,
lo valida y lo agrega al historial data/tarifas.json.

Uso:
  python3 scripts/catac.py                 # busca PDFs nuevos en el sitio de CATAC
  python3 scripts/catac.py --url URL       # procesa un PDF puntual
  python3 scripts/catac.py --url URL --solo-mostrar   # no guarda, solo muestra

Si una tabla no pasa la validación, no se publica: se escribe el detalle en
salida/issue.md para que el workflow abra un issue.
"""
import argparse
import datetime as dt
import json
import os
import re
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARCHIVO = os.path.join(RAIZ, 'data', 'tarifas.json')
SALIDA = os.path.join(RAIZ, 'salida')
UA = 'Mozilla/5.0 (X11; Linux x86_64) calculadora-fletes/1.0'
WP = 'https://api.apicatac.com/wp-json/wp/v2'
MESES = {m: i + 1 for i, m in enumerate(
    'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split())}
MESES['setiembre'] = 9

AUMENTO_MIN, AUMENTO_MAX = 0.0, 40.0


def log(*a):
    print(*a, file=sys.stderr, flush=True)
    os.makedirs(SALIDA, exist_ok=True)
    with open(os.path.join(SALIDA, 'log.txt'), 'a', encoding='utf-8') as f:
        print(*a, file=f)


def http(url, binario=False):
    req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': '*/*'})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read()
    return data if binario else data.decode('utf-8', 'replace')


# ---------------------------------------------------------------- búsqueda

def es_tarifa_cereales(texto):
    t = texto.upper().replace('_', '-').replace(' ', '-')
    if 'TARIF' not in t:
        return False
    excluir = ['ACTA', 'COSTO', 'LIQUID', 'COMBUST', 'HACIENDA', 'CONTENEDOR', 'GANADO', 'GENERAL', 'MUDANZA', 'COMBUS']
    return not any(x in t for x in excluir)


def buscar_candidatos():
    """Devuelve lista de (url_pdf, fecha_publicacion_iso, titulo)."""
    vistos = {}
    for termino in ('tarifa', 'referencia'):
        q = urllib.parse.urlencode({'search': termino, 'per_page': 50, 'orderby': 'date', 'order': 'desc'})
        try:
            items = json.loads(http(f'{WP}/media?{q}'))
        except Exception as e:  # noqa: BLE001
            log('No pude consultar la lista de archivos de CATAC:', e)
            items = []
        for it in items:
            url = it.get('source_url') or ''
            titulo = (it.get('title') or {}).get('rendered', '')
            if not url.lower().endswith('.pdf'):
                continue
            if es_tarifa_cereales(url.rsplit('/', 1)[-1]) or es_tarifa_cereales(titulo):
                vistos[url] = (url, (it.get('date') or '')[:10], titulo)
    # Respaldo: noticias del sitio que enlazan PDFs
    try:
        q = urllib.parse.urlencode({'search': 'tarifa', 'per_page': 20, 'orderby': 'date', 'order': 'desc'})
        posts = json.loads(http(f'{WP}/posts?{q}'))
        for p in posts:
            html = (p.get('content') or {}).get('rendered', '')
            for url in re.findall(r'https?://[^"\'\s<>]+?\.pdf', html, re.I):
                if es_tarifa_cereales(url.rsplit('/', 1)[-1]) and url not in vistos:
                    vistos[url] = (url, (p.get('date') or '')[:10], (p.get('title') or {}).get('rendered', ''))
    except Exception as e:  # noqa: BLE001
        log('No pude consultar las noticias de CATAC:', e)
    return sorted(vistos.values(), key=lambda x: x[1], reverse=True)


# ---------------------------------------------------------------- extracción

RE_PAR = re.compile(r'(?<![\d.,])(\d\.\d{3}|\d{1,4})(?:\s*km)?(?:\s+|\s*[|:]\s*)\$?\s*(\d{1,3}(?:[.\s]\d{3})+(?:,\d{1,2})?|\d{4,6},\d{2})(?![\d])', re.I)


def numero_ar(s):
    s = s.replace(' ', '').replace('.', '').replace(',', '.')
    return float(s)


def pares_desde_texto(texto):
    pares = {}
    conflictos = 0
    for m in RE_PAR.finditer(texto):
        km = int(m.group(1).replace('.', ''))
        v = numero_ar(m.group(2))
        if not (1 <= km <= 3000) or v < 100:
            continue
        if km in pares and abs(pares[km] - v) > 0.01:
            conflictos += 1
            continue
        pares[km] = v
    return sorted(pares.items()), conflictos


def texto_pdftotext(pdf):
    try:
        return subprocess.run(['pdftotext', '-layout', pdf, '-'], capture_output=True, text=True, timeout=120).stdout
    except Exception as e:  # noqa: BLE001
        log('pdftotext falló:', e)
        return ''


def _agrupar(pos, gap=6):
    g = []
    for p in pos:
        if g and p - g[-1][-1] <= gap:
            g[-1].append(p)
        else:
            g.append([p])
    return [sum(x) // len(x) for x in g]


def _tesseract_celda(ruta):
    r = subprocess.run(['tesseract', ruta, '-', '--psm', '7', '-c', 'tessedit_char_whitelist=0123456789.,'],
                       capture_output=True, text=True, timeout=60)
    return r.stdout.strip().replace(' ', '')


def _ocr_grilla(png, d):
    """OCR celda por celda: detecta la grilla de la tabla, borra las líneas y lee
    cada celda por separado. Los km se deducen de la posición de la fila
    (son correlativos en cada columna), así un error de OCR en el km no corre la tabla."""
    import collections  # noqa: PLC0415
    from concurrent.futures import ThreadPoolExecutor  # noqa: PLC0415
    import cv2  # noqa: PLC0415
    gris = cv2.imread(png, 0)
    b = (gris < 110).astype('uint8') * 255
    H, W = b.shape
    hor = cv2.morphologyEx(b, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (W // 25, 1)))
    ver = cv2.morphologyEx(b, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (1, H // 25)))
    ys = _agrupar([int(i) for i in (hor.sum(1) > 255 * W * 0.25).nonzero()[0]])
    xs = _agrupar([int(i) for i in (ver.sum(0) > 255 * H * 0.25).nonzero()[0]])
    if len(xs) < 3 or len(ys) < 5:
        return None
    limpia = cv2.subtract(b, cv2.bitwise_or(hor, ver))
    alto = int(round((ys[-1] - ys[0]) / (len(ys) - 1)))
    filas = [(max(ys[0] - alto, 0), ys[0])] + list(zip(ys, ys[1:])) + [(ys[-1], min(ys[-1] + alto, H))]
    cols = [(xs[i], xs[i + 1]) for i in range(len(xs) - 1) if xs[i + 1] - xs[i] > 40]
    trabajos = []
    for ci, (x0, x1) in enumerate(cols):
        for fi, (y0, y1) in enumerate(filas):
            celda = limpia[y0 + 5:y1 - 4, x0 + 6:x1 - 6]
            if celda.size == 0 or int(celda.sum()) // 255 < 30:
                continue
            ruta = os.path.join(d, f'c{ci}_{fi}.png')
            img = 255 - celda
            img = cv2.copyMakeBorder(img, 15, 15, 15, 15, cv2.BORDER_CONSTANT, value=255)
            cv2.imwrite(ruta, img)
            trabajos.append((ci, fi, ruta))
    with ThreadPoolExecutor(max_workers=os.cpu_count() or 2) as ex:
        textos = list(ex.map(lambda t: _tesseract_celda(t[2]), trabajos))
    leido = collections.defaultdict(dict)
    for (ci, fi, _), t in zip(trabajos, textos):
        leido[ci][fi] = t
    salida = []
    for ci in range(0, len(cols) - 1, 2):
        kms, vals = leido.get(ci, {}), leido.get(ci + 1, {})
        difs = collections.Counter()
        for fi, t in kms.items():
            t = t.replace('.', '').replace(',', '')
            if t.isdigit():
                difs[int(t) - fi] += 1
        if not difs:
            continue
        base, votos = difs.most_common(1)[0]
        if votos < max(3, len(kms) // 2):
            continue
        for fi, v in sorted(vals.items()):
            salida.append(f'{base + fi} {v}')
    log(f'  {os.path.basename(png)}: grilla {len(cols)} columnas x {len(filas)} filas, {len(salida)} valores leídos')
    if os.environ.get('CATAC_DEBUG'):
        os.makedirs(SALIDA, exist_ok=True)
        cv2.imwrite(os.path.join(SALIDA, os.path.basename(png) + '.jpg'), cv2.resize(gris, None, fx=0.4, fy=0.4), [cv2.IMWRITE_JPEG_QUALITY, 60])
    return '\n'.join(salida)


def texto_ocr(pdf):
    with tempfile.TemporaryDirectory() as d:
        subprocess.run(['pdftoppm', '-r', '400', '-gray', '-png', pdf, os.path.join(d, 'p')], check=True, timeout=600)
        partes = []
        for f in sorted(os.listdir(d)):
            if not (f.startswith('p') and f.endswith('.png')):
                continue
            png = os.path.join(d, f)
            texto = None
            try:
                texto = _ocr_grilla(png, d)
            except Exception as e:  # noqa: BLE001
                log('OCR por columnas falló:', e)
            if not texto:
                r = subprocess.run(['tesseract', png, '-', '--psm', '6'], capture_output=True, text=True, timeout=600)
                texto = r.stdout
            partes.append(texto)
        return '\n'.join(partes)


def problemas_basicos(pares):
    p = []
    if len(pares) < 50:
        p.append(f'Solo se leyeron {len(pares)} filas (se esperan cientos).')
        return p
    for (k0, v0), (k1, v1) in zip(pares, pares[1:]):
        if v1 < v0:
            p.append(f'El valor de {k1} km (${v1:,.2f}) es menor que el de {k0} km (${v0:,.2f}).')
    if pares[-1][1] <= pares[0][1]:
        p.append('La tabla no crece con los km.')
    if pares[0][0] > 20:
        p.append(f'La tabla empieza en {pares[0][0]} km.')
    return p


def extraer(pdf, hasta_km=None, forzar_ocr=False):
    """Devuelve (pares, metodo, texto, problemas).
    Usa el texto del PDF si se puede leer; si la fuente viene codificada
    (casi no salen filas), pasa a OCR con tesseract."""
    def filtrar(p):
        return [x for x in p if x[0] <= hasta_km] if hasta_km else p
    texto = texto_pdftotext(pdf)
    pares, confl = pares_desde_texto(texto)
    pares = filtrar(pares)
    if len(pares) >= 50 and not forzar_ocr:
        probs = problemas_basicos(pares)
        if confl:
            probs.append(f'{confl} km aparecen con dos valores distintos.')
        return pares, 'texto del PDF', texto, probs
    log(f'El texto del PDF no se puede leer ({len(pares)} filas). Paso a OCR.')
    texto_o = texto_ocr(pdf)
    pares_o, confl_o = pares_desde_texto(texto_o)
    pares_o = filtrar(pares_o)
    probs_o = problemas_basicos(pares_o)
    if confl_o:
        probs_o.append(f'{confl_o} km aparecen con dos valores distintos.')
    return pares_o, 'OCR (tesseract)', texto + '\n\n==== OCR ====\n\n' + texto_o, probs_o


def fecha_desde_texto(texto, defecto):
    t = texto.lower()
    m = re.search(r'(\d{1,2})\s*(?:de\s+)?(' + '|'.join(MESES) + r')\s*(?:de(?:l)?\s+)?(20\d\d)', t)
    if m:
        try:
            return dt.date(int(m.group(3)), MESES[m.group(2)], int(m.group(1))).isoformat()
        except ValueError:
            pass
    m = re.search(r'(\d{1,2})/(\d{1,2})/(20\d\d)', t)
    if m:
        try:
            return dt.date(int(m.group(3)), int(m.group(2)), int(m.group(1))).isoformat()
        except ValueError:
            pass
    return defecto


# ---------------------------------------------------------------- validación

def interpolar(puntos, km):
    k = km
    if k <= puntos[0][0]:
        return puntos[0][1]
    if k >= puntos[-1][0]:
        a, b = puntos[-2], puntos[-1]
        return b[1] + (b[1] - a[1]) / (b[0] - a[0]) * (k - b[0])
    for a, b in zip(puntos, puntos[1:]):
        if a[0] <= k <= b[0]:
            return a[1] + (b[1] - a[1]) * (k - a[0]) / (b[0] - a[0])
    raise ValueError


def comparar(nueva, anterior):
    """Aumento % en cada 10 km comunes. Devuelve (lista de (km, %), problemas)."""
    lim = min(nueva[-1][0], anterior[-1][0], 1000)
    filas, probs = [], []
    for km in range(10, int(lim) + 1, 10):
        va, vn = interpolar(anterior, km), interpolar(nueva, km)
        pct = (vn / va - 1) * 100
        filas.append((km, pct))
        if pct < AUMENTO_MIN - 0.05 or pct > AUMENTO_MAX:
            probs.append(f'En {km} km el cambio contra la tabla anterior es {pct:+.1f} % (permitido entre {AUMENTO_MIN:.0f} y {AUMENTO_MAX:.0f} %).')
    return filas, probs


# ---------------------------------------------------------------- historial

def cargar():
    with open(ARCHIVO, encoding='utf-8') as f:
        return json.load(f)


def guardar(datos):
    datos['actualizado'] = dt.datetime.now(dt.timezone(dt.timedelta(hours=-3))).isoformat(timespec='seconds')
    datos['tablas'].sort(key=lambda t: t['fecha'], reverse=True)
    with open(ARCHIVO, 'w', encoding='utf-8') as f:
        json.dump(datos, f, ensure_ascii=False, indent=1)
        f.write('\n')


def nombre_tabla(fecha_iso, url=''):
    d = dt.date.fromisoformat(fecha_iso)
    mes = [k for k, v in MESES.items() if v == d.month and k != 'setiembre'][0]
    provincia = ' provincia de Buenos Aires' if re.search(r'PBA|PROVINCIA|BUENOS', url.upper()) else ''
    return f'CATAC{provincia} {mes} {d.year}'


def procesar(url, fecha_pub, datos, solo_mostrar=False, fecha_forzada=None, hasta_km=None, forzar_ocr=False):
    os.makedirs(SALIDA, exist_ok=True)
    log('Descargando', url)
    with tempfile.NamedTemporaryFile(suffix='.pdf', delete=False) as f:
        f.write(http(url, binario=True))
        pdf = f.name
    pares, metodo, texto, probs = extraer(pdf, hasta_km, forzar_ocr)
    base = re.sub(r'[^A-Za-z0-9._-]', '_', url.rsplit('/', 1)[-1])
    with open(os.path.join(SALIDA, base + '.txt'), 'w', encoding='utf-8') as f:
        f.write(texto)
    fecha = fecha_forzada or fecha_desde_texto(texto, fecha_pub or dt.date.today().isoformat())
    puntos = [[k, round(v, 2)] for k, v in pares]
    resumen = {'url': url, 'fecha': fecha, 'metodo': metodo, 'filas': len(puntos),
               'muestra': {str(k): v for k, v in puntos if k in (1, 10, 50, 100, 105, 200, 500, 1000) or k % 100 == 0}}
    anteriores = [t for t in datos['tablas'] if t['fecha'] < fecha]
    filas_cmp = []
    if puntos and anteriores and not probs:
        ant = max(anteriores, key=lambda t: t['fecha'])
        filas_cmp, p2 = comparar(puntos, ant['puntos'])
        probs += p2
        resumen['contra'] = ant['id']
        pcts = [p for _, p in filas_cmp]
        resumen['aumento_min'] = round(min(pcts), 2)
        resumen['aumento_max'] = round(max(pcts), 2)
        resumen['aumento_prom'] = round(sum(pcts) / len(pcts), 2)
    resumen['problemas'] = probs
    print(json.dumps(resumen, ensure_ascii=False, indent=1))
    with open(os.path.join(SALIDA, base + '.json'), 'w', encoding='utf-8') as f:
        json.dump({'resumen': resumen, 'puntos': puntos}, f, ensure_ascii=False)
    if solo_mostrar:
        return 'mostrado'

    revisadas = datos.setdefault('revisadas', [])
    hoy = dt.date.today().isoformat()
    if any(t['fecha'] == fecha for t in datos['tablas']) and not fecha_forzada:
        log(f'Ya hay una tabla del {fecha} en el historial: la tomo como copia y no la publico.')
        revisadas.append({'fuente': url, 'revisado': hoy, 'estado': 'duplicada', 'motivo': [f'Ya hay una tabla del {fecha}']})
        return 'duplicada'
    if probs:
        revisadas.append({'fuente': url, 'revisado': hoy, 'estado': 'rechazada', 'motivo': probs[:5]})
        cuerpo = [f'## No publiqué la tabla de CATAC: {url}', '',
                  f'Fecha detectada: {fecha} · Método: {metodo} · Filas leídas: {len(puntos)}', '',
                  '### Problemas', *[f'- {p}' for p in probs[:30]], '',
                  'Revisá el PDF. Si la tabla es correcta, podés cargarla a mano en la app (Datos → Pegar tabla) '
                  'o corregir `data/tarifas.json`. Para reintentar, corré el workflow "Tarifa CATAC" a mano con la URL.']
        with open(os.path.join(SALIDA, 'issue.md'), 'w', encoding='utf-8') as f:
            f.write('\n'.join(cuerpo))
        return 'rechazada'
    datos['tablas'] = [t for t in datos['tablas'] if t['id'] != fecha]
    datos['tablas'].append({'id': fecha, 'fecha': fecha, 'nombre': nombre_tabla(fecha, url), 'fuente': url,
                            'origen': f'Extraída del PDF oficial ({metodo})', 'puntos': puntos})
    revisadas.append({'fuente': url, 'revisado': hoy, 'estado': 'publicada'})
    return 'publicada'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--url')
    ap.add_argument('--fecha', help='Fecha de vigencia AAAA-MM-DD (si no, se lee del PDF)')
    ap.add_argument('--hasta-km', type=int, help='Usar solo hasta este km (para salvar errores del PDF en km altos)')
    ap.add_argument('--solo-mostrar', action='store_true')
    ap.add_argument('--forzar-ocr', action='store_true')
    a = ap.parse_args()
    datos = cargar()
    conocidas = {t.get('fuente') for t in datos['tablas']} | {r['fuente'] for r in datos.get('revisadas', [])}
    resultados = []
    if a.url:
        resultados.append(procesar(a.url, None, datos, a.solo_mostrar, a.fecha, a.hasta_km, a.forzar_ocr))
    else:
        candidatos = buscar_candidatos()
        log(f'{len(candidatos)} PDFs de tarifas encontrados en CATAC.')
        for c in candidatos:
            log(' -', c[1], c[0])
        ultima = max(t['fecha'] for t in datos['tablas'])
        nuevos = [c for c in candidatos if c[0] not in conocidas and c[1] >= ultima[:7]]
        if not nuevos:
            log('No hay cuadros nuevos.')
        for url, fecha_pub, _ in nuevos[:3]:
            try:
                resultados.append(procesar(url, fecha_pub, datos))
            except Exception as e:  # noqa: BLE001
                log('Error procesando', url, e)
                os.makedirs(SALIDA, exist_ok=True)
                with open(os.path.join(SALIDA, 'issue.md'), 'w', encoding='utf-8') as f:
                    f.write(f'## No pude procesar el PDF de CATAC\n\n{url}\n\nError: `{e}`\n')
                datos.setdefault('revisadas', []).append({'fuente': url, 'revisado': dt.date.today().isoformat(), 'estado': 'error', 'motivo': [str(e)]})
                resultados.append('error')
    if not a.solo_mostrar and resultados:
        guardar(datos)
    log('Resultado:', resultados or ['sin cambios'])
    if 'error' in resultados:
        sys.exit(1)


if __name__ == '__main__':
    main()
