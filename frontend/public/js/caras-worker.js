/**
 * Compara caras dentro del navegador de la oficina, en segundo plano.
 *
 * No usa ningún servicio externo: las fotos no salen a terceros, no cuesta
 * nada y ni el servidor ni el celular del empleado hacen el trabajo.
 *
 * Modelos de OpenCV Zoo: YuNet encuentra la cara (MIT) y SFace la convierte en
 * 128 números que se comparan entre sí (Apache 2.0).
 */
/* global importScripts, ort, OffscreenCanvas, createImageBitmap, self */
const BASE = '../vendor/caras/';
importScripts(`${BASE}ort.wasm.min.js`);
ort.env.wasm.wasmPaths = new URL(BASE, self.location.href).href;
ort.env.wasm.numThreads = 1;
ort.env.logLevel = 'error';

const LADO_DETECTOR = 640;
const LADO_CARA = 112;
const CONFIANZA_MINIMA = 0.6;
/** Dónde espera SFace los ojos, la nariz y la boca. */
const PUNTOS_IDEALES = [
    [38.2946, 51.6963],
    [73.5318, 51.5014],
    [56.0252, 71.7366],
    [41.5493, 92.3655],
    [70.7299, 92.2041],
];

let modelos = null;
const cargarModelos = () => {
    modelos ||= Promise.all(
        ['yunet.onnx', 'sface.onnx'].map((archivo) =>
            ort.InferenceSession.create(new URL(BASE + archivo, self.location.href).href, {
                executionProviders: ['wasm'],
                logSeverityLevel: 3,
            })
        )
    ).catch((error) => {
        modelos = null;
        throw error;
    });
    return modelos;
};

/** Píxeles RGBA a la forma [1, 3, alto, ancho] que esperan los modelos. */
const aTensor = (pixeles, lado, orden) => {
    const total = lado * lado;
    const datos = new Float32Array(total * 3);
    for (let i = 0; i < total; i += 1) {
        for (let canal = 0; canal < 3; canal += 1) {
            datos[canal * total + i] = pixeles[i * 4 + orden[canal]];
        }
    }
    return new ort.Tensor('float32', datos, [1, 3, lado, lado]);
};

/** La cara más grande de la foto, con sus cinco puntos, o null. */
const buscarCara = async (detector, imagen) => {
    const escala = LADO_DETECTOR / Math.max(imagen.width, imagen.height);
    const lienzo = new OffscreenCanvas(LADO_DETECTOR, LADO_DETECTOR);
    const ctx = lienzo.getContext('2d', { willReadFrequently: true });
    ctx.fillRect(0, 0, LADO_DETECTOR, LADO_DETECTOR);
    ctx.drawImage(imagen, 0, 0, imagen.width * escala, imagen.height * escala);
    const { data } = ctx.getImageData(0, 0, LADO_DETECTOR, LADO_DETECTOR);
    const salida = await detector.run({ [detector.inputNames[0]]: aTensor(data, LADO_DETECTOR, [2, 1, 0]) });

    let mejor = null;
    for (const paso of [8, 16, 32]) {
        const columnas = LADO_DETECTOR / paso;
        const [cls, obj, caja, puntos] = ['cls', 'obj', 'bbox', 'kps'].map(
            (nombre) => salida[`${nombre}_${paso}`].data
        );
        for (let i = 0; i < columnas * columnas; i += 1) {
            const confianza = Math.sqrt(
                Math.min(1, Math.max(0, cls[i])) * Math.min(1, Math.max(0, obj[i]))
            );
            if (confianza < CONFIANZA_MINIMA) continue;
            const area = Math.exp(caja[i * 4 + 2]) * Math.exp(caja[i * 4 + 3]) * paso * paso;
            // Pesa la confianza: varias casillas señalan la misma cara.
            if (mejor && area * confianza <= mejor.peso) continue;
            const columna = i % columnas;
            const fila = Math.floor(i / columnas);
            mejor = {
                peso: area * confianza,
                puntos: [0, 1, 2, 3, 4].map((n) => [
                    ((puntos[i * 10 + n * 2] + columna) * paso) / escala,
                    ((puntos[i * 10 + n * 2 + 1] + fila) * paso) / escala,
                ]),
            };
        }
    }
    return mejor;
};

/** Giro, tamaño y posición que llevan los puntos de la cara a los ideales. */
const calcularAlineacion = (origen) => {
    const media = (puntos, eje) => puntos.reduce((n, p) => n + p[eje], 0) / puntos.length;
    const [ox, oy] = [media(origen, 0), media(origen, 1)];
    const [dx, dy] = [media(PUNTOS_IDEALES, 0), media(PUNTOS_IDEALES, 1)];
    let a = 0;
    let b = 0;
    let norma = 0;
    origen.forEach(([x, y], i) => {
        const [px, py] = [x - ox, y - oy];
        const [qx, qy] = [PUNTOS_IDEALES[i][0] - dx, PUNTOS_IDEALES[i][1] - dy];
        a += px * qx + py * qy;
        b += px * qy - py * qx;
        norma += px * px + py * py;
    });
    a /= norma;
    b /= norma;
    return [a, b, -b, a, dx - a * ox + b * oy, dy - b * ox - a * oy];
};

/** Los números que describen la cara, o null si en la foto no se ve ninguna. */
const describir = async (foto) => {
    const [detector, reconocedor] = await cargarModelos();
    const imagen = await createImageBitmap(foto);
    try {
        const cara = await buscarCara(detector, imagen);
        if (!cara) return null;
        const lienzo = new OffscreenCanvas(LADO_CARA, LADO_CARA);
        const ctx = lienzo.getContext('2d', { willReadFrequently: true });
        ctx.imageSmoothingQuality = 'high';
        ctx.setTransform(...calcularAlineacion(cara.puntos));
        ctx.drawImage(imagen, 0, 0);
        const { data } = ctx.getImageData(0, 0, LADO_CARA, LADO_CARA);
        const salida = await reconocedor.run({
            [reconocedor.inputNames[0]]: aTensor(data, LADO_CARA, [0, 1, 2]),
        });
        return salida[reconocedor.outputNames[0]].data;
    } finally {
        imagen.close();
    }
};

/** 1 = idénticas; cerca de 0 = sin relación. */
const parecido = (a, b) => {
    let punto = 0;
    let na = 0;
    let nb = 0;
    for (let i = 0; i < a.length; i += 1) {
        punto += a[i] * b[i];
        na += a[i] * a[i];
        nb += b[i] * b[i];
    }
    return punto / Math.sqrt(na * nb);
};

// La foto de referencia se repite en cada marcación de la persona.
const recordadas = new Map();
const describirReferencia = (clave, foto) => {
    if (!clave) return describir(foto);
    if (!recordadas.has(clave)) {
        if (recordadas.size > 200) recordadas.clear();
        recordadas.set(
            clave,
            describir(foto).catch((error) => {
                recordadas.delete(clave);
                throw error;
            })
        );
    }
    return recordadas.get(clave);
};

// Los modelos atienden de a un pedido por vez.
let cola = Promise.resolve();
self.onmessage = ({ data }) => {
    cola = cola.then(async () => {
        try {
            const referencia = await describirReferencia(data.clave, data.referencia);
            const foto = data.foto ? await describir(data.foto) : null;
            self.postMessage({
                id: data.id,
                hayReferencia: Boolean(referencia),
                hayCara: Boolean(foto),
                parecido: referencia && foto ? parecido(referencia, foto) : null,
            });
        } catch (error) {
            self.postMessage({ id: data.id, error: error.message });
        }
    });
};
