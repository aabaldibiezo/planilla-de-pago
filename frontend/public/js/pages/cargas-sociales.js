/**
 * Aguinaldo y aportes: cálculos de referencia para el gerente y su contador.
 * No cambian la planilla del mes ni registran pagos.
 */
window.CargasSociales = {
    MESES: ['', 'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],

    esc(valor) {
        return window.UI.escapeHtml(valor);
    },

    bs(monto) {
        return window.App.formatCurrency(monto);
    },

    nombre(e) {
        return `${e.lastName} ${e.firstName}`;
    },

    total(filas, campo) {
        return filas.reduce((n, f) => n + (f[campo] || 0), 0);
    },

    /** Excel en español separa columnas con punto y coma y decimales con coma. */
    descargar(archivo, filas) {
        const celda = (v) => {
            if (typeof v === 'number') return v.toFixed(2).replace('.', ',');
            // Un texto que empieza con = + - @ se ejecutaría como fórmula.
            const texto = String(v ?? '').replace(/^([=+\-@\t\r])/, "'$1");
            return `"${texto.replace(/"/g, '""')}"`;
        };
        const csv = '\ufeff' + filas.map((f) => f.map(celda).join(';')).join('\r\n');
        const enlace = document.createElement('a');
        enlace.href = URL.createObjectURL(new window.Blob([csv], { type: 'text/csv;charset=utf-8' }));
        enlace.download = archivo;
        enlace.click();
        setTimeout(() => URL.revokeObjectURL(enlace.href), 1000);
    },

    async pedir(ruta) {
        try {
            return (await window.api.get(ruta)).data;
        } catch (error) {
            window.App.showToast('No se pudo calcular: ' + error.message, 'error');
            return null;
        }
    },

    async abrirAguinaldo(year) {
        const datos = await this.pedir(`/payments/aguinaldo?year=${year}`);
        if (!datos) return;
        const filas = datos.empleados;
        const listos = filas.filter((f) => f.estado === 'OK');
        const faltan = filas.filter((f) => f.estado === 'FALTA_INGRESO').length;
        const sinPagar = listos.some((f) => f.meses.some((m) => !m.pagado));
        const conBono = listos.filter((f) => f.bonoAntiguedad).length;

        const resultado = (f) => {
            if (f.estado === 'OK') {
                return `<strong>${this.bs(f.monto)}</strong>${f.bonoAntiguedad ? ' <span title="Lleva dos años o más: falta sumar el bono de antigüedad">⚠️</span>' : ''}`;
            }
            const textos = {
                FALTA_INGRESO: 'Falta la fecha de ingreso',
                NO_CUMPLE_MINIMO: 'No llega al tiempo mínimo',
                POR_DIA: 'Cobra por día: consulte al contador',
            };
            return `<span class="text-muted text-sm">${textos[f.estado]}</span>`;
        };

        window.App.showModal(
            `Aguinaldo de Navidad ${year}`,
            `
            <p class="text-sm">Promedio de lo ganado en <strong>septiembre, octubre y noviembre</strong>, sin descuentos.
            Quien trabajó menos de un año cobra la parte que le toca.</p>
            ${faltan ? `<p class="text-sm cargas-aviso">⚠️ A ${faltan} ${faltan === 1 ? 'persona le' : 'personas les'} falta la fecha de ingreso. Escríbala en la tabla y se calcula sola.</p>` : ''}
            <div class="table-container cargas-tabla">
                <table class="table">
                    <thead><tr><th>Empleado</th><th>Ingresó el</th><th>Promedio</th><th>Días</th><th>Aguinaldo</th></tr></thead>
                    <tbody>
                        ${
                            filas
                                .map(
                                    (f) => `<tr>
                                        <td>${this.esc(this.nombre(f))}</td>
                                        <td><input type="date" class="form-control" data-ingreso="${f.id}" value="${f.ingreso || ''}" aria-label="Fecha de ingreso de ${this.esc(this.nombre(f))}"></td>
                                        <td>${f.promedio === null ? '-' : this.bs(f.promedio)}</td>
                                        <td>${f.dias ?? '-'}</td>
                                        <td>${resultado(f)}</td>
                                    </tr>`
                                )
                                .join('') || '<tr><td colspan="5" class="text-center text-muted">No hay empleados activos.</td></tr>'
                        }
                    </tbody>
                </table>
            </div>
            <div class="flex-between mt-3 flex-wrap gap-2">
                <strong>Total: ${this.bs(this.total(listos, 'monto'))}</strong>
                <button type="button" class="btn-secondary" id="cargas-descargar">⬇️ Descargar para Excel</button>
            </div>
            <ul class="text-muted text-sm cargas-notas">
                <li>Es un cálculo de referencia: confírmelo con su contador antes de pagar.</li>
                <li>Se paga hasta el 20 de diciembre. Si se atrasa, la ley manda pagar el doble.</li>
                ${sinPagar ? '<li>Hay meses sin planilla pagada en el sistema: ahí se usó el sueldo actual.</li>' : ''}
                ${conBono ? `<li>⚠️ ${conBono} con dos años o más de trabajo: falta sumar su bono de antigüedad, que el sistema no calcula.</li>` : ''}
                <li>No incluye a quienes ya se retiraron este año. También puede corresponderles una parte.</li>
            </ul>`
        );

        document.querySelectorAll('[data-ingreso]').forEach((campo) =>
            campo.addEventListener('change', async () => {
                if (campo.value && campo.value < '1950-01-01') return; // todavía escribe el año
                try {
                    await window.api.put(`/users/${campo.dataset.ingreso}`, { hireDate: campo.value || null });
                    window.App.showToast('Fecha de ingreso guardada.', 'success');
                    const tabla = document.querySelector('.cargas-tabla');
                    const altura = tabla?.scrollTop || 0;
                    await this.abrirAguinaldo(year);
                    const nueva = document.querySelector('.cargas-tabla');
                    if (nueva) nueva.scrollTop = altura;
                } catch (error) {
                    window.App.showToast(error.message, 'error');
                }
            })
        );
        document.getElementById('cargas-descargar').addEventListener('click', () => {
            this.descargar(`aguinaldo-${year}.csv`, [
                ['Empleado', 'Fecha de ingreso', 'Septiembre', 'Octubre', 'Noviembre', 'Promedio', 'Días', 'Aguinaldo', 'Observación'],
                ...filas.map((f) => [
                    this.nombre(f),
                    f.ingreso ? f.ingreso.split('-').reverse().join('/') : '',
                    ...f.meses.map((m) => m.totalGanado),
                    f.promedio ?? '',
                    f.dias === null ? '' : String(f.dias),
                    f.monto ?? '',
                    {
                        OK: f.bonoAntiguedad ? 'Falta sumar el bono de antigüedad' : '',
                        FALTA_INGRESO: 'Falta la fecha de ingreso',
                        NO_CUMPLE_MINIMO: 'No llega al tiempo mínimo',
                        POR_DIA: 'Cobra por día',
                    }[f.estado],
                ]),
            ]);
        });
    },

    async abrirAportes(month, year) {
        const datos = await this.pedir(`/payments/aportes?month=${month}&year=${year}`);
        if (!datos) return;
        const filas = datos.empleados;
        const pct = (n) => `${String(n).replace('.', ',')} %`;
        const detalle = (lista) => lista.map((a) => `${a.nombre} ${pct(a.porcentaje)}`).join(' · ');
        const solidario = this.total(filas, 'nacionalSolidario');

        window.App.showModal(
            `Aportes de ${this.MESES[month]} ${year}`,
            `
            <p class="text-sm">Lo que correspondería pagar a la Gestora y a la caja de salud.
            <strong>No se descuenta de la planilla</strong>: es una ayuda para su contador.</p>
            <div class="table-container cargas-tabla">
                <table class="table">
                    <thead><tr><th>Empleado</th><th>Total ganado</th><th>Trabajador</th><th>Empresa</th><th>Costo total</th></tr></thead>
                    <tbody>
                        ${
                            filas
                                .map(
                                    (f) => `<tr>
                                        <td>${this.esc(this.nombre(f))}</td>
                                        <td>${this.bs(f.totalGanado)}</td>
                                        <td>${this.bs(f.laboral + f.nacionalSolidario)}</td>
                                        <td>${this.bs(f.patronal)}</td>
                                        <td>${this.bs(f.costoEmpresa)}</td>
                                    </tr>`
                                )
                                .join('') || '<tr><td colspan="5" class="text-center text-muted">No hay empleados activos.</td></tr>'
                        }
                    </tbody>
                    <tfoot><tr>
                        <th>Total</th>
                        <th>${this.bs(this.total(filas, 'totalGanado'))}</th>
                        <th>${this.bs(this.total(filas, 'laboral') + solidario)}</th>
                        <th>${this.bs(this.total(filas, 'patronal'))}</th>
                        <th>${this.bs(this.total(filas, 'costoEmpresa'))}</th>
                    </tr></tfoot>
                </table>
            </div>
            <div class="flex-between mt-3 flex-wrap gap-2">
                <strong>A pagar en aportes: ${this.bs(this.total(filas, 'laboral') + solidario + this.total(filas, 'patronal'))}</strong>
                <button type="button" class="btn-secondary" id="cargas-descargar">⬇️ Descargar para Excel</button>
            </div>
            <ul class="text-muted text-sm cargas-notas">
                <li>Trabajador, ${pct(datos.porcentajeLaboral)}: ${detalle(datos.porcentajes.laborales)}.</li>
                <li>Empresa, ${pct(datos.porcentajePatronal)}: ${detalle(datos.porcentajes.patronales)}.</li>
                ${solidario ? '<li>Incluye el Aporte Nacional Solidario de quienes ganan más de Bs 13.000.</li>' : ''}
                <li>Confirme los porcentajes con su contador antes de declarar.</li>
            </ul>`
        );

        document.getElementById('cargas-descargar').addEventListener('click', () => {
            this.descargar(`aportes-${year}-${String(month).padStart(2, '0')}.csv`, [
                ['Empleado', 'Total ganado', 'Aporte del trabajador', 'Aporte Nacional Solidario', 'Aporte de la empresa', 'Líquido', 'Costo total'],
                ...filas.map((f) => [
                    this.nombre(f), f.totalGanado, f.laboral, f.nacionalSolidario, f.patronal, f.liquido, f.costoEmpresa,
                ]),
            ]);
        });
    },
};
