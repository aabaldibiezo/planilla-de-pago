/**
 * Qué significa el resultado de comparar dos caras.
 *
 * Módulo puro: se puede probar sin servidor ni base de datos.
 */

/**
 * Parecido mínimo (de -1 a 1) para dar por buena la foto. Por debajo no se
 * bloquea nada: la marcación queda para que una persona mire las dos fotos.
 */
const PARECIDO_MINIMO = 0.3;

const estadoDeCara = ({ hayCara, parecido }) => {
  if (!hayCara) return 'NO_FACE';
  return Number(parecido) >= PARECIDO_MINIMO ? 'MATCH' : 'MISMATCH';
};

/**
 * Estado de revisión después de comparar una foto. Una diferencia nueva vuelve
 * a pedir revisión aunque la otra foto del día ya se hubiera aceptado; lo que
 * alguien rechazó no cambia solo.
 */
const revisionTrasComparar = (actual, estadoCara) =>
  estadoCara === 'MATCH' || actual === 'REJECTED' ? actual : 'PENDING';

module.exports = { PARECIDO_MINIMO, estadoDeCara, revisionTrasComparar };
