import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { createApp } from "./app";
import { bootstrapAdmin } from "./bootstrap";
import { openDb } from "./db";
import { Store } from "./db/store";
import { loadConfig } from "./env";
import { log } from "./log";

const config = loadConfig();

if (config.encryptionKeyIsDefault) {
  log("warn", "startup", { message: "DATA_ENCRYPTION_KEY no definida: se usa una clave de desarrollo. No la uses en producción." });
}

const dbFile = resolve(config.dataDir, "app.db");
const store = new Store(openDb(dbFile));
await bootstrapAdmin(store, config);
if (store.countAdmins() === 0) {
  log("warn", "startup", { message: "No hay administradores. Crea uno con `npm run admin:create` o con ADMIN_BOOTSTRAP_EMAIL y ADMIN_BOOTSTRAP_PASSWORD." });
}

const here = dirname(fileURLToPath(import.meta.url));
// En producción el servidor compilado vive en dist-server/ y el frontend en dist/.
const staticDir = config.isProduction ? resolve(here, "../dist") : undefined;

const app = createApp({ config, store, staticDir });
const server = app.listen(config.port, config.host, () => {
  log("info", "startup", {
    port: config.port,
    demoFallback: config.ai.demoMode,
    production: config.isProduction,
    static: Boolean(staticDir),
    tenants: store.listTenants().length,
  });
});

const shutdown = () => {
  log("info", "shutdown");
  server.close(() => {
    store.db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
