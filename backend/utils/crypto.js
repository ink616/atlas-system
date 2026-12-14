'use strict';

/**
 * Cifrado de datos sensibles en reposo (DEF-005 / NFR-SEG-3).
 * Usa AES-256-GCM. La clave viene SOLO de la variable de entorno
 * ENCRYPTION_KEY (64 hex = 32 bytes). No hay clave por defecto en el código.
 * Formato almacenado: base64(iv):base64(authTag):base64(cipher)
 */
const crypto = require('crypto');

const ALG = 'aes-256-gcm';

function getKey() {
  const raw = process.env.ENCRYPTION_KEY;
  if (!raw || !/^[0-9a-fA-F]{64}$/.test(raw)) {
    throw new Error('ENCRYPTION_KEY no definida o inválida (se requieren 64 caracteres hexadecimales).');
  }
  return Buffer.from(raw, 'hex');
}

/** Cifra un objeto/valor JSON. Devuelve null si entra null/undefined. */
function cifrar(valor) {
  if (valor === null || valor === undefined) return null;
  const key = getKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALG, key, iv);
  const texto = Buffer.from(JSON.stringify(valor), 'utf8');
  const cifrado = Buffer.concat([cipher.update(texto), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${tag.toString('base64')}:${cifrado.toString('base64')}`;
}

/** Descifra el formato anterior y devuelve el objeto original. */
function descifrar(almacenado) {
  if (almacenado === null || almacenado === undefined || almacenado === '') return null;
  const partes = String(almacenado).split(':');
  if (partes.length !== 3) {
    // Dato heredado no cifrado: no se expone en claro.
    return null;
  }
  try {
    const key = getKey();
    const [iv, tag, cifrado] = partes.map((p) => Buffer.from(p, 'base64'));
    const decipher = crypto.createDecipheriv(ALG, key, iv);
    decipher.setAuthTag(tag);
    const plano = Buffer.concat([decipher.update(cifrado), decipher.final()]);
    return JSON.parse(plano.toString('utf8'));
  } catch (error) {
    return null;
  }
}

module.exports = { cifrar, descifrar };
