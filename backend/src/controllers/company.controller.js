const datosEmpresa = require('../services/datos-empresa.service');
const { esDueno } = require('../lib/admin-access');
const { seConservaHasta } = require('../lib/subscription');

/** Estado de la suscripción, para avisar en el panel antes de que se pierda algo. */
exports.status = (req, res) => {
  const vencida = req.company.status === 'READ_ONLY';
  res.json({
    success: true,
    data: {
      vencida,
      conservaHasta: vencida ? seConservaHasta(req.company.nextDueDate) : null,
      puedeDescargar: esDueno(req.user),
    },
  });
};

exports.exportar = async (req, res, next) => {
  try {
    if (!esDueno(req.user)) {
      return res.status(403).json({
        success: false,
        error: 'Solo el gerente general puede descargar los datos de la empresa',
      });
    }
    const archivo = await datosEmpresa.exportar(req.user.companyId);
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="datos-empresa.xlsx"',
      'Cache-Control': 'no-store',
    });
    return res.send(archivo);
  } catch (error) {
    return next(error);
  }
};
