import { describe, expect, it } from "vitest";
import { createHistory } from "../ui/components/history";

describe("pila de deshacer y rehacer", () => {
  it("empieza vacía", () => {
    const h = createHistory<number>();
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(false);
    expect(h.undo(1)).toBeNull();
    expect(h.redo(1)).toBeNull();
  });

  it("deshace y rehace en orden", () => {
    const h = createHistory<string>();
    h.push("a"); // a -> b
    h.push("b"); // b -> c
    expect(h.undo("c")).toBe("b");
    expect(h.undo("b")).toBe("a");
    expect(h.canUndo).toBe(false);
    expect(h.redo("a")).toBe("b");
    expect(h.redo("b")).toBe("c");
    expect(h.canRedo).toBe(false);
  });

  it("un cambio nuevo vacía el rehacer", () => {
    const h = createHistory<string>();
    h.push("a");
    h.undo("b");
    expect(h.canRedo).toBe(true);
    h.push("a");
    expect(h.canRedo).toBe(false);
    expect(h.canUndo).toBe(true);
  });

  it("limita la pila a 10 y descarta lo más antiguo", () => {
    const h = createHistory<number>(10);
    for (let i = 0; i < 15; i++) h.push(i);
    const seen: number[] = [];
    let cur = 15;
    for (let prev = h.undo(cur); prev !== null; prev = h.undo(cur)) {
      seen.push(prev);
      cur = prev;
    }
    expect(seen).toHaveLength(10);
    expect(seen[0]).toBe(14);
    expect(seen.at(-1)).toBe(5);
  });

  it("clear lo reinicia todo", () => {
    const h = createHistory<number>();
    h.push(1);
    h.undo(2);
    h.clear();
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(false);
  });
});
