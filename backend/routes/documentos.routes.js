const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const pool = require('../config/db');
const authMiddleware = require('../middleware/auth');
const rbacMiddleware = require('../middleware/rbac');

const router = express.Router();

const TIPOS_PERMITIDOS = ['pdf', 'doc', 'ppt', 'jpg', 'png']; // RF-5.2
const MAX_BYTES = 10 * 1024 * 1024; // 10 MB por documento
const STORAGE_DIR = process.env.STORAGE_DIR || path.join(__dirname, '..', 'uploads');

function asegurarStorage() {
  if (!fs.existsSync(STORAGE_DIR)) fs.mkdirSync(STORAGE_DIR, { recursive: true });
}

// Verifica que el contrato pertenezca a la empresa del usuario
async function contratoDeEmpresa(contratoId, empresaId) {
  const r = await pool.query(
    `SELECT contratos.id FROM contratos
     JOIN clientes ON clientes.id = contratos.cliente_id
     WHERE contratos.id = $1 AND clientes.empresa_id = $2 AND clientes.eliminado_logico = FALSE`,
    [contratoId, empresaId]
  );
  return r.rowCount > 0;
}

// RF-5.2 / RF-5.3: agregar documento a un contrato (storage interno + referencia en BD)
router.post('/', authMiddleware, rbacMiddleware(['ADMINISTRADOR']), async (req, res) => {
  const { contrato_id, nombre_archivo, tipo, contenido_base64 } = req.body || {};
  const contratoId = Number(contrato_id);
  if (!Number.isInteger(contratoId) || contratoId < 1) {
    return res.status(400).json({ error: 'El identificador del contrato no es válido.' });
  }
  if (typeof nombre_archivo !== 'string' || !nombre_archivo.trim() || nombre_archivo.length > 200) {
    return res.status(400).json({ error: 'El nombre del archivo es obligatorio (hasta 200 caracteres).' });
  }
  const tipoNorm = String(tipo || '').toLowerCase();
  if (!TIPOS_PERMITIDOS.includes(tipoNorm)) {
    return res.status(400).json({ error: `Tipo de documento no permitido. Use: ${TIPOS_PERMITIDOS.join(', ')}.` });
  }

  let tamano = 0;
  let rutaStorage;
  try {
    if (!(await contratoDeEmpresa(contratoId, req.user.empresa_id))) {
      return res.status(404).json({ error: 'Contrato no encontrado.' });
    }
    asegurarStorage();
    const nombreInterno = `${crypto.randomUUID()}.${tipoNorm}`;
    rutaStorage = path.join(STORAGE_DIR, nombreInterno);

    if (contenido_base64) {
      const buffer = Buffer.from(String(contenido_base64), 'base64');
      tamano = buffer.length;
      if (tamano > MAX_BYTES) {
        return res.status(400).json({ error: 'El documento supera el tamaño máximo de 10 MB.' });
      }
      fs.writeFileSync(rutaStorage, buffer);
    } else {
      // Sin contenido: se registra solo la referencia (placeholder en storage interno)
      fs.writeFileSync(rutaStorage, '');
    }

    const result = await pool.query(
      `INSERT INTO documentos (contrato_id, nombre_archivo, tipo, ruta_storage, tamano_bytes, subido_por)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, contrato_id, nombre_archivo, tipo, tamano_bytes, created_at`,
      [contratoId, nombre_archivo.trim(), tipoNorm, rutaStorage, tamano, req.user.id]
    );
    await pool.query(
      'INSERT INTO auditoria_logs (usuario_id, accion, detalle) VALUES ($1, $2, $3)',
      [req.user.id, 'SUBIR_DOCUMENTO', `Documento ${tipoNorm} en contrato ID: ${contratoId}`]
    );
    return res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Error al subir documento:', error);
    return res.status(500).json({ error: 'No fue posible subir el documento.' });
  }
});

// Listar documentos de un contrato
router.get('/', authMiddleware, async (req, res) => {
  const contratoId = Number(req.query.contrato_id);
  if (!Number.isInteger(contratoId) || contratoId < 1) {
    return res.status(400).json({ error: 'Debe indicar un contrato_id válido.' });
  }
  try {
    if (!(await contratoDeEmpresa(contratoId, req.user.empresa_id))) {
      return res.status(404).json({ error: 'Contrato no encontrado.' });
    }
    const result = await pool.query(
      'SELECT id, contrato_id, nombre_archivo, tipo, tamano_bytes, created_at FROM documentos WHERE contrato_id = $1 ORDER BY created_at DESC',
      [contratoId]
    );
    return res.json(result.rows);
  } catch (error) {
    console.error('Error al listar documentos:', error);
    return res.status(500).json({ error: 'No fue posible obtener los documentos.' });
  }
});

// Compartir documento por invitación (crea invitación con token)
router.post('/:id/invitaciones', authMiddleware, rbacMiddleware(['ADMINISTRADOR']), async (req, res) => {
  const documentoId = Number(req.params.id);
  const { email_invitado, permiso } = req.body || {};
  if (!Number.isInteger(documentoId) || documentoId < 1) {
    return res.status(400).json({ error: 'El identificador del documento no es válido.' });
  }
  if (typeof email_invitado !== 'string' || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email_invitado)) {
    return res.status(400).json({ error: 'El correo del invitado no es válido.' });
  }
  const permisoNorm = permiso === 'edicion' ? 'edicion' : 'lectura';

  try {
    // El documento debe pertenecer a un contrato de la empresa del usuario
    const doc = await pool.query(
      `SELECT documentos.id FROM documentos
       JOIN contratos ON contratos.id = documentos.contrato_id
       JOIN clientes ON clientes.id = contratos.cliente_id
       WHERE documentos.id = $1 AND clientes.empresa_id = $2`,
      [documentoId, req.user.empresa_id]
    );
    if (doc.rowCount === 0) {
      return res.status(404).json({ error: 'Documento no encontrado.' });
    }
    const token = crypto.randomBytes(24).toString('hex');
    const result = await pool.query(
      `INSERT INTO documento_invitaciones (documento_id, email_invitado, permiso, token, invitado_por)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, documento_id, email_invitado, permiso, token, estado, created_at`,
      [documentoId, email_invitado.trim(), permisoNorm, token, req.user.id]
    );
    await pool.query(
      'INSERT INTO auditoria_logs (usuario_id, accion, detalle) VALUES ($1, $2, $3)',
      [req.user.id, 'COMPARTIR_DOCUMENTO', `Invitación a ${email_invitado} sobre documento ID: ${documentoId}`]
    );
    return res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error('Error al crear invitación:', error);
    return res.status(500).json({ error: 'No fue posible compartir el documento.' });
  }
});

// Aceptar una invitación mediante su token
router.post('/invitaciones/:token/aceptar', async (req, res) => {
  const token = req.params.token;
  try {
    const result = await pool.query(
      `UPDATE documento_invitaciones SET estado = 'aceptada'
       WHERE token = $1 AND estado = 'pendiente'
       RETURNING id, documento_id, email_invitado, permiso, estado`,
      [token]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Invitación no válida o ya utilizada.' });
    }
    return res.json({ mensaje: 'Invitación aceptada.', invitacion: result.rows[0] });
  } catch (error) {
    console.error('Error al aceptar invitación:', error);
    return res.status(500).json({ error: 'No fue posible aceptar la invitación.' });
  }
});

module.exports = router;
