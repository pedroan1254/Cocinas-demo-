import { describe, expect, it } from "vitest";
import { REFINE_SYSTEM_PROMPT, SYSTEM_PROMPT } from "../api/ai/prompt";

describe("prompts: nombres de pared para el cliente", () => {
  it("piden nombrar las paredes sin letras en los textos del cliente", () => {
    for (const p of [SYSTEM_PROMPT, REFINE_SYSTEM_PROMPT]) {
      expect(p).toContain("pared del fondo");
      expect(p).toContain("pared de la izquierda");
      expect(p).toMatch(/nunca por letra/);
    }
  });
});
