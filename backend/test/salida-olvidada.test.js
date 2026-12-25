const test = require('node:test');
const assert = require('node:assert/strict');
const { cierrePorOlvido } = require('../src/lib/salida-olvidada');

const bolivia = (texto) => new Date(`${texto}:00.000-04:00`);
const sesion = (entrada) => ({
  workDate: `${entrada.slice(0, 10)}T00:00:00.000Z`,
  clockIn: bolivia(entrada),
  clockOut: null,
});
const turno = (startTime, endTime) => ({ startTime, endTime });

test('al día siguiente se cierra con la hora de su horario, no con 24 horas', () => {
  const cierre = cierrePorOlvido(
    sesion('2026-12-01T08:05'),
    turno('08:00', '16:00'),
    bolivia('2026-12-02T08:00')
  );
  assert.equal(cierre.hora, '16:00');
  assert.equal(cierre.workedMinutes, 475);
});

test('quien se queda haciendo horas extra puede marcar su salida', () => {
  const s = sesion('2026-12-01T08:00');
  assert.equal(cierrePorOlvido(s, turno('08:00', '16:00'), bolivia('2026-12-01T23:50')), null);
});

test('jornada completa de 08 a 22 no se cierra antes de tiempo', () => {
  const s = sesion('2026-12-01T08:00');
  assert.equal(cierrePorOlvido(s, turno('08:00', '22:00'), bolivia('2026-12-02T03:30')), null);
});

test('un turno de noche termina al día siguiente', () => {
  const s = sesion('2026-12-01T22:00');
  assert.equal(cierrePorOlvido(s, turno('22:00', '06:00'), bolivia('2026-12-02T06:10')), null);
  assert.equal(
    cierrePorOlvido(s, turno('22:00', '06:00'), bolivia('2026-12-02T21:55')).workedMinutes,
    480
  );
});

test('sin horario no se inventan horas trabajadas', () => {
  const cierre = cierrePorOlvido(sesion('2026-12-01T08:00'), null, bolivia('2026-12-02T08:00'));
  assert.equal(cierre.workedMinutes, 0);
});

test('entró después de su hora de salida: nunca da horas negativas', () => {
  const cierre = cierrePorOlvido(
    sesion('2026-12-01T18:00'),
    turno('08:00', '16:00'),
    bolivia('2026-12-02T12:00')
  );
  assert.equal(cierre.workedMinutes, 0);
});
