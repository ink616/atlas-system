const { Pool } = require('pg');

// DEF-007: la contraseña de BD viene SOLO del entorno, sin valor por defecto en el código.
if (!process.env.DB_PASSWORD) {
  throw new Error('DB_PASSWORD no está definida en el entorno.');
}

const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USER || 'atlas_admin',
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME || 'atlas_db',
});

pool.on('error', (error) => {
  console.error('Error inesperado en el pool de PostgreSQL:', error);
});

module.exports = pool;
