const jwt = require('jsonwebtoken');
const { ipKeyGenerator } = require('express-rate-limit');

/**
 * Render recibe el tráfico a través de Cloudflare. Con `trust proxy = 1` la IP
 * que veía el sistema era la de Cloudflare, no la de la persona: gente de
 * empresas distintas compartía el mismo límite de pedidos y de intentos de
 * ingreso, y el registro de actividad guardaba una IP que no era la suya.
 *
 * Fuente: https://www.cloudflare.com/ips/
 */
const PROXIES_CONFIABLES = [
  'loopback',
  'linklocal',
  'uniquelocal',
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
  '2400:cb00::/32',
  '2606:4700::/32',
  '2803:f800::/32',
  '2405:b500::/32',
  '2405:8100::/32',
  '2a06:98c0::/29',
  '2c0f:f248::/32',
];

/**
 * A quién se le cuentan los pedidos: a la persona si trae una sesión válida, o
 * a su IP si no. Contar solo por IP bloqueaba a toda una oficina, porque
 * comparten la misma conexión a internet.
 */
const claveDeLimite = (req) => {
  const token = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1];
  if (token) {
    try {
      return `usuario:${jwt.verify(token, process.env.JWT_SECRET).id}`;
    } catch {
      // Token inválido o vencido: se cuenta por IP.
    }
  }
  return ipKeyGenerator(req.ip || '');
};

/** Respuesta con el mismo formato que el resto de la API. */
const limiteSuperado = (error) => ({ success: false, error });

module.exports = { PROXIES_CONFIABLES, claveDeLimite, limiteSuperado };
