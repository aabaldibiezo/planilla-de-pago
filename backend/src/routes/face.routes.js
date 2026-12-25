const { Router } = require('express');
const { body, param } = require('express-validator');
const faceController = require('../controllers/face.controller');
const {
  authenticate,
  requireAdmin,
  blockUntilPasswordChanged,
  requireCompanyContext,
  enforceCompanyStatus,
} = require('../middleware/auth');

const router = Router();

router.use(
  authenticate,
  blockUntilPasswordChanged,
  requireCompanyContext,
  enforceCompanyStatus,
  requireAdmin
);

const id = param('id').isInt({ min: 1 }).withMessage('Identificador inválido');
const momento = param('momento').isIn(['entrada', 'salida']).withMessage('Momento inválido');

router.get('/pending', faceController.pendientes);
router.get('/review', faceController.sospechosas);

router.get('/employees/:id/reference', [id], faceController.verReferencia);
router.put(
  '/employees/:id/reference',
  [id, body('photo').notEmpty().withMessage('La foto de referencia es obligatoria')],
  faceController.guardarReferencia
);
router.delete('/employees/:id/reference', [id], faceController.borrarReferencia);
router.get('/employees/:id/last-mark', [id], faceController.ultimaMarcacion);

router.get('/sessions/:id/:momento/photo', [id, momento], faceController.verFotoDeSesion);
router.put(
  '/sessions/:id/:momento',
  [
    id,
    momento,
    body('hayCara').isBoolean({ strict: true }).withMessage('Resultado inválido'),
    body('parecido')
      .if(body('hayCara').equals('true'))
      .isFloat({ min: -1, max: 1.001 })
      .withMessage('Resultado inválido'),
  ],
  faceController.guardarResultado
);

module.exports = router;
