/* Lectura de ubicaciones: coordenadas sueltas, links largos de Google Maps,
 * y detección de links cortos (que se expanden en el Apps Script). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Ubicacion = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function valida(lat, lon) {
    return isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
  }

  function par(lat, lon, origen) {
    lat = Number(lat); lon = Number(lon);
    return valida(lat, lon) ? { lat: lat, lon: lon, tipo: origen } : null;
  }

  function dmsADecimal(g, m, s, hemi) {
    let v = Number(g) + Number(m || 0) / 60 + Number(String(s || 0).replace(',', '.')) / 3600;
    if (/[SWO]/i.test(hemi)) v = -v;
    return v;
  }

  /** Detecta si es un link corto que hay que expandir. */
  function esLinkCorto(texto) {
    return /(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)\//i.test(String(texto || ''));
  }

  function extraerUrl(texto) {
    const m = String(texto || '').match(/https?:\/\/[^\s"'<>]+/i);
    return m ? m[0] : null;
  }

  /** Busca coordenadas dentro de una URL de Google Maps (ya expandida). */
  function desdeUrl(url) {
    let u = String(url || '');
    try { u = decodeURIComponent(u.replace(/\+/g, ' ')); } catch (e) { /* queda como está */ }
    let m;
    // Punto exacto del lugar: !3d-35.99!4d-62.71 (más preciso que el centro del mapa)
    m = u.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
    if (m) return par(m[1], m[2], 'link');
    // ?q=lat,lon  ?query=  ll=  daddr= destination=
    m = u.match(/[?&](?:q|query|ll|sll|daddr|destination|center)=\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
    if (m) return par(m[1], m[2], 'link');
    // /search/-35.99, -62.71   /place/-35.99,-62.71   /dir//-35.9,-62.7
    m = u.match(/\/(?:search|place|dir(?:\/[^/]*)?)\/\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
    if (m) return par(m[1], m[2], 'link');
    // @lat,lon,zoom (centro del mapa)
    m = u.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
    if (m) return par(m[1], m[2], 'link');
    // Coordenadas en grados/minutos/segundos dentro del link
    const dms = desdeTexto(u.replace(/.*\/(search|place)\//, ''));
    if (dms) return Object.assign(dms, { tipo: 'link' });
    return null;
  }

  /** Coordenadas sueltas: "-35.99, -62.71", "-35,99 -62,71" o "35°59'47.6\"S 62°42'41.8\"W". */
  function desdeTexto(texto) {
    const t = String(texto || '').trim();
    let m;
    m = t.match(/(\d{1,3})\s*[°º]\s*(\d{1,2})?\s*['’′]?\s*(\d{1,2}(?:[.,]\d+)?)?\s*["”″]?\s*([NS])[\s,;+]+(\d{1,3})\s*[°º]\s*(\d{1,2})?\s*['’′]?\s*(\d{1,2}(?:[.,]\d+)?)?\s*["”″]?\s*([EWO])/i);
    if (m) return par(dmsADecimal(m[1], m[2], m[3], m[4]), dmsADecimal(m[5], m[6], m[7], m[8]), 'coordenadas');
    // decimales con punto, separados por coma, punto y coma o espacio
    m = t.match(/^\(?\s*(-?\d{1,2}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)\s*\)?$/);
    if (m) return par(m[1], m[2], 'coordenadas');
    // decimales con coma, separados por espacio o punto y coma
    m = t.match(/^\(?\s*(-?\d{1,2},\d+)\s*[;\s]\s*(-?\d{1,3},\d+)\s*\)?$/);
    if (m) return par(m[1].replace(',', '.'), m[2].replace(',', '.'), 'coordenadas');
    return null;
  }

  /** Caja amplia de Argentina (continental): descarta puntos por defecto de Google (ej. centro de EE.UU.). */
  function enArgentina(r) {
    return !!r && r.lat <= -21 && r.lat >= -56 && r.lon <= -53 && r.lon >= -74;
  }

  /**
   * Resultado de expandir un link corto: manda la URL final (trae el punto exacto);
   * las coordenadas sacadas del HTML solo se usan si no hay otra cosa y caen en Argentina.
   */
  function desdeExpandido(ex) {
    if (!ex) return null;
    const r = desdeUrl(ex.url);
    if (r) return r;
    const h = par(ex.lat, ex.lon, 'link');
    return enArgentina(h) ? h : null;
  }

  /**
   * Interpreta lo que pega el usuario.
   * Devuelve {lat, lon, tipo} o {corto: url} si hay que expandir, o null.
   */
  function interpretar(texto) {
    const t = String(texto || '').trim();
    if (!t) return null;
    const url = extraerUrl(t);
    if (url) {
      if (esLinkCorto(url)) return { corto: url };
      return desdeUrl(url);
    }
    return desdeTexto(t);
  }

  return { interpretar: interpretar, desdeUrl: desdeUrl, desdeExpandido: desdeExpandido, enArgentina: enArgentina, desdeTexto: desdeTexto, esLinkCorto: esLinkCorto, extraerUrl: extraerUrl };
});
