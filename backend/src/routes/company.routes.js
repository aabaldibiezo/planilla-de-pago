const { Router } = require('express');
const controller = require('../controllers/company.controller');
const {
  authenticate,
  requireAdmin,
  blockUntilPasswordChanged,
  requireCompanyContext,
  enforceCompanyStatus,
} = require('../middleware/auth');

const router = Router();

// Son lecturas: con la suscripción vencida siguen disponibles, que es justo
// cuando el cliente necesita llevarse sus datos.
router.use(
  authenticate,
  blockUntilPasswordChanged,
  requireCompanyContext,
  enforceCompanyStatus,
  requireAdmin
);

router.get('/status', controller.status);
router.get('/export', controller.exportar);

module.exports = router;
