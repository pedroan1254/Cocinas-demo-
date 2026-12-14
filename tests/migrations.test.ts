import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { migrate } from "../api/db";
import { MIGRATIONS } from "../api/db/migrations";

const columns = (db: DatabaseSync, table: string) => (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);

describe("migración 4: fuera precios y totales", () => {
  it("parte de una base en versión 3, conserva el proyecto y borra las columnas de precios", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON;");
    // Base «antigua»: solo las migraciones 1 a 3.
    db.exec("CREATE TABLE schema_version (version INTEGER NOT NULL)");
    for (const m of MIGRATIONS.filter((x) => x.version <= 3)) {
      db.exec(m.sql);
      db.prepare("INSERT INTO schema_version (version) VALUES (?)").run(m.version);
    }
    expect(columns(db, "tenants")).toContain("pricing_json");
    expect(columns(db, "projects")).toContain("quote_total");

    db.prepare("INSERT INTO tenants (id, name, limit_designs_day, limit_refines_day, limit_variants_day, created_at, updated_at) VALUES ('t1', 'Tienda', 5, 5, 5, 1, 1)").run();
    db.prepare(
      `INSERT INTO projects (id, tenant_id, title, client_name, privacy_informed_at, design_summary, quote_total, status, created_at, updated_at)
       VALUES ('p1', 't1', 'Cocina de Marta', 'Marta', 1, 'Lineal', 8900, 'borrador', 1, 1)`,
    ).run();

    migrate(db);

    expect(columns(db, "tenants")).not.toContain("pricing_json");
    expect(columns(db, "projects")).not.toContain("quote_total");
    const p = db.prepare("SELECT id, title, client_name, design_summary FROM projects WHERE id = 'p1'").get() as Record<string, unknown>;
    expect(p).toMatchObject({ id: "p1", title: "Cocina de Marta", client_name: "Marta", design_summary: "Lineal" });
    const v = db.prepare("SELECT MAX(version) AS v FROM schema_version").get() as { v: number };
    expect(v.v).toBe(4);
  });
});
