/**
 * Reglas de las copias de seguridad: cada cuánto se hacen y cuáles se borran.
 * Módulo puro, sin base ni red, para poder probarlo.
 */

const HORA = 60 * 60 * 1000;
const DIA = 24 * HORA;

/** Con el servidor en uso se hace una copia cada seis horas. */
const HORAS_ENTRE_COPIAS = 6;
const DIAS_TODAS = 7;
const DIAS_DIARIAS = 35;
const DIAS_MENSUALES = 370;

const PREFIJO = 'respaldos/';

/** Nombre con la fecha en UTC: respaldos/2026-12-25T19-30-05Z */
const nombreDeCopia = (fecha) =>
  PREFIJO + fecha.toISOString().slice(0, 19).replace(/:/g, '-') + 'Z';

/** Fecha de una copia a partir de su nombre; `null` si el archivo no es una copia. */
const fechaDeCopia = (nombre) => {
  const partes = /^respaldos\/(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})Z$/.exec(nombre);
  if (!partes) return null;
  return new Date(`${partes[1]}T${partes[2]}:${partes[3]}:${partes[4]}Z`);
};

const tocaCopia = (ultima, ahora = new Date()) =>
  !ultima || ahora - ultima >= HORAS_ENTRE_COPIAS * HORA;

/**
 * Copias que ya se pueden borrar. Se conservan todas las de la última semana,
 * una por día durante un mes y una por mes durante un año. Siempre queda la
 * más nueva, y lo que no tiene nombre de copia no se toca.
 */
const copiasSobrantes = (nombres, ahora = new Date()) => {
  const copias = nombres
    .map((nombre) => ({ nombre, fecha: fechaDeCopia(nombre) }))
    .filter((copia) => copia.fecha)
    .sort((a, b) => b.fecha - a.fecha);

  const vistos = new Set();
  const sobrantes = [];

  copias.forEach(({ nombre, fecha }, i) => {
    const edad = ahora - fecha;
    const iso = fecha.toISOString();
    if (i === 0 || edad <= DIAS_TODAS * DIA) return;

    let grupo = null;
    if (edad <= DIAS_DIARIAS * DIA) grupo = iso.slice(0, 10);
    else if (edad <= DIAS_MENSUALES * DIA) grupo = iso.slice(0, 7);

    if (!grupo || vistos.has(grupo)) sobrantes.push(nombre);
    else vistos.add(grupo);
  });

  return sobrantes;
};

/**
 * Ordena las tablas para cargarlas: primero las que otras necesitan. Las
 * referencias de una tabla a sí misma no cuentan.
 *
 * @param {string[]} tablas
 * @param {{hija: string, padre: string}[]} referencias
 */
const ordenDeCarga = (tablas, referencias) => {
  const pendientes = new Set(tablas);
  const orden = [];
  while (pendientes.size) {
    const libres = [...pendientes].filter(
      (tabla) =>
        !referencias.some((r) => r.hija === tabla && r.padre !== tabla && pendientes.has(r.padre))
    );
    if (!libres.length) {
      throw new Error(`Tablas que se necesitan entre sí: ${[...pendientes].join(', ')}`);
    }
    libres.forEach((tabla) => {
      pendientes.delete(tabla);
      orden.push(tabla);
    });
  }
  return orden;
};

/**
 * Quita de una copia los datos de una empresa que se fue. Conserva su ficha,
 * sin contacto, y sus pagos de suscripción, igual que el borrado en la base.
 * Las demás filas quedan tal cual, sin volver a escribirlas.
 *
 * @param {Map<string, string[]>} contenido filas JSON de cada tabla
 */
const quitarEmpresa = (contenido, companyId) => {
  const idsDe = (tabla, propia) =>
    new Set(
      (contenido.get(tabla) || [])
        .map((linea) => JSON.parse(linea))
        .filter(propia)
        .map((fila) => fila.id)
    );
  const deLaEmpresa = (fila) => fila.companyId === companyId;
  const usuarios = idsDe('User', deLaEmpresa);
  const clientes = idsDe('Client', deLaEmpresa);
  const contratos = idsDe('Contract', (fila) => clientes.has(fila.clientId));
  const pagos = idsDe('Payment', (fila) => usuarios.has(fila.userId));

  const limpio = new Map();
  for (const [tabla, lineas] of contenido) {
    if (tabla === 'SubscriptionPayment') {
      limpio.set(tabla, lineas);
    } else if (tabla === 'Company') {
      limpio.set(
        tabla,
        lineas.map((linea) => {
          const fila = JSON.parse(linea);
          if (fila.id !== companyId) return linea;
          return JSON.stringify({ ...fila, contactEmail: null, contactPhone: null, taxId: null });
        })
      );
    } else {
      limpio.set(
        tabla,
        lineas.filter((linea) => {
          const fila = JSON.parse(linea);
          return !(
            deLaEmpresa(fila) ||
            usuarios.has(fila.userId) ||
            usuarios.has(fila.actorId) ||
            clientes.has(fila.clientId) ||
            contratos.has(fila.contractId) ||
            pagos.has(fila.paymentId)
          );
        })
      );
    }
  }
  return limpio;
};

module.exports = {
  quitarEmpresa,
  HORAS_ENTRE_COPIAS,
  PREFIJO,
  nombreDeCopia,
  fechaDeCopia,
  tocaCopia,
  copiasSobrantes,
  ordenDeCarga,
};
