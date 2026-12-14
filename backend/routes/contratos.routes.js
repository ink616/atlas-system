const express = require('express');
const pool = require('../config/db');
const authMiddleware = require('../middleware/auth');
const rbacMiddleware = require('../middleware/rbac');

const router = express.Router();

// RF-5.4: estado del contrato calculado según fechas
function calcularEstado(fechaTermino) {
  if (!fechaTermino) return 'activo';
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const termino = new Date(fechaTermino);
  const dias = Math.ceil((termino - hoy) / 86400000);
  if (dias < 0) return 'expirado';
  if (dias <= 30) return 'vence';
  return 'activo';
}

// CREATE contrato (RF-5.1, RB-5: solo administrador). Permite múltiples contratos por cliente.
router.post('/', authMiddleware, rbacMiddleware(['ADMINISTRADOR']), async (req, res) => {
  const { cliente_id, titulo, descripcion, monto, fecha_inicio, fecha_termino } = req.body || {};
  const clienteId = Number(cliente_id);
  if (!Number.isInteger(clienteId) || clienteId < 1) {
    return res.status(400).json({ error: 'El identificador del cliente no es válido.' });
  }
  if (typeof titulo !== 'string' || !titulo.trim() || titulo.trim().length > 150) {
    return res.status(400).json({ error: 'El título del contrato es obligatorio (hasta 150 caracteres).' });
  }
  if (fecha_inicio && fecha_termino && new Date(fecha_termino) < new Date(fecha_inicio)) {
    return res.status(400).json({ error: 'La fecha de término no puede ser anterior a la fecha de inicio.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const cli = await client.query(
      'SELECT id FROM clientes WHERE id = $1 AND empresa_id = $2 AND eliminado_logico = FALSE',
      [clienteId, req.user.empresa_id]
    );
    if (cli.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Cliente no encontrado.' });
    }
    const result = await client.query(
      `INSERT INTO contratos (cliente_id, titulo, descripcion, monto, fecha_inicio, fecha_termino)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [clienteId, titulo.trim(), descripcion || null, monto || null, fecha_inicio || null, fecha_termino || null]
    );
    await client.query(
      'INSERT INTO auditoria_logs (usuario_id, accion, detalle) VALUES ($1, $2, $3)',
      [req.user.id, 'CREAR_CONTRATO', `Creación de contrato ID: ${result.rows[0].id}`]
    );
    await client.query('COMMIT');
    const contrato = result.rows[0];
    return res.status(201).json({ ...contrato, estado: calcularEstado(contrato.fecha_termino) });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error al crear contrato:', error);
    return res.status(500).json({ error: 'No fue posible crear el contrato.' });
  } finally {
    client.release();
  }
});

// LIST contratos de la empresa, con estado calculado (RF-5.4)
router.get('/', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT contratos.*
       FROM contratos
       JOIN clientes ON clientes.id = contratos.cliente_id
       WHERE clientes.empresa_id = $1 AND clientes.eliminado_logico = FALSE
       ORDER BY contratos.created_at DESC`,
      [req.user.empresa_id]
    );
    const filas = result.rows.map((c) => ({ ...c, estado: calcularEstado(c.fecha_termino) }));
    return res.json(filas);
  } catch (error) {
    console.error('Error al listar contratos:', error);
    return res.status(500).json({ error: 'No fue posible obtener los contratos.' });
  }
});

module.exports = router;
