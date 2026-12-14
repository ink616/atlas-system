'use strict';

/**
 * Política de contraseñas (DEF-002 / restricción del ERS v2.0):
 * mínimo 12 caracteres, con mayúscula, minúscula, número y símbolo.
 */
const MIN = 12;

function validarPassword(password) {
  if (typeof password !== 'string' || password.length < MIN) {
    return { valido: false, error: `La contraseña debe tener al menos ${MIN} caracteres.` };
  }
  if (!/[A-Z]/.test(password)) {
    return { valido: false, error: 'La contraseña debe incluir al menos una mayúscula.' };
  }
  if (!/[a-z]/.test(password)) {
    return { valido: false, error: 'La contraseña debe incluir al menos una minúscula.' };
  }
  if (!/[0-9]/.test(password)) {
    return { valido: false, error: 'La contraseña debe incluir al menos un número.' };
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return { valido: false, error: 'La contraseña debe incluir al menos un símbolo.' };
  }
  return { valido: true };
}

module.exports = { validarPassword, MIN };
