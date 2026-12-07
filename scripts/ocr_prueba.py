import os, subprocess, sys, json, urllib.request
sys.path.insert(0, 'scripts'); import catac
import cv2, numpy as np
url = sys.argv[1]; out = 'salida'; os.makedirs(out, exist_ok=True)
pdf = '/tmp/x.pdf'; open(pdf, 'wb').write(catac.http(url, binario=True))
subprocess.run(['pdftoppm', '-r', '400', '-gray', '-png', pdf, '/tmp/pg'], check=True)
pages = sorted(f for f in os.listdir('/tmp') if f.startswith('pg') and f.endswith('.png'))
img0 = cv2.imread('/tmp/' + pages[0], 0); cv2.imwrite(out + '/pag1.jpg', img0, [cv2.IMWRITE_JPEG_QUALITY, 70])
def limpiar(g):
    _, b = cv2.threshold(g, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    h = cv2.morphologyEx(b, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (80, 1)))
    v = cv2.morphologyEx(b, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_RECT, (1, 80)))
    b = cv2.subtract(b, cv2.bitwise_or(h, v))
    return 255 - b
res = {}
for nombre, prep, args in [
    ('A_gris_psm6', None, ['--psm', '6']),
    ('B_limpio_psm6', limpiar, ['--psm', '6', '-c', 'preserve_interword_spaces=1']),
    ('C_limpio_psm4', limpiar, ['--psm', '4', '-c', 'preserve_interword_spaces=1']),
    ('D_limpio_psm6_digitos', limpiar, ['--psm', '6', '-c', 'tessedit_char_whitelist=0123456789.,$ ', '-c', 'preserve_interword_spaces=1']),
]:
    txt = []
    for f in pages:
        g = cv2.imread('/tmp/' + f, 0)
        if prep: g = prep(g)
        cv2.imwrite('/tmp/p.png', g)
        txt.append(subprocess.run(['tesseract', '/tmp/p.png', '-', *args], capture_output=True, text=True).stdout)
    t = '\n'.join(txt); open(f'{out}/{nombre}.txt', 'w').write(t)
    pares, confl = catac.pares_desde_texto(t)
    res[nombre] = {'filas': len(pares), 'conflictos': confl, 'problemas': catac.problemas_basicos(pares)[:5]}
    if nombre == 'B_limpio_psm6': cv2.imwrite(out + '/pag1_limpia.jpg', limpiar(img0), [cv2.IMWRITE_JPEG_QUALITY, 70])
json.dump(res, open(out + '/ocr_resumen.json', 'w'), indent=1, ensure_ascii=False); print(res)
