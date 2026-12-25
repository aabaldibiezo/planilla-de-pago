const prisma = require('./prisma');
const { normalizeEmail } = require('./contact');

/**
 * Busca una cuenta por su correo sin distinguir mayúsculas.
 *
 * Los correos nuevos se guardan en minúsculas, pero hay cuentas anteriores
 * guardadas tal como se escribieron. Si por eso hubiera dos que solo difieren
 * en mayúsculas, gana la que coincide exactamente.
 */
const findUserByEmail = async (email, args = {}) => {
  const escrito = String(email || '').trim();
  const buscado = normalizeEmail(escrito);
  if (!buscado) return null;

  const candidatos = await prisma.user.findMany({
    where: {
      // La comparación sin mayúsculas usa ILIKE: `_` y `%` serían comodines.
      email: { equals: buscado.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' },
    },
    orderBy: { id: 'asc' },
    ...args,
  });
  const iguales = candidatos.filter((u) => normalizeEmail(u.email) === buscado);
  return iguales.find((u) => u.email === escrito) || iguales[0] || null;
};

module.exports = { findUserByEmail };
