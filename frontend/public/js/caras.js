/**
 * Reconocimiento facial de las marcaciones.
 *
 * Compara la foto de cada marcación con la foto de referencia del empleado. La
 * cuenta la hace `caras-worker.js` en esta misma computadora, en segundo plano
 * y mientras el panel está abierto. Si la cara no coincide NO se bloquea nada:
 * la marcación queda en "Marcaciones sospechosas" para que alguien la mire.
 */
window.Caras = {
    /** Cada cuánto se buscan fotos nuevas, como mucho. */
    ESPERA_MS: 10 * 60 * 1000,

    trabajador: null,
    esperando: new Map(),
    ultimoPedido: 0,
    ultimaBusqueda: 0,
    fallidas: new Set(),
    referencias: new Map(),

    esc(valor) {
        return window.UI.escapeHtml(valor);
    },

    // ---------- Motor ----------

    /** Pide una comparación. Sin `foto`, solo revisa que en la referencia haya una cara. */
    comparar(clave, referencia, foto = null) {
        if (!this.trabajador) {
            this.trabajador = new window.Worker('js/caras-worker.js?v=1');
            this.trabajador.onmessage = ({ data }) => {
                const pedido = this.esperando.get(data.id);
                this.esperando.delete(data.id);
                if (data.error) pedido?.no(new Error(data.error));
                else pedido?.ok(data);
            };
            this.trabajador.onerror = () => {
                const error = new Error('Este navegador no puede comparar caras. Actualícelo o use Chrome.');
                this.esperando.forEach((pedido) => pedido.no(error));
                this.esperando.clear();
                this.trabajador = null;
            };
        }
        return new Promise((ok, no) => {
            this.ultimoPedido += 1;
            this.esperando.set(this.ultimoPedido, { ok, no });
            this.trabajador.postMessage({ id: this.ultimoPedido, clave, referencia, foto });
        });
    },

    /** Compara lo pendiente sin molestar: si algo falla, se reintenta otro día. */
    async compararPendientes() {
        if (!window.auth?.isAdmin?.() || Date.now() - this.ultimaBusqueda < this.ESPERA_MS) return;
        this.ultimaBusqueda = Date.now();

        let pendientes = [];
        try {
            pendientes = (await window.api.get('/faces/pending')).data || [];
        } catch {
            return;
        }

        let hayNovedades = false;
        for (const p of pendientes) {
            const ruta = `/faces/sessions/${p.sessionId}/${p.momento}`;
            if (!window.auth?.isAdmin?.()) return;
            if (this.fallidas.has(ruta)) continue;
            try {
                const clave = `${p.userId}-${p.referencia}`;
                if (!this.referencias.has(clave)) {
                    this.referencias.set(
                        clave,
                        await window.api.getImagen(`/faces/employees/${p.userId}/reference`)
                    );
                }
                const foto = await window.api.getImagen(`${ruta}/photo`);
                const r = await this.comparar(clave, this.referencias.get(clave), foto);
                // Una referencia sin cara no sirve para acusar a nadie.
                if (!r.hayReferencia) throw new Error('Foto de referencia sin cara');
                const { data } = await window.api.put(ruta, {
                    hayCara: r.hayCara,
                    parecido: r.parecido,
                });
                hayNovedades ||= data.estado !== 'MATCH';
            } catch (error) {
                console.warn('No se pudo comparar una foto:', error.message);
                this.fallidas.add(ruta);
            }
        }
        this.referencias.clear();
        if (hayNovedades) this.pintarSospechosas();
    },

    // ---------- Foto de referencia ----------

    /** Reduce la foto elegida: las del celular pesan más de lo que hace falta. */
    async achicar(archivo) {
        const imagen = await window.createImageBitmap(archivo).catch(() => null);
        if (!imagen) throw new Error('Ese archivo no es una foto. Elija una imagen JPG o PNG.');
        const escala = Math.min(1, 1000 / Math.max(imagen.width, imagen.height));
        const lienzo = document.createElement('canvas');
        lienzo.width = Math.round(imagen.width * escala);
        lienzo.height = Math.round(imagen.height * escala);
        lienzo.getContext('2d').drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
        imagen.close();
        const blob = await new Promise((ok) => lienzo.toBlob(ok, 'image/jpeg', 0.9));
        return { blob, dataUri: lienzo.toDataURL('image/jpeg', 0.9) };
    },

    async abrirReferencia(user, alGuardar) {
        const nombre = this.esc(`${user.firstName} ${user.lastName}`);
        window.App.showModal(
            'Foto para reconocimiento facial',
            `
            <p class="text-muted">El sistema compara esta foto con la de cada marcación de <strong>${nombre}</strong>.
            Si no coinciden, no bloquea a nadie: le avisa para que usted la revise.</p>
            <div class="cara-referencia" id="cara-vista">${user.facePhotoAt ? 'Cargando foto…' : 'Todavía sin foto'}</div>
            <p class="text-sm" id="cara-mensaje" role="status">Use una foto de frente, con buena luz, sin barbijo ni lentes oscuros.</p>
            <div class="flex gap-2 flex-wrap">
                <label class="btn-secondary" for="cara-archivo">📷 Elegir foto</label>
                <input type="file" id="cara-archivo" accept="image/*" class="solo-lectores">
                <button type="button" class="btn-secondary" id="cara-ultima">Usar la de su última marcación</button>
            </div>
            <label class="cara-consentimiento">
                <input type="checkbox" id="cara-consentimiento" ${user.facePhotoAt ? 'checked' : ''}>
                <span>El empleado autorizó <strong>por escrito</strong> el uso de su foto para controlar su asistencia.</span>
            </label>
            <div class="flex-end gap-2 mt-3">
                ${user.facePhotoAt ? '<button type="button" class="btn-danger" id="cara-borrar">Borrar foto</button>' : ''}
                <button type="button" class="btn-primary" id="cara-guardar" disabled>Guardar</button>
            </div>
        `
        );

        const el = (id) => document.getElementById(id);
        const vista = el('cara-vista');
        const mensaje = el('cara-mensaje');
        let elegida = null;

        const mostrar = (blob) => {
            if (!vista.isConnected) return;
            const img = document.createElement('img');
            img.alt = `Foto de referencia de ${user.firstName}`;
            img.src = URL.createObjectURL(blob);
            img.onload = () => URL.revokeObjectURL(img.src);
            vista.replaceChildren(img);
        };
        const actualizar = () => {
            el('cara-guardar').disabled = !elegida || !el('cara-consentimiento').checked;
        };
        const usar = async (archivo) => {
            elegida = null;
            actualizar();
            try {
                mensaje.textContent = 'Buscando la cara en la foto… (la primera vez tarda un poco más)';
                const foto = await this.achicar(archivo);
                mostrar(foto.blob);
                const r = await this.comparar(null, foto.blob);
                if (!vista.isConnected) return;
                if (!r.hayReferencia) {
                    mensaje.textContent = '⚠️ No se ve ninguna cara. Pruebe con otra foto, de frente y con luz.';
                    return;
                }
                elegida = foto.dataUri;
                mensaje.textContent = '✓ La cara se ve bien. Marque la autorización y guarde.';
                actualizar();
            } catch (error) {
                mensaje.textContent = `⚠️ ${error.message}`;
            }
        };

        el('cara-archivo').addEventListener('change', (e) => {
            if (e.target.files[0]) usar(e.target.files[0]);
        });
        el('cara-consentimiento').addEventListener('change', actualizar);
        el('cara-ultima').addEventListener('click', async () => {
            try {
                const { data } = await window.api.get(`/faces/employees/${user.id}/last-mark`);
                if (!data) {
                    mensaje.textContent = 'Todavía no tiene ninguna marcación con foto.';
                    return;
                }
                await usar(await window.api.getImagen(`/faces/sessions/${data.id}/entrada/photo`));
                if (elegida) {
                    mensaje.textContent = `✓ Confirme que la persona de la foto es ${user.firstName} antes de guardar.`;
                }
            } catch (error) {
                mensaje.textContent = `⚠️ ${error.message}`;
            }
        });
        el('cara-guardar').addEventListener('click', async (e) => {
            e.target.disabled = true;
            try {
                await window.api.put(`/faces/employees/${user.id}/reference`, {
                    photo: elegida,
                    consent: true,
                });
                window.App.hideModal();
                window.App.showToast('Foto guardada. Se comparará con sus marcaciones.', 'success');
                this.ultimaBusqueda = 0;
                this.compararPendientes();
                await alGuardar?.();
            } catch (error) {
                mensaje.textContent = `⚠️ ${error.message}`;
                actualizar();
            }
        });
        el('cara-borrar')?.addEventListener('click', async () => {
            if (!confirm(`¿Borrar la foto de ${user.firstName}? Sus marcaciones dejarán de compararse.`)) return;
            try {
                await window.api.delete(`/faces/employees/${user.id}/reference`);
                window.App.hideModal();
                window.App.showToast('Foto de referencia borrada.', 'success');
                await alGuardar?.();
            } catch (error) {
                mensaje.textContent = `⚠️ ${error.message}`;
            }
        });

        if (user.facePhotoAt) {
            window.api
                .getImagen(`/faces/employees/${user.id}/reference`)
                .then((blob) => !elegida && mostrar(blob))
                .catch(() => {
                    vista.textContent = 'No se pudo cargar la foto';
                });
        }
    },

    // ---------- Marcaciones sospechosas (pantalla de Asistencia) ----------

    async pintarSospechosas() {
        const lugar = document.getElementById('marcaciones-sospechosas');
        if (!lugar) return;
        let filas = [];
        try {
            filas = (await window.api.get('/faces/review')).data || [];
        } catch {
            return;
        }
        if (!lugar.isConnected) return;
        lugar.classList.toggle('hidden', filas.length === 0);
        lugar.innerHTML = filas.length
            ? `<div class="flex-between flex-wrap gap-2">
                   <div>
                       <strong>🔎 ${filas.length} ${filas.length === 1 ? 'marcación sospechosa' : 'marcaciones sospechosas'}</strong>
                       <p class="text-sm text-muted">La cara de la foto no coincide con la del empleado, o no se ve.</p>
                   </div>
                   <button type="button" class="btn-primary" id="revisar-caras">Revisar</button>
               </div>`
            : '';
        document
            .getElementById('revisar-caras')
            ?.addEventListener('click', () => this.revisar(filas));
    },

    MOTIVOS: {
        MISMATCH: '⚠️ La cara no coincide',
        NO_FACE: '⚠️ No se ve ninguna cara',
        MATCH: '✓ Coincide',
    },

    /** Muestra una marcación por vez, con las fotos lado a lado. */
    revisar(filas, indice = 0) {
        const fila = filas[indice];
        if (!fila) {
            window.App.hideModal();
            window.App.showToast('No quedan marcaciones por revisar.', 'success');
            this.pintarSospechosas();
            return;
        }
        const hora = (valor) =>
            new Date(valor).toLocaleTimeString('es-BO', {
                hour: '2-digit',
                minute: '2-digit',
                timeZone: 'America/La_Paz',
            });
        const dia = new Date(fila.workDate).toLocaleDateString('es-BO', { timeZone: 'UTC' });
        const foto = (titulo, ruta, estado) => `
            <figure class="cara-foto">
                <div data-foto="${ruta}">Cargando…</div>
                <figcaption><strong>${titulo}</strong><br><span class="text-sm">${this.MOTIVOS[estado] || ''}</span></figcaption>
            </figure>`;

        window.App.showModal(
            `Revisar marcación (${indice + 1} de ${filas.length})`,
            `
            <p><strong>${this.esc(`${fila.user.firstName} ${fila.user.lastName}`)}</strong> · ${dia}
            ${fila.matchedWorksite ? ` · ${this.esc(fila.matchedWorksite.name)}` : ''}</p>
            <div class="cara-comparacion">
                ${fila.user.facePhotoAt ? foto('Foto de referencia', `/faces/employees/${fila.userId}/reference`) : ''}
                ${fila.faceStatus ? foto(`Entrada ${hora(fila.clockIn)}`, `/faces/sessions/${fila.id}/entrada/photo`, fila.faceStatus) : ''}
                ${fila.clockOutFaceStatus ? foto(`Salida ${hora(fila.clockOut)}`, `/faces/sessions/${fila.id}/salida/photo`, fila.clockOutFaceStatus) : ''}
            </div>
            <p class="text-sm text-muted">Si no es la persona, queda anotado con su nombre y la fecha. El sistema
            no descuenta nada solo: el descuento lo carga usted en Personal, si corresponde.</p>
            <div class="flex-end gap-2 mt-3 flex-wrap">
                <button type="button" class="btn-secondary" id="cara-saltar">Decidir después</button>
                <button type="button" class="btn-danger" data-decision="REJECTED">✗ No es la persona</button>
                <button type="button" class="btn-primary" data-decision="APPROVED">✓ Es la persona</button>
            </div>
        `
        );

        document.querySelectorAll('[data-foto]').forEach(async (lugar) => {
            try {
                const img = document.createElement('img');
                img.alt = '';
                img.src = URL.createObjectURL(await window.api.getImagen(lugar.dataset.foto));
                img.onload = () => URL.revokeObjectURL(img.src);
                lugar.replaceChildren(img);
            } catch {
                lugar.textContent = 'No se pudo cargar';
            }
        });
        document
            .getElementById('cara-saltar')
            .addEventListener('click', () => this.revisar(filas, indice + 1));
        document.querySelectorAll('[data-decision]').forEach((boton) =>
            boton.addEventListener('click', async () => {
                boton.disabled = true;
                try {
                    await window.api.patch(`/attendance/sessions/${fila.id}/review`, {
                        status: boton.dataset.decision,
                    });
                    this.revisar(filas, indice + 1);
                } catch (error) {
                    boton.disabled = false;
                    window.App.showToast(error.message, 'error');
                }
            })
        );
    },
};
