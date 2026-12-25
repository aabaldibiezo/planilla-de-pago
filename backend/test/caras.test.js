const test = require('node:test');
const assert = require('node:assert/strict');
const { estadoDeCara, revisionTrasComparar, PARECIDO_MINIMO } = require('../src/lib/caras');
const { describirActividad } = require('../src/lib/actividad');

test('una cara parecida pasa y una distinta queda como diferencia', () => {
  assert.equal(estadoDeCara({ hayCara: true, parecido: 0.75 }), 'MATCH');
  assert.equal(estadoDeCara({ hayCara: true, parecido: PARECIDO_MINIMO }), 'MATCH');
  assert.equal(estadoDeCara({ hayCara: true, parecido: 0.05 }), 'MISMATCH');
});

test('una foto sin cara se distingue de una cara distinta', () => {
  assert.equal(estadoDeCara({ hayCara: false, parecido: null }), 'NO_FACE');
});

test('solo pide revisión cuando hay algo que mirar', () => {
  assert.equal(revisionTrasComparar('NOT_REQUIRED', 'MATCH'), 'NOT_REQUIRED');
  assert.equal(revisionTrasComparar('NOT_REQUIRED', 'MISMATCH'), 'PENDING');
  assert.equal(revisionTrasComparar('NOT_REQUIRED', 'NO_FACE'), 'PENDING');
});

test('una salida que coincide no borra la sospecha de la entrada', () => {
  assert.equal(revisionTrasComparar('PENDING', 'MATCH'), 'PENDING');
});

test('una diferencia nueva se revisa aunque la entrada ya se haya aceptado', () => {
  assert.equal(revisionTrasComparar('APPROVED', 'MISMATCH'), 'PENDING');
  assert.equal(revisionTrasComparar('REJECTED', 'MISMATCH'), 'REJECTED');
});

test('el registro muestra quién tocó las fotos, no las comparaciones automáticas', () => {
  assert.equal(
    describirActividad('PUT', '/faces/employees/5/reference').descripcion,
    'Guardó la foto de referencia de un empleado'
  );
  assert.equal(describirActividad('PUT', '/faces/sessions/9/entrada'), null);
});
