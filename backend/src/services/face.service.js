const prisma = require('../lib/prisma');
const photoService = require('./photo.service');
const { scope } = require('../lib/tenant');
const { assertPuedeGestionar, filtroDeVisibles } = require('../lib/admin-access');
const { estadoDeCara, revisionTrasComparar } = require('../lib/caras');

/**
 * Reconocimiento facial de las marcaciones.
 *
 * La comparación la hace el navegador del administrador (ver
 * `frontend/public/js/caras.js`): es gratis, las fotos no van a terceros y no
 * entraría en la memoria del servidor. Acá se guardan la foto de referencia y
 * el resultado. Una diferencia nunca bloquea una marcación.
 */

const CAMPOS = {
  entrada: { foto: 'photoUrl', estado: 'faceStatus', parecido: 'faceScore' },
  salida: {
    foto: 'clockOutPhotoUrl',
    estado: 'clockOutFaceStatus',
    parecido: 'clockOutFaceScore',
  },
};

/** Marcaciones que se comparan por vez, para no agotar el límite de pedidos. */
const POR_TANDA = 40;
const DIAS_A_COMPARAR = 31;

const error = (mensaje, statusCode) => Object.assign(new Error(mensaje), { statusCode });

const buscarEmpleado = async (actor, userId) => {
  const empleado = await prisma.user.findFirst({
    where: { id: Number(userId), ...scope('user', actor.companyId) },
  });
  if (!empleado) throw error('Empleado no encontrado', 404);
  assertPuedeGestionar(actor, empleado);
  return empleado;
};

const guardarReferencia = async (actor, userId, { photo, consent }) => {
  if (consent !== true) {
    throw error('Confirme que el empleado dio su consentimiento por escrito', 400);
  }
  const empleado = await buscarEmpleado(actor, userId);
  const archivo = await photoService.storeFacePhoto(photo, { userId: empleado.id });
  const ahora = new Date();
  await prisma.user.update({
    where: { id: empleado.id },
    data: {
      facePhotoUrl: archivo.url,
      facePhotoPublicId: archivo.publicId,
      facePhotoAt: ahora,
      // Al cambiar solo la foto se conserva la fecha del primer consentimiento.
      faceConsentAt: empleado.faceConsentAt || ahora,
      faceConsentBy: empleado.faceConsentBy || actor.id,
    },
  });
  await borrarArchivo(empleado);
  return { id: empleado.id, facePhotoAt: ahora };
};

/** Si el archivo viejo no se puede borrar, el cambio ya hecho sigue valiendo. */
const borrarArchivo = (empleado) =>
  photoService
    .deletePhoto({ url: empleado.facePhotoUrl, publicId: empleado.facePhotoPublicId })
    .catch((e) => console.error('No se pudo borrar una foto de referencia:', e.message));

/** El empleado retiró su consentimiento: no se guarda más su cara ni se compara. */
const borrarReferencia = async (actor, userId) => {
  const empleado = await buscarEmpleado(actor, userId);
  if (!empleado.facePhotoUrl) throw error('Ese empleado no tiene foto de referencia', 404);
  // Primero el archivo: si falla, se avisa en vez de decir que se borró.
  await photoService.deletePhoto({
    url: empleado.facePhotoUrl,
    publicId: empleado.facePhotoPublicId,
  });
  await prisma.user.update({
    where: { id: empleado.id },
    data: {
      facePhotoUrl: null,
      facePhotoPublicId: null,
      facePhotoAt: null,
      faceConsentAt: null,
      faceConsentBy: null,
    },
  });
  return { id: empleado.id };
};

const abrirFoto = async (url, mensaje) => {
  const foto = url && (await photoService.readPhoto(url));
  if (!foto) throw error(mensaje, 404);
  return foto;
};

const verReferencia = async (actor, userId) =>
  abrirFoto(
    (await buscarEmpleado(actor, userId)).facePhotoUrl,
    'Ese empleado no tiene foto de referencia'
  );

const buscarSesion = async (actor, sessionId) => {
  const sesion = await prisma.attendanceSession.findFirst({
    where: {
      id: Number(sessionId),
      ...scope('attendanceSession', actor.companyId),
      AND: { user: filtroDeVisibles(actor) },
    },
    include: { user: { select: { facePhotoUrl: true } } },
  });
  if (!sesion) throw error('Marcación no encontrada', 404);
  return sesion;
};

const verFotoDeSesion = async (actor, sessionId, momento) =>
  abrirFoto(
    (await buscarSesion(actor, sessionId))[CAMPOS[momento].foto],
    'Esa marcación no tiene foto'
  );

/** Última marcación con foto: sirve para no tener que juntar fotos aparte. */
const ultimaMarcacion = async (actor, userId) => {
  const empleado = await buscarEmpleado(actor, userId);
  return prisma.attendanceSession.findFirst({
    where: { userId: empleado.id, photoUrl: { not: null } },
    orderBy: { clockIn: 'desc' },
    select: { id: true, clockIn: true },
  });
};

/** Fotos que todavía no se compararon, de empleados con referencia. */
const pendientes = async (actor) => {
  const desde = new Date(Date.now() - DIAS_A_COMPARAR * 24 * 60 * 60 * 1000);
  const sesiones = await prisma.attendanceSession.findMany({
    where: {
      ...scope('attendanceSession', actor.companyId),
      clockIn: { gte: desde },
      AND: { user: { ...filtroDeVisibles(actor), facePhotoUrl: { not: null } } },
      OR: Object.values(CAMPOS).map((c) => ({ [c.foto]: { not: null }, [c.estado]: null })),
    },
    include: { user: { select: { facePhotoAt: true, faceConsentAt: true } } },
    orderBy: { clockIn: 'desc' },
    take: POR_TANDA,
  });
  return sesiones
    .flatMap((s) =>
      Object.entries(CAMPOS)
        .filter(([, c]) => s[c.foto] && !s[c.estado])
        .map(([momento]) => ({
          sessionId: s.id,
          momento,
          userId: s.userId,
          referencia: s.user.facePhotoAt,
        }))
    )
    .slice(0, POR_TANDA);
};

const guardarResultado = async (actor, sessionId, momento, { hayCara, parecido }) => {
  const sesion = await buscarSesion(actor, sessionId);
  const campos = CAMPOS[momento];
  if (!sesion[campos.foto]) throw error('Esa marcación no tiene foto', 404);
  if (!sesion.user.facePhotoUrl) throw error('Ese empleado no tiene foto de referencia', 404);
  // Dos oficinas con el panel abierto pueden comparar la misma foto: vale la primera.
  if (sesion[campos.estado]) return { id: sesion.id, estado: sesion[campos.estado] };

  const estado = estadoDeCara({ hayCara, parecido });
  await prisma.attendanceSession.update({
    where: { id: sesion.id },
    data: {
      [campos.estado]: estado,
      [campos.parecido]: hayCara ? Number(parecido) : null,
      reviewStatus: revisionTrasComparar(sesion.reviewStatus, estado),
    },
  });
  return { id: sesion.id, estado };
};

/** Marcaciones que una persona tiene que mirar. */
const sospechosas = (actor) =>
  prisma.attendanceSession.findMany({
    where: {
      ...scope('attendanceSession', actor.companyId),
      AND: { user: filtroDeVisibles(actor) },
      reviewStatus: 'PENDING',
    },
    select: {
      id: true,
      userId: true,
      workDate: true,
      clockIn: true,
      clockOut: true,
      faceStatus: true,
      clockOutFaceStatus: true,
      user: { select: { firstName: true, lastName: true, facePhotoAt: true } },
      matchedWorksite: { select: { name: true } },
    },
    orderBy: { clockIn: 'desc' },
    take: 100,
  });

module.exports = {
  guardarReferencia,
  borrarReferencia,
  verReferencia,
  verFotoDeSesion,
  ultimaMarcacion,
  pendientes,
  guardarResultado,
  sospechosas,
};
