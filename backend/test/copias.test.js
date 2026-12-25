const test = require('node:test');
const assert = require('node:assert/strict');
const {
  nombreDeCopia,
  fechaDeCopia,
  tocaCopia,
  copiasSobrantes,
  ordenDeCarga,
} = require('../src/lib/copias');

const AHORA = new Date('2026-12-25T12:00:00Z');
const hace = (horas) => new Date(AHORA - horas * 3600000);

test('el nombre de la copia guarda su fecha', () => {
  const fecha = new Date('2026-12-25T19:30:05Z');
  assert.equal(nombreDeCopia(fecha), 'respaldos/2026-12-25T19-30-05Z');
  assert.deepEqual(fechaDeCopia(nombreDeCopia(fecha)), fecha);
  assert.equal(fechaDeCopia('receipts/12'), null);
});

test('toca copia si no hay ninguna o pasaron seis horas', () => {
  assert.equal(tocaCopia(null, AHORA), true);
  assert.equal(tocaCopia(hace(5.9), AHORA), false);
  assert.equal(tocaCopia(hace(6), AHORA), true);
});

test('conserva la última semana entera, una por día y una por mes', () => {
  const nombres = [];
  for (let h = 0; h < 24 * 500; h += 6) nombres.push(nombreDeCopia(hace(h)));
  const sobran = new Set(copiasSobrantes(nombres, AHORA));
  const quedan = nombres.filter((n) => !sobran.has(n));
  const edad = (n) => (AHORA - fechaDeCopia(n)) / 86400000;

  assert.equal(quedan.filter((n) => edad(n) <= 7).length, 29);
  const diarias = quedan.filter((n) => edad(n) > 7 && edad(n) <= 35);
  assert.equal(new Set(diarias.map((n) => n.slice(0, 20))).size, diarias.length);
  assert.ok(diarias.length >= 28);
  const mensuales = quedan.filter((n) => edad(n) > 35);
  assert.ok(mensuales.length >= 11 && mensuales.length <= 13);
  assert.ok(quedan.every((n) => edad(n) <= 370));
});

test('nunca borra la más nueva ni archivos que no son copias', () => {
  const vieja = nombreDeCopia(hace(24 * 900));
  assert.deepEqual(copiasSobrantes([vieja, 'respaldos/otra-cosa'], AHORA), []);
});

test('carga primero las tablas de las que dependen otras', () => {
  const orden = ordenDeCarga(
    ['Pago', 'Empresa', 'Usuario'],
    [
      { hija: 'Pago', padre: 'Usuario' },
      { hija: 'Usuario', padre: 'Empresa' },
      { hija: 'Usuario', padre: 'Usuario' },
    ]
  );
  assert.deepEqual(orden, ['Empresa', 'Usuario', 'Pago']);
  assert.throws(() =>
    ordenDeCarga(
      ['A', 'B'],
      [
        { hija: 'A', padre: 'B' },
        { hija: 'B', padre: 'A' },
      ]
    )
  );
});
