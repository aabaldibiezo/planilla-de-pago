const test = require('node:test');
const assert = require('node:assert/strict');
const c = require('../src/lib/cargas-sociales');

const meses = (a, b, d) => [
  { mes: 9, totalGanado: a },
  { mes: 10, totalGanado: b },
  { mes: 11, totalGanado: d },
];
const agui = (ingreso, m = meses(3000, 3000, 3000), extra = {}) =>
  c.calcularAguinaldo({ ingreso, anio: 2026, meses: m, esObrero: true, ...extra });

test('año completo: el promedio de los tres meses (ejemplo del Ministerio)', () => {
  const r = agui('2020-05-10', meses(4000, 4500, 5000));
  assert.deepEqual(r, { estado: 'OK', promedio: 4500, dias: 360, monto: 4500 });
  assert.equal(agui('2026-01-01').monto, 3000);
});

test('duodécimas: ingresó el 1 de abril con Bs 6.000 y le tocan Bs 4.500', () => {
  const r = agui('2026-04-01', meses(6000, 6000, 6000));
  assert.equal(r.dias, 270);
  assert.equal(r.monto, 4500);
});

test('los días sueltos también cuentan', () => {
  const r = agui('2026-07-16');
  assert.equal(r.dias, 165);
  assert.equal(r.monto, 1375);
  assert.equal(c.diasDeLaGestion('2026-08-31', 2026), 121);
});

test('quien entró en noviembre promedia solo noviembre', () => {
  const r = agui('2026-11-01', meses(3000, 3000, 3600));
  assert.equal(r.promedio, 3600);
  assert.equal(r.monto, 600);
});

test('tiempo mínimo: un mes para operativos, tres para administrativos', () => {
  assert.equal(agui('2026-11-30').estado, 'OK');
  assert.equal(agui('2026-12-01').estado, 'NO_CUMPLE_MINIMO');
  assert.equal(agui('2026-10-01', undefined, { esObrero: false }).estado, 'OK');
  assert.equal(agui('2026-10-02', undefined, { esObrero: false }).estado, 'NO_CUMPLE_MINIMO');
  assert.equal(agui('2027-01-05').estado, 'NO_CUMPLE_MINIMO');
});

test('sin fecha de ingreso o por día no se inventa un monto', () => {
  assert.equal(agui(null).estado, 'FALTA_INGRESO');
  assert.equal(agui(null).monto, null);
  assert.equal(agui('2026-01-01', undefined, { porDia: true }).monto, null);
});

test('aportes sobre Bs 3.300: 12,71 % el trabajador y 17,21 % la empresa', () => {
  assert.equal(c.PORCENTAJE_LABORAL, 12.71);
  assert.equal(c.PORCENTAJE_PATRONAL, 17.21);
  assert.deepEqual(c.calcularAportes(3300), {
    totalGanado: 3300,
    laboral: 419.43,
    nacionalSolidario: 0,
    patronal: 567.93,
    liquido: 2880.57,
    costoEmpresa: 3867.93,
  });
});

test('Aporte Nacional Solidario: Bs 15.000 paga Bs 23 y los tramos se suman', () => {
  assert.equal(c.calcularAportes(13000).nacionalSolidario, 0);
  assert.equal(c.calcularAportes(15000).nacionalSolidario, 23);
  assert.equal(c.calcularAportes(36000).nacionalSolidario, 1010.7);
});

test('avisa del bono de antigüedad desde los dos años', () => {
  assert.equal(c.tieneBonoDeAntiguedad('2024-11-30', 2026), true);
  assert.equal(c.tieneBonoDeAntiguedad('2024-12-01', 2026), false);
  assert.equal(c.tieneBonoDeAntiguedad(null, 2026), false);
});
