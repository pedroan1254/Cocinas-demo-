import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";

const COOKIE = "sid";

function sign(value: string, secret: string) {
  return createHmac("sha256", secret).update(value).digest("base64url").slice(0, 32);
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

/** Devuelve el identificador de sesión (cookie firmada, HttpOnly). La crea si no existe o no es válida. */
export function ensureSession(req: Request, res: Response, secret: string, secure: boolean): string {
  const raw = parseCookies(req.headers.cookie)[COOKIE];
  if (raw) {
    const [id, sig] = raw.split(".");
    if (id && sig) {
      const expected = sign(id, secret);
      if (expected.length === sig.length && timingSafeEqual(Buffer.from(expected), Buffer.from(sig))) return id;
    }
  }
  const id = randomBytes(16).toString("base64url");
  const value = `${id}.${sign(id, secret)}`;
  res.append(
    "Set-Cookie",
    `${COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 30}${secure ? "; Secure" : ""}`,
  );
  return id;
}
