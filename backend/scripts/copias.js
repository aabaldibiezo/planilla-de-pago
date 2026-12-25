#!/usr/bin/env node

/**
 * Copias de seguridad desde la terminal.
 *
 *   node scripts/copias.js listar
 *   node scripts/copias.js bajar respaldos/2026-12-25T19-30-05Z copia.gz
 *   node scripts/copias.js restaurar copia.gz
 *
 * `listar` y `bajar` necesitan las variables CLOUDINARY_*.
 *
 * `restaurar` carga la copia en la base de DATABASE_URL, que tiene que ser una
 * base NUEVA y vacía con las migraciones aplicadas (npx prisma migrate deploy).
 * Si ya tiene usuarios se niega: nunca pisa una base en uso.
 */

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const prisma = require('../src/lib/prisma');
const copias = require('../src/services/copia.service');
const cloudinary = require('../src/services/cloudinary.service');

const acciones = {
  listar: async () => {
    for (const { nombre, bytes } of await copias.listar()) console.log(nombre, `${bytes} bytes`);
  },
  bajar: async (nombre, destino) => {
    const datos = await cloudinary.downloadPrivate(nombre);
    await copias.leer(datos);
    fs.writeFileSync(destino, datos, { flag: 'wx' });
    console.log(`Copia entera guardada en ${destino}`);
  },
  restaurar: async (archivo) => {
    const { filas, creada } = await copias.restaurar(fs.readFileSync(archivo));
    console.log(`Restauradas ${filas} filas de la copia del ${creada}`);
  },
};

const [accion, ...argumentos] = process.argv.slice(2);
const faltan = { listar: 0, bajar: 2, restaurar: 1 }[accion];

if (faltan === undefined || argumentos.length < faltan) {
  console.error('Uso: copias.js listar | bajar <nombre> <archivo> | restaurar <archivo>');
  process.exitCode = 1;
} else {
  acciones[accion](...argumentos)
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
