/**
 * Protección de inicio de sesión en memoria: cuenta los fallos por IP y por usuario en una ventana
 * y bloquea temporalmente al llegar al máximo. Para varias instancias habría que compartirlo (Redis o la base).
 */
export class LoginGuard {
  private fails = new Map<string, number[]>();

  constructor(
    private opts: { maxPerUser: number; maxPerIp: number; windowMs: number },
    private now: () => number = Date.now,
  ) {}

  private recent(key: string): number[] {
    const t = this.now();
    const list = (this.fails.get(key) ?? []).filter((x) => t - x < this.opts.windowMs);
    if (list.length) this.fails.set(key, list);
    else this.fails.delete(key);
    return list;
  }

  /** true si la IP o el usuario están bloqueados. */
  blocked(scope: string, ip: string, user: string): boolean {
    return this.recent(`ip:${scope}:${ip}`).length >= this.opts.maxPerIp || this.recent(`u:${scope}:${user.toLowerCase()}`).length >= this.opts.maxPerUser;
  }

  failure(scope: string, ip: string, user: string) {
    for (const key of [`ip:${scope}:${ip}`, `u:${scope}:${user.toLowerCase()}`]) {
      const list = this.recent(key);
      list.push(this.now());
      this.fails.set(key, list);
    }
  }

  success(scope: string, user: string) {
    this.fails.delete(`u:${scope}:${user.toLowerCase()}`);
  }

  /** Para que no crezca sin límite con usuarios inventados. */
  cleanup() {
    for (const key of [...this.fails.keys()]) this.recent(key);
  }
}
