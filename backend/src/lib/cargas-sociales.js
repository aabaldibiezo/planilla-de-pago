/**
 * Aguinaldo de Navidad y aportes a la seguridad social en Bolivia.
 *
 * Es un cálculo de REFERENCIA para el gerente y su contador: no cambia el pago
 * del mes ni descuenta nada de la planilla.
 *
 * Aguinaldo: Instructivo DGTHSO MLCC-000096-INS/26 del Ministerio de Trabajo.
 *   - Base: promedio del total ganado de los tres meses anteriores al pago
 *     (septiembre, octubre y noviembre), sin descuentos.
 *   - Un mes de sueldo; con menos de un año, por duodécimas.
 *   - Tiempo mínimo: tres meses para empleados, un mes para obreros.
 *
 * Módulo puro, sin Prisma: se puede probar sin base de datos.
 */

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** Meses que forman la base del aguinaldo. */
const MESES_BASE = [9, 10, 11];

/** Año comercial: doce meses de 30 días, la convención usual en planillas. */
const DIAS_DEL_ANIO = 360;

/** Porcentajes sobre el total ganado. Confirmar con el contador cada gestión. */
const APORTES_LABORALES = [
  { clave: 'jubilacion', nombre: 'Jubilación', porcentaje: 10 },
  { clave: 'riesgoComun', nombre: 'Riesgo común', porcentaje: 1.71 },
  { clave: 'comision', nombre: 'Comisión de la Gestora', porcentaje: 0.5 },
  { clave: 'solidario', nombre: 'Solidario del asegurado', porcentaje: 0.5 },
];
const APORTES_PATRONALES = [
  { clave: 'cajaSalud', nombre: 'Caja de salud', porcentaje: 10 },
  { clave: 'riesgoProfesional', nombre: 'Riesgo profesional', porcentaje: 1.71 },
  { clave: 'vivienda', nombre: 'Vivienda', porcentaje: 2 },
  { clave: 'solidarioPatronal', nombre: 'Solidario patronal', porcentaje: 3.5 },
];

/** Aporte Nacional Solidario: se suma por lo que pasa de cada monto. */
const TRAMOS_ANS = [
  { desde: 13000, porcentaje: 1.15 },
  { desde: 25000, porcentaje: 5.74 },
  { desde: 35000, porcentaje: 11.48 },
];

const suma = (lista) => round2(lista.reduce((n, a) => n + a.porcentaje, 0));
const PORCENTAJE_LABORAL = suma(APORTES_LABORALES);
const PORCENTAJE_PATRONAL = suma(APORTES_PATRONALES);

const calcularAportes = (totalGanado) => {
  const base = Number(totalGanado);
  const laboral = round2((base * PORCENTAJE_LABORAL) / 100);
  const nacionalSolidario = round2(
    TRAMOS_ANS.reduce((n, t) => n + (Math.max(0, base - t.desde) * t.porcentaje) / 100, 0)
  );
  const patronal = round2((base * PORCENTAJE_PATRONAL) / 100);
  return {
    totalGanado: round2(base),
    laboral,
    nacionalSolidario,
    patronal,
    liquido: round2(base - laboral - nacionalSolidario),
    costoEmpresa: round2(base + patronal),
  };
};

/** Días del año trabajados hasta el 31 de diciembre, con meses de 30 días. */
const diasDeLaGestion = (ingreso, anio) => {
  const [y, m, d] = ingreso.split('-').map(Number);
  if (y > anio) return 0;
  if (y < anio) return DIAS_DEL_ANIO;
  return (12 - m) * 30 + (30 - Math.min(d, 30) + 1);
};

/** ¿Trabajó algún día de ese mes? */
const trabajoEnElMes = (ingreso, anio, mes) => {
  const [y, m] = ingreso.split('-').map(Number);
  return y < anio || (y === anio && m <= mes);
};

/**
 * @param {object} p
 * @param {string|null} p.ingreso fecha de ingreso, YYYY-MM-DD
 * @param {number} p.anio
 * @param {{ mes: number, totalGanado: number }[]} p.meses total ganado de cada mes de la base
 * @param {boolean} p.esObrero personal operativo: le basta un mes de trabajo
 * @param {boolean} p.porDia cobra por día: sus reglas son otras y no se estima
 */
const calcularAguinaldo = ({ ingreso, anio, meses, esObrero, porDia = false }) => {
  const vacio = { promedio: null, dias: null, monto: null };
  if (porDia) return { estado: 'POR_DIA', ...vacio };
  if (!ingreso) return { estado: 'FALTA_INGRESO', ...vacio };

  const dias = diasDeLaGestion(ingreso, anio);
  const cumpleMinimo = esObrero ? ingreso < `${anio}-12-01` : ingreso <= `${anio}-10-01`;
  if (!cumpleMinimo) return { estado: 'NO_CUMPLE_MINIMO', ...vacio, dias };

  const usados = meses.filter((x) => trabajoEnElMes(ingreso, anio, x.mes));
  const promedio = usados.reduce((n, x) => n + Number(x.totalGanado), 0) / usados.length;
  return {
    estado: 'OK',
    promedio: round2(promedio),
    dias,
    monto: round2((promedio * dias) / DIAS_DEL_ANIO),
  };
};

/** Desde los dos años corresponde bono de antigüedad, que el sistema no calcula. */
const tieneBonoDeAntiguedad = (ingreso, anio) => {
  if (!ingreso) return false;
  return `${Number(ingreso.slice(0, 4)) + 2}${ingreso.slice(4)}` <= `${anio}-11-30`;
};

module.exports = {
  MESES_BASE,
  APORTES_LABORALES,
  APORTES_PATRONALES,
  PORCENTAJE_LABORAL,
  PORCENTAJE_PATRONAL,
  calcularAportes,
  calcularAguinaldo,
  diasDeLaGestion,
  tieneBonoDeAntiguedad,
};
