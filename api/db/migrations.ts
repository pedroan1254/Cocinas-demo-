/** Migraciones versionadas. Cada una se ejecuta una vez, en orden, dentro de una transacción. */
export const MIGRATIONS: { version: number; sql: string }[] = [
  {
    version: 1,
    sql: `
      CREATE TABLE admins (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        last_login_at INTEGER
      );
      CREATE TABLE tenants (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        contact_email TEXT,
        contact_phone TEXT,
        status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
        ai_key_enc TEXT,
        ai_key_last4 TEXT,
        ai_model TEXT,
        limit_designs_day INTEGER NOT NULL,
        limit_refines_day INTEGER NOT NULL,
        limit_variants_day INTEGER NOT NULL,
        monthly_budget_usd REAL,
        notes TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE TABLE tenant_users (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        must_change_password INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        last_login_at INTEGER
      );
      CREATE INDEX idx_tenant_users_tenant ON tenant_users(tenant_id);
      CREATE TABLE sessions (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL CHECK (kind IN ('admin','tenant')),
        subject_id TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL,
        last_seen_at INTEGER NOT NULL,
        ip TEXT,
        user_agent TEXT
      );
      CREATE INDEX idx_sessions_subject ON sessions(kind, subject_id);
      CREATE TABLE usage (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('design','refine','variants')),
        mode TEXT NOT NULL CHECK (mode IN ('ai','demo')),
        input_tokens INTEGER NOT NULL DEFAULT 0,
        output_tokens INTEGER NOT NULL DEFAULT 0,
        cache_read_tokens INTEGER NOT NULL DEFAULT 0,
        cache_write_tokens INTEGER NOT NULL DEFAULT 0,
        cost_usd REAL NOT NULL DEFAULT 0,
        ok INTEGER NOT NULL DEFAULT 1,
        ms INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX idx_usage_tenant_time ON usage(tenant_id, created_at);
      CREATE TABLE audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        admin_id TEXT,
        action TEXT NOT NULL,
        target TEXT,
        created_at INTEGER NOT NULL
      );
    `,
  },
  {
    version: 2,
    sql: `
      CREATE TABLE projects (
        id TEXT PRIMARY KEY,
        tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        client_name TEXT NOT NULL,
        client_phone TEXT,
        client_email TEXT,
        client_address TEXT,
        client_notes TEXT,
        privacy_informed_at INTEGER NOT NULL,
        design_json TEXT,
        design_summary TEXT NOT NULL DEFAULT '',
        quote_total REAL,
        status TEXT NOT NULL DEFAULT 'borrador' CHECK (status IN ('borrador','presentado','aceptado','descartado')),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
      CREATE INDEX idx_projects_tenant_updated ON projects(tenant_id, updated_at);
    `,
  },
  {
    version: 3,
    // Override parcial de precios por empresa (JSON). NULL = valores por defecto.
    sql: `ALTER TABLE tenants ADD COLUMN pricing_json TEXT;`,
  },
  {
    version: 4,
    // La app ya no calcula precios: fuera el override de precios por empresa y el total de cada proyecto.
    // Ningún índice ni vista usa estas columnas, así que DROP COLUMN es seguro y conserva los proyectos.
    sql: `
      ALTER TABLE tenants DROP COLUMN pricing_json;
      ALTER TABLE projects DROP COLUMN quote_total;
    `,
  },
];
