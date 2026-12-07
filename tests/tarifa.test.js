const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const Tarifa = require('../js/tarifa.js');
const datos = require('../data/tarifas.json');

const abril = datos.tablas.find(t => t.id === '2026-04-10').puntos;

test('100 km con la tabla de abril 2026 da $27.193/t', () => {
  assert.strictEqual(Tarifa.valor(abril, 100), 27193);
});

test('105 km da el promedio entre 100 y 110 km', () => {
  assert.strictEqual(Tarifa.valor(abril, 105), (27193 + 28508) / 2);
});

test('los km se redondean hacia arriba: 100,2 km = 101 km', () => {
  assert.strictEqual(Tarifa.valor(abril, 100.2), 27193 + (28508 - 27193) / 10);
  assert.strictEqual(Tarifa.valor(abril, 104.01), Tarifa.valor(abril, 105));
});

test('hasta el primer km se cobra el primer valor', () => {
  assert.strictEqual(Tarifa.valor(abril, 0), 9637);
  assert.strictEqual(Tarifa.valor(abril, 3), 9637);
  assert.strictEqual(Tarifa.valor(abril, 10), 9637);
});

test('puntos exactos de la tabla', () => {
  assert.strictEqual(Tarifa.valor(abril, 500), 80161);
  assert.strictEqual(Tarifa.valor(abril, 1000), 108021);
});

test('después del último km sigue la pendiente del último tramo', () => {
  const pendiente = (108021 - 107551) / 10;
  assert.strictEqual(Tarifa.valor(abril, 1010), 108021 + pendiente * 10);
  assert.strictEqual(Tarifa.valor(abril, 1100), 108021 + pendiente * 100);
});

test('descuento y ajuste', () => {
  const r = Tarifa.valorFinal(abril, 100, { descuento: 10 });
  assert.strictEqual(r.final, 27193 * 0.9);
  const r2 = Tarifa.valorFinal(abril, 100, { ajuste: 16, descuento: 5 });
  assert.ok(Math.abs(r2.final - 27193 * 1.16 * 0.95) < 1e-6);
});

test('la tabla de abril crece con los km', () => {
  assert.deepStrictEqual(Tarifa.validarCreciente(abril), []);
});

test('todas las tablas del historial crecen con los km', () => {
  for (const t of datos.tablas) assert.deepStrictEqual(Tarifa.validarCreciente(t.puntos), [], t.id);
});

test('tabla pegada a mano en varios formatos', () => {
  const r = Tarifa.parsearTablaManual('10; 9637\n20;12.104\n30\t14616,50\n\n40 16356\n50: 18224');
  assert.deepStrictEqual(r.errores, []);
  assert.deepStrictEqual(r.puntos, [[10, 9637], [20, 12104], [30, 14616.5], [40, 16356], [50, 18224]]);
  const mal = Tarifa.parsearTablaManual('10; hola');
  assert.strictEqual(mal.errores.length, 1);
});

test('números con formato argentino', () => {
  assert.strictEqual(Tarifa.numeroAR('$ 27.193,50'), 27193.5);
  assert.strictEqual(Tarifa.numeroAR('108.021'), 108021);
  assert.strictEqual(Tarifa.numeroAR('1.5'), 1.5);
});
