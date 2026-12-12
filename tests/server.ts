import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "vitest";
import { createApp } from "../api/app";
import { loadConfig } from "../api/env";
import type { LayoutModel } from "../api/ai/model";
import { QuotaStore } from "../api/http/quota";

/** Palabras que nunca pueden llegar al cliente. */
export const PROVIDER = /claude|anthropic|sonnet|opus|haiku|request[-_]?id|req_/i;

export interface TestServer {
  base: string;
  close: () => Promise<void>;
  /** POST JSON; devuelve estado, cabeceras, texto y eventos NDJSON (si los hay). */
  post: (path: string, body: unknown, cookie?: string) => Promise<{ res: Response; text: string; events: any[]; cookie: string }>;
  get: (path: string, cookie?: string) => Promise<{ res: Response; json: any }>;
}

export async function startServer(model: LayoutModel, env: Record<string, string> = {}): Promise<TestServer> {
  const config = loadConfig({
    NODE_ENV: "test",
    AI_API_KEY: "test-key",
    AI_DEMO_MODE: "false",
    LIMIT_BURST_PER_MINUTE_IP: "100",
    LIMIT_DESIGNS_PER_DAY_IP: "1000",
    USAGE_LOG_FILE: join(mkdtempSync(join(tmpdir(), "cocinas-test-")), "usage.jsonl"),
    ...env,
  });
  const quota = new QuotaStore();
  const app = createApp({ config, model, quota });
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const cookieOf = (res: Response, fallback = "") => res.headers.get("set-cookie")?.split(";")[0] ?? fallback;
  return {
    base,
    close: () =>
      new Promise<void>((resolve) => {
        quota.dispose();
        server.close(() => resolve());
      }),
    async post(path, body, cookie = "") {
      const res = await fetch(base + path, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
        body: JSON.stringify(body),
      });
      const text = await res.text();
      const ndjson = res.headers.get("content-type")?.includes("ndjson");
      return { res, text, events: ndjson ? text.trim().split("\n").map((l) => JSON.parse(l)) : [], cookie: cookieOf(res, cookie) };
    },
    async get(path, cookie = "") {
      const res = await fetch(base + path, { headers: cookie ? { Cookie: cookie } : {} });
      return { res, json: await res.json() };
    },
  };
}

export function assertNoLeaks(res: Response, text: string) {
  expect(PROVIDER.test(text)).toBe(false);
  for (const [k, v] of res.headers) {
    expect(PROVIDER.test(k), k).toBe(false);
    expect(PROVIDER.test(v), `${k}: ${v}`).toBe(false);
  }
}
