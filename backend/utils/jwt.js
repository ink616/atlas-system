'use strict';

/**
 * Centraliza el secreto JWT. Viene SOLO del entorno (DEF-007):
 * sin valor por defecto en el código.
 */
function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error('JWT_SECRET no definido o demasiado corto en el entorno.');
  }
  return secret;
}

module.exports = { getJwtSecret };
