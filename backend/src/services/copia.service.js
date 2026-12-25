const crypto = require('crypto');
const { promisify } = require('util');
const zlib = require('zlib');
const prisma = require('../lib/prisma');
const {
  HORAS_ENTRE_COPIAS,
  nombreDeCopia,
  fechaDeCopia,
  tocaCopia,
  copiasSobrantes,
  ordenDeCarga,
  quitarEmpresa,
} = require('../lib/copias');
const cloudinary = require('./cloudinary.service');

const gunzip = promisify(zlib.gunzip);
const comprimir = promisify(zlib.gzip);

/**
 * Copias de seguridad de la base.
 *
 * Se guardan fuera de Neon, en el mismo almacenamiento de las fotos pero
 * privadas: sin la clave del almacenamiento no se pueden descargar. El panel
 * de plataforma solo ve la lista, nunca el contenido, porque el súper
 * administrador no debe alcanzar los datos operativos de las empresas.
 *
 * Formato: texto comprimido. La primera línea describe la copia; después, por
 * cada tabla, una línea {"tabla", "filas"} y una línea JSON por fila escrita
 * por PostgreSQL, que así conserva los decimales exactos.
 *
 * NO incluye las fotos ni los PDF, que ya viven en el almacenamiento.
 */

const FILAS_POR_LOTE = 2000;
const TABLA_MIGRACIONES = '_prisma_migrations';

const citar = (nombre) => `"${nombre.replace(/"/g, '""')}"`;

const tablasDe = async (tx) => {
  const filas = await tx.$queryRawUnsafe(
    `SELECT tablename::text AS nombre FROM pg_tables WHERE schemaname = current_schema() ORDER BY 1`
  );
  return filas.map((f) => f.nombre).filter((nombre) => nombre !== TABLA_MIGRACIONES);
};

const migracionDe = async (tx) => {
  const [fila] = await tx.$queryRawUnsafe(
    `SELECT migration_name AS nombre FROM ${citar(TABLA_MIGRACIONES)}
     WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
     ORDER BY migration_name DESC LIMIT 1`
  );
  return fila ? fila.nombre : null;
};

/**
 * Lee toda la base en una sola foto del momento (REPEATABLE READ), para que
 * una marcación que entra a mitad de la copia no la deje inconsistente.
 */
const volcar = async (cliente = prisma, ahora = new Date()) => {
  const gzip = zlib.createGzip({ level: 6 });
  const trozos = [];
  gzip.on('data', (trozo) => trozos.push(trozo));
  const terminado = new Promise((resolver, rechazar) => {
    gzip.on('end', resolver);
    gzip.on('error', rechazar);
  });
  const escribir = (texto) =>
    new Promise((resolver, rechazar) => {
      gzip.write(texto, (error) => (error ? rechazar(error) : resolver()));
    });

  const conteo = {};
  await cliente.$transaction(
    async (tx) => {
      const tablas = await tablasDe(tx);
      const migracion = await migracionDe(tx);
      await escribir(
        `${JSON.stringify({ formato: 1, creada: ahora.toISOString(), migracion, tablas })}\n`
      );

      for (const tabla of tablas) {
        const [{ total }] = await tx.$queryRawUnsafe(
          `SELECT count(*)::int AS total FROM ${citar(tabla)}`
        );
        conteo[tabla] = total;
        await escribir(`${JSON.stringify({ tabla, filas: total })}\n`);

        for (let desde = 0; desde < total; desde += FILAS_POR_LOTE) {
          const filas = await tx.$queryRawUnsafe(
            `SELECT row_to_json(t)::text AS fila FROM ${citar(tabla)} t
             ORDER BY t.ctid LIMIT ${FILAS_POR_LOTE} OFFSET ${desde}`
          );
          await escribir(filas.map((f) => `${f.fila}\n`).join(''));
        }
      }
    },
    { isolationLevel: 'RepeatableRead', maxWait: 20000, timeout: 180000 }
  );

  gzip.end();
  await terminado;
  const filas = Object.values(conteo).reduce((suma, n) => suma + n, 0);
  return { datos: Buffer.concat(trozos), conteo, filas };
};

/** Abre una copia y comprueba que esté entera. */
const leer = async (datos) => {
  const lineas = (await gunzip(datos)).toString('utf8').split('\n');
  const cabecera = JSON.parse(lineas[0]);
  if (cabecera.formato !== 1) throw new Error('Formato de copia desconocido');

  const contenido = new Map();
  let i = 1;
  for (const nombre of cabecera.tablas) {
    const { tabla, filas } = JSON.parse(lineas[i] || '{}');
    const propias = lineas.slice(i + 1, i + 1 + filas);
    if (tabla !== nombre || propias.length !== filas || propias.some((l) => !l)) {
      throw new Error(`La copia está incompleta en la tabla ${nombre}`);
    }
    contenido.set(nombre, propias);
    i += 1 + filas;
  }
  return { cabecera, contenido };
};

/**
 * Carga una copia en una base recién creada, con las migraciones aplicadas.
 * Se niega si la base ya tiene empresas o usuarios: nunca pisa datos vivos.
 */
const restaurar = async (datos, cliente = prisma) => {
  const { cabecera, contenido } = await leer(datos);

  return cliente.$transaction(
    async (tx) => {
      const [{ ocupada }] = await tx.$queryRawUnsafe(
        `SELECT EXISTS (SELECT 1 FROM "User") AS ocupada`
      );
      if (ocupada) throw new Error('La base de destino ya tiene datos: use una base vacía');

      const migracion = await migracionDe(tx);
      if (migracion !== cabecera.migracion) {
        throw new Error(
          `La copia es de la versión ${cabecera.migracion} y la base está en ${migracion}`
        );
      }

      const tablas = await tablasDe(tx);
      const referencias = await tx.$queryRawUnsafe(
        `SELECT h.relname::text AS hija, p.relname::text AS padre
         FROM pg_constraint c
         JOIN pg_class h ON h.oid = c.conrelid
         JOIN pg_class p ON p.oid = c.confrelid
         WHERE c.contype = 'f' AND c.connamespace = current_schema()::regnamespace`
      );

      // Las migraciones dejan algunas filas iniciales (planes, categorías).
      await tx.$executeRawUnsafe(`TRUNCATE ${tablas.map(citar).join(', ')} CASCADE`);

      let filas = 0;
      for (const tabla of ordenDeCarga(tablas, referencias)) {
        const propias = contenido.get(tabla) || [];
        for (let i = 0; i < propias.length; i += FILAS_POR_LOTE) {
          const lote = propias.slice(i, i + FILAS_POR_LOTE);
          filas += await tx.$executeRawUnsafe(
            `INSERT INTO ${citar(tabla)}
             SELECT * FROM json_populate_recordset(NULL::${citar(tabla)}, $1::json)`,
            `[${lote.join(',')}]`
          );
        }
      }

      // Los contadores siguen desde el último id, o el próximo alta chocaría.
      const contadores = await tx.$queryRawUnsafe(
        `SELECT table_name::text AS tabla, column_name::text AS columna
         FROM information_schema.columns
         WHERE table_schema = current_schema() AND column_default LIKE 'nextval(%'`
      );
      for (const { tabla, columna } of contadores) {
        if (tabla === TABLA_MIGRACIONES) continue;
        await tx.$executeRawUnsafe(
          `SELECT setval(pg_get_serial_sequence($1, $2), COALESCE(MAX(${citar(columna)}), 1),
                  MAX(${citar(columna)}) IS NOT NULL) FROM ${citar(tabla)}`,
          citar(tabla),
          columna
        );
      }

      return { filas, creada: cabecera.creada };
    },
    { maxWait: 20000, timeout: 600000 }
  );
};

/** Copias guardadas, de la más nueva a la más vieja. */
const listar = async (almacen = cloudinary) => {
  if (!almacen.configured()) return [];
  const archivos = await almacen.listPrivate();
  return archivos
    .map((archivo) => ({ ...archivo, fecha: fechaDeCopia(archivo.nombre) }))
    .filter((archivo) => archivo.fecha)
    .sort((a, b) => b.fecha - a.fecha);
};

const huella = (datos) => crypto.createHash('sha256').update(datos).digest('hex');

let enCurso = null;

const hacer = async (almacen, cliente) => {
  if (!almacen.configured()) throw new Error('El almacenamiento de copias no está configurado');

  const ahora = new Date();
  const { datos, filas } = await volcar(cliente, ahora);
  const nombre = nombreDeCopia(ahora);
  await almacen.uploadPrivate(datos, nombre);

  // Una copia que no se puede leer no sirve: se baja y se compara. Si salió mal
  // se borra, para que no cuente como la última y se intente de nuevo.
  if (huella(await almacen.downloadPrivate(nombre)) !== huella(datos)) {
    await almacen.deletePrivate(nombre);
    throw new Error('La copia guardada no coincide con la original');
  }

  // Recién con la nueva comprobada se borran las viejas.
  const sobrantes = copiasSobrantes(
    (await listar(almacen)).map((copia) => copia.nombre),
    ahora
  );
  for (const viejo of sobrantes) await almacen.deletePrivate(viejo);

  console.log(`Copia de seguridad guardada y comprobada: ${filas} filas, ${datos.length} bytes.`);
  return { nombre, fecha: ahora, bytes: datos.length, filas };
};

/** Hace una copia ahora. Dos pedidos a la vez comparten la misma. */
const crear = (almacen = cloudinary, cliente = prisma) => {
  if (!enCurso) {
    enCurso = hacer(almacen, cliente).finally(() => {
      enCurso = null;
    });
  }
  return enCurso;
};

const crearSiToca = async (almacen = cloudinary, cliente = prisma) => {
  const [ultima] = await listar(almacen);
  return tocaCopia(ultima && ultima.fecha) ? crear(almacen, cliente) : null;
};

/** Vuelve a armar una copia a partir de lo que devuelve `leer`. */
const rearmar = ({ cabecera, contenido }) => {
  const partes = [JSON.stringify(cabecera)];
  for (const [tabla, lineas] of contenido) {
    partes.push(JSON.stringify({ tabla, filas: lineas.length }), ...lineas);
  }
  return comprimir(`${partes.join('\n')}\n`);
};

let depurando = null;

/**
 * Quita de las copias guardadas los datos de las empresas ya borradas. Si se
 * corta a la mitad se repite entera la próxima vez, sin daño: la marca se pone
 * recién cuando todas las copias quedaron limpias.
 */
const depurar = (almacen = cloudinary, cliente = prisma) => {
  const trabajo = async () => {
    const pendientes = await cliente.company.findMany({
      where: { dataDeletedAt: { not: null }, backupsPurgedAt: null },
      select: { id: true },
    });
    if (!pendientes.length || !almacen.configured()) return 0;
    if (enCurso) await enCurso;

    for (const { nombre } of await listar(almacen)) {
      const { cabecera, contenido } = await leer(await almacen.downloadPrivate(nombre));
      const limpio = pendientes.reduce((mapa, { id }) => quitarEmpresa(mapa, id), contenido);
      const datos = await rearmar({ cabecera, contenido: limpio });
      await leer(datos);
      await almacen.uploadPrivate(datos, nombre, { reemplazar: true });
    }
    await cliente.company.updateMany({
      where: { id: { in: pendientes.map((c) => c.id) } },
      data: { backupsPurgedAt: new Date() },
    });
    console.log(`Copias depuradas: ${pendientes.length} empresa(s) quitada(s).`);
    return pendientes.length;
  };
  if (!depurando) {
    depurando = trabajo().finally(() => {
      depurando = null;
    });
  }
  return depurando;
};

/**
 * Revisa al arrancar y cada hora mientras el servidor está despierto. El
 * servidor gratuito se duerme sin uso, pero entonces tampoco hay cambios que
 * copiar: la primera visita lo despierta y ahí se hace la copia que falte.
 */
const programar = () => {
  const intentar = () =>
    crearSiToca()
      .catch((error) => console.error('No se pudo hacer la copia:', error.message))
      .then(() => depurar())
      .catch((error) => console.error('No se pudieron depurar las copias:', error.message));
  setTimeout(intentar, 60 * 1000).unref();
  setInterval(intentar, 60 * 60 * 1000).unref();
};

module.exports = {
  HORAS_ENTRE_COPIAS,
  volcar,
  leer,
  restaurar,
  listar,
  crear,
  crearSiToca,
  depurar,
  programar,
};
