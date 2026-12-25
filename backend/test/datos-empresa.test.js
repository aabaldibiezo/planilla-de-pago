const test = require('node:test');
const assert = require('node:assert/strict');

const {
  seConservaHasta,
  plazoCumplido,
  sePuedenBorrarLosDatos,
  etiquetaDeEstado,
} = require('../src/lib/subscription');
const { quitarEmpresa } = require('../src/lib/copias');
const { hojas, aPaginas, horaLocal, fechaLocal } = require('../src/lib/excel-empresa');
const { publicIdFromUrl } = require('../src/services/cloudinary.service');

const fecha = (iso) => new Date(`${iso}T00:00:00.000Z`);
const empresa = (vence, extra = {}) => ({
  status: 'READ_ONLY',
  isActive: true,
  nextDueDate: fecha(vence),
  dataDeletedAt: null,
  ...extra,
});

test('los datos se conservan 2 meses desde el vencimiento', () => {
  assert.equal(seConservaHasta(fecha('2027-02-21')).toISOString().slice(0, 10), '2027-04-21');
});

test('el último día del plazo todavía no se puede borrar', () => {
  assert.equal(sePuedenBorrarLosDatos(empresa('2027-02-21'), fecha('2027-04-21')), false);
  assert.equal(plazoCumplido(empresa('2027-02-21'), fecha('2027-04-21')), false);
  assert.equal(sePuedenBorrarLosDatos(empresa('2027-02-21'), fecha('2027-04-22')), true);
});

test('una empresa desactivada pero con el pago al día no se puede borrar', () => {
  const alDia = empresa('2027-06-01', { isActive: false });
  assert.equal(sePuedenBorrarLosDatos(alDia, fecha('2027-05-01')), false);
});

test('la etiqueta pasa de solo lectura a cerrada y a borrada', () => {
  assert.equal(etiquetaDeEstado(empresa('2027-02-21'), fecha('2027-03-01')), 'SUSPENDIDA');
  assert.equal(etiquetaDeEstado(empresa('2027-02-21'), fecha('2027-05-01')), 'CERRADA');
  const borrada = empresa('2027-02-21', { dataDeletedAt: fecha('2027-05-02') });
  assert.equal(etiquetaDeEstado(borrada, fecha('2027-05-03')), 'BORRADA');
  assert.equal(sePuedenBorrarLosDatos(borrada, fecha('2027-05-03')), false);
});

test('de una copia salen solo los datos de la empresa que se fue', () => {
  const filas = (...lista) => lista.map((f) => JSON.stringify(f));
  const copia = new Map([
    [
      'Company',
      filas(
        { id: 1, name: 'A', taxId: '9', contactEmail: 'a@a', contactPhone: '7' },
        { id: 2, name: 'B', taxId: '8' }
      ),
    ],
    [
      'User',
      filas({ id: 10, companyId: 1 }, { id: 20, companyId: 2 }, { id: 30, companyId: null }),
    ],
    ['Client', filas({ id: 5, companyId: 1 }, { id: 6, companyId: 2 })],
    ['Contract', filas({ id: 7, clientId: 5 }, { id: 8, clientId: 6 })],
    ['ContractRate', filas({ id: 1, contractId: 7 }, { id: 2, contractId: 8 })],
    ['Payment', filas({ id: 3, userId: 10 }, { id: 4, userId: 20 })],
    ['PaymentDetail', filas({ id: 1, paymentId: 3 }, { id: 2, paymentId: 4 })],
    [
      'AuditLog',
      filas({ id: 1, companyId: 1, actorId: 10 }, { id: 2, companyId: null, actorId: 30 }),
    ],
    ['SubscriptionPayment', filas({ id: 1, companyId: 1 }, { id: 2, companyId: 2 })],
  ]);
  const limpia = quitarEmpresa(copia, 1);
  const ids = (tabla) => limpia.get(tabla).map((l) => JSON.parse(l).id);

  assert.deepEqual(ids('User'), [20, 30]);
  for (const [tabla, queda] of [
    ['Client', 6],
    ['Contract', 8],
    ['ContractRate', 2],
    ['Payment', 4],
    ['PaymentDetail', 2],
    ['AuditLog', 2],
  ]) {
    assert.deepEqual(ids(tabla), [queda], tabla);
  }
  assert.deepEqual(ids('SubscriptionPayment'), [1, 2]);
  const [a, b] = limpia.get('Company').map((l) => JSON.parse(l));
  assert.deepEqual([a.name, a.taxId, a.contactEmail, a.contactPhone], ['A', null, null, null]);
  assert.equal(b.taxId, '8');
});

test('las horas del Excel salen en hora de Bolivia', () => {
  assert.equal(horaLocal(new Date('2026-12-25T02:30:00Z')), '22:30');
  assert.equal(
    fechaLocal(new Date('2026-12-25T02:30:00Z')).toISOString().slice(0, 10),
    '2026-12-24'
  );
});

test('el Excel usa el monto vigente y no trata un texto como fórmula', () => {
  const vacias = Object.fromEntries(
    [
      'clientes',
      'sedes',
      'asignaciones',
      'horarios',
      'feriados',
      'asistencias',
      'marcaciones',
      'horasExtra',
      'compensaciones',
      'descuentos',
      'pagos',
      'cobros',
      'categorias',
      'movimientos',
    ].map((k) => [k, []])
  );
  const lista = hojas({
    ...vacias,
    hoy: fecha('2026-12-25'),
    empresa: { name: '=1+1' },
    empleados: [],
    contratos: [
      {
        id: 1,
        clientId: 2,
        rates: [
          { amount: '100', validFrom: fecha('2026-01-01') },
          { amount: '150', validFrom: fecha('2026-06-01') },
          { amount: '200', validFrom: fecha('2027-01-01') },
        ],
      },
    ],
  });
  const contratos = lista.find((h) => h.nombre === '04 Contratos');
  assert.equal(contratos.filas[0][8], 150);
  const [primera] = aPaginas(lista);
  assert.equal(primera.data[2][0].type, String);
  assert.ok(
    lista.every((h) => h.nombre.length <= 31 && h.filas.every((f) => f.length === h.titulos.length))
  );
});

test('saca el identificador de una boleta guardada', () => {
  assert.equal(
    publicIdFromUrl(
      'https://res.cloudinary.com/x/raw/upload/v17/planilla/boletas/2026/12/pago-1.pdf'
    ),
    'planilla/boletas/2026/12/pago-1.pdf'
  );
  assert.equal(publicIdFromUrl('/local/pago.pdf'), null);
});
