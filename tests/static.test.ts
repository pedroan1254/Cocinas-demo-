import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../api/app";
import { loadConfig } from "../api/env";

let server: Server;
let base = "";

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "cocinas-static-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>app</title>");
  writeFileSync(join(dir, "admin.html"), "<!doctype html><title>admin</title>");
  const config = loadConfig({ NODE_ENV: "test", AI_DEMO_MODE: "false", USAGE_LOG_FILE: join(dir, "usage.jsonl") });
  const app = createApp({ config, staticDir: dir });
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe("estáticos y fallback de la app", () => {
  it("las rutas de la app devuelven el HTML con noindex", async () => {
    const r = await fetch(`${base}/proyectos/abc`);
    expect(r.status).toBe(200);
    expect(await r.text()).toContain("<title>app</title>");
    expect(r.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  it("las rutas con extensión que no existen dan 404, no el HTML", async () => {
    for (const p of ["/sitemap.xml", "/robots.txt", "/wp-login.php"]) {
      const r = await fetch(base + p);
      expect(r.status, p).toBe(404);
      expect(await r.text()).not.toContain("<title>");
      expect(r.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    }
  });

  it("la API también lleva noindex", async () => {
    const r = await fetch(`${base}/api/health`);
    expect(r.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });
});
