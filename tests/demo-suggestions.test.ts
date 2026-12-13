import { describe, expect, it } from "vitest";
import { interpretRefine } from "../api/ai/demoRefine";
import { CHAT_SUGGESTIONS } from "../ui/components/chat";
import { defaultRequest } from "../ui/state";
import { designFor } from "./helpers";

describe("sugerencias del chat en modo demostración", () => {
  const req = defaultRequest();
  const design = designFor(req);
  it.each(CHAT_SUGGESTIONS)("«%s» cambia algo visible en la cocina por defecto", (message) => {
    const r = interpretRefine(req, { design, message, history: [] });
    expect(r.kind).toBe("layout");
    if (r.kind !== "layout") return;
    const i = r.input as { runs: unknown; uppers: unknown; island: unknown; materials: unknown };
    const before = JSON.stringify([design.runs, design.uppers, design.island, design.materials]);
    expect(JSON.stringify([i.runs, i.uppers, i.island, i.materials])).not.toBe(before);
  });
});
