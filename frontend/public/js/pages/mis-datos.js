/**
 * MisDatosPage - Descarga de todos los datos de la empresa en un Excel.
 *
 * Solo para el gerente general. Funciona también con la suscripción vencida,
 * que es cuando la empresa puede querer llevarse su información.
 */
window.MisDatosPage = {
    async render() {
        const respuesta = await window.api.get('/company/status');
        const { vencida, conservaHasta } = respuesta.data;
        const fecha = window.UI.fechaDeCalendario(conservaHasta);

        const aviso = vencida
            ? `<div class="card mb-4 password-notice">
                   <h3 class="card-title">La cuenta está en solo lectura</h3>
                   <p class="text-muted text-sm mt-2">
                       Sus datos se conservan hasta el <strong>${fecha}</strong>. Después de esa
                       fecha la cuenta se cierra y los datos se borran para siempre. Descárguelos
                       antes, o regularice el pago para seguir usando el sistema.
                   </p>
               </div>`
            : '';

        return `
            <div class="page-header">
                <div>
                    <h1 class="page-title">📥 Mis datos</h1>
                    <p class="page-subtitle">Toda la información de su empresa en un solo Excel.</p>
                </div>
            </div>

            ${aviso}

            <div class="card password-card">
                <h3 class="card-title">Qué incluye</h3>
                <p class="text-muted text-sm mt-2">
                    Empleados, sedes, horarios, asistencia, marcaciones, horas extra, descuentos,
                    sueldos pagados, clientes, contratos, cobros, ingresos y gastos.
                </p>
                <p class="text-muted text-sm mt-2">
                    No incluye las fotos, las boletas en PDF ni las contraseñas. El archivo tiene
                    sueldos y datos personales: guárdelo en un lugar seguro.
                </p>
                <button type="button" class="btn-primary mt-4" id="btn-descargar-datos">
                    📥 Descargar Excel
                </button>
                <p class="text-muted text-sm mt-2" id="estado-descarga" role="status"></p>
            </div>
        `;
    },

    async init() {
        const boton = document.getElementById('btn-descargar-datos');
        const estado = document.getElementById('estado-descarga');
        boton?.addEventListener('click', async () => {
            boton.disabled = true;
            estado.textContent = 'Preparando el archivo… puede tardar un momento.';
            try {
                await window.api.descargarDatosEmpresa();
                estado.textContent = 'Listo: el Excel quedó en sus descargas.';
            } catch (error) {
                estado.textContent = error.message;
            } finally {
                boton.disabled = false;
            }
        });
    },
};
