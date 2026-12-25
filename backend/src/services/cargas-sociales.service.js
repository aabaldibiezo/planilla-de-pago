const prisma = require('../lib/prisma');
const { scope } = require('../lib/tenant');
const { isDaily } = require('../lib/pay-scheme');
const paymentService = require('./payment.service');
const cargas = require('../lib/cargas-sociales');

/**
 * Total ganado de cada persona en un mes. Si la planilla ya se pagó manda lo
 * que quedó registrado; si no, lo que da el cálculo de hoy. Los pagos viejos
 * no guardaban el total ganado (quedó en 0): también se calculan.
 */
const totalGanadoDelMes = async (companyId, month, year, actor) => {
  const filas = await paymentService.calculateAll(companyId, month, year, actor);
  const pagos = await prisma.payment.findMany({
    where: {
      ...scope('payment', companyId),
      userId: { in: filas.map((fila) => fila.user.id) },
      month,
      year,
    },
    select: { userId: true, totalIncome: true },
  });
  const pagado = new Map(pagos.map((pago) => [pago.userId, Number(pago.totalIncome)]));
  return filas.map(({ user, totalIncome }) => ({
    user,
    pagado: pagado.get(user.id) > 0,
    totalGanado: pagado.get(user.id) || totalIncome,
  }));
};

const porApellido = (a, b) =>
  `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, 'es');

const aportes = async (companyId, month, year, actor) => {
  const filas = (await totalGanadoDelMes(companyId, month, year, actor))
    .map(({ user, pagado, totalGanado }) => ({
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      pagado,
      ...cargas.calcularAportes(totalGanado),
    }))
    .sort(porApellido);
  return {
    month,
    year,
    porcentajes: { laborales: cargas.APORTES_LABORALES, patronales: cargas.APORTES_PATRONALES },
    porcentajeLaboral: cargas.PORCENTAJE_LABORAL,
    porcentajePatronal: cargas.PORCENTAJE_PATRONAL,
    empleados: filas,
  };
};

const aguinaldo = async (companyId, year, actor) => {
  const meses = await Promise.all(
    cargas.MESES_BASE.map((mes) => totalGanadoDelMes(companyId, mes, year, actor))
  );
  const usuarios = meses[0].map((fila) => fila.user);
  const ingresos = new Map(
    (
      await prisma.user.findMany({
        where: { ...scope('user', companyId), id: { in: usuarios.map((u) => u.id) } },
        select: { id: true, hireDate: true },
      })
    ).map((u) => [u.id, u.hireDate ? u.hireDate.toISOString().slice(0, 10) : null])
  );

  const empleados = usuarios
    .map((user) => {
      const ingreso = ingresos.get(user.id) ?? null;
      const delUsuario = meses.map((filas, i) => {
        const fila = filas.find((f) => f.user.id === user.id);
        return {
          mes: cargas.MESES_BASE[i],
          totalGanado: fila?.totalGanado ?? 0,
          pagado: Boolean(fila?.pagado),
        };
      });
      return {
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        ingreso,
        meses: delUsuario,
        bonoAntiguedad: cargas.tieneBonoDeAntiguedad(ingreso, year),
        ...cargas.calcularAguinaldo({
          ingreso,
          anio: year,
          meses: delUsuario,
          esObrero: user.staffCategory !== 'ADMINISTRATIVO',
          porDia: isDaily(user.employeeType),
        }),
      };
    })
    .sort(porApellido);
  return { year, empleados };
};

module.exports = { aportes, aguinaldo };
