const { validationResult } = require('express-validator');
const faceService = require('../services/face.service');
const auditService = require('../services/audit.service');

/** Validación y errores comunes a todas las rutas de reconocimiento facial. */
const responder = (accion) => async (req, res, next) => {
  try {
    const errores = validationResult(req);
    if (!errores.isEmpty()) {
      return res.status(400).json({ success: false, error: errores.array()[0].msg });
    }
    return await accion(req, res);
  } catch (error) {
    if (error.name === 'AdminAccessError') {
      return res.status(403).json({ success: false, error: error.message, code: error.code });
    }
    if (/^La foto|no es una imagen/.test(error.message)) error.statusCode = 400;
    return next(error);
  }
};

const enviarDatos = (consulta) =>
  responder(async (req, res) => res.json({ success: true, data: await consulta(req) }));

const enviarFoto = (consulta) =>
  responder(async (req, res) => {
    const { buffer, mime } = await consulta(req);
    // Son caras: el navegador no debe dejarlas guardadas en la PC.
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', mime);
    return res.send(buffer);
  });

const registrar = (req, action, userId) =>
  auditService.record(req, { action, entity: 'User', entityId: userId, employeeId: userId });

const guardarReferencia = enviarDatos(async (req) => {
  const data = await faceService.guardarReferencia(req.user, req.params.id, req.body);
  await registrar(req, 'SAVE_FACE_PHOTO', data.id);
  return data;
});

const borrarReferencia = enviarDatos(async (req) => {
  const data = await faceService.borrarReferencia(req.user, req.params.id);
  await registrar(req, 'DELETE_FACE_PHOTO', data.id);
  return data;
});

module.exports = {
  guardarReferencia,
  borrarReferencia,
  verReferencia: enviarFoto((req) => faceService.verReferencia(req.user, req.params.id)),
  verFotoDeSesion: enviarFoto((req) =>
    faceService.verFotoDeSesion(req.user, req.params.id, req.params.momento)
  ),
  ultimaMarcacion: enviarDatos((req) => faceService.ultimaMarcacion(req.user, req.params.id)),
  pendientes: enviarDatos((req) => faceService.pendientes(req.user)),
  sospechosas: enviarDatos((req) => faceService.sospechosas(req.user)),
  guardarResultado: enviarDatos((req) =>
    faceService.guardarResultado(req.user, req.params.id, req.params.momento, req.body)
  ),
};
