import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { createApp } from "./app";
import { createAiModel, createDemoModel } from "./ai/model";
import { loadConfig } from "./env";
import { log } from "./log";

const config = loadConfig();

if (!config.ai.apiKey && !config.ai.demoMode) {
  log("error", "startup", { message: "Falta AI_API_KEY. Configúrala o activa AI_DEMO_MODE=true." });
  process.exit(1);
}

const model = config.ai.demoMode ? createDemoModel() : createAiModel(config.ai);
const here = dirname(fileURLToPath(import.meta.url));
// En producción el servidor compilado vive en dist-server/ y el frontend en dist/.
const staticDir = config.isProduction ? resolve(here, "../dist") : undefined;

const app = createApp({ config, model, staticDir });
const server = app.listen(config.port, config.host, () => {
  log("info", "startup", {
    port: config.port,
    mode: model.kind,
    production: config.isProduction,
    static: Boolean(staticDir),
  });
});

const shutdown = () => {
  log("info", "shutdown");
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
