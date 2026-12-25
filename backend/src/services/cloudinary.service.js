const { v2: cloudinary } = require('cloudinary');

const configured = () =>
  Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
  );

const configure = () =>
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true,
  });

const uploadPdf = async (filePath, publicId) => {
  if (!configured()) throw new Error('Cloudinary no está configurado');
  configure();
  const result = await cloudinary.uploader.upload(filePath, {
    resource_type: 'raw',
    type: 'upload',
    public_id: publicId,
    overwrite: true,
    invalidate: true,
    use_filename: false,
  });
  return { url: result.secure_url, publicId: result.public_id };
};

/**
 * Sube una imagen ya validada. Cloudinary acepta directamente un data URI.
 * Las fotos de marcación son privadas: no deben quedar indexadas ni ser
 * adivinables, así que el public_id incluye el identificador de la sesión.
 */
const uploadImage = async (dataUri, publicId) => {
  if (!configured()) throw new Error('Cloudinary no está configurado');
  configure();

  const result = await cloudinary.uploader.upload(dataUri, {
    resource_type: 'image',
    type: 'upload',
    public_id: publicId,
    overwrite: true,
    invalidate: true,
    use_filename: false,
    // Reduce el peso sin perder la cara de la persona.
    transformation: [{ width: 1080, height: 1080, crop: 'limit', quality: 'auto:good' }],
  });

  return { url: result.secure_url, publicId: result.public_id };
};

/** Borra una imagen, también de la caché de Cloudinary. */
const deleteImage = async (publicId) => {
  if (!configured()) throw new Error('Cloudinary no está configurado');
  configure();
  await cloudinary.uploader.destroy(publicId, { resource_type: 'image', invalidate: true });
};

/** Borra varios archivos públicos, de a cien, que es lo que acepta la API. */
const deleteMany = async (publicIds, tipo) => {
  if (!publicIds.length) return;
  if (!configured()) throw new Error('Cloudinary no está configurado');
  configure();
  for (let i = 0; i < publicIds.length; i += 100) {
    try {
      await cloudinary.api.delete_resources(publicIds.slice(i, i + 100), {
        resource_type: tipo,
        type: 'upload',
        invalidate: true,
      });
    } catch (error) {
      throw new Error(
        error?.error?.message || error?.message || 'No se pudieron borrar las fotos',
        {
          cause: error,
        }
      );
    }
  }
};

/** Identificador de un archivo `raw` (una boleta) a partir de su dirección. */
const publicIdFromUrl = (url) => {
  const partes = /\/raw\/upload\/(?:v\d+\/)?([^?]+)/.exec(url || '');
  return partes ? decodeURIComponent(partes[1]) : null;
};

// --------------- Archivos privados (copias de seguridad) ---------------
// `authenticated` exige una firma hecha con la clave secreta para descargar.

const PRIVADO = { resource_type: 'raw', type: 'authenticated' };

const uploadPrivate = (datos, publicId, { reemplazar = false } = {}) => {
  configure();
  return new Promise((resolver, rechazar) => {
    cloudinary.uploader
      .upload_stream(
        { ...PRIVADO, public_id: publicId, overwrite: reemplazar },
        (error, resultado) => (error ? rechazar(new Error(error.message)) : resolver(resultado))
      )
      .end(datos);
  });
};

const downloadPrivate = async (publicId) => {
  configure();
  const url = cloudinary.utils.private_download_url(publicId, '', {
    ...PRIVADO,
    expires_at: Math.floor(Date.now() / 1000) + 300,
  });
  const respuesta = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!respuesta.ok) throw new Error(`No se pudo descargar la copia (${respuesta.status})`);
  return Buffer.from(await respuesta.arrayBuffer());
};

const listPrivate = async () => {
  configure();
  try {
    const { resources } = await cloudinary.api.resources({
      ...PRIVADO,
      prefix: 'respaldos/',
      max_results: 500,
    });
    return resources.map((r) => ({ nombre: r.public_id, bytes: r.bytes }));
  } catch (error) {
    // La librería rechaza con { error: { message } }, no con un Error.
    throw new Error(error?.error?.message || error?.message || 'No se pudieron listar las copias', {
      cause: error,
    });
  }
};

const deletePrivate = async (publicId) => {
  configure();
  await cloudinary.uploader.destroy(publicId, { ...PRIVADO, invalidate: true });
};

module.exports = {
  configured,
  uploadPdf,
  uploadImage,
  deleteImage,
  deleteMany,
  publicIdFromUrl,
  uploadPrivate,
  downloadPrivate,
  listPrivate,
  deletePrivate,
};
