const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const { getJwtSecret } = require('../utils/jwt');

/**
 * Verifica el JWT y, además, que no haya sido revocado (DEF-001 / RF-1.2).
 * El secreto viene solo del entorno (DEF-007).
 */
module.exports = async function authMiddleware(req, res, next) {
  const authorization = req.get('Authorization');
  const match = authorization && authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return res.status(401).json({ error: 'Acceso denegado. Token no proporcionado.' });
  }

  let payload;
  try {
    payload = jwt.verify(match[1], getJwtSecret());
  } catch (error) {
    return res.status(401).json({ error: 'Token inválido o expirado.' });
  }

  try {
    if (payload.jti) {
      const revocado = await pool.query('SELECT 1 FROM tokens_revocados WHERE jti = $1', [payload.jti]);
      if (revocado.rowCount > 0) {
        return res.status(401).json({ error: 'Sesión finalizada. Inicie sesión nuevamente.' });
      }
    }
  } catch (error) {
    console.error('Error al verificar revocación de token:', error);
    return res.status(500).json({ error: 'Error interno del servidor.' });
  }

  req.user = payload;
  return next();
};
