const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const authMiddleware = require('../middleware/auth');
const rbacMiddleware = require('../middleware/rbac');
const { validarPassword } = require('../utils/password');

const router = express.Router();

// RF-3.1: el administrador crea/invita usuarios de su empresa y les asigna rol
router.post('/', authMiddleware, rbacMiddleware(['ADMINISTRADOR']), async (req, res) => {
  const { nombre, email, password, rol } = req.body || {};
  if (![nombre, email, password].every((v) => typeof v === 'string' && v.trim())) {
    return res.status(400).json({ error: 'Nombre, correo y contraseña son obligatorios.' });
  }
  if (!['ADMINISTRADOR', 'EDITOR'].includes(rol)) {
    return res.status(400).json({ error: 'El rol debe ser ADMINISTRADOR o EDITOR.' });
  }
  const chequeo = validarPassword(password);
  if (!chequeo.valido) {
    return res.status(400).json({ error: chequeo.error });
  }

  try {
    const hash = await bcrypt.hash(password, 10);
    const result = await pool.query(
      `INSERT INTO usuarios (empresa_id, nombre, email, password_hash, rol)
       VALUES ($1, $2, $3, $4, $5) RETURNING id, nombre, email, rol, activo`,
      [req.user.empresa_id, nombre.trim(), email.trim(), hash, rol]
    );
    await pool.query(
      'INSERT INTO auditoria_logs (usuario_id, accion, detalle) VALUES ($1, $2, $3)',
      [req.user.id, 'CREAR_USUARIO', `Alta de usuario ${email} con rol ${rol}`]
    );
    return res.status(201).json(result.rows[0]);
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'El correo ya se encuentra registrado.' });
    }
    console.error('Error al crear usuario:', error);
    return res.status(500).json({ error: 'No fue posible crear el usuario.' });
  }
});

// RB-2: lista solo usuarios de la propia empresa (admin)
router.get('/', authMiddleware, rbacMiddleware(['ADMINISTRADOR']), async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, nombre, email, rol, activo, created_at FROM usuarios WHERE empresa_id = $1 ORDER BY id',
      [req.user.empresa_id]
    );
    return res.json(result.rows);
  } catch (error) {
    console.error('Error al listar usuarios:', error);
    return res.status(500).json({ error: 'No fue posible obtener los usuarios.' });
  }
});

// RF-3.3: el administrador modifica el rol o el estado de un usuario de su empresa
router.put('/:id', authMiddleware, rbacMiddleware(['ADMINISTRADOR']), async (req, res) => {
  const userId = Number(req.params.id);
  const { rol, activo } = req.body || {};
  if (!Number.isInteger(userId) || userId < 1) {
    return res.status(400).json({ error: 'El identificador del usuario no es válido.' });
  }
  if (rol !== undefined && !['ADMINISTRADOR', 'EDITOR'].includes(rol)) {
    return res.status(400).json({ error: 'El rol debe ser ADMINISTRADOR o EDITOR.' });
  }
  try {
    const result = await pool.query(
      `UPDATE usuarios SET
         rol = COALESCE($1, rol),
         activo = COALESCE($2, activo)
       WHERE id = $3 AND empresa_id = $4
       RETURNING id, nombre, email, rol, activo`,
      [rol ?? null, typeof activo === 'boolean' ? activo : null, userId, req.user.empresa_id]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado.' });
    }
    await pool.query(
      'INSERT INTO auditoria_logs (usuario_id, accion, detalle) VALUES ($1, $2, $3)',
      [req.user.id, 'EDITAR_USUARIO', `Modificación de usuario ID: ${userId}`]
    );
    return res.json(result.rows[0]);
  } catch (error) {
    console.error('Error al editar usuario:', error);
    return res.status(500).json({ error: 'No fue posible editar el usuario.' });
  }
});

// RF-3.3: desactivar usuario (eliminación lógica)
router.delete('/:id', authMiddleware, rbacMiddleware(['ADMINISTRADOR']), async (req, res) => {
  const userId = Number(req.params.id);
  if (!Number.isInteger(userId) || userId < 1) {
    return res.status(400).json({ error: 'El identificador del usuario no es válido.' });
  }
  if (userId === req.user.id) {
    return res.status(400).json({ error: 'No puede desactivar su propia cuenta.' });
  }
  try {
    const result = await pool.query(
      'UPDATE usuarios SET activo = FALSE WHERE id = $1 AND empresa_id = $2 RETURNING id',
      [userId, req.user.empresa_id]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Usuario no encontrado.' });
    }
    await pool.query(
      'INSERT INTO auditoria_logs (usuario_id, accion, detalle) VALUES ($1, $2, $3)',
      [req.user.id, 'DESACTIVAR_USUARIO', `Desactivación de usuario ID: ${userId}`]
    );
    return res.json({ mensaje: `Usuario ID ${userId} desactivado.` });
  } catch (error) {
    console.error('Error al desactivar usuario:', error);
    return res.status(500).json({ error: 'No fue posible desactivar el usuario.' });
  }
});

module.exports = router;
