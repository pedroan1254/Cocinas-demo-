import { createHash, randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import type { ServerConfig } from "../env";
import type { SessionKind, SessionRow, Store } from "../db/store";
import { parseCookies } from "../http/session";

export const COOKIE_NAMES: Record<SessionKind, string> = { tenant: "ses", admin: "adm" };
const COOKIE_PATH: Record<SessionKind, string> = { tenant: "/api", admin: "/api/admin" };

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export interface ResolvedSession {
  session: SessionRow;
  /** Hash del token (clave de la fila). */
  idHash: string;
}

/** Sesiones en base de datos con cookie httpOnly. El token nunca se guarda en claro. */
export class SessionManager {
  private lastPurge = 0;

  constructor(
    private store: Store,
    private cfg: ServerConfig["auth"],
    private secure: boolean,
    private now: () => number = Date.now,
  ) {}

  private idle(kind: SessionKind) {
    return kind === "admin" ? this.cfg.adminIdleMs : this.cfg.tenantIdleMs;
  }
  private absolute(kind: SessionKind) {
    return kind === "admin" ? this.cfg.adminAbsoluteMs : this.cfg.tenantAbsoluteMs;
  }

  private cookie(kind: SessionKind, value: string, maxAgeSec: number) {
    return `${COOKIE_NAMES[kind]}=${value}; Path=${COOKIE_PATH[kind]}; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${this.secure ? "; Secure" : ""}`;
  }

  private tokenOf(req: Request, kind: SessionKind): string | null {
    const raw = parseCookies(req.headers.cookie)[COOKIE_NAMES[kind]];
    return raw && /^[A-Za-z0-9_-]{43}$/.test(raw) ? raw : null;
  }

  /** Crea una sesión nueva (rotación: cierra la que viniera en la petición) y escribe la cookie. */
  create(req: Request, res: Response, kind: SessionKind, subjectId: string): void {
    this.destroy(req, res, kind);
    this.purgeSometimes();
    const token = randomBytes(32).toString("base64url");
    const absolute = this.absolute(kind);
    this.store.createSession({
      idHash: hashToken(token),
      kind,
      subjectId,
      expiresAt: this.now() + absolute,
      ip: req.ip ?? req.socket.remoteAddress ?? "",
      userAgent: String(req.headers["user-agent"] ?? ""),
    });
    res.append("Set-Cookie", this.cookie(kind, token, Math.floor(absolute / 1000)));
  }

  /** Devuelve la sesión válida de la petición (comprueba caducidad absoluta e inactividad) o null. */
  resolve(req: Request, kind: SessionKind): ResolvedSession | null {
    const token = this.tokenOf(req, kind);
    if (!token) return null;
    const idHash = hashToken(token);
    const session = this.store.getSession(idHash);
    if (!session || session.kind !== kind) return null;
    const t = this.now();
    if (session.expiresAt <= t || session.lastSeenAt + this.idle(kind) <= t) {
      this.store.deleteSession(idHash);
      return null;
    }
    if (t - session.lastSeenAt > 60_000) this.store.touchSession(idHash);
    return { session, idHash };
  }

  destroy(req: Request, res: Response, kind: SessionKind): void {
    const token = this.tokenOf(req, kind);
    if (token) this.store.deleteSession(hashToken(token));
    res.append("Set-Cookie", this.cookie(kind, "", 0));
  }

  /** Limpia las caducadas como mucho una vez cada 5 minutos. */
  private purgeSometimes() {
    const t = this.now();
    if (t - this.lastPurge < 5 * 60_000) return;
    this.lastPurge = t;
    this.store.purgeSessions({ tenant: this.cfg.tenantIdleMs, admin: this.cfg.adminIdleMs });
  }

  purge() {
    this.store.purgeSessions({ tenant: this.cfg.tenantIdleMs, admin: this.cfg.adminIdleMs });
  }
}
