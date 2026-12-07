/* Cálculo de tarifa CATAC a partir de una tabla km → $/t.
 * Reglas:
 *  - Los km se redondean hacia arriba (entero siguiente).
 *  - Hasta el primer km de la tabla se cobra el valor del primer km.
 *  - Entre dos puntos se interpola en forma lineal.
 *  - Después del último km se sigue la pendiente del último tramo.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Tarifa = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function normalizarPuntos(puntos) {
    if (!Array.isArray(puntos) || puntos.length === 0) throw new Error('Tabla vacía');
    const p = puntos
      .map(function (x) { return [Number(x[0]), Number(x[1])]; })
      .filter(function (x) { return isFinite(x[0]) && isFinite(x[1]); })
      .sort(function (a, b) { return a[0] - b[0]; });
    const sinRepetidos = [];
    p.forEach(function (x) {
      const ult = sinRepetidos[sinRepetidos.length - 1];
      if (ult && ult[0] === x[0]) ult[1] = x[1]; else sinRepetidos.push(x);
    });
    if (sinRepetidos.length === 0) throw new Error('Tabla vacía');
    return sinRepetidos;
  }

  /** Valor $/t para una distancia en km. */
  function valor(puntos, km) {
    const p = normalizarPuntos(puntos);
    if (!isFinite(km) || km < 0) throw new Error('Km inválidos');
    const k = Math.ceil(km - 1e-9);
    const primero = p[0];
    if (k <= primero[0]) return primero[1];
    const ultimo = p[p.length - 1];
    if (k >= ultimo[0]) {
      if (p.length === 1) return ultimo[1];
      const ante = p[p.length - 2];
      const pendiente = (ultimo[1] - ante[1]) / (ultimo[0] - ante[0]);
      return ultimo[1] + pendiente * (k - ultimo[0]);
    }
    // búsqueda binaria del tramo
    let lo = 0, hi = p.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (p[mid][0] <= k) lo = mid; else hi = mid;
    }
    const a = p[lo], b = p[hi];
    if (a[0] === k) return a[1];
    return a[1] + (b[1] - a[1]) * (k - a[0]) / (b[0] - a[0]);
  }

  /** Aplica ajuste de tarifa (%) y descuento (%). */
  function valorFinal(puntos, km, opciones) {
    const o = opciones || {};
    const base = valor(puntos, km);
    const ajuste = Number(o.ajuste || 0);
    const descuento = Number(o.descuento || 0);
    const ajustada = base * (1 + ajuste / 100);
    return { base: base, ajustada: ajustada, final: ajustada * (1 - descuento / 100) };
  }

  /** Lee una tabla pegada a mano: una fila por línea "km; $/t". */
  function parsearTablaManual(texto) {
    const filas = [];
    const errores = [];
    String(texto || '').split(/\r?\n/).forEach(function (linea, i) {
      const l = linea.trim();
      if (!l) return;
      let partes = l.split(/[;\t|=:]+|,\s+/).map(function (s) { return s.trim(); }).filter(Boolean);
      if (partes.length < 2) partes = l.split(/\s+/).filter(Boolean);
      if (partes.length < 2) { errores.push('Línea ' + (i + 1) + ': falta el valor'); return; }
      const km = numeroAR(partes[0]);
      const v = numeroAR(partes[1]);
      if (!isFinite(km) || !isFinite(v)) { errores.push('Línea ' + (i + 1) + ': no se entiende "' + l + '"'); return; }
      filas.push([km, v]);
    });
    return { puntos: filas, errores: errores };
  }

  /** Convierte "27.193,50", "$ 27193", "27193.5" a número. */
  function numeroAR(s) {
    let t = String(s).replace(/[$\s]/g, '');
    if (!t) return NaN;
    if (t.indexOf(',') >= 0) t = t.replace(/\./g, '').replace(',', '.');
    else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
    return Number(t);
  }

  /** Valida que una tabla crezca con los km. Devuelve lista de problemas. */
  function validarCreciente(puntos) {
    const p = normalizarPuntos(puntos);
    const problemas = [];
    for (let i = 1; i < p.length; i++) {
      if (p[i][1] < p[i - 1][1]) problemas.push('El valor de ' + p[i][0] + ' km es menor que el de ' + p[i - 1][0] + ' km');
    }
    if (p.length > 1 && p[p.length - 1][1] <= p[0][1]) problemas.push('La tabla no crece con los km');
    return problemas;
  }

  return { valor: valor, valorFinal: valorFinal, parsearTablaManual: parsearTablaManual, numeroAR: numeroAR, validarCreciente: validarCreciente, normalizarPuntos: normalizarPuntos };
});
