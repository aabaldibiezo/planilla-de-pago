const writeExcelFile = require('write-excel-file/node');
const prisma = require('../lib/prisma');
const { scope } = require('../lib/tenant');
const { hojas, aPaginas } = require('../lib/excel-empresa');
const { seConservaHasta, sePuedenBorrarLosDatos } = require('../lib/subscription');
const photoService = require('./photo.service');
const cloudinary = require('./cloudinary.service');

/**
 * Los datos de una empresa que deja el servicio: se los puede llevar en Excel
 * mientras se conservan y, pasado el plazo, se borran.
 */

const escribirExcel = writeExcelFile.default || writeExcelFile;

/** Excel con todos los datos de la empresa. Es solo para el gerente general. */
const exportar = async (companyId) => {
  const de = (modelo) => scope(modelo, companyId);
  const porFecha = (campo) => [{ [campo]: 'asc' }, { userId: 'asc' }];

  const empresa = await prisma.company.findUnique({ where: { id: companyId } });
  // De a una: son lecturas largas y el servidor comparte pocas conexiones.
  const empleados = await prisma.user.findMany({
    where: de('user'),
    // Sin contraseñas ni datos de la cara: no tienen por qué salir del sistema.
    omit: { password: true, facePhotoUrl: true, facePhotoPublicId: true },
    orderBy: { id: 'asc' },
  });
  const clientes = await prisma.client.findMany({ where: de('client'), orderBy: { id: 'asc' } });
  const contratos = await prisma.contract.findMany({
    where: de('contract'),
    include: { rates: { orderBy: { validFrom: 'asc' } } },
    orderBy: { id: 'asc' },
  });
  const sedes = await prisma.worksite.findMany({ where: de('worksite'), orderBy: { id: 'asc' } });
  const asignaciones = await prisma.worksiteAssignment.findMany({
    where: { ...de('worksiteAssignment'), isActive: true },
    orderBy: [{ userId: 'asc' }, { dayOfWeek: 'asc' }],
  });
  const horarios = await prisma.scheduleBlock.findMany({
    where: { ...de('scheduleBlock'), isActive: true },
    orderBy: [{ userId: 'asc' }, { dayOfWeek: 'asc' }, { startTime: 'asc' }],
  });
  const feriados = await prisma.holiday.findMany({
    where: de('holiday'),
    orderBy: { date: 'asc' },
  });
  const asistencias = await prisma.attendance.findMany({
    where: de('attendance'),
    orderBy: porFecha('date'),
  });
  const marcaciones = await prisma.attendanceSession.findMany({
    where: de('attendanceSession'),
    select: {
      userId: true,
      workDate: true,
      clockIn: true,
      clockOut: true,
      workedMinutes: true,
      delayMinutes: true,
      matchedWorksiteId: true,
      capturedLatitude: true,
      capturedLongitude: true,
      registeredManually: true,
      manualReason: true,
    },
    orderBy: porFecha('workDate'),
  });
  const horasExtra = await prisma.overtime.findMany({
    where: de('overtime'),
    orderBy: porFecha('workDate'),
  });
  const compensaciones = await prisma.timeCompensation.findMany({
    where: de('timeCompensation'),
    orderBy: { id: 'asc' },
  });
  const descuentos = await prisma.discount.findMany({
    where: de('discount'),
    orderBy: porFecha('discountDate'),
  });
  const pagos = await prisma.payment.findMany({
    where: de('payment'),
    include: { details: { orderBy: { id: 'asc' } } },
    orderBy: [{ year: 'asc' }, { month: 'asc' }, { userId: 'asc' }],
  });
  const cobros = await prisma.contractCollection.findMany({
    where: de('contractCollection'),
    orderBy: [{ year: 'asc' }, { month: 'asc' }],
  });
  const categorias = await prisma.expenseCategory.findMany({ where: de('expenseCategory') });
  const movimientos = await prisma.statementEntry.findMany({
    where: de('statementEntry'),
    orderBy: [{ year: 'asc' }, { month: 'asc' }, { id: 'asc' }],
  });

  const paginas = aPaginas(
    hojas({
      hoy: new Date(),
      empresa,
      empleados,
      clientes,
      contratos,
      sedes,
      asignaciones,
      horarios,
      feriados,
      asistencias,
      marcaciones,
      horasExtra,
      compensaciones,
      descuentos,
      pagos,
      cobros,
      categorias,
      movimientos,
    })
  );
  return escribirExcel(paginas).toBuffer();
};

/** Fotos y boletas de la empresa guardadas fuera de la base. */
const archivosDe = async (companyId) => {
  const marcaciones = await prisma.attendanceSession.findMany({
    where: scope('attendanceSession', companyId),
    select: {
      photoUrl: true,
      photoPublicId: true,
      clockOutPhotoUrl: true,
      clockOutPhotoPublicId: true,
    },
  });
  const personas = await prisma.user.findMany({
    where: { ...scope('user', companyId), facePhotoPublicId: { not: null } },
    select: { facePhotoUrl: true, facePhotoPublicId: true },
  });
  const pagos = await prisma.payment.findMany({
    where: scope('payment', companyId),
    select: { pdfPath: true, receiptPhotoUrl: true, receiptPhotoPublicId: true },
  });

  const fotos = [
    ...marcaciones.flatMap((m) => [
      { url: m.photoUrl, publicId: m.photoPublicId },
      { url: m.clockOutPhotoUrl, publicId: m.clockOutPhotoPublicId },
    ]),
    ...personas.map((u) => ({ url: u.facePhotoUrl, publicId: u.facePhotoPublicId })),
    ...pagos.map((p) => ({ url: p.receiptPhotoUrl, publicId: p.receiptPhotoPublicId })),
  ].filter((foto) => foto.publicId);

  return { fotos, boletas: pagos.map((p) => p.pdfPath).filter(Boolean) };
};

const borrarArchivos = async ({ fotos, boletas }) => {
  const enLaNube = (url) => /^https?:/i.test(url || '');
  const remotas = fotos.filter((f) => enLaNube(f.url)).map((f) => f.publicId);
  await cloudinary.deleteMany(remotas, 'image');
  await cloudinary.deleteMany(
    boletas.filter(enLaNube).map(cloudinary.publicIdFromUrl).filter(Boolean),
    'raw'
  );
  for (const foto of fotos.filter((f) => !enLaNube(f.url))) await photoService.deletePhoto(foto);
};

/**
 * Borra para siempre los datos de una empresa que dejó el servicio.
 *
 * Solo pasado el plazo prometido y escribiendo el nombre exacto. Quedan la
 * ficha de la empresa (sin datos de contacto) y sus pagos de suscripción, que
 * son la contabilidad del proveedor y no datos del cliente.
 *
 * Las fotos van primero: si fallan, la base sigue entera y se puede repetir.
 */
const borrar = async (companyId, nombreEscrito, actorId) => {
  const id = Number(companyId);
  const empresa = await prisma.company.findUnique({ where: { id } });
  if (!empresa) throw new Error('Empresa no encontrada');
  if (empresa.dataDeletedAt) throw new Error('La empresa ya no tiene datos guardados');
  if (!sePuedenBorrarLosDatos(empresa)) {
    const hasta = seConservaHasta(empresa.nextDueDate).toISOString().slice(0, 10);
    const [anio, mes, dia] = hasta.split('-');
    throw new Error(
      `La empresa todavía no tiene el plazo cumplido: sus datos se conservan hasta el ${dia}/${mes}/${anio}`
    );
  }
  if (String(nombreEscrito || '').trim() !== empresa.name.trim()) {
    throw new Error('Indique el nombre exacto de la empresa para confirmar');
  }

  await borrarArchivos(await archivosDe(id));

  return prisma.$transaction(
    async (tx) => {
      // Se repite la comprobación con la fila tomada: un pago pudo entrar recién.
      await tx.$queryRaw`SELECT "id" FROM "Company" WHERE "id" = ${id} FOR UPDATE`;
      const ahora = await tx.company.findUnique({ where: { id } });
      if (!sePuedenBorrarLosDatos(ahora)) throw new Error('La empresa no tiene el plazo vencido');

      const de = (modelo) => ({ where: scope(modelo, id) });
      await tx.auditLog.deleteMany({
        where: { OR: [{ companyId: id }, { actor: { companyId: id } }] },
      });
      await tx.paymentDetail.deleteMany({ where: { payment: { user: { companyId: id } } } });
      for (const modelo of [
        'discount',
        'payment',
        'timeCompensation',
        'overtime',
        'attendanceSession',
        'attendance',
        'scheduleBlock',
        'worksiteAssignment',
        'worksite',
        'contractCollection',
        'contractRate',
        'contract',
        'client',
        'statementEntry',
        'expenseCategory',
        'holiday',
        'user',
      ]) {
        await tx[modelo].deleteMany(de(modelo));
      }

      return tx.company.update({
        where: { id },
        data: {
          isActive: false,
          dataDeletedAt: new Date(),
          contactEmail: null,
          contactPhone: null,
          taxId: null,
          updatedBy: actorId,
        },
        select: { id: true, name: true, dataDeletedAt: true },
      });
    },
    { maxWait: 20000, timeout: 120000 }
  );
};

module.exports = { exportar, borrar };
