const test = require('node:test');
const assert = require('node:assert');
const U = require('../js/ubicacion.js');

function cerca(r, lat, lon) {
  assert.ok(r, 'no devolvió coordenadas');
  assert.ok(Math.abs(r.lat - lat) < 1e-5 && Math.abs(r.lon - lon) < 1e-5, JSON.stringify(r));
}

test('coordenadas sueltas con punto', () => {
  cerca(U.interpretar('-35.996550, -62.711598'), -35.99655, -62.711598);
  cerca(U.interpretar('-35.996550 -62.711598'), -35.99655, -62.711598);
  cerca(U.interpretar('(-35.6385, -61.3593)'), -35.6385, -61.3593);
});

test('coordenadas con coma decimal', () => {
  cerca(U.interpretar('-35,996550 -62,711598'), -35.99655, -62.711598);
  cerca(U.interpretar('-35,996550; -62,711598'), -35.99655, -62.711598);
});

test('coordenadas en grados, minutos y segundos', () => {
  cerca(U.interpretar('35°59\'47.6"S 62°42\'41.8"W'), -(35 + 59 / 60 + 47.6 / 3600), -(62 + 42 / 60 + 41.8 / 3600));
});

test('link largo con @lat,lon', () => {
  cerca(U.interpretar('https://www.google.com/maps/@-35.8564,-62.5099,15z?entry=ttu'), -35.8564, -62.5099);
});

test('link largo de lugar: usa el punto exacto !3d!4d y no el centro', () => {
  const url = 'https://www.google.com/maps/place/Fedea/@-35.90,-62.60,14z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d-35.856400!4d-62.509907!16s';
  cerca(U.interpretar(url), -35.8564, -62.509907);
});

test('link largo de búsqueda (como queda un link corto expandido)', () => {
  cerca(U.interpretar('https://www.google.com.ar/maps/search/-35.996550,+-62.711598?entry=tts&g_ep=EgoyMDI2MTIwMi4wIPu8ASoASAFQAw%3D%3D'), -35.99655, -62.711598);
  cerca(U.desdeUrl('https://www.google.com.ar/maps/search/-36.566957,+-62.602032?entry=tts'), -36.566957, -62.602032);
});

test('link con ?q=lat,lon', () => {
  cerca(U.interpretar('https://maps.google.com/?q=-38.7850,-62.2680'), -38.785, -62.268);
});

test('texto compartido con link largo adentro', () => {
  cerca(U.interpretar('Campo La Esperanza https://www.google.com/maps/@-35.8564,-62.5099,15z'), -35.8564, -62.5099);
});

test('link corto: se marca para expandir', () => {
  assert.deepStrictEqual(U.interpretar('https://maps.app.goo.gl/6mHaSwHDyCcUM4W38'), { corto: 'https://maps.app.goo.gl/6mHaSwHDyCcUM4W38' });
  assert.deepStrictEqual(U.interpretar('Mirá https://goo.gl/maps/abc123 ahí'), { corto: 'https://goo.gl/maps/abc123' });
});

test('textos que no son ubicaciones', () => {
  assert.strictEqual(U.interpretar('hola'), null);
  assert.strictEqual(U.interpretar(''), null);
  assert.strictEqual(U.interpretar('200, 300'), null);
});

test('link corto expandido: manda la URL final, no el punto por defecto del HTML', () => {
  const ex = { url: 'https://www.google.com.ar/maps/search/-36.215618,+-63.057998?entry=tts', lat: 37.0625, lon: -95.677068 };
  const r = U.desdeExpandido(ex);
  assert.strictEqual(r.lat, -36.215618); assert.strictEqual(r.lon, -63.057998);
});

test('link corto expandido sin coordenadas en la URL: descarta puntos fuera de Argentina', () => {
  assert.strictEqual(U.desdeExpandido({ url: 'https://www.google.com/maps', lat: 37.0625, lon: -95.677068 }), null);
  const r = U.desdeExpandido({ url: 'https://www.google.com/maps', lat: -35.5, lon: -62.1 });
  assert.strictEqual(r.lat, -35.5);
});

test('grados/minutos/segundos con decimales (La Madrugada)', () => {
  const r = U.desdeTexto('36°12\'56.2"S 63°03\'28.8"W');
  assert.ok(Math.abs(r.lat + 36.215611) < 1e-5 && Math.abs(r.lon + 63.058) < 1e-5, JSON.stringify(r));
});
