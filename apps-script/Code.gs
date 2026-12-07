/**
 * Calculadora de fletes Fedea Granos — base de datos en Google Sheets.
 *
 * Se publica como aplicación web:  Ejecutar como: Yo  ·  Quién tiene acceso: Cualquier persona.
 * La seguridad la da el login con Google: la página manda el token de Google del
 * comercial y este script verifica que su mail tenga acceso a la planilla
 * (dueño, editor o lector). Para sumar a alguien, compartile la planilla.
 *
 * Propiedad del script requerida: GOOGLE_CLIENT_ID (el ID de cliente OAuth de la página).
 */

var HOJAS = {
  Campos: ['id', 'campo', 'productor', 'lat', 'lon', 'localidad', 'link', 'alta', 'cargo_mail', 'cargo_nombre', 'modificado'],
  Plantas: ['id', 'nombre', 'lat', 'lon', 'link', 'localidad'],
  Destinos: ['id', 'nombre', 'lat', 'lon', 'link', 'localidad'],
  Contrafletes: ['planta', 'destino', 'valor', 'moneda']
};

var INICIAL = {
  Plantas: [
    ['trenque-lauquen', 'Trenque Lauquen', -35.996550, -62.711598, 'https://maps.app.goo.gl/6mHaSwHDyCcUM4W38', 'Trenque Lauquen, Buenos Aires'],
    ['carlos-casares', 'Carlos Casares', -35.638503, -61.359276, 'https://maps.app.goo.gl/U8No52vqktz4ybwo7', 'Carlos Casares, Buenos Aires'],
    ['beruti', 'Beruti', -35.856400, -62.509907, 'https://maps.app.goo.gl/Ytiq4XhTELXvMM9s8', 'Beruti, Buenos Aires'],
    ['garre', 'Garré', -36.566957, -62.602032, 'https://maps.app.goo.gl/wBbQoSv1iZfwtG5G8', 'Garré, Buenos Aires']
  ],
  Destinos: [
    ['bahia-blanca', 'Bahía Blanca (Ing. White)', -38.7845, -62.2655, '', 'Ingeniero White, Buenos Aires'],
    ['rosario', 'Rosario (zona centro Gran Rosario)', -32.8580, -60.7030, '', 'Granadero Baigorria, Santa Fe']
  ],
  Contrafletes: [
    ['trenque-lauquen', 'bahia-blanca', 31, 'USD'], ['trenque-lauquen', 'rosario', 41, 'USD'],
    ['beruti', 'bahia-blanca', 31, 'USD'], ['beruti', 'rosario', 41, 'USD'],
    ['garre', 'bahia-blanca', 28, 'USD'], ['garre', 'rosario', 43, 'USD'],
    ['carlos-casares', 'bahia-blanca', 33, 'USD'], ['carlos-casares', 'rosario', 33, 'USD']
  ]
};

/** Correr UNA vez a mano desde el editor: crea las hojas con los datos iniciales. */
function configurarPlanilla() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(HOJAS).forEach(function (nombre) {
    var h = ss.getSheetByName(nombre) || ss.insertSheet(nombre);
    if (h.getLastRow() === 0) {
      h.appendRow(HOJAS[nombre]);
      h.setFrozenRows(1);
      h.getRange(1, 1, 1, HOJAS[nombre].length).setFontWeight('bold');
      if (INICIAL[nombre]) h.getRange(2, 1, INICIAL[nombre].length, HOJAS[nombre].length).setValues(INICIAL[nombre]);
    }
  });
  var hoja1 = ss.getSheetByName('Hoja 1') || ss.getSheetByName('Sheet1');
  if (hoja1 && ss.getSheets().length > 1 && hoja1.getLastRow() === 0) ss.deleteSheet(hoja1);
}

// ------------------------------------------------------------------ entrada

function doGet(e) {
  return responder(manejar(e.parameter || {}));
}

function doPost(e) {
  var datos = {};
  try { datos = JSON.parse(e.postData.contents || '{}'); } catch (err) { return responder({ ok: false, error: 'JSON inválido' }); }
  return responder(manejar(datos));
}

function responder(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function manejar(p) {
  try {
    var accion = p.accion;
    if (accion === 'ping') return { ok: true, hora: new Date().toISOString() };
    if (accion === 'expandir') return { ok: true, resultado: expandirLink(p.url) };
    var usuario = verificarUsuario(p.token);
    switch (accion) {
      case 'yo': return { ok: true, usuario: usuario };
      case 'datos': return { ok: true, usuario: usuario, datos: leerTodo() };
      case 'guardarCampo': return { ok: true, campo: guardarCampo(p.campo, usuario) };
      case 'borrarCampo': borrarFila('Campos', p.id); return { ok: true };
      case 'guardarPlanta': return { ok: true, fila: guardarFila('Plantas', p.fila) };
      case 'guardarDestino': return { ok: true, fila: guardarFila('Destinos', p.fila) };
      case 'borrarDestino': borrarFila('Destinos', p.id); return { ok: true };
      case 'guardarContrafletes': guardarContrafletes(p.filas); return { ok: true };
      default: return { ok: false, error: 'Acción desconocida' };
    }
  } catch (err) {
    return { ok: false, error: String(err && err.message || err), auth: !!(err && err.auth) };
  }
}

// ------------------------------------------------------------------ login

function errorAuth(msg) { var e = new Error(msg); e.auth = true; return e; }

function verificarUsuario(token) {
  if (!token) throw errorAuth('Tenés que ingresar con tu cuenta de Google.');
  var cache = CacheService.getScriptCache();
  var clave = 'tk_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token));
  var guardado = cache.get(clave);
  if (guardado) return JSON.parse(guardado);

  var r = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token), { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) throw errorAuth('Tu sesión de Google venció. Volvé a ingresar.');
  var info = JSON.parse(r.getContentText());
  var clientId = PropertiesService.getScriptProperties().getProperty('GOOGLE_CLIENT_ID');
  if (!clientId) throw new Error('Falta configurar GOOGLE_CLIENT_ID en las propiedades del script.');
  if (info.aud !== clientId) throw errorAuth('El ingreso no corresponde a esta aplicación.');
  if (String(info.email_verified) !== 'true') throw errorAuth('Tu mail de Google no está verificado.');
  var mail = String(info.email).toLowerCase();
  if (permitidos().indexOf(mail) < 0) throw errorAuth('Tu cuenta (' + mail + ') no tiene acceso. Pedile a Robert que te comparta la planilla.');
  var usuario = { mail: mail, nombre: info.name || mail.split('@')[0] };
  var vence = Number(info.exp) - Math.floor(Date.now() / 1000) - 60;
  if (vence > 0) cache.put(clave, JSON.stringify(usuario), Math.min(vence, 21600));
  return usuario;
}

function permitidos() {
  var cache = CacheService.getScriptCache();
  var c = cache.get('permitidos');
  if (c) return JSON.parse(c);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var lista = [];
  var agregar = function (u) { var m = u && u.getEmail && u.getEmail(); if (m) lista.push(m.toLowerCase()); };
  agregar(ss.getOwner());
  ss.getEditors().forEach(agregar);
  ss.getViewers().forEach(agregar);
  cache.put('permitidos', JSON.stringify(lista), 300);
  return lista;
}

// ------------------------------------------------------------------ links cortos

function expandirLink(url) {
  if (!/^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)\//i.test(String(url || ''))) throw new Error('No es un link corto de Google Maps');
  var actual = url;
  for (var i = 0; i < 6; i++) {
    var r = UrlFetchApp.fetch(actual, { followRedirects: false, muteHttpExceptions: true, headers: { 'User-Agent': 'Mozilla/5.0' } });
    var cod = r.getResponseCode();
    var h = r.getAllHeaders();
    var loc = h.Location || h.location;
    if (cod >= 300 && cod < 400 && loc) { actual = Array.isArray(loc) ? loc[0] : loc; continue; }
    var html = r.getContentText();
    var m = html.match(/\[null,null,(-?\d+\.\d+),(-?\d+\.\d+)\]/) || html.match(/center=(-?\d+\.\d+)%2C(-?\d+\.\d+)/) || html.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    return { url: actual, lat: m ? Number(m[1]) : null, lon: m ? Number(m[2]) : null };
  }
  return { url: actual, lat: null, lon: null };
}

// ------------------------------------------------------------------ datos

function hoja(nombre) {
  var h = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nombre);
  if (!h) throw new Error('Falta la hoja "' + nombre + '". Corré configurarPlanilla().');
  return h;
}

function leerHoja(nombre) {
  var h = hoja(nombre);
  var v = h.getDataRange().getValues();
  var enc = v.shift();
  return v.filter(function (f) { return f.join('') !== ''; }).map(function (f) {
    var o = {};
    enc.forEach(function (k, i) { o[k] = f[i] instanceof Date ? f[i].toISOString() : f[i]; });
    return o;
  });
}

function leerTodo() {
  return { campos: leerHoja('Campos'), plantas: leerHoja('Plantas'), destinos: leerHoja('Destinos'), contrafletes: leerHoja('Contrafletes') };
}

function buscarFila(h, id) {
  var ids = h.getRange(2, 1, Math.max(h.getLastRow() - 1, 1), 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return -1;
}

function guardarCampo(c, usuario) {
  if (!c || !isFinite(c.lat) || !isFinite(c.lon)) throw new Error('Faltan las coordenadas del campo');
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var h = hoja('Campos');
    var ahora = new Date();
    var fila = c.id ? buscarFila(h, c.id) : -1;
    if (fila > 0) {
      var prev = h.getRange(fila, 1, 1, HOJAS.Campos.length).getValues()[0];
      var nueva = [c.id, c.campo || '', c.productor || '', Number(c.lat), Number(c.lon), c.localidad || '', c.link || prev[6], prev[7], prev[8], prev[9], ahora];
      h.getRange(fila, 1, 1, nueva.length).setValues([nueva]);
      return aObjeto(HOJAS.Campos, nueva);
    }
    var id = Utilities.getUuid().slice(0, 8);
    var f = [id, c.campo || '', c.productor || '', Number(c.lat), Number(c.lon), c.localidad || '', c.link || '', ahora, usuario.mail, usuario.nombre, ahora];
    h.appendRow(f);
    return aObjeto(HOJAS.Campos, f);
  } finally { lock.releaseLock(); }
}

function aObjeto(enc, f) {
  var o = {}; enc.forEach(function (k, i) { o[k] = f[i] instanceof Date ? f[i].toISOString() : f[i]; }); return o;
}

function guardarFila(nombre, obj) {
  var enc = HOJAS[nombre];
  if (!obj || !obj.nombre) throw new Error('Falta el nombre');
  if (!obj.id) obj.id = String(obj.nombre).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var h = hoja(nombre);
    var f = enc.map(function (k) { return obj[k] === undefined ? '' : obj[k]; });
    var n = buscarFila(h, obj.id);
    if (n > 0) h.getRange(n, 1, 1, f.length).setValues([f]); else h.appendRow(f);
    return aObjeto(enc, f);
  } finally { lock.releaseLock(); }
}

function borrarFila(nombre, id) {
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var h = hoja(nombre);
    var n = buscarFila(h, id);
    if (n < 0) throw new Error('No encontré el registro');
    h.deleteRow(n);
    if (nombre === 'Destinos') {
      var c = hoja('Contrafletes'); var v = c.getDataRange().getValues();
      for (var i = v.length - 1; i >= 1; i--) if (String(v[i][1]) === String(id)) c.deleteRow(i + 1);
    }
  } finally { lock.releaseLock(); }
}

function guardarContrafletes(filas) {
  if (!Array.isArray(filas)) throw new Error('Faltan los contrafletes');
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var h = hoja('Contrafletes');
    if (h.getLastRow() > 1) h.getRange(2, 1, h.getLastRow() - 1, 4).clearContent();
    var v = filas.filter(function (f) { return f.planta && f.destino && f.valor !== '' && f.valor !== null && isFinite(f.valor); })
      .map(function (f) { return [f.planta, f.destino, Number(f.valor), f.moneda === 'ARS' ? 'ARS' : 'USD']; });
    if (v.length) h.getRange(2, 1, v.length, 4).setValues(v);
  } finally { lock.releaseLock(); }
}
