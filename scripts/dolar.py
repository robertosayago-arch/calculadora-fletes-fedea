#!/usr/bin/env python3
"""Lee el dólar del Banco Nación (cotización divisa, comprador) de bna.com.ar
y lo guarda en data/dolar.json con fecha y hora. Si no hay dato nuevo, no toca
el archivo (queda el último)."""
import datetime as dt
import html as htmlmod
import json
import os
import re
import sys
import urllib.request

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ARCHIVO = os.path.join(RAIZ, 'data', 'dolar.json')
URL = 'https://www.bna.com.ar/Personas'
ART = dt.timezone(dt.timedelta(hours=-3))


def bajar(url):
    req = urllib.request.Request(url, headers={
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36',
        'Accept-Language': 'es-AR,es;q=0.9'})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode('utf-8', 'replace')


def numero(s):
    s = s.strip().replace('.', '').replace(',', '.') if ',' in s else s.strip()
    return float(s)


def parsear(html):
    """Devuelve dict con compra, venta y fecha (AAAA-MM-DD) de la tabla de divisas."""
    i = html.find('id="divisas"')
    if i < 0:
        raise ValueError('No encontré la sección "divisas" en la página del BNA')
    bloque = html[i:i + 6000]
    fin = bloque.find('id="billetes"')
    if fin > 0:
        bloque = bloque[:fin]
    texto = htmlmod.unescape(re.sub(r'<[^>]+>', ' ', bloque))
    texto = re.sub(r'\s+', ' ', texto)
    m = re.search(r'Dolar U\.?S\.?A\.?\s+([\d.,]+)\s+([\d.,]+)', texto, re.I)
    if not m:
        raise ValueError('No encontré "Dolar U.S.A" en la tabla de divisas: ' + texto[:300])
    compra, venta = numero(m.group(1)), numero(m.group(2))
    f = re.search(r'(\d{1,2})/(\d{1,2})/(\d{4})', texto)
    fecha = dt.date(int(f.group(3)), int(f.group(2)), int(f.group(1))).isoformat() if f else None
    if not (100 < compra < 100000 and 100 < venta < 100000 and venta >= compra):
        raise ValueError(f'Valores fuera de rango: compra {compra} venta {venta}')
    return {'compra': compra, 'venta': venta, 'fecha': fecha}


def main():
    html = bajar(URL)
    try:
        dato = parsear(html)
    except ValueError:
        os.makedirs(os.path.join(RAIZ, 'salida'), exist_ok=True)
        with open(os.path.join(RAIZ, 'salida', 'bna.html'), 'w', encoding='utf-8') as f:
            f.write(html)
        raise
    ahora = dt.datetime.now(ART).isoformat(timespec='minutes')
    try:
        with open(ARCHIVO, encoding='utf-8') as f:
            datos = json.load(f)
    except FileNotFoundError:
        datos = {'fuente': URL, 'tipo': 'BNA divisa, comprador', 'actual': None, 'historial': []}
    act = datos.get('actual') or {}
    print(json.dumps(dato, ensure_ascii=False))
    if act.get('compra') == dato['compra'] and act.get('venta') == dato['venta'] and act.get('fecha') == dato['fecha']:
        print('Sin cambios: se mantiene el dato del', act.get('fecha'))
        return
    nuevo = {'compra': dato['compra'], 'venta': dato['venta'], 'fecha': dato['fecha'] or ahora[:10], 'obtenido': ahora}
    datos['actual'] = nuevo
    hist = [h for h in datos.get('historial', []) if h.get('fecha') != nuevo['fecha']]
    hist.insert(0, nuevo)
    datos['historial'] = hist[:120]
    datos['fuente'] = URL
    datos['tipo'] = 'BNA divisa, comprador'
    with open(ARCHIVO, 'w', encoding='utf-8') as f:
        json.dump(datos, f, ensure_ascii=False, indent=1)
        f.write('\n')
    print('Actualizado:', nuevo)


if __name__ == '__main__':
    try:
        main()
    except Exception as e:  # noqa: BLE001
        print('ERROR:', e, file=sys.stderr)
        sys.exit(1)
