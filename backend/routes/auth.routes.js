const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const authMiddleware = require('../middleware/auth');
const { getJwtSecret } = require('../utils/jwt');

const router = express.Router();

const MAX_INTENTOS = 5;        // RF-1.3
const BLOQUEO_MINUTOS = 15;    // RF-1.3

router.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    return res.status(400).json({ error: 'Correo electrónico y contraseña son obligatorios.' });
  }

  try {
    const result = await pool.query(
      `SELECT id, empresa_id, nombre, email, password_hash, rol, intentos_fallidos, bloqueado_hasta
       FROM usuarios WHERE email = $1 AND activo = TRUE`,
      [email]
    );
    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Credenciales inválidas' });
    }

    const user = result.rows[0];

    // RF-1.3: ¿cuenta bloqueada actualmente?
    if (user.bloqueado_hasta && new Date(user.bloqueado_hasta) > new Date()) {
      const restanteMin = Math.ceil((new Date(user.bloqueado_hasta) - new Date()) / 60000);
      return res.status(423).json({
        error: `Cuenta bloqueada temporalmente por intentos fallidos. Intente nuevamente en ${restanteMin} minuto(s).`,
      });
    }

    const validPassword = await bcrypt.compare(password, user.password_hash);

    if (!validPassword) {
      // RF-1.3: suma intento y bloquea al llegar al máximo
      const intentos = (user.intentos_fallidos || 0) + 1;
      if (intentos >= MAX_INTENTOS) {
        await pool.query(
          `UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = NOW() + INTERVAL '${BLOQUEO_MINUTOS} minutes' WHERE id = $1`,
          [user.id]
        );
        return res.status(423).json({
          error: `Cuenta bloqueada por ${BLOQUEO_MINUTOS} minutos tras ${MAX_INTENTOS} intentos fallidos.`,
        });
      }
      await pool.query('UPDATE usuarios SET intentos_fallidos = $1 WHERE id = $2', [intentos, user.id]);
      return res.status(401).json({ error: 'Credenciales inválidas', intentos_restantes: MAX_INTENTOS - intentos });
    }

    // Éxito: reinicia contador y bloqueo
    await pool.query('UPDATE usuarios SET intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id = $1', [user.id]);

    const jti = crypto.randomUUID();
    const token = jwt.sign(
      { id: user.id, email: user.email, rol: user.rol, empresa_id: user.empresa_id, jti },
      getJwtSecret(),
      { expiresIn: '8h' }
    );
    return res.json({
      token,
      usuario: { id: user.id, nombre: user.nombre, rol: user.rol },
    });
  } catch (error) {
    console.error('Error al autenticar usuario:', error);
    return res.status(500).json({ error: 'No fue posible iniciar sesión.' });
  }
});

// RF-1.2 / DEF-001: cierre de sesión real (revoca el token actual)
router.post('/logout', authMiddleware, async (req, res) => {
  try {
    if (req.user.jti) {
      await pool.query(
        'INSERT INTO tokens_revocados (jti) VALUES ($1) ON CONFLICT (jti) DO NOTHING',
        [req.user.jti]
      );
    }
    return res.json({ mensaje: 'Sesión finalizada correctamente.' });
  } catch (error) {
    console.error('Error al cerrar sesión:', error);
    return res.status(500).json({ error: 'No fue posible cerrar la sesión.' });
  }
});

module.exports = router;
