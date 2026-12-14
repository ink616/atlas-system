-- =====================================================================
--  Sistema de Gestión Atlas - Esquema de base de datos  (ERS v2.0)
--  Cambios v2.0:
--   - usuarios: control de intentos fallidos y bloqueo temporal (RF-1.3)
--   - clientes.datos_bancarios: ahora cifrado en reposo (TEXT, DEF-005)
--   - contratos: descripción, fecha_inicio y fecha_termino (RF-5.1 / RF-5.4)
--   - documentos: múltiples documentos por contrato (RF-5.2 / RF-5.3)
--   - documento_invitaciones: compartir documentos por invitación
--   - tokens_revocados: revocación de sesión en logout (RF-1.2 / DEF-001)
-- =====================================================================

CREATE TABLE IF NOT EXISTS empresas (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(150) NOT NULL,
    rut VARCHAR(12) UNIQUE NOT NULL,
    direccion VARCHAR(200),
    correo VARCHAR(100) NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS usuarios (
    id SERIAL PRIMARY KEY,
    empresa_id INT REFERENCES empresas(id) ON DELETE CASCADE,
    nombre VARCHAR(100) NOT NULL,
    email VARCHAR(100) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    rol VARCHAR(20) CHECK (rol IN ('ADMINISTRADOR', 'EDITOR')) NOT NULL,
    activo BOOLEAN DEFAULT TRUE,
    -- RF-1.3: bloqueo temporal tras N intentos fallidos
    intentos_fallidos INT DEFAULT 0,
    bloqueado_hasta TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS clientes (
    id SERIAL PRIMARY KEY,
    empresa_id INT REFERENCES empresas(id) ON DELETE CASCADE,
    rut VARCHAR(12) NOT NULL,
    razon_social VARCHAR(150) NOT NULL,
    -- DEF-005: datos bancarios CIFRADOS en reposo (AES-256-GCM, formato iv:tag:cipher en base64)
    datos_bancarios TEXT,
    eliminado_logico BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS contratos (
    id SERIAL PRIMARY KEY,
    cliente_id INT REFERENCES clientes(id) ON DELETE CASCADE,
    titulo VARCHAR(150) NOT NULL,
    descripcion TEXT,
    monto NUMERIC(12, 2),
    -- RF-5.4: el estado (activo/vence/expirado) se calcula con estas fechas
    fecha_inicio DATE,
    fecha_termino DATE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- RF-5.2 / RF-5.3: múltiples documentos por contrato, en storage interno referenciado en BD
CREATE TABLE IF NOT EXISTS documentos (
    id SERIAL PRIMARY KEY,
    contrato_id INT REFERENCES contratos(id) ON DELETE CASCADE,
    nombre_archivo VARCHAR(200) NOT NULL,
    tipo VARCHAR(10) CHECK (tipo IN ('pdf', 'doc', 'ppt', 'jpg', 'png')) NOT NULL,
    ruta_storage VARCHAR(255) NOT NULL,
    tamano_bytes INT,
    subido_por INT REFERENCES usuarios(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Compartir acceso a documentos de un contrato mediante invitación
CREATE TABLE IF NOT EXISTS documento_invitaciones (
    id SERIAL PRIMARY KEY,
    documento_id INT REFERENCES documentos(id) ON DELETE CASCADE,
    email_invitado VARCHAR(100) NOT NULL,
    permiso VARCHAR(10) CHECK (permiso IN ('lectura', 'edicion')) NOT NULL DEFAULT 'lectura',
    token VARCHAR(80) UNIQUE NOT NULL,
    estado VARCHAR(12) CHECK (estado IN ('pendiente', 'aceptada', 'revocada')) NOT NULL DEFAULT 'pendiente',
    invitado_por INT REFERENCES usuarios(id),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- RF-1.2 / DEF-001: lista de tokens revocados (logout real)
CREATE TABLE IF NOT EXISTS tokens_revocados (
    jti VARCHAR(64) PRIMARY KEY,
    revocado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS auditoria_logs (
    id SERIAL PRIMARY KEY,
    usuario_id INT REFERENCES usuarios(id),
    accion VARCHAR(100) NOT NULL,
    detalle TEXT,
    timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_clientes_empresa_activo
    ON clientes (empresa_id, eliminado_logico);
CREATE INDEX IF NOT EXISTS idx_contratos_cliente
    ON contratos (cliente_id);
CREATE INDEX IF NOT EXISTS idx_documentos_contrato
    ON documentos (contrato_id);
CREATE INDEX IF NOT EXISTS idx_auditoria_timestamp
    ON auditoria_logs (timestamp DESC);

-- ---------------------------------------------------------------------
--  Datos semilla (datos sintéticos de prueba)
-- ---------------------------------------------------------------------
INSERT INTO empresas (id, nombre, rut, direccion, correo)
VALUES (1, 'Transportes Bío Bío SpA', '76.543.210-K', 'Av. Prat 456, Concepción', 'contacto@biobio.cl')
ON CONFLICT (id) DO NOTHING;

-- Contraseña de los usuarios semilla: "Password123!" (hash bcrypt)
INSERT INTO usuarios (empresa_id, nombre, email, password_hash, rol)
VALUES
    (1, 'Administrador Atlas', 'admin@atlas.cl', '$2a$10$8uNpVz4i2H0deke0hBNcoO1.ZiJGcFUuKpMG7bgSrp80ZUCuSK5M2', 'ADMINISTRADOR'),
    (1, 'Editor Atlas', 'editor@atlas.cl', '$2a$10$8uNpVz4i2H0deke0hBNcoO1.ZiJGcFUuKpMG7bgSrp80ZUCuSK5M2', 'EDITOR')
ON CONFLICT (email) DO NOTHING;

-- El cliente semilla se crea sin datos bancarios en claro; se cargan vía API (quedan cifrados en reposo).
INSERT INTO clientes (id, empresa_id, rut, razon_social, datos_bancarios)
VALUES (25, 1, '99.888.777-6', 'Distribuidora del Sur Ltda.', NULL)
ON CONFLICT (id) DO NOTHING;

SELECT setval(pg_get_serial_sequence('empresas', 'id'), GREATEST((SELECT COALESCE(MAX(id), 1) FROM empresas), 1));
SELECT setval(pg_get_serial_sequence('usuarios', 'id'), GREATEST((SELECT COALESCE(MAX(id), 1) FROM usuarios), 1));
SELECT setval(pg_get_serial_sequence('clientes', 'id'), GREATEST((SELECT COALESCE(MAX(id), 1) FROM clientes), 1));
