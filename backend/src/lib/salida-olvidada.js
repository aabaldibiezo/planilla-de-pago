/**
 * Entradas que quedaron abiertas porque la persona olvidó marcar la salida.
 *
 * Antes la aplicación ofrecía "Marcar salida" al día siguiente: quedaban 24
 * horas trabajadas o más, y ese día la persona no tenía su entrada.
 */
const HORA = 60 * 60 * 1000;

/** Ningún turno real dura tanto; antes de esto puede seguir trabajando. */
const MAXIMO_ABIERTA = 16 * HORA;
/** Margen después de la hora de salida, para quien se queda haciendo extras. */
const MARGEN_TRAS_TURNO = 6 * HORA;

/** Instante en que terminaba el turno. Bolivia es UTC-4 fijo. */
const finDelTurno = (sesion, bloque) => {
  if (!bloque) return null;
  const dia = new Date(sesion.workDate).toISOString().slice(0, 10);
  const inicio = new Date(`${dia}T${bloque.startTime}:00.000-04:00`);
  const fin = new Date(`${dia}T${bloque.endTime}:00.000-04:00`);
  return fin <= inicio ? new Date(fin.getTime() + 24 * HORA) : fin;
};

/**
 * Si la salida se olvidó, devuelve con qué hora cerrarla: la de su horario, o
 * la de entrada (cero horas) cuando no hay horario con qué estimarla.
 * Devuelve `null` si la persona todavía puede estar trabajando.
 */
const cierrePorOlvido = (sesion, bloque, ahora = new Date()) => {
  if (sesion.clockOut) return null;
  const entrada = new Date(sesion.clockIn);
  const fin = finDelTurno(sesion, bloque);
  const limite = Math.max(
    entrada.getTime() + MAXIMO_ABIERTA,
    fin ? fin.getTime() + MARGEN_TRAS_TURNO : 0
  );
  if (ahora.getTime() < limite) return null;

  const clockOut = fin && fin > entrada ? fin : entrada;
  const hora = new Date(clockOut.getTime() - 4 * HORA).toISOString().slice(11, 16);
  return {
    clockOut,
    hora,
    workedMinutes: Math.round((clockOut - entrada) / 60000),
    nota:
      clockOut > entrada
        ? `Olvidó marcar la salida: se cerró a las ${hora}, según su horario.`
        : 'Olvidó marcar la salida y no tiene horario: se cerró sin horas.',
  };
};

module.exports = { cierrePorOlvido };
