# Calculadora de fletes · Fedea Granos

App web para calcular fletes de granos con la tarifa de referencia CATAC: flete directo y flete partido por planta de Fedea (Trenque Lauquen, Carlos Casares, Beruti y Garré), con mapa del recorrido, base de campos y productores, y tarifa y dólar BNA que se actualizan solos.

**App:** https://robertosayago-arch.github.io/calculadora-fletes-fedea/

## Cómo está armada

| Parte | Dónde |
|---|---|
| Página (HTML, CSS y JS, sin compilar) | `index.html`, `css/`, `js/` |
| Cálculo de tarifa | `js/tarifa.js` |
| Lectura de ubicaciones de Google Maps | `js/ubicacion.js` |
| Historial de tarifas CATAC | `data/tarifas.json` |
| Dólar BNA divisa comprador | `data/dolar.json` |
| Plantas, destinos y contrafletes iniciales (respaldo si la planilla no responde) | `data/base.json` |
| Base de datos (Google Sheets + Apps Script) | `apps-script/Code.gs` · guía en `docs/GUIA-PLANILLA.md` |

## Procesos automáticos (GitHub Actions)

- **Tarifa CATAC** (`.github/workflows/catac.yml`): los lunes a las 9:00 busca cuadros nuevos en la lista de archivos del sitio de CATAC, lee la tabla km → $/t del PDF (texto, o OCR con tesseract si la fuente viene codificada), la valida (que crezca con los km y que el aumento contra la tabla anterior esté entre 0 y 40 %) y la agrega al historial. Si no pasa la validación abre un issue y no la publica. Se puede correr a mano desde **Actions → Tarifa CATAC → Run workflow**, con la URL de un PDF puntual.
- **Dólar BNA** (`.github/workflows/dolar.yml`): de lunes a viernes, cada hora de 10:07 a 16:07 (hora de Argentina), lee la cotización divisa comprador de bna.com.ar. Si no hay dato nuevo, queda el último con su fecha.
- **Pruebas** (`.github/workflows/pruebas.yml`): corre las pruebas en cada cambio.

## Reglas de la tarifa

- Los km se redondean hacia arriba.
- Hasta el primer km de la tabla se cobra ese valor.
- Entre dos puntos se interpola en forma lineal.
- Después del último km se sigue la pendiente del último tramo.
- Primero se aplica el ajuste de tarifa (%) y después el descuento (%).

## Pruebas

```
node --test tests/*.test.js
python3 -m unittest discover -s tests -p 'test_*.py'
```
