import type { Response } from "express";

export interface NdjsonStream {
  /** Escribe un evento (una línea JSON). No hace nada si la conexión ya terminó. */
  send: (obj: unknown) => void;
  /** Se cancela cuando el cliente cierra la conexión antes de terminar. */
  controller: AbortController;
}

/** Abre una respuesta NDJSON sin búfer y enlaza el cierre del cliente con un AbortController. */
export function openNdjson(res: Response): NdjsonStream {
  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) controller.abort();
  });
  res.status(200);
  res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();
  const send = (obj: unknown) => {
    if (!res.writableEnded) res.write(JSON.stringify(obj) + "\n");
  };
  return { send, controller };
}
