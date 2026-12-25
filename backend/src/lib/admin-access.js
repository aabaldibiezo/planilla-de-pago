/**
 * Quién puede ver y gestionar cuentas dentro de una empresa.
 *
 * - El gerente general (dueño, `isOwner`) es la cuenta que crea el súper
 *   administrador. Ve y gestiona a todos, incluidos los administradores.
 * - Un administrador común ve y gestiona solo al personal (EMPLOYEE) y su
 *   propia cuenta. No ve a los demás administradores.
 * - La cuenta del gerente general no se puede desactivar ni quitarle el rol
 *   desde el panel de la empresa; eso queda para el súper administrador.
 *
 * Módulo puro, sin Prisma: se puede probar sin base de datos.
 */

class AdminAccessError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AdminAccessError';
    this.code = 'ADMIN_ACCESS_DENIED';
  }
}

const esDueno = (actor) => Boolean(actor && actor.role === 'ADMIN' && actor.isOwner);

/** Filtro de listado: qué usuarios de su empresa puede ver quien consulta. */
const filtroDeVisibles = (actor) => {
  if (esDueno(actor)) return {};
  if (actor && actor.role === 'ADMIN') {
    return { OR: [{ role: 'EMPLOYEE' }, { id: actor.id }] };
  }
  return { id: actor ? actor.id : -1 };
};

/** ¿Puede crear una cuenta con este rol? */
const assertPuedeCrear = (actor, rol = 'EMPLOYEE') => {
  if (rol === 'ADMIN' && !esDueno(actor)) {
    throw new AdminAccessError('Solo el gerente general puede crear administradores');
  }
};

/** Lo que define cuánto cobra una persona. */
const CAMPOS_DE_PAGO = ['monthlySalary', 'monthlyHours', 'dailyWage'];

const soloFecha = (valor) => (valor ? new Date(valor).toISOString().slice(0, 10) : null);

const cambiaSuPago = (objetivo, cambios) =>
  CAMPOS_DE_PAGO.some(
    (campo) => cambios[campo] !== undefined && Number(cambios[campo]) !== Number(objetivo[campo])
  ) ||
  (cambios.employeeType !== undefined && cambios.employeeType !== objetivo.employeeType) ||
  // Define cuánto aguinaldo le toca.
  (cambios.hireDate !== undefined && soloFecha(cambios.hireDate) !== soloFecha(objetivo.hireDate));

/**
 * ¿Puede modificar a `objetivo`? `cambios` es lo que se quiere guardar.
 * `accion` distingue editar de desactivar o restablecer la contraseña.
 */
const assertPuedeGestionar = (actor, objetivo, { accion = 'editar', cambios = {} } = {}) => {
  const esElMismo = actor && objetivo && actor.id === objetivo.id;
  // Guardar "inactivo" desde la edición es lo mismo que desactivar.
  const desactiva = accion === 'desactivar' || cambios.isActive === false;

  if (objetivo.isOwner) {
    if (desactiva) {
      throw new AdminAccessError('La cuenta del gerente general no se puede desactivar');
    }
    if (cambios.role && cambios.role !== 'ADMIN') {
      throw new AdminAccessError('El gerente general no puede dejar de ser administrador');
    }
    if (!esElMismo) {
      throw new AdminAccessError('Solo el gerente general puede modificar su propia cuenta');
    }
    return;
  }

  // Tocar a un administrador, o convertir a alguien en uno, es cosa del dueño.
  const involucraAdmin = objetivo.role === 'ADMIN' || cambios.role === 'ADMIN';
  if (involucraAdmin && !esDueno(actor) && !esElMismo) {
    throw new AdminAccessError('Solo el gerente general puede gestionar a los administradores');
  }
  if (esElMismo && cambios.role === 'ADMIN' && objetivo.role !== 'ADMIN') {
    throw new AdminAccessError('Solo el gerente general puede crear administradores');
  }
  if (esElMismo && desactiva) {
    throw new AdminAccessError('No puede desactivar su propia cuenta');
  }
  // A los administrativos los paga el gerente general: nadie fija lo que él
  // mismo cobra, ni deja de ser administrador por su cuenta.
  if (esElMismo && objetivo.role === 'ADMIN') {
    if (cambiaSuPago(objetivo, cambios)) {
      throw new AdminAccessError('Solo el gerente general puede cambiar su sueldo o su fecha de ingreso');
    }
    if (cambios.role && cambios.role !== 'ADMIN') {
      throw new AdminAccessError('Solo el gerente general puede cambiar su puesto');
    }
  }
};

// --------------- Planilla ---------------
//
// Al gerente general no lo paga el sistema. A los administrativos los paga
// solo el gerente general. Los administrativos pagan al personal (operativos,
// encargados y temporales) y no ven la planilla de otros administrativos.

/** Filtro de usuarios que entran en la planilla de quien consulta. */
const filtroPlanilla = (actor) =>
  esDueno(actor) ? { role: { in: ['EMPLOYEE', 'ADMIN'] }, isOwner: false } : { role: 'EMPLOYEE' };

/** ¿Puede ver o registrar el pago de `persona`? */
const assertPuedePagarA = (actor, persona) => {
  if (persona.isOwner) {
    throw new AdminAccessError('El gerente general no figura en la planilla');
  }
  if (persona.role === 'ADMIN' && !esDueno(actor)) {
    throw new AdminAccessError('Solo el gerente general paga a los administrativos');
  }
  if (persona.role !== 'ADMIN' && persona.role !== 'EMPLOYEE') {
    throw new AdminAccessError('Esta cuenta no figura en la planilla');
  }
};

/** ¿Puede ver la boleta de `persona`? Su propia boleta siempre. */
const puedeVerBoletaDe = (actor, persona) => {
  if (!actor || !persona) return false;
  if (actor.id === persona.id) return true;
  if (actor.role !== 'ADMIN') return false;
  return persona.role !== 'ADMIN' || esDueno(actor);
};

// --------------- Acceso por canal ---------------

/** Panel web: gerente general y administrativos. El personal usa la app. */
const puedeEntrarAlPanelWeb = (usuario) => usuario.role === 'ADMIN' || usuario.role === 'SUPER_ADMIN';

module.exports = {
  AdminAccessError,
  esDueno,
  filtroDeVisibles,
  assertPuedeCrear,
  assertPuedeGestionar,
  filtroPlanilla,
  assertPuedePagarA,
  puedeVerBoletaDe,
  puedeEntrarAlPanelWeb,
};
