/**
 * Arma las hojas del Excel con todos los datos de una empresa.
 *
 * Las hojas 01 a 11 tienen los mismos nombres, títulos y códigos que la
 * plantilla con la que se carga una empresa nueva, así el archivo que un
 * cliente se lleva sirve también para volver a cargarlo. Las demás son datos
 * que la plantilla no pide.
 *
 * Módulo puro: recibe las filas de la base y devuelve hojas, sin Prisma.
 */

const ZONA = 'America/La_Paz';
const FORMATO_FECHA = 'dd/mm/yyyy';

const siNo = (valor) => (valor ? 'Sí' : 'No');
const codigo = (letra, id) => (id ? `${letra}${String(id).padStart(3, '0')}` : null);
const empleado = (id) => codigo('E', id);
const cliente = (id) => codigo('CL', id);
const contrato = (id) => codigo('C', id);

/** Decimal de Prisma, número o vacío. */
const numero = (valor) => (valor === null || valor === undefined ? null : Number(valor));

const horaLocal = (instante) =>
  instante
    ? new Intl.DateTimeFormat('es-BO', {
        timeZone: ZONA,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(instante)
    : null;

/** Fecha de calendario boliviana de un instante, a medianoche UTC como las @db.Date. */
const fechaLocal = (instante) =>
  instante
    ? new Date(`${new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(instante)}T00:00:00Z`)
    : null;

const nombreDe = (u) => `${u.firstName} ${u.lastName}`.trim();

const hojas = (d) => {
  const nombres = new Map(d.empleados.map((u) => [u.id, nombreDe(u)]));
  const sedes = new Map(d.sedes.map((s) => [s.id, s.name]));
  const categorias = new Map(d.categorias.map((c) => [c.id, c.name]));
  const hoy = d.hoy;
  const vigente = (c) => {
    const montos = [...c.rates].sort((a, b) => a.validFrom - b.validFrom);
    return montos.filter((r) => r.validFrom <= hoy).at(-1) || montos[0] || null;
  };

  return [
    {
      nombre: '01 Empresa',
      nota: 'Datos de la empresa.',
      titulos: [
        'Nombre de la empresa *',
        'NIT',
        'Email de contacto',
        'Teléfono de contacto',
        'Factor día extra (2 = pago doble)',
      ],
      filas: [
        [
          d.empresa.name,
          d.empresa.taxId,
          d.empresa.contactEmail,
          d.empresa.contactPhone,
          numero(d.empresa.extraDayFactor),
        ],
      ],
    },
    {
      nombre: '02 Empleados',
      nota: "Un empleado por fila. El 'Código' identifica a la persona en las demás hojas.",
      titulos: [
        'Código *',
        'Nombres *',
        'Apellidos *',
        'Email',
        'Celular (8 dígitos)',
        'Rol *',
        '¿Dueño? *',
        '¿Encargado de sede? *',
        'Tipo *',
        'Categoría *',
        'Salario mensual Bs. (si es FIJO)',
        'Pago por día Bs. (si es TEMPORAL)',
        'Horas mensuales',
        'Hora de ingreso (HH:MM)',
        'Tipo de horario *',
        'Activo *',
      ],
      filas: d.empleados.map((u) => [
        empleado(u.id),
        u.firstName,
        u.lastName,
        u.email,
        u.phone,
        u.role,
        siNo(u.isOwner),
        siNo(u.isSiteManager),
        u.employeeType,
        u.staffCategory,
        numero(u.monthlySalary),
        numero(u.dailyWage),
        numero(u.monthlyHours),
        u.scheduledEntryTime,
        u.scheduleType,
        siNo(u.isActive),
      ]),
    },
    {
      nombre: '03 Clientes',
      nota: "A quién se le presta servicio. El 'Código' se usa en la hoja de Contratos.",
      titulos: [
        'Código *',
        'Nombre *',
        'NIT',
        'Nombre de contacto',
        'Teléfono',
        'Email',
        'Notas',
        'Activo *',
      ],
      filas: d.clientes.map((c) => [
        cliente(c.id),
        c.name,
        c.taxId,
        c.contactName,
        c.contactPhone,
        c.contactEmail,
        c.notes,
        siNo(c.isActive),
      ]),
    },
    {
      nombre: '04 Contratos',
      nota: 'Acuerdos con cada cliente y el monto mensual vigente (en Bs.).',
      titulos: [
        'Código *',
        'Cliente (código) *',
        'Nombre del contrato *',
        'Referencia (papel)',
        'Modalidad *',
        'Fecha inicio',
        'Fecha fin',
        'Día de cobro (1-31) *',
        'Monto mensual Bs. *',
        'Monto vigente desde *',
        'Activo *',
      ],
      filas: d.contratos.map((c) => [
        contrato(c.id),
        cliente(c.clientId),
        c.name,
        c.reference,
        c.paymentTerms,
        c.startDate,
        c.endDate,
        c.billingDay,
        numero(vigente(c)?.amount),
        vigente(c)?.validFrom,
        siNo(c.isActive),
      ]),
    },
    {
      nombre: '05 Asignaciones',
      nota: 'Qué empleado trabaja en qué sede.',
      titulos: [
        'Empleado (código) *',
        'Sede (nombre) *',
        'Día de semana (0=Dom..6=Sáb)',
        'Fecha puntual (si no es recurrente)',
        'Hora inicio (HH:MM)',
        'Hora fin (HH:MM)',
        'Vigente desde *',
        'Vigente hasta',
      ],
      filas: d.asignaciones.map((a) => [
        empleado(a.userId),
        sedes.get(a.worksiteId),
        a.dayOfWeek,
        a.specificDate,
        a.startTime,
        a.endTime,
        a.validFrom,
        a.validUntil,
      ]),
    },
    {
      nombre: '06 Feriados',
      nota: 'Feriados propios de la empresa. Los nacionales los calcula el sistema.',
      titulos: ['Fecha *', 'Nombre *'],
      filas: d.feriados.map((f) => [f.date, f.name]),
    },
    {
      nombre: '07 Asistencia',
      nota: 'Una fila por empleado y por día. Horas en formato HH:MM (24h).',
      titulos: [
        'Empleado (código) *',
        'Fecha *',
        'Hora ingreso programada (HH:MM)',
        'Hora ingreso real (HH:MM) *',
        'Hora salida real (HH:MM)',
        'Horas trabajadas',
        'Notas',
      ],
      filas: d.asistencias.map((a) => [
        empleado(a.userId),
        a.date,
        a.scheduledEntry,
        a.actualEntry,
        a.actualExit,
        numero(a.hoursWorked),
        a.notes,
      ]),
    },
    {
      nombre: '08 Horas Extra',
      nota: 'Horas extra registradas.',
      titulos: [
        'Empleado (código) *',
        'Fecha *',
        'Hora inicio (HH:MM)',
        'Hora fin (HH:MM)',
        'Horas *',
        'Motivo *',
        'Modo de pago *',
        'Multiplicador',
        'Monto fijo Bs. (si aplica)',
        'Estado *',
      ],
      filas: d.horasExtra.map((h) => [
        empleado(h.userId),
        h.workDate,
        h.startTime,
        h.endTime,
        numero(h.hours),
        h.reason,
        h.paymentMode,
        numero(h.multiplier),
        numero(h.fixedAmount),
        h.status,
      ]),
    },
    {
      nombre: '09 Descuentos',
      nota: 'Anticipos, préstamos, daños y otros descuentos.',
      titulos: [
        'Empleado (código) *',
        'Fecha *',
        'Tipo *',
        'Monto Bs. *',
        'Descripción *',
        'Referencia de documento',
        'Estado *',
      ],
      filas: d.descuentos.map((x) => [
        empleado(x.userId),
        x.discountDate,
        x.type,
        numero(x.amount),
        x.description,
        x.documentReference,
        x.status,
      ]),
    },
    {
      nombre: '10 Cobros Contratos',
      nota: 'Lo que se cobró a cada cliente, por mes.',
      titulos: [
        'Contrato (código) *',
        'Mes (1-12) *',
        'Año *',
        'Monto Bs. *',
        'Fecha de cobro',
        'Notas',
      ],
      filas: d.cobros.map((c) => [
        contrato(c.contractId),
        c.month,
        c.year,
        numero(c.amount),
        c.collectedOn,
        c.notes,
      ]),
    },
    {
      nombre: '11 Ingresos y Gastos',
      nota: 'Gastos e ingresos fuera de contrato, por mes.',
      titulos: [
        'Mes (1-12) *',
        'Año *',
        'Tipo *',
        'Categoría (si es gasto)',
        'Descripción *',
        'Monto Bs. *',
        'Fecha (opcional)',
      ],
      filas: d.movimientos.map((m) => [
        m.month,
        m.year,
        m.type,
        categorias.get(m.categoryId),
        m.description,
        numero(m.amount),
        m.occurredOn,
      ]),
    },
    {
      nombre: '12 Sedes',
      nota: 'Lugares de trabajo.',
      titulos: [
        'Nombre',
        'Dirección',
        'Latitud',
        'Longitud',
        'Radio (metros)',
        'Contrato (código)',
        'Notas',
        'Activa',
      ],
      filas: d.sedes.map((s) => [
        s.name,
        s.address,
        numero(s.latitude),
        numero(s.longitude),
        s.radiusMeters,
        contrato(s.contractId),
        s.notes,
        siNo(s.isActive),
      ]),
    },
    {
      nombre: '13 Horarios',
      nota: 'Horario semanal de cada empleado.',
      titulos: [
        'Empleado (código)',
        'Empleado',
        'Día de semana (0=Dom..6=Sáb)',
        'Hora inicio',
        'Hora fin',
      ],
      filas: d.horarios.map((h) => [
        empleado(h.userId),
        nombres.get(h.userId),
        h.dayOfWeek,
        h.startTime,
        h.endTime,
      ]),
    },
    {
      nombre: '14 Sueldos pagados',
      nota: 'Pagos de nómina registrados (en Bs.).',
      titulos: [
        'Empleado (código)',
        'Empleado',
        'Mes',
        'Año',
        'Sueldo mensual',
        'Horas trabajadas',
        'Minutos de retraso',
        'Horas extra Bs.',
        'Total ganado',
        'Total descuentos',
        'Líquido pagado',
        'Fecha de pago',
      ],
      filas: d.pagos.map((p) => [
        empleado(p.userId),
        nombres.get(p.userId),
        p.month,
        p.year,
        numero(p.monthlySalary),
        numero(p.totalHours),
        p.totalDelayMinutes,
        numero(p.overtimeAmount),
        numero(p.totalIncome),
        numero(p.totalDiscounts),
        numero(p.netPay),
        fechaLocal(p.paidAt),
      ]),
    },
    {
      nombre: '15 Detalle de sueldos',
      nota: 'Cada ingreso y descuento de los sueldos pagados (en Bs.).',
      titulos: [
        'Empleado (código)',
        'Mes',
        'Año',
        'Tipo',
        'Concepto',
        'Cantidad',
        'Tarifa',
        'Monto',
      ],
      filas: d.pagos.flatMap((p) =>
        p.details.map((x) => [
          empleado(p.userId),
          p.month,
          p.year,
          x.type,
          x.description,
          numero(x.quantity),
          numero(x.rate),
          numero(x.amount),
        ])
      ),
    },
    {
      nombre: '16 Marcaciones',
      nota: 'Cada entrada y salida, con su ubicación. Las fotos no se incluyen.',
      titulos: [
        'Empleado (código)',
        'Empleado',
        'Fecha',
        'Entrada',
        'Salida',
        'Minutos trabajados',
        'Minutos de retraso',
        'Sede',
        'Latitud de entrada',
        'Longitud de entrada',
        'Registrada a mano',
        'Motivo',
      ],
      filas: d.marcaciones.map((m) => [
        empleado(m.userId),
        nombres.get(m.userId),
        m.workDate,
        horaLocal(m.clockIn),
        horaLocal(m.clockOut),
        m.workedMinutes,
        m.delayMinutes,
        sedes.get(m.matchedWorksiteId),
        numero(m.capturedLatitude),
        numero(m.capturedLongitude),
        siNo(m.registeredManually),
        m.manualReason,
      ]),
    },
    {
      nombre: '17 Montos de contratos',
      nota: 'Historial de precios de cada contrato (en Bs.).',
      titulos: ['Contrato (código)', 'Monto mensual', 'Vigente desde', 'Notas'],
      filas: d.contratos.flatMap((c) =>
        c.rates.map((r) => [contrato(c.id), numero(r.amount), r.validFrom, r.notes])
      ),
    },
    {
      nombre: '18 Horas a favor',
      nota: 'Tiempo libre generado por horas extra.',
      titulos: [
        'Empleado (código)',
        'Horas generadas',
        'Horas usadas',
        'Horas disponibles',
        'Motivo',
        'Estado',
      ],
      filas: d.compensaciones.map((c) => [
        empleado(c.userId),
        numero(c.generatedHours),
        numero(c.usedHours),
        numero(c.remainingHours),
        c.reason,
        c.status,
      ]),
    },
  ];
};

const celda = (valor) => {
  if (valor === null || valor === undefined || valor === '') return null;
  if (valor instanceof Date) return { value: valor, type: Date, format: FORMATO_FECHA };
  if (typeof valor === 'number') return { value: valor, type: Number };
  // Texto siempre como texto: un nombre que empiece con "=" no es una fórmula.
  // Excel no acepta más de 32.767 caracteres por celda.
  return { value: String(valor).slice(0, 32000), type: String };
};

/** Fila 1 la explicación, fila 2 los títulos y desde la 3 los datos, como la plantilla. */
const aPaginas = (lista) =>
  lista.map(({ nombre, nota, titulos, filas }) => ({
    sheet: nombre,
    stickyRowsCount: 2,
    columns: titulos.map((titulo) => ({ width: Math.min(36, Math.max(13, titulo.length + 2)) })),
    data: [
      [{ value: nota, type: String, fontStyle: 'italic', textColor: '#64748b' }],
      titulos.map((titulo) => ({
        value: titulo,
        type: String,
        fontWeight: 'bold',
        textColor: '#ffffff',
        backgroundColor: '#1e4e8c',
      })),
      ...filas.map((fila) => fila.map(celda)),
    ],
  }));

module.exports = { hojas, aPaginas, horaLocal, fechaLocal };
