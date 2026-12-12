/**
 * Cupos en memoria: diarios por sesión y por IP, y ráfagas por minuto.
 * Para varias instancias, sustituir por un almacén compartido (Redis).
 */
export class QuotaStore {
  private daily = new Map<string, { day: string; count: number }>();
  private bursts = new Map<string, number[]>();
  private timer: NodeJS.Timeout;

  constructor(private now: () => number = Date.now) {
    this.timer = setInterval(() => this.cleanup(), 10 * 60 * 1000);
    this.timer.unref();
  }

  private day() {
    return new Date(this.now()).toISOString().slice(0, 10);
  }

  used(key: string): number {
    const e = this.daily.get(key);
    return e && e.day === this.day() ? e.count : 0;
  }

  consume(key: string): void {
    const day = this.day();
    const e = this.daily.get(key);
    this.daily.set(key, { day, count: e && e.day === day ? e.count + 1 : 1 });
  }

  refund(key: string): void {
    const e = this.daily.get(key);
    if (e && e.count > 0) e.count--;
  }

  /** Devuelve true si la petición entra en la ventana de 60 s. */
  burst(key: string, limit: number): boolean {
    const t = this.now();
    const list = (this.bursts.get(key) ?? []).filter((x) => t - x < 60_000);
    if (list.length >= limit) {
      this.bursts.set(key, list);
      return false;
    }
    list.push(t);
    this.bursts.set(key, list);
    return true;
  }

  private cleanup() {
    const day = this.day();
    for (const [k, v] of this.daily) if (v.day !== day) this.daily.delete(k);
    const t = this.now();
    for (const [k, v] of this.bursts) if (!v.some((x) => t - x < 60_000)) this.bursts.delete(k);
  }

  dispose() {
    clearInterval(this.timer);
  }
}

export interface QuotaRequest {
  sessionKey: string;
  sessionLimit: number;
  ipKey: string;
  ipLimit: number;
  burstLimit: number;
}

export type QuotaDenied = "session" | "ip" | "burst";

/**
 * Comprueba y consume el cupo de sesión, el diario por IP y la ráfaga.
 * Devuelve una función para reembolsar si la petición no llega a buen puerto.
 */
export function reserveQuota(store: QuotaStore, q: QuotaRequest): { ok: true; refund: () => void } | { ok: false; reason: QuotaDenied } {
  if (store.used(q.sessionKey) >= q.sessionLimit) return { ok: false, reason: "session" };
  if (store.used(q.ipKey) >= q.ipLimit) return { ok: false, reason: "ip" };
  if (!store.burst(q.ipKey, q.burstLimit)) return { ok: false, reason: "burst" };
  store.consume(q.sessionKey);
  store.consume(q.ipKey);
  return {
    ok: true,
    refund: () => {
      store.refund(q.sessionKey);
      store.refund(q.ipKey);
    },
  };
}
