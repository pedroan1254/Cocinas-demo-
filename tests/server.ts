import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "vitest";
import { createApp } from "../api/app";
import type { KeyChecker } from "../api/ai/keyCheck";
import type { TenantModels } from "../api/ai/tenantModels";
import { openDb } from "../api/db";
import { Store, type TenantCreate } from "../api/db/store";
import { loadConfig, type ServerConfig } from "../api/env";
import type { LayoutModel } from "../api/ai/model";
import { QuotaStore } from "../api/http/quota";
import { hashPassword } from "../api/security/password";
import { encryptSecret } from "../api/security/secrets";

/** Palabras que nunca pueden llegar al cliente. */
export const PROVIDER = /claude|anthropic|sonnet|opus|haiku|request[-_]?id|req_/i;

export interface Reply {
  res: Response;
  text: string;
  events: any[];
  json: any;
  cookie: string;
}

export interface TestServer {
  base: string;
  config: ServerConfig;
  store: Store;
  /** Reloj controlable de las sesiones, el bloqueo de login y las cuotas. */
  clock: { t: number };
  /** Cookie de la tienda con la que se inició sesión por defecto ("" si se pidió login: false). */
  cookie: string;
  close: () => Promise<void>;
  /** POST JSON con la cookie por defecto (o la indicada; "" = sin cookie). */
  post: (path: string, body: unknown, cookie?: string, headers?: Record<string, string>) => Promise<Reply>;
  get: (path: string, cookie?: string) => Promise<{ res: Response; json: any }>;
  /** Petición cualquiera (PUT, PATCH, DELETE…) siempre con Content-Type JSON salvo que se indique otra cabecera. */
  send: (method: string, path: string, body?: unknown, cookie?: string, headers?: Record<string, string>) => Promise<Reply>;
}

export interface StartOptions {
  /** Inicia sesión con una tienda de prueba (por defecto, sí). */
  login?: boolean;
  models?: TenantModels;
  checkKey?: KeyChecker;
  /** Límites de la tienda por defecto. */
  tenant?: Partial<TenantCreate>;
}

export const TEST_PASSWORD = "contraseña-segura-1";
export const FAKE_KEY = "sk-test-0123456789abcdefghij-WXYZ";

export async function startServer(model: LayoutModel | undefined, env: Record<string, string> = {}, opts: StartOptions = {}): Promise<TestServer> {
  const config = loadConfig({
    NODE_ENV: "test",
    AI_DEMO_MODE: "false",
    LIMIT_BURST_PER_MINUTE_IP: "100",
    USAGE_LOG_FILE: join(mkdtempSync(join(tmpdir(), "cocinas-test-")), "usage.jsonl"),
    ...env,
  });
  const clock = { t: Date.now() };
  const now = () => clock.t;
  const store = new Store(openDb(":memory:"), now);
  const quota = new QuotaStore(now);
  const app = createApp({ config, store, model, models: opts.models, quota, now, checkKey: opts.checkKey });
  const server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const srv: TestServer = {
    base,
    config,
    store,
    clock,
    cookie: "",
    close: () =>
      new Promise<void>((resolve) => {
        quota.dispose();
        server.close(() => resolve());
      }),
    async send(method, path, body, cookie, headers = {}) {
      const c = cookie ?? srv.cookie;
      const res = await fetch(base + path, {
        method,
        headers: { "Content-Type": "application/json", ...(c ? { Cookie: c } : {}), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      const ndjson = res.headers.get("content-type")?.includes("ndjson");
      let json: any = null;
      if (!ndjson) {
        try {
          json = JSON.parse(text);
        } catch {
          json = null;
        }
      }
      return {
        res,
        text,
        json,
        events: ndjson ? text.trim().split("\n").map((l) => JSON.parse(l)) : [],
        cookie: cookieFrom(res, ["ses", "adm"]) || c,
      };
    },
    post: (path, body, cookie, headers) => srv.send("POST", path, body, cookie, headers),
    async get(path, cookie) {
      const c = cookie ?? srv.cookie;
      const res = await fetch(base + path, { headers: c ? { Cookie: c } : {} });
      return { res, json: await res.json() };
    },
  };
  if (opts.login !== false) srv.cookie = (await loginAsTenant(srv, { ...opts.tenant })).cookie;
  return srv;
}

function cookieFrom(res: Response, names: string[]): string {
  return res.headers.getSetCookie().map((c) => c.split(";")[0]!).find((c) => names.some((n) => c.startsWith(`${n}=`) && c.length > n.length + 1)) ?? "";
}

let counter = 0;

/** Crea una tienda (con su usuario) directamente en la base e inicia sesión con ella. */
export async function loginAsTenant(
  srv: TestServer,
  opts: Partial<TenantCreate> & { username?: string; password?: string; withKey?: boolean; mustChangePassword?: boolean } = {},
) {
  counter++;
  const username = opts.username ?? `tienda${counter}`;
  const password = opts.password ?? TEST_PASSWORD;
  const key = opts.withKey ? FAKE_KEY : null;
  const { tenant, user } = srv.store.createTenant(
    {
      name: opts.name ?? `Tienda ${counter}`,
      limitDesignsDay: opts.limitDesignsDay ?? srv.config.limits.designsPerDayPerSession,
      limitRefinesDay: opts.limitRefinesDay ?? srv.config.limits.refinesPerDayPerSession,
      limitVariantsDay: opts.limitVariantsDay ?? srv.config.limits.variantsPerDayPerSession,
      monthlyBudgetUsd: opts.monthlyBudgetUsd ?? null,
      aiModel: opts.aiModel ?? null,
      aiKeyEnc: key ? encryptSecret(key, srv.config.encryptionKey) : (opts.aiKeyEnc ?? null),
      aiKeyLast4: key ? key.slice(-4) : null,
    },
    { username, passwordHash: await hashPassword(password), mustChangePassword: opts.mustChangePassword ?? false },
  );
  const r = await srv.send("POST", "/api/auth/login", { username, password }, "");
  expect(r.res.status).toBe(200);
  return { cookie: cookieFrom(r.res, ["ses"]), tenant, user, username, password };
}

/** Crea un admin y devuelve su cookie de sesión. */
export async function loginAsAdmin(srv: TestServer, email = "admin@ejemplo.es", password = "admin-contraseña-1") {
  let admin = srv.store.findAdminByEmail(email);
  admin ??= srv.store.createAdmin(email, await hashPassword(password));
  const r = await srv.send("POST", "/api/admin/login", { email, password }, "");
  expect(r.res.status).toBe(200);
  return { cookie: cookieFrom(r.res, ["adm"]), admin, email, password };
}

export function assertNoLeaks(res: Response, text: string) {
  expect(PROVIDER.test(text)).toBe(false);
  for (const [k, v] of res.headers) {
    expect(PROVIDER.test(k), k).toBe(false);
    expect(PROVIDER.test(v), `${k}: ${v}`).toBe(false);
  }
}
