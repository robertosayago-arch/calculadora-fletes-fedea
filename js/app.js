/* Calculadora de fletes · Fedea Granos */
(function () {
  'use strict';
  const C = window.CONFIG || {};
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* lleno */ } }
  };
  const COLOR = { corto: '#CE0000', contra: '#670000', directo: '#CE0000', campo: '#545759', planta: '#CE0000', destino: '#670000' };

  // ------------------------------------------------------------------ estado
  const E = {
    tablas: [],          // historial oficial + manuales
    tablaId: null,
    dolar: null,         // {compra, fecha, obtenido}
    base: { plantas: [], destinos: [], contrafletes: [], campos: [] },
    origen: null,        // {lat, lon, link, localidad, campoId}
    destino: null,       // {id?, nombre, lat, lon, localidad}
    modo: 'directo',
    usuario: null,
    token: LS.get('token', null),
    ultimo: null         // último resultado (para el mapa)
  };

  // ------------------------------------------------------------------ formato
  const fmt$ = v => '$ ' + Math.round(v).toLocaleString('es-AR');
  const fmtUSD = v => 'USD ' + v.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtKm = v => Math.ceil(v).toLocaleString('es-AR') + ' km';
  const fechaAR = iso => { if (!iso) return '–'; const [a, m, d] = iso.slice(0, 10).split('-'); return `${d}/${m}/${a}`; };
  const horaAR = iso => (iso && iso.length > 11) ? iso.slice(11, 16) : '';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = id => { const v = parseFloat(String($(id).value).replace(',', '.')); return isFinite(v) ? v : 0; };

  function toast(msg, ms) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, ms || 3200);
  }
  function aviso(sel, msg, error) {
    const el = $(sel); if (!msg) { el.hidden = true; return; }
    el.textContent = msg; el.hidden = false; el.classList.toggle('aviso--error', !!error);
  }

  // ------------------------------------------------------------------ datos estáticos
  async function cargarJSON(ruta) {
    const r = await fetch(ruta + '?v=' + Math.floor(Date.now() / 600000), { cache: 'no-cache' });
    if (!r.ok) throw new Error(ruta + ': ' + r.status);
    return r.json();
  }

  async function cargarTarifas() {
    try {
      const d = await cargarJSON('data/tarifas.json');
      E.tablas = d.tablas.slice().sort((a, b) => b.fecha.localeCompare(a.fecha));
      LS.set('cacheTarifas', E.tablas);
    } catch (e) {
      E.tablas = LS.get('cacheTarifas', []);
      toast('No pude bajar las tarifas. Uso las últimas guardadas en este celular.');
    }
    const manuales = LS.get('tablasManuales', []);
    E.tablas = E.tablas.concat(manuales);
    const pref = LS.get('tablaId', null);
    E.tablaId = (pref && E.tablas.some(t => t.id === pref)) ? pref : (E.tablas[0] && E.tablas[0].id);
    pintarSelectorTarifa();
  }

  function tablaActual() { return E.tablas.find(t => t.id === E.tablaId) || E.tablas[0]; }

  function pintarSelectorTarifa() {
    const sel = $('#selTarifa');
    const oficiales = E.tablas.filter(t => !t.manual);
    sel.innerHTML = E.tablas.map((t, i) => {
      const extra = t.manual ? ' (manual)' : (t.id === (oficiales[0] && oficiales[0].id) ? ' · la más nueva' : '');
      return `<option value="${esc(t.id)}">${esc(t.nombre)} · ${fechaAR(t.fecha)}${extra}</option>`;
    }).join('');
    sel.value = E.tablaId;
    const t = tablaActual();
    if (!t) { $('#tarifaDetalle').textContent = 'Sin tabla cargada'; return; }
    const pts = t.puntos;
    $('#tarifaDetalle').textContent = `Tabla del ${fechaAR(t.fecha)} · ${pts.length} filas, ${pts[0][0]} a ${pts[pts.length - 1][0]} km`;
    $('#tarifaInfo').innerHTML = `<strong>${esc(t.nombre)}</strong> · vigente desde ${fechaAR(t.fecha)}<br>
      ${esc(t.origen || '')}<br>${pts.length} filas (${pts[0][0]} a ${pts[pts.length - 1][0]} km).
      ${t.fuente ? `<a href="${esc(t.fuente)}" target="_blank" rel="noopener">Ver PDF oficial</a>` : ''}
      <br><span class="suave">Historial: ${E.tablas.filter(x => !x.manual).map(x => fechaAR(x.fecha)).join(' · ')}</span>`;
  }

  async function cargarDolar() {
    try {
      const d = await cargarJSON('data/dolar.json');
      E.dolar = d.actual; E.dolarHist = d.historial || [];
      LS.set('cacheDolar', d);
    } catch (e) {
      const d = LS.get('cacheDolar', null);
      E.dolar = d && d.actual; E.dolarHist = (d && d.historial) || [];
    }
    $('#dolarManualOn').checked = LS.get('dolarManualOn', false);
    $('#dolarManual').value = LS.get('dolarManual', '') || '';
    pintarDolar();
  }

  function dolarUsado() {
    if ($('#dolarManualOn').checked) {
      const v = num('#dolarManual');
      return v > 0 ? { valor: v, manual: true } : null;
    }
    return E.dolar && E.dolar.compra ? { valor: E.dolar.compra, manual: false, fecha: E.dolar.fecha } : null;
  }

  function pintarDolar() {
    const d = dolarUsado();
    if (!d) { $('#dolarValor').textContent = '–'; $('#dolarDetalle').textContent = $('#dolarManualOn').checked ? 'Escribí el tipo de cambio en Datos' : 'Sin dato'; return; }
    $('#dolarValor').textContent = '$ ' + d.valor.toLocaleString('es-AR', { minimumFractionDigits: 2 });
    if (d.manual) $('#dolarDetalle').textContent = 'Escrito a mano (reemplaza al del BNA)';
    else {
      const hoy = new Date().toISOString().slice(0, 10);
      const viejo = E.dolar.fecha < hoy;
      $('#dolarDetalle').textContent = `Del ${fechaAR(E.dolar.fecha)}${viejo ? ' (último disponible)' : ''} · leído ${fechaAR(E.dolar.obtenido)} ${horaAR(E.dolar.obtenido)}`;
    }
    $('#dolarHist').textContent = (E.dolarHist || []).slice(0, 5).map(h => `${fechaAR(h.fecha)}: $ ${h.compra.toLocaleString('es-AR', { minimumFractionDigits: 2 })}`).join(' · ');
  }

  // ------------------------------------------------------------------ base de datos (Apps Script)
  const baseConfigurada = () => !!C.APPS_SCRIPT_URL;

  async function api(accion, datos, sinLogin) {
    if (!baseConfigurada()) throw new Error('La base de datos todavía no está configurada.');
    const cuerpo = Object.assign({ accion }, datos || {});
    if (!sinLogin) {
      if (!tokenValido()) throw Object.assign(new Error('Ingresá con tu cuenta de Google para usar la base.'), { auth: true });
      cuerpo.token = E.token.jwt;
    }
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), 25000);
    let r;
    try {
      r = await fetch(C.APPS_SCRIPT_URL, { method: 'POST', body: JSON.stringify(cuerpo), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, signal: ctrl.signal });
    } catch (e) {
      throw new Error('La base no responde.');
    } finally { clearTimeout(to); }
    const j = await r.json().catch(() => ({ ok: false, error: 'Respuesta inválida de la base' }));
    if (!j.ok) {
      if (j.auth) { E.token = null; LS.set('token', null); E.usuario = null; pintarCuenta(); }
      throw Object.assign(new Error(j.error || 'Error en la base'), { auth: !!j.auth });
    }
    return j;
  }

  async function cargarBase() {
    try {
      const b = await cargarJSON('data/base.json');
      E.base = Object.assign({ campos: [] }, LS.get('cacheBase', null) || b);
      E.baseDefecto = b;
    } catch (e) { E.base = LS.get('cacheBase', E.base); }
    pintarTodo();
    if (tokenValido()) await sincronizar();
  }

  async function sincronizar() {
    try {
      const j = await api('datos');
      E.usuario = j.usuario;
      const d = j.datos;
      d.plantas.forEach(p => { p.lat = Number(p.lat); p.lon = Number(p.lon); });
      d.destinos.forEach(p => { p.lat = Number(p.lat); p.lon = Number(p.lon); });
      d.campos.forEach(p => { p.lat = Number(p.lat); p.lon = Number(p.lon); });
      E.base = d;
      LS.set('cacheBase', d);
      pintarTodo();
    } catch (e) {
      if (!e.auth) toast('No pude leer la base: ' + e.message);
    }
    pintarCuenta();
  }

  // ------------------------------------------------------------------ login con Google
  function decodificarJWT(jwt) {
    try {
      const b = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(decodeURIComponent(escape(atob(b))));
    } catch (e) { return null; }
  }
  function tokenValido() { return E.token && E.token.exp * 1000 > Date.now() + 60000; }

  function iniciarGoogle() {
    if (!C.GOOGLE_CLIENT_ID) { pintarCuenta(); return; }
    if (!(window.google && google.accounts && google.accounts.id)) { setTimeout(iniciarGoogle, 300); return; }
    google.accounts.id.initialize({
      client_id: C.GOOGLE_CLIENT_ID,
      auto_select: true,
      callback: async (resp) => {
        const info = decodificarJWT(resp.credential);
        if (!info) return;
        E.token = { jwt: resp.credential, exp: info.exp, mail: info.email, nombre: info.name };
        LS.set('token', E.token);
        pintarCuenta();
        await sincronizar();
      }
    });
    pintarCuenta();
    if (!tokenValido()) google.accounts.id.prompt();
  }

  function pintarCuenta() {
    $$('[data-cuenta]').forEach(el => {
      if (!baseConfigurada() || !C.GOOGLE_CLIENT_ID) {
        el.innerHTML = '<span class="suave">La base de datos todavía no está configurada. La calculadora anda igual con la ubicación pegada.</span>';
        return;
      }
      if (tokenValido()) {
        el.innerHTML = `<span>Ingresaste como <strong>${esc(E.token.nombre || E.token.mail)}</strong> <span class="suave">${esc(E.token.mail)}</span></span>
          <button class="btn btn--texto" data-salir>Salir</button>`;
        $('[data-salir]', el).onclick = () => { E.token = null; LS.set('token', null); if (window.google) google.accounts.id.disableAutoSelect(); pintarCuenta(); };
      } else {
        el.innerHTML = '<span class="suave">Ingresá con tu Google para ver y guardar campos.</span><div class="gbtn"></div>';
        if (window.google && google.accounts && google.accounts.id) google.accounts.id.renderButton($('.gbtn', el), { theme: 'outline', size: 'large', text: 'signin_with', locale: 'es-419' });
      }
    });
  }

  // ------------------------------------------------------------------ geografía
  async function nominatimBuscar(q) {
    const u = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({ q, countrycodes: 'ar', format: 'jsonv2', addressdetails: 1, limit: 5, 'accept-language': 'es' });
    const r = await fetch(u); if (!r.ok) throw new Error('Nominatim no responde');
    return (await r.json()).map(x => ({ nombre: x.name || x.display_name.split(',')[0], lat: +x.lat, lon: +x.lon, localidad: describirLugar(x.address, x.display_name) }));
  }
  function describirLugar(a, defecto) {
    if (!a) return defecto || '';
    const loc = a.city || a.town || a.village || a.hamlet || a.municipality || a.county || a.suburb || a.state_district || '';
    const prov = (a.state || '').replace('Provincia de ', '');
    return [loc, prov].filter(Boolean).join(', ') || defecto || '';
  }
  const cacheLugar = LS.get('cacheLugares', {});
  async function localidadCercana(lat, lon) {
    const k = lat.toFixed(3) + ',' + lon.toFixed(3);
    if (cacheLugar[k]) return cacheLugar[k];
    try {
      const u = 'https://nominatim.openstreetmap.org/reverse?' + new URLSearchParams({ lat, lon, format: 'jsonv2', zoom: 12, addressdetails: 1, 'accept-language': 'es' });
      const j = await (await fetch(u)).json();
      const s = describirLugar(j.address, '');
      cacheLugar[k] = s; LS.set('cacheLugares', cacheLugar);
      return s;
    } catch (e) { return ''; }
  }

  // Distancias por ruta con caché en el celular
  const cacheRutas = LS.get('cacheRutas', {});
  const claveRuta = (a, b) => `${a.lat.toFixed(4)},${a.lon.toFixed(4)}|${b.lat.toFixed(4)},${b.lon.toFixed(4)}`;
  function simplificar(coords, max) {
    if (coords.length <= max) return coords;
    const paso = coords.length / max; const r = [];
    for (let i = 0; i < max; i++) r.push(coords[Math.floor(i * paso)]);
    r.push(coords[coords.length - 1]); return r;
  }
  async function ruta(a, b) {
    const k = claveRuta(a, b);
    if (cacheRutas[k]) return cacheRutas[k];
    let res = null;
    try {
      const u = `https://router.project-osrm.org/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=full&geometries=geojson`;
      const j = await (await fetch(u)).json();
      if (j.code !== 'Ok') throw new Error(j.message || j.code);
      res = { km: j.routes[0].distance / 1000, geo: simplificar(j.routes[0].geometry.coordinates.map(c => [+c[1].toFixed(5), +c[0].toFixed(5)]), 250), fuente: 'OSRM' };
    } catch (e) {
      if (C.ORS_KEY) {
        const u = `https://api.openrouteservice.org/v2/directions/driving-hgv?api_key=${C.ORS_KEY}&start=${a.lon},${a.lat}&end=${b.lon},${b.lat}`;
        const j = await (await fetch(u)).json();
        const f = j.features && j.features[0];
        if (!f) throw new Error('No encontré ruta');
        res = { km: f.properties.summary.distance / 1000, geo: simplificar(f.geometry.coordinates.map(c => [c[1], c[0]]), 250), fuente: 'OpenRouteService' };
      } else throw new Error('El servicio de rutas (OSRM) no responde. Escribí los km a mano.');
    }
    cacheRutas[k] = res;
    const claves = Object.keys(cacheRutas);
    if (claves.length > 300) delete cacheRutas[claves[0]];
    LS.set('cacheRutas', cacheRutas);
    pintarCache();
    return res;
  }
  function pintarCache() { $('#cacheInfo').textContent = `${Object.keys(cacheRutas).length} recorridos guardados en este celular.`; }

  // km a mano (por tramo)
  const kmManual = LS.get('kmManual', {});
  function kmDe(a, b, r) { const m = kmManual[claveRuta(a, b)]; return m ? { km: m, manual: true } : { km: r ? r.km : null, manual: false }; }
  function fijarKm(a, b, km) {
    const k = claveRuta(a, b);
    if (km > 0) kmManual[k] = km; else delete kmManual[k];
    LS.set('kmManual', kmManual);
  }

  // ------------------------------------------------------------------ origen
  async function leerOrigen(texto, extra) {
    aviso('#campoGuardado', null);
    const info = $('#origenInfo');
    let r = Ubicacion.interpretar(texto);
    if (!r) { info.hidden = false; info.innerHTML = '<span class="aviso--error">No encontré coordenadas. Pegá el link que comparte Google Maps o las coordenadas (ej.: -35.99, -62.71).</span>'; return null; }
    if (r.corto) {
      info.hidden = false; info.textContent = 'Abriendo el link corto…';
      try {
        const j = await api('expandir', { url: r.corto }, true);
        const ex = j.resultado;
        r = Ubicacion.desdeExpandido(ex);
        if (!r) throw new Error('El link no trae coordenadas.');
      } catch (e) {
        info.innerHTML = `<span class="aviso--error">No pude abrir el link corto (${esc(e.message)}). Abrilo en Google Maps, tocá el punto y copiá las coordenadas.</span>`;
        return null;
      }
    }
    E.origen = Object.assign({ lat: r.lat, lon: r.lon, link: texto.trim(), campoId: null }, extra || {});
    info.hidden = false;
    info.innerHTML = `<strong>Ubicación:</strong> <span class="mono">${r.lat.toFixed(5)}, ${r.lon.toFixed(5)}</span> · <a href="https://www.google.com/maps/search/?api=1&query=${r.lat},${r.lon}" target="_blank" rel="noopener">Ver en Google Maps</a><br><span id="origenLoc" class="suave">Buscando localidad…</span>`;
    const loc = E.origen.localidad || await localidadCercana(r.lat, r.lon);
    E.origen.localidad = loc;
    const el = $('#origenLoc'); if (el) el.textContent = loc ? 'Cerca de ' + loc : 'Sin localidad cercana';
    return E.origen;
  }

  function usarCampo(c) {
    $('#origenTexto').value = c.link || `${c.lat}, ${c.lon}`;
    $('#campoNombre').value = c.campo || '';
    $('#campoProductor').value = c.productor || '';
    E.origen = { lat: c.lat, lon: c.lon, link: c.link, localidad: c.localidad, campoId: c.id };
    const info = $('#origenInfo'); info.hidden = false;
    info.innerHTML = `<strong>${esc(c.campo || 'Campo')}</strong>${c.productor ? ' · ' + esc(c.productor) : ''}<br><span class="mono">${c.lat.toFixed(5)}, ${c.lon.toFixed(5)}</span> · <span class="suave">${esc(c.localidad || '')}</span>`;
    aviso('#campoGuardado', 'Campo de la base.');
    cambiarVista('calcular');
  }

  async function guardarOrigenEnBase() {
    const o = E.origen; if (!o) return;
    const campo = $('#campoNombre').value.trim(), productor = $('#campoProductor').value.trim();
    const yaGuardado = o.campoId && E.base.campos.some(c => c.id === o.campoId && c.campo === campo && c.productor === productor);
    if (yaGuardado) return;
    if (!baseConfigurada()) { aviso('#campoGuardado', 'No se guardó el campo: la base todavía no está configurada.', true); return; }
    try {
      const j = await api('guardarCampo', { campo: { id: o.campoId, campo, productor, lat: o.lat, lon: o.lon, localidad: o.localidad, link: o.link } });
      const c = j.campo; c.lat = +c.lat; c.lon = +c.lon;
      E.base.campos = E.base.campos.filter(x => x.id !== c.id).concat([c]);
      LS.set('cacheBase', E.base);
      o.campoId = c.id;
      aviso('#campoGuardado', 'Campo guardado en la base.');
      pintarCampos();
    } catch (e) {
      aviso('#campoGuardado', 'No se guardó el campo en la base: ' + e.message + ' El cálculo sigue igual.', true);
    }
  }

  // ------------------------------------------------------------------ destino
  function pintarSelectDestino() {
    const sel = $('#selDestino'); const prev = sel.value || LS.get('destinoId', '');
    sel.innerHTML = E.base.destinos.map(d => `<option value="${esc(d.id)}">${esc(d.nombre)}</option>`).join('') + '<option value="_otro">Otro destino…</option>';
    sel.value = [...sel.options].some(o => o.value === prev) ? prev : (E.base.destinos[0] ? E.base.destinos[0].id : '_otro');
    elegirDestino();
  }
  function elegirDestino() {
    const id = $('#selDestino').value; LS.set('destinoId', id);
    $('#destinoOtro').hidden = id !== '_otro';
    if (id === '_otro') { E.destino = E.destinoOtro || null; pintarDestinoInfo(); return; }
    E.destino = E.base.destinos.find(d => d.id === id) || null;
    pintarDestinoInfo();
  }
  function pintarDestinoInfo() {
    const d = E.destino, el = $('#destinoInfo');
    if (!d) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = `<strong>${esc(d.nombre)}</strong> · ${esc(d.localidad || '')} <span class="mono suave">${d.lat.toFixed(4)}, ${d.lon.toFixed(4)}</span>`;
  }
  async function buscarLugarEn(inputSel, listaSel, alElegir) {
    const q = $(inputSel).value.trim(); const lista = $(listaSel);
    if (!q) return;
    const directo = Ubicacion.interpretar(q);
    if (directo && !directo.corto) {
      const loc = await localidadCercana(directo.lat, directo.lon);
      alElegir({ nombre: loc || q, lat: directo.lat, lon: directo.lon, localidad: loc, link: q }); lista.innerHTML = ''; return;
    }
    if (directo && directo.corto) {
      try {
        const j = await api('expandir', { url: directo.corto }, true);
        const r = Ubicacion.desdeExpandido(j.resultado);
        if (!r) throw new Error('sin coordenadas');
        const loc = await localidadCercana(r.lat, r.lon);
        alElegir({ nombre: loc || 'Ubicación', lat: r.lat, lon: r.lon, localidad: loc, link: q }); lista.innerHTML = ''; return;
      } catch (e) { lista.innerHTML = `<div class="aviso aviso--error">No pude abrir el link corto: ${esc(e.message)}</div>`; return; }
    }
    lista.innerHTML = '<span class="suave">Buscando…</span>';
    try {
      const res = await nominatimBuscar(q);
      if (!res.length) { lista.innerHTML = '<span class="suave">No encontré ese lugar en Argentina.</span>'; return; }
      lista.innerHTML = '';
      res.forEach((r, i) => {
        const b = document.createElement('button');
        b.innerHTML = `<strong>${esc(r.nombre)}</strong><br><span class="suave">${esc(r.localidad)}</span>`;
        b.onclick = () => { $$('button', lista).forEach(x => x.classList.remove('activa')); b.classList.add('activa'); alElegir(r); };
        lista.appendChild(b);
        if (i === 0) b.click();
      });
    } catch (e) { lista.innerHTML = `<div class="aviso aviso--error">${esc(e.message)}</div>`; }
  }

  // ------------------------------------------------------------------ cálculo
  function precio(km) {
    const t = tablaActual();
    return Tarifa.valorFinal(t.puntos, km, { ajuste: num('#ajuste'), descuento: num('#descuento') });
  }
  function contraflete(plantaId, destinoId, dolar) {
    const c = E.base.contrafletes.find(x => x.planta === plantaId && x.destino === destinoId);
    if (!c || c.valor === '' || c.valor == null) return null;
    const v = Number(c.valor);
    if (c.moneda === 'ARS') return { pesos: v, usd: dolar ? v / dolar : null, original: fmt$(v) };
    return { pesos: dolar ? v * dolar : null, usd: v, original: fmtUSD(v) };
  }

  async function calcular() {
    aviso('#calcMsg', null);
    if (!tablaActual()) { aviso('#calcMsg', 'No hay tabla de tarifa cargada.', true); return; }
    if (!E.origen || $('#origenTexto').value.trim() !== (E.origen.link || '').trim() && !E.origen.campoId) {
      const o = await leerOrigen($('#origenTexto').value, E.origen && E.origen.gps ? { gps: true } : null);
      if (!o) { aviso('#calcMsg', 'Falta el origen: pegá la ubicación del campo.', true); return; }
    }
    if (!E.destino) { aviso('#calcMsg', 'Falta el destino.', true); return; }
    const btn = $('#btnCalcular'); btn.disabled = true; btn.lastChild.textContent = 'Calculando…';
    guardarOrigenEnBase();
    try {
      if (E.modo === 'directo') await calcularDirecto(); else await calcularPartido();
    } catch (e) {
      aviso('#calcMsg', e.message, true);
    } finally { btn.disabled = false; btn.lastChild.textContent = 'Calcular flete'; }
  }

  async function tramo(a, b) {
    let r = null, error = null;
    try { r = await ruta(a, b); } catch (e) { error = e.message; }
    const k = kmDe(a, b, r);
    return { a, b, ruta: r, km: k.km, manual: k.manual, error };
  }

  async function calcularDirecto() {
    const o = E.origen, d = E.destino;
    const t = await tramo(o, d);
    E.ultimo = { modo: 'directo', directo: t };
    pintarDirecto();
    dibujarMapa([{ tr: t, color: COLOR.directo }], [o, null, d]);
  }

  function pintarDirecto() {
    const t = E.ultimo.directo; const dol = dolarUsado();
    $('#resultado').hidden = false;
    $('#resTitulo').textContent = 'Flete directo';
    const tn = num('#toneladas');
    let html = '';
    if (!t.km) {
      html = `<div class="aviso aviso--error">${esc(t.error || 'Sin distancia')}</div>`;
    } else {
      const p = precio(t.km);
      const usd = dol ? p.final / dol.valor : null;
      html = `<div class="resumen">
          <div class="kpi"><span>$/t</span><strong>${fmt$(p.final)}</strong></div>
          <div class="kpi kpi--claro"><span>USD/t</span><strong>${usd != null ? fmtUSD(usd) : '–'}</strong></div>
          ${tn > 0 ? `<div class="kpi kpi--claro"><span>Total ${tn.toLocaleString('es-AR')} t</span><strong>${fmt$(p.final * tn)}</strong></div>
          <div class="kpi kpi--claro"><span>Total USD</span><strong>${usd != null ? fmtUSD(usd * tn) : '–'}</strong></div>` : ''}
        </div>`;
      html += `<table class="detalle">
        <tr><td>Distancia por ruta${t.manual ? ' <span class="etiqueta">a mano</span>' : ''}</td><td><div class="km-edit"><input type="number" inputmode="decimal" id="kmDirecto" value="${Math.ceil(t.km)}"> km</div></td></tr>
        <tr><td>Tarifa CATAC (${fechaAR(tablaActual().fecha)})</td><td>${fmt$(p.base)}</td></tr>
        ${num('#ajuste') ? `<tr><td>Con ajuste ${num('#ajuste')} %</td><td>${fmt$(p.ajustada)}</td></tr>` : ''}
        <tr><td>Descuento ${num('#descuento')} %</td><td>− ${fmt$(p.ajustada - p.final)}</td></tr>
        <tr><td><strong>Flete $/t</strong></td><td><strong>${fmt$(p.final)}</strong></td></tr>
        <tr><td>Tipo de cambio${dol && dol.manual ? ' (a mano)' : ' BNA'}</td><td>${dol ? '$ ' + dol.valor.toLocaleString('es-AR') : 'sin dato'}</td></tr>
      </table>
      <p class="suave">${esc(origenTexto())} → ${esc(E.destino.nombre)}. ${t.manual ? 'Km escritos a mano.' : 'Km por ruta (' + (t.ruta ? t.ruta.fuente : '') + ').'}</p>`;
    }
    if (!t.km) html += `<div class="km-edit" style="justify-content:flex-start;margin-top:8px"><input type="number" id="kmDirecto" placeholder="km"> km</div>`;
    $('#resCuerpo').innerHTML = html;
    const inp = $('#kmDirecto');
    inp.onchange = () => { const v = parseFloat(inp.value); fijarKm(t.a, t.b, v > 0 ? v : 0); const k = kmDe(t.a, t.b, t.ruta); t.km = k.km; t.manual = k.manual; pintarDirecto(); };
  }

  function origenTexto() {
    const n = $('#campoNombre').value.trim();
    return n || (E.origen.localidad ? 'Campo cerca de ' + E.origen.localidad : 'Campo');
  }

  async function calcularPartido() {
    const o = E.origen, d = E.destino;
    const plantas = E.base.plantas.filter(p => isFinite(p.lat) && isFinite(p.lon));
    const [directo, ...cortos] = await Promise.all([tramo(o, d)].concat(plantas.map(p => tramo(o, p))));
    const contras = await Promise.all(plantas.map(p => tramo(p, d)));
    E.ultimo = { modo: 'partido', directo, filas: plantas.map((p, i) => ({ planta: p, corto: cortos[i], contra: contras[i] })), sel: null };
    pintarPartido();
  }

  function pintarPartido() {
    const U = E.ultimo, dol = dolarUsado(), dv = dol ? dol.valor : null;
    $('#resultado').hidden = false;
    $('#resTitulo').textContent = 'Flete partido por planta';
    const filas = U.filas.map(f => {
      const corto = f.corto.km ? precio(f.corto.km).final : null;
      const cf = (E.destino && E.destino.id) ? contraflete(f.planta.id, E.destino.id, dv) : null;
      const total = (corto != null && cf && cf.pesos != null) ? corto + cf.pesos : null;
      return Object.assign(f, { cortoPesos: corto, cf, total });
    }).sort((a, b) => (a.total == null) - (b.total == null) || a.total - b.total);
    const mejor = filas.find(f => f.total != null);
    const dir = U.directo.km ? precio(U.directo.km).final : null;
    const tn = num('#toneladas');
    let h = '';
    if (mejor) {
      h += `<div class="resumen">
        <div class="kpi"><span>Más barata: ${esc(mejor.planta.nombre)}</span><strong>${fmt$(mejor.total)}</strong></div>
        <div class="kpi kpi--claro"><span>USD/t</span><strong>${dv ? fmtUSD(mejor.total / dv) : '–'}</strong></div>
        ${dir != null ? `<div class="kpi kpi--claro"><span>Directo</span><strong>${fmt$(dir)}</strong></div>
        <div class="kpi kpi--claro"><span>Diferencia</span><strong>${fmt$(mejor.total - dir)}</strong></div>` : ''}
        ${tn > 0 ? `<div class="kpi kpi--claro"><span>Total ${tn.toLocaleString('es-AR')} t</span><strong>${fmt$(mejor.total * tn)}</strong></div>` : ''}
      </div>`;
    }
    h += `<div class="tabla-scroll"><table class="tabla tabla--partido"><thead><tr>
      <th>Planta · km</th><th class="n">Flete corto</th><th class="n">Contraflete</th><th class="n">Total /t</th></tr></thead><tbody>`;
    filas.forEach(f => {
      const cls = ['fila']; if (f === mejor) cls.push('mejor'); if (U.sel === f.planta.id) cls.push('sel');
      h += `<tr class="${cls.join(' ')}" data-planta="${esc(f.planta.id)}">
        <td><div class="planta-nom">${esc(f.planta.nombre)}${f.corto.manual ? ' <span class="etiqueta">a mano</span>' : ''}</div>
          <input class="km" type="number" inputmode="decimal" data-km="${esc(f.planta.id)}" value="${f.corto.km ? Math.ceil(f.corto.km) : ''}" placeholder="km" aria-label="Km campo a ${esc(f.planta.nombre)}"> km</td>
        <td class="n">${f.cortoPesos != null ? fmt$(f.cortoPesos) : '–'}</td>
        <td class="n">${f.cf ? (f.cf.pesos != null ? fmt$(f.cf.pesos) : '–') + `<br><span class="suave">${esc(f.cf.original)}</span>` : '<span class="suave">sin dato</span>'}</td>
        <td class="n"><strong>${f.total != null ? fmt$(f.total) : '–'}</strong><br><span class="suave">${f.total != null && dv ? fmtUSD(f.total / dv) : ''}</span></td></tr>`;
    });
    h += `<tr class="comparacion fila" data-planta="_directo"><td><div class="planta-nom">Directo al destino${U.directo.manual ? ' <span class="etiqueta">a mano</span>' : ''}</div>
      <input class="km" type="number" inputmode="decimal" data-km="_directo" value="${U.directo.km ? Math.ceil(U.directo.km) : ''}" placeholder="km" aria-label="Km directo"> km</td>
      <td class="n" colspan="2"><span class="suave">sin pasar por planta</span></td><td class="n"><strong>${dir != null ? fmt$(dir) : '–'}</strong><br><span class="suave">${dir != null && dv ? fmtUSD(dir / dv) : ''}</span></td></tr>`;
    h += '</tbody></table></div>';
    const faltan = filas.filter(f => !f.cf).map(f => f.planta.nombre);
    h += `<p class="suave">Total = flete corto (tarifa CATAC ${fechaAR(tablaActual().fecha)}${num('#ajuste') ? `, ajuste ${num('#ajuste')} %` : ''}, descuento ${num('#descuento')} %) + contraflete de la planta a ${esc(E.destino.nombre)}.
      Contrafletes en USD convertidos a ${dv ? '$ ' + dv.toLocaleString('es-AR') : '–'}${dol && dol.manual ? ' (a mano)' : ' (BNA)'}. Tocá una planta para ver su recorrido.</p>`;
    if (faltan.length) h += `<div class="aviso aviso--error">Falta el contraflete de ${esc(faltan.join(', '))} a este destino. Cargalo en Datos.</div>`;
    if (!dv) h += '<div class="aviso aviso--error">Sin tipo de cambio: no puedo convertir los contrafletes en USD.</div>';
    $('#resCuerpo').innerHTML = h;
    $$('#resCuerpo tr.fila').forEach(tr => tr.addEventListener('click', ev => { if (ev.target.tagName === 'INPUT') return; U.sel = tr.dataset.planta; pintarPartido(); }));
    $$('#resCuerpo input[data-km]').forEach(inp => inp.addEventListener('change', () => {
      const id = inp.dataset.km, v = parseFloat(inp.value);
      const tr = id === '_directo' ? U.directo : U.filas.find(f => f.planta.id === id).corto;
      fijarKm(tr.a, tr.b, v > 0 ? v : 0);
      const k = kmDe(tr.a, tr.b, tr.ruta); tr.km = k.km; tr.manual = k.manual;
      pintarPartido();
    }));
    // mapa
    const sel = U.sel && U.sel !== '_directo' ? filas.find(f => f.planta.id === U.sel) : (U.sel === '_directo' ? null : mejor);
    if (sel) dibujarMapa([{ tr: sel.corto, color: COLOR.corto }, { tr: sel.contra, color: COLOR.contra }], [E.origen, sel.planta, E.destino]);
    else dibujarMapa([{ tr: U.directo, color: COLOR.directo }], [E.origen, null, E.destino]);
  }

  // ------------------------------------------------------------------ mapa
  let mapa = null, capa = null;
  function marcador(p, color, titulo) {
    return L.marker([p.lat, p.lon], { title: titulo, icon: L.divIcon({ className: '', html: `<div class="marca" style="background:${color}"></div>`, iconSize: [16, 16], iconAnchor: [8, 8] }) }).bindTooltip(titulo);
  }
  function dibujarMapa(tramos, [o, planta, d]) {
    if (!window.L) return;
    $('#mapaTarjeta').hidden = false;
    if (!mapa) {
      mapa = L.map('mapa', { zoomControl: true, attributionControl: true }).setView([-36, -62], 6);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap' }).addTo(mapa);
    }
    if (capa) capa.remove();
    capa = L.featureGroup().addTo(mapa);
    const leyenda = [];
    tramos.forEach(({ tr, color }) => {
      const linea = tr.ruta ? tr.ruta.geo : [[tr.a.lat, tr.a.lon], [tr.b.lat, tr.b.lon]];
      L.polyline(linea, { color, weight: 5, opacity: .9, dashArray: tr.ruta ? null : '6 8' }).addTo(capa);
      const nombre = color === COLOR.corto ? 'Flete corto campo → planta' : color === COLOR.contra ? 'Contraflete planta → destino' : 'Flete directo';
      leyenda.push(`<span><i style="background:${color}"></i>${nombre}${tr.km ? ': ' + fmtKm(tr.km) : ''}</span>`);
    });
    marcador(o, COLOR.campo, 'Campo').addTo(capa);
    if (planta) marcador(planta, COLOR.planta, 'Planta ' + planta.nombre).addTo(capa);
    marcador(d, COLOR.destino, d.nombre).addTo(capa);
    $('#leyenda').innerHTML = leyenda.join('');
    setTimeout(() => { mapa.invalidateSize(); mapa.fitBounds(capa.getBounds(), { padding: [24, 24] }); }, 50);
  }

  // ------------------------------------------------------------------ campos guardados
  function filtrarCampos(q) {
    q = (q || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    return E.base.campos.filter(c => !q || norm(c.campo).includes(q) || norm(c.productor).includes(q) || norm(c.localidad).includes(q))
      .sort((a, b) => String(a.campo).localeCompare(String(b.campo)));
  }
  function itemCampo(c, conAcciones) {
    const d = document.createElement('div'); d.className = 'item';
    d.innerHTML = `<div class="item__cab"><div><div class="item__titulo">${esc(c.campo || 'Sin nombre')}</div>
      <div class="item__sub">${esc(c.productor || 'Sin productor')} · ${esc(c.localidad || '')}</div>
      <div class="item__sub">Cargó ${esc(c.cargo_nombre || c.cargo_mail || '–')} el ${fechaAR(c.alta)}</div></div>
      <div class="item__acciones"><button class="btn btn--prim btn--chico" data-usar>Usar</button>
      ${conAcciones ? '<button class="btn btn--sec btn--chico" data-editar aria-label="Editar"><svg><use href="#i-editar"/></svg></button><button class="btn btn--sec btn--chico" data-borrar aria-label="Borrar"><svg><use href="#i-borrar"/></svg></button>' : ''}</div></div>`;
    $('[data-usar]', d).onclick = () => { $('#modalCampos').hidden = true; usarCampo(c); };
    if (conAcciones) {
      $('[data-borrar]', d).onclick = async () => {
        if (!confirm(`¿Borrar el campo "${c.campo || 'sin nombre'}"?`)) return;
        try { await api('borrarCampo', { id: c.id }); E.base.campos = E.base.campos.filter(x => x.id !== c.id); LS.set('cacheBase', E.base); pintarCampos(); toast('Campo borrado'); }
        catch (e) { toast('No se pudo borrar: ' + e.message); }
      };
      $('[data-editar]', d).onclick = () => editarCampo(c, d);
    }
    return d;
  }
  function editarCampo(c, cont) {
    if ($('.form', cont)) return;
    const f = document.createElement('div'); f.className = 'form';
    f.innerHTML = `<label>Nombre del campo</label><input type="text" data-c value="${esc(c.campo)}">
      <label>Productor</label><input type="text" data-p value="${esc(c.productor)}">
      <label>Ubicación (pegá un link nuevo para moverlo)</label><input type="text" data-u value="${esc(c.link || `${c.lat}, ${c.lon}`)}">
      <div class="botonera"><button class="btn btn--prim btn--chico" data-g>Guardar</button><button class="btn btn--sec btn--chico" data-x>Cancelar</button></div>`;
    cont.appendChild(f);
    $('[data-x]', f).onclick = () => f.remove();
    $('[data-g]', f).onclick = async () => {
      const nuevo = Object.assign({}, c, { campo: $('[data-c]', f).value.trim(), productor: $('[data-p]', f).value.trim() });
      const u = $('[data-u]', f).value.trim();
      if (u !== (c.link || `${c.lat}, ${c.lon}`)) {
        let r = Ubicacion.interpretar(u);
        if (r && r.corto) { try { const j = await api('expandir', { url: r.corto }, true); r = j.resultado.lat != null ? j.resultado : Ubicacion.desdeUrl(j.resultado.url); } catch (e) { r = null; } }
        if (!r) { toast('No entendí la ubicación nueva'); return; }
        nuevo.lat = r.lat; nuevo.lon = r.lon; nuevo.link = u; nuevo.localidad = await localidadCercana(r.lat, r.lon);
      }
      try {
        const j = await api('guardarCampo', { campo: nuevo });
        const g = j.campo; g.lat = +g.lat; g.lon = +g.lon;
        E.base.campos = E.base.campos.map(x => x.id === g.id ? g : x); LS.set('cacheBase', E.base); pintarCampos(); toast('Campo actualizado');
      } catch (e) { toast('No se guardó: ' + e.message); }
    };
  }
  function pintarCampos() {
    const l = $('#listaCampos'); l.innerHTML = '';
    if (!tokenValido() && baseConfigurada()) { l.innerHTML = '<p class="suave">Ingresá para ver los campos de la base.</p>'; }
    const cs = filtrarCampos($('#buscarCampo').value);
    if (!cs.length && tokenValido()) l.innerHTML = '<p class="suave">No hay campos que coincidan.</p>';
    cs.slice(0, 100).forEach(c => l.appendChild(itemCampo(c, true)));
    pintarModal();
  }
  function pintarModal() {
    const l = $('#modalLista'); l.innerHTML = '';
    const cs = filtrarCampos($('#modalBuscar').value);
    if (!cs.length) l.innerHTML = `<p class="suave">${tokenValido() ? 'No hay campos que coincidan.' : 'Ingresá con tu Google en la pestaña Campos para ver los campos guardados.'}</p>`;
    cs.slice(0, 60).forEach(c => l.appendChild(itemCampo(c, false)));
  }

  // ------------------------------------------------------------------ datos editables
  function pintarPlantas() {
    const l = $('#listaPlantas'); l.innerHTML = '';
    E.base.plantas.forEach(p => {
      const d = document.createElement('div'); d.className = 'item';
      d.innerHTML = `<div class="item__titulo">${esc(p.nombre)}</div><div class="item__sub mono">${(+p.lat).toFixed(5)}, ${(+p.lon).toFixed(5)}</div>
        <div class="fila-input" style="margin-top:6px"><input type="text" placeholder="Pegá el link de Google Maps" value="${esc(p.link || '')}"><button class="btn btn--prim btn--chico" style="margin:0">Guardar</button></div>`;
      $('button', d).onclick = async () => {
        const t = $('input', d).value.trim();
        let r = Ubicacion.interpretar(t);
        try {
          if (r && r.corto) { const j = await api('expandir', { url: r.corto }, true); r = j.resultado.lat != null ? j.resultado : Ubicacion.desdeUrl(j.resultado.url); }
          if (!r) throw new Error('No encontré coordenadas en ese link');
          const fila = { id: p.id, nombre: p.nombre, lat: r.lat, lon: r.lon, link: t, localidad: await localidadCercana(r.lat, r.lon) };
          await api('guardarPlanta', { fila });
          Object.assign(p, fila); LS.set('cacheBase', E.base); pintarPlantas(); toast('Planta actualizada');
        } catch (e) { toast('No se guardó: ' + e.message); }
      };
      l.appendChild(d);
    });
  }
  function pintarDestinos() {
    const l = $('#listaDestinos'); l.innerHTML = '';
    E.base.destinos.forEach(p => {
      const d = document.createElement('div'); d.className = 'item';
      d.innerHTML = `<div class="item__cab"><div><div class="item__titulo">${esc(p.nombre)}</div><div class="item__sub">${esc(p.localidad || '')} · <span class="mono">${(+p.lat).toFixed(4)}, ${(+p.lon).toFixed(4)}</span></div></div>
        <div class="item__acciones"><button class="btn btn--sec btn--chico" data-editar aria-label="Corregir ubicación"><svg><use href="#i-editar"/></svg></button><button class="btn btn--sec btn--chico" data-borrar aria-label="Borrar"><svg><use href="#i-borrar"/></svg></button></div></div>`;
      $('[data-borrar]', d).onclick = async () => {
        if (!confirm(`¿Borrar el destino ${p.nombre} y sus contrafletes?`)) return;
        try { await api('borrarDestino', { id: p.id }); E.base.destinos = E.base.destinos.filter(x => x.id !== p.id); E.base.contrafletes = E.base.contrafletes.filter(x => x.destino !== p.id); LS.set('cacheBase', E.base); pintarTodo(); toast('Destino borrado'); }
        catch (e) { toast('No se pudo borrar: ' + e.message); }
      };
      $('[data-editar]', d).onclick = () => {
        if ($('.form', d)) return;
        const f = document.createElement('div'); f.className = 'form';
        f.innerHTML = `<div class="fila-input"><input type="text" placeholder="Link de Maps o coordenadas" value="${esc(p.link || '')}"><button class="btn btn--prim btn--chico" style="margin:0">Guardar</button></div>`;
        d.appendChild(f);
        $('button', f).onclick = async () => {
          const t = $('input', f).value.trim(); let r = Ubicacion.interpretar(t);
          try {
            if (r && r.corto) { const j = await api('expandir', { url: r.corto }, true); r = j.resultado.lat != null ? j.resultado : Ubicacion.desdeUrl(j.resultado.url); }
            if (!r) throw new Error('No encontré coordenadas');
            const fila = { id: p.id, nombre: p.nombre, lat: r.lat, lon: r.lon, link: t, localidad: await localidadCercana(r.lat, r.lon) };
            await api('guardarDestino', { fila }); Object.assign(p, fila); LS.set('cacheBase', E.base); pintarTodo(); toast('Destino actualizado');
          } catch (e) { toast('No se guardó: ' + e.message); }
        };
      };
      l.appendChild(d);
    });
  }
  function pintarContrafletes() {
    const t = $('#tablaContrafletes');
    const D = E.base.destinos, P = E.base.plantas;
    let h = '<thead><tr><th>Planta</th>' + D.map(d => `<th>${esc(d.nombre)}</th>`).join('') + '</tr></thead><tbody>';
    P.forEach(p => {
      h += `<tr><td><strong>${esc(p.nombre)}</strong></td>` + D.map(d => {
        const c = E.base.contrafletes.find(x => x.planta === p.id && x.destino === d.id) || {};
        const mon = c.moneda || 'USD';
        return `<td><div class="fila-input"><input type="number" inputmode="decimal" step="0.01" style="width:80px" data-p="${esc(p.id)}" data-d="${esc(d.id)}" value="${c.valor != null ? esc(c.valor) : ''}">
          <select data-mp="${esc(p.id)}" data-md="${esc(d.id)}"><option ${mon === 'USD' ? 'selected' : ''}>USD</option><option value="ARS" ${mon === 'ARS' ? 'selected' : ''}>$</option></select></div></td>`;
      }).join('') + '</tr>';
    });
    t.innerHTML = h + '</tbody>';
  }
  async function guardarContrafletes() {
    const filas = $$('#tablaContrafletes input[data-p]').map(i => ({
      planta: i.dataset.p, destino: i.dataset.d, valor: i.value === '' ? '' : Number(i.value),
      moneda: $(`#tablaContrafletes select[data-mp="${i.dataset.p}"][data-md="${i.dataset.d}"]`).value
    })).filter(f => f.valor !== '');
    try { await api('guardarContrafletes', { filas }); E.base.contrafletes = filas; LS.set('cacheBase', E.base); toast('Contrafletes guardados'); }
    catch (e) { toast('No se guardó: ' + e.message); }
  }

  function pintarTodo() {
    pintarSelectDestino(); pintarCampos(); pintarPlantas(); pintarDestinos(); pintarContrafletes(); pintarCache();
  }

  // ------------------------------------------------------------------ vistas y eventos
  function cambiarVista(v) {
    $$('.pestanas button').forEach(b => b.classList.toggle('activa', b.dataset.vista === v));
    $$('.vista').forEach(s => { s.hidden = s.id !== 'vista-' + v; });
    if (v === 'calcular' && mapa) setTimeout(() => mapa.invalidateSize(), 50);
    window.scrollTo({ top: 0 });
  }

  function eventos() {
    $$('.pestanas button').forEach(b => b.onclick = () => cambiarVista(b.dataset.vista));
    $('#selTarifa').onchange = e => { E.tablaId = e.target.value; LS.set('tablaId', E.tablaId); pintarSelectorTarifa(); recalcular(); };
    $('#btnOrigenLeer').onclick = () => leerOrigen($('#origenTexto').value);
    $('#origenTexto').addEventListener('paste', () => setTimeout(() => leerOrigen($('#origenTexto').value), 30));
    $('#origenTexto').addEventListener('keydown', e => { if (e.key === 'Enter') leerOrigen($('#origenTexto').value); });
    $('#btnGps').onclick = () => {
      if (!navigator.geolocation) { toast('Este celular no permite usar la ubicación'); return; }
      toast('Buscando tu ubicación…');
      navigator.geolocation.getCurrentPosition(async pos => {
        const t = `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`;
        $('#origenTexto').value = t; await leerOrigen(t, { gps: true });
      }, err => toast('No pude obtener la ubicación: ' + (err.code === 1 ? 'no diste permiso' : err.message)), { enableHighAccuracy: true, timeout: 20000 });
    };
    $('#btnAbrirGmaps').onclick = () => {
      const box = $('#gmapsBox'); box.hidden = !box.hidden;
      $('#btnAbrirGmaps').setAttribute('aria-expanded', String(!box.hidden));
      if (!box.hidden) {
        if (!$('#gmapsTexto').value) $('#gmapsTexto').value = [$('#campoNombre').value, E.origen && E.origen.localidad].filter(Boolean).join(', ');
        $('#gmapsTexto').focus();
      }
    };
    const irGmaps = () => {
      const q = $('#gmapsTexto').value.trim();
      const url = q ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q + (/argentina/i.test(q) ? '' : ', Argentina'))
        : (E.origen ? `https://www.google.com/maps/@${E.origen.lat},${E.origen.lon},15z/data=!3m1!1e3` : 'https://www.google.com/maps/@-35.9,-62.6,9z/data=!3m1!1e3');
      window.open(url, '_blank', 'noopener');
    };
    $('#btnGmapsIr').onclick = irGmaps;
    $('#gmapsTexto').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); irGmaps(); } });
    $('#btnElegirCampo').onclick = () => { $('#modalCampos').hidden = false; pintarModal(); $('#modalBuscar').focus(); };
    $('[data-cerrar]').onclick = () => { $('#modalCampos').hidden = true; };
    $('#modalCampos').onclick = e => { if (e.target.id === 'modalCampos') e.target.hidden = true; };
    $('#modalBuscar').oninput = pintarModal;
    $('#buscarCampo').oninput = pintarCampos;
    $('#campoNombre').oninput = $('#campoProductor').oninput = () => aviso('#campoGuardado', null);

    $('#selDestino').onchange = elegirDestino;
    $('#btnDestinoBuscar').onclick = () => buscarLugarEn('#destinoTexto', '#destinoResultados', r => { E.destinoOtro = { nombre: r.nombre, lat: r.lat, lon: r.lon, localidad: r.localidad }; E.destino = E.destinoOtro; pintarDestinoInfo(); });
    $('#destinoTexto').addEventListener('keydown', e => { if (e.key === 'Enter') $('#btnDestinoBuscar').click(); });

    $$('.segmentado button').forEach(b => b.onclick = () => {
      E.modo = b.dataset.modo;
      $$('.segmentado button').forEach(x => { x.classList.toggle('activa', x === b); x.setAttribute('aria-checked', x === b); });
      if (E.ultimo) calcular();
    });
    $$('#chipsDescuento button').forEach(b => b.onclick = () => { $('#descuento').value = b.dataset.d; marcarChip(); recalcular(); });
    $('#descuento').oninput = () => { marcarChip(); recalcular(); };
    $('#ajuste').oninput = recalcular;
    $('#toneladas').oninput = recalcular;
    $('#btnCalcular').onclick = calcular;

    let nuevoDest = null;
    $('#btnNuevoDestBuscar').onclick = () => buscarLugarEn('#nuevoDestUbic', '#nuevoDestRes', r => { nuevoDest = r; if (!$('#nuevoDestNombre').value) $('#nuevoDestNombre').value = r.nombre; });
    $('#btnNuevoDest').onclick = async () => {
      const nombre = $('#nuevoDestNombre').value.trim();
      if (!nombre || !nuevoDest) { toast('Escribí el nombre y buscá la ubicación'); return; }
      try {
        const j = await api('guardarDestino', { fila: { nombre, lat: nuevoDest.lat, lon: nuevoDest.lon, link: nuevoDest.link || '', localidad: nuevoDest.localidad } });
        const f = j.fila; f.lat = +f.lat; f.lon = +f.lon;
        E.base.destinos = E.base.destinos.filter(x => x.id !== f.id).concat([f]); LS.set('cacheBase', E.base);
        $('#nuevoDestNombre').value = ''; $('#nuevoDestUbic').value = ''; $('#nuevoDestRes').innerHTML = ''; nuevoDest = null;
        pintarTodo(); toast('Destino agregado. Cargá sus contrafletes.');
      } catch (e) { toast('No se guardó: ' + e.message); }
    };
    $('#btnGuardarContra').onclick = guardarContrafletes;

    $('#btnTablaManual').onclick = () => {
      const r = Tarifa.parsearTablaManual($('#tablaManual').value);
      const probs = r.errores.concat(r.puntos.length ? Tarifa.validarCreciente(r.puntos) : ['La tabla está vacía']);
      if (probs.length) { aviso('#tablaManualMsg', probs.slice(0, 4).join(' · '), true); return; }
      const hoy = new Date().toISOString().slice(0, 10);
      const t = { id: 'manual-' + Date.now(), fecha: hoy, nombre: $('#tablaManualNombre').value.trim() || 'Tabla manual', origen: 'Pegada a mano en este celular', manual: true, puntos: Tarifa.normalizarPuntos(r.puntos) };
      const manuales = LS.get('tablasManuales', []).concat([t]); LS.set('tablasManuales', manuales);
      E.tablas.push(t); E.tablaId = t.id; LS.set('tablaId', t.id); pintarSelectorTarifa(); recalcular();
      aviso('#tablaManualMsg', `Tabla cargada (${t.puntos.length} filas) y elegida en el selector.`);
    };
    $('#btnBorrarManual').onclick = () => {
      LS.set('tablasManuales', []); E.tablas = E.tablas.filter(t => !t.manual);
      if (!E.tablas.some(t => t.id === E.tablaId)) { E.tablaId = E.tablas[0] && E.tablas[0].id; LS.set('tablaId', null); }
      pintarSelectorTarifa(); recalcular(); aviso('#tablaManualMsg', 'Tablas manuales borradas.');
    };
    $('#dolarManualOn').onchange = () => { LS.set('dolarManualOn', $('#dolarManualOn').checked); pintarDolar(); recalcular(); };
    $('#dolarManual').oninput = () => { LS.set('dolarManual', $('#dolarManual').value); pintarDolar(); recalcular(); };
    $('#btnBorrarCache').onclick = () => { Object.keys(cacheRutas).forEach(k => delete cacheRutas[k]); LS.set('cacheRutas', {}); pintarCache(); toast('Distancias borradas'); };
  }
  function marcarChip() { const v = String(num('#descuento')); $$('#chipsDescuento button').forEach(b => b.classList.toggle('activa', b.dataset.d === v)); }
  function recalcular() {
    if (!E.ultimo) return;
    if (E.ultimo.modo === 'directo' && E.modo === 'directo') pintarDirecto();
    else if (E.ultimo.modo === 'partido' && E.modo === 'partido') pintarPartido();
  }

  // ------------------------------------------------------------------ inicio
  async function iniciar() {
    eventos();
    await Promise.all([cargarTarifas(), cargarDolar(), cargarBase()]);
    iniciarGoogle();
  }
  iniciar();
})();
