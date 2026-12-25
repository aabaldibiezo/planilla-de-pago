const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET ||= 'secreto-solo-para-pruebas-automaticas';
const { PROXIES_CONFIABLES, claveDeLimite } = require('../src/lib/limites');

const ipVista = async (cadena) => {
  const app = express();
  app.set('trust proxy', PROXIES_CONFIABLES);
  app.get('/', (req, res) => res.send(req.ip));
  const servidor = app.listen(0, '127.0.0.1');
  await new Promise((listo) => servidor.once('listening', listo));
  try {
    const url = `http://127.0.0.1:${servidor.address().port}/`;
    return await (await fetch(url, { headers: { 'X-Forwarded-For': cadena } })).text();
  } finally {
    servidor.close();
  }
};

test('detrás de Cloudflare se ve la IP de la persona', async () => {
  assert.equal(await ipVista('200.87.10.5, 172.68.1.9'), '200.87.10.5');
  assert.equal(await ipVista('200.87.10.5, 172.68.1.9, 10.0.3.4'), '200.87.10.5');
});

test('una IP inventada por el cliente no se toma como válida', async () => {
  assert.equal(await ipVista('1.2.3.4, 200.87.10.5, 172.68.1.9'), '200.87.10.5');
});

test('dos personas de la misma oficina tienen límites separados', () => {
  const pedido = (id) => ({
    ip: '200.87.10.5',
    headers: { authorization: `Bearer ${jwt.sign({ id }, process.env.JWT_SECRET)}` },
  });
  assert.notEqual(claveDeLimite(pedido(1)), claveDeLimite(pedido(2)));
});

test('un token falso no permite saltarse el límite por IP', () => {
  const falso = (n) => ({ ip: '200.87.10.5', headers: { authorization: `Bearer falso${n}` } });
  assert.equal(claveDeLimite(falso(1)), claveDeLimite(falso(2)));
  assert.equal(claveDeLimite(falso(1)), claveDeLimite({ ip: '200.87.10.5', headers: {} }));
});
