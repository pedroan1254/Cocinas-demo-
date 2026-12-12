import type { KitchenDesign } from "../../schema/design";
import { islandLongAxis, islandModuleOrigin, islandRect, placeModules, roundCm, runDepth, runModules, toWorld, wallFrame, wallLength } from "../../validation/geometry";
import { ariaLabelFor, describeElement } from "./names";

/**
 * Capa interactiva sobre la planta acotada: convierte el SVG en un widget de
 * selección (listbox), con teclado, selección visible y arrastre de módulos
 * con ratón, lápiz o dedo. No regenera el SVG durante el arrastre: solo mueve
 * un fantasma y un indicador de inserción.
 */
export type PlanLayerName = "base" | "upper";

export interface PlanLayerOptions {
  onSelect: (id: string | null, source: "pointer" | "keyboard") => void;
  /** Suelta tras arrastrar: posición de destino (sin contar rellenos). */
  onDrop: (id: string, toIndex: number) => void;
  /** Mayús + flecha: mueve una posición. */
  onNudge: (id: string, delta: -1 | 1) => void;
  onDelete: (id: string) => void;
  isLocked: () => boolean;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const DRAG_THRESHOLD = 5;
const LONG_PRESS_MS = 320;

interface Item {
  id: string;
  el: SVGElement;
  group: number;
  /** Posición relativa (0..1) del centro dentro de su pared o isla. */
  frac: number;
}

interface DragState {
  id: string;
  pointerId: number;
  startClient: { x: number; y: number };
  active: boolean;
  /** Eje y origen del tramo para convertir puntero → posición a lo largo del tramo. */
  axis: { dir: { x: number; z: number }; origin: { x: number; z: number } };
  placements: { id: string; start: number; end: number }[];
  from: number;
  startU: number;
  depth: number;
  frame: ReturnType<typeof wallFrame> | null;
  ghost: SVGGElement | null;
  indicator: SVGLineElement | null;
  target: number;
  timer: number;
  touch: boolean;
}

export function createPlanLayer(opts: PlanLayerOptions) {
  let svg: SVGSVGElement | null = null;
  let design: KitchenDesign | null = null;
  let items: Item[] = [];
  let selectedId: string | null = null;
  let layer: PlanLayerName = "base";
  let drag: DragState | null = null;
  let overlay: SVGGElement | null = null;
  let enabled = false;

  const el = (id: string) => items.find((i) => i.id === id)?.el ?? null;
  const num = (e: Element, name: string) => Number(e.getAttribute(name) ?? 0);

  function buildItems(d: KitchenDesign, root: SVGSVGElement) {
    const byId = new Map<string, SVGElement>();
    root.querySelectorAll<SVGElement>("[data-module-id]").forEach((e) => byId.set(e.getAttribute("data-module-id")!, e));
    root.querySelectorAll<SVGElement>("[data-upper-id]").forEach((e) => byId.set(e.getAttribute("data-upper-id")!, e));
    const out: Item[] = [];
    let group = 0;
    const push = (id: string, frac: number) => {
      const e = byId.get(id);
      if (e) out.push({ id, el: e, group, frac });
    };
    for (const run of d.runs) {
      const L = wallLength(d.room, run.wall);
      const mods = runModules(run).filter((p) => p.module.type !== "filler");
      mods.forEach((p) => push(p.module.id, (p.start + p.end) / 2 / L));
      if (mods.length) group++;
      const ups = d.uppers.filter((u) => u.wall === run.wall).sort((a, b) => a.offset - b.offset);
      ups.forEach((u) => push(u.id, (u.offset + u.width / 2) / L));
      if (ups.length) group++;
    }
    const isl = d.island;
    if (isl) {
      const mods = isl.modules.filter((m) => m.type !== "filler");
      mods.forEach((m, i) => push(m.id, (i + 0.5) / mods.length));
      if (mods.length) group++;
    }
    // Altos de paredes sin tramo.
    const extra = d.uppers.filter((u) => !d.runs.some((r) => r.wall === u.wall));
    extra.forEach((u) => push(u.id, 0.5));
    return out;
  }

  function decorate() {
    if (!svg || !design) return;
    svg.classList.add("fp--edit");
    svg.setAttribute("role", "listbox");
    svg.removeAttribute("aria-labelledby");
    svg.setAttribute(
      "aria-label",
      "Planta editable. Flechas izquierda y derecha: otro mueble del tramo. Flechas arriba y abajo: otro tramo o los altos. Mayús con flechas izquierda o derecha: mover. Suprimir: eliminar. Escape: soltar.",
    );
    items = buildItems(design, svg);
    for (const it of items) {
      const info = describeElement(design, it.id);
      it.el.setAttribute("role", "option");
      it.el.setAttribute("tabindex", "-1");
      it.el.setAttribute("aria-label", info ? ariaLabelFor(info) : it.id);
      it.el.setAttribute("aria-selected", String(it.id === selectedId));
      it.el.setAttribute("data-layer", it.el.hasAttribute("data-upper-id") ? "upper" : "base");
    }
    syncTabStops();
    paintSelection();
    applyLayer();
  }

  function syncTabStops() {
    const target = (selectedId && items.find((i) => i.id === selectedId)) || items.find((i) => i.el.getAttribute("data-layer") === layer) || items[0];
    for (const it of items) it.el.setAttribute("tabindex", it === target ? "0" : "-1");
  }

  function applyLayer() {
    if (!svg) return;
    svg.classList.toggle("fp--layer-base", layer === "base");
    svg.classList.toggle("fp--layer-upper", layer === "upper");
  }

  function paintSelection() {
    overlay?.remove();
    overlay = null;
    if (!svg) return;
    for (const it of items) it.el.setAttribute("aria-selected", String(it.id === selectedId));
    const target = selectedId ? el(selectedId) : null;
    if (!target || !design) return;
    const g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("class", "fp-sel");
    g.setAttribute("pointer-events", "none");
    const x = num(target, "x");
    const y = num(target, "y");
    const w = num(target, "width");
    const hgt = num(target, "height");
    const box = document.createElementNS(SVG_NS, "rect");
    box.setAttribute("class", `fp-sel__box${target.hasAttribute("data-upper-id") ? " fp-sel__box--upper" : ""}`);
    box.setAttribute("x", String(x));
    box.setAttribute("y", String(y));
    box.setAttribute("width", String(w));
    box.setAttribute("height", String(hgt));
    g.append(box);
    if (target.hasAttribute("data-module-id")) {
      // Asas en los extremos del eje del tramo: indican que se puede arrastrar.
      const horizontal = w >= hgt;
      const gl = Math.min(Math.max(hgt * 0.35, 12), 26);
      const gw = 5;
      const grips = horizontal
        ? [
            [x - gw / 2, y + hgt / 2 - gl / 2, gw, gl],
            [x + w - gw / 2, y + hgt / 2 - gl / 2, gw, gl],
          ]
        : [
            [x + w / 2 - gl / 2, y - gw / 2, gl, gw],
            [x + w / 2 - gl / 2, y + hgt - gw / 2, gl, gw],
          ];
      for (const [gx, gy, gwid, ghei] of grips as number[][]) {
        const grip = document.createElementNS(SVG_NS, "rect");
        grip.setAttribute("class", "fp-sel__grip");
        grip.setAttribute("x", String(gx));
        grip.setAttribute("y", String(gy));
        grip.setAttribute("width", String(gwid));
        grip.setAttribute("height", String(ghei));
        grip.setAttribute("rx", "2.5");
        g.append(grip);
      }
    }
    svg.append(g);
    overlay = g;
  }

  /* ---------- Teclado ---------- */
  function onKeyDown(e: KeyboardEvent) {
    if (!enabled || !design) return;
    const current = items.find((i) => i.el === e.target) ?? items.find((i) => i.id === selectedId);
    if (e.key === "Escape") {
      if (drag?.active) {
        e.preventDefault();
        e.stopPropagation();
        endDrag(false);
      } else if (selectedId) {
        e.preventDefault();
        e.stopPropagation();
        opts.onSelect(null, "keyboard");
        (svg?.closest<HTMLElement>(".ws-plan__scroll") ?? svg)?.focus?.({ preventScroll: true });
      }
      return;
    }
    if (!current) return;
    const moveTo = (it: Item | undefined) => {
      if (!it) return;
      e.preventDefault();
      focusItem(it);
      opts.onSelect(it.id, "keyboard");
    };
    const groupItems = items.filter((i) => i.group === current.group);
    const idx = groupItems.indexOf(current);
    switch (e.key) {
      case "ArrowLeft":
      case "ArrowRight": {
        const delta = e.key === "ArrowLeft" ? -1 : 1;
        if (e.shiftKey) {
          e.preventDefault();
          if (!opts.isLocked() && current.el.hasAttribute("data-module-id")) opts.onNudge(current.id, delta);
          return;
        }
        moveTo(groupItems[idx + delta]);
        e.preventDefault();
        return;
      }
      case "Home":
        return moveTo(groupItems[0]);
      case "End":
        return moveTo(groupItems[groupItems.length - 1]);
      case "ArrowUp":
      case "ArrowDown": {
        e.preventDefault();
        const groups = [...new Set(items.map((i) => i.group))];
        const next = groups[groups.indexOf(current.group) + (e.key === "ArrowUp" ? -1 : 1)];
        if (next === undefined) return;
        const candidates = items.filter((i) => i.group === next);
        const best = candidates.reduce((a, b) => (Math.abs(b.frac - current.frac) < Math.abs(a.frac - current.frac) ? b : a));
        focusItem(best);
        opts.onSelect(best.id, "keyboard");
        return;
      }
      case "Enter":
      case " ":
        e.preventDefault();
        opts.onSelect(current.id, "keyboard");
        return;
      case "Delete":
      case "Backspace":
        e.preventDefault();
        if (!opts.isLocked() && current.el.hasAttribute("data-module-id")) opts.onDelete(current.id);
        return;
    }
  }

  function focusItem(it: Item) {
    for (const o of items) o.el.setAttribute("tabindex", o === it ? "0" : "-1");
    (it.el as unknown as HTMLElement).focus({ preventScroll: true });
    it.el.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  /* ---------- Puntero y arrastre ---------- */
  const toPlan = (clientX: number, clientY: number) => {
    const m = svg!.getScreenCTM();
    if (!m) return { x: 0, z: 0 };
    const pt = svg!.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const p = pt.matrixTransform(m.inverse());
    return { x: p.x, z: p.y };
  };

  function onPointerDown(e: PointerEvent) {
    if (!enabled || !design || (e.pointerType === "mouse" && e.button !== 0)) return;
    const optionEl = (e.target as Element).closest?.('[role="option"]') as SVGElement | null;
    const it = optionEl ? items.find((i) => i.el === optionEl) : undefined;
    if (!it || !it.el.hasAttribute("data-module-id") || opts.isLocked()) {
      drag = null;
      return;
    }
    const ctx = dragContext(design, it.id);
    if (!ctx) return;
    drag = {
      id: it.id,
      pointerId: e.pointerId,
      startClient: { x: e.clientX, y: e.clientY },
      active: false,
      ...ctx,
      ghost: null,
      indicator: null,
      target: ctx.from,
      timer: 0,
      touch: e.pointerType === "touch",
    };
    if (drag.touch) {
      // En táctil se arrastra tras una pulsación larga; un gesto rápido sigue desplazando la planta.
      drag.timer = window.setTimeout(() => {
        if (drag && !drag.active) beginDrag(e.pointerId);
      }, LONG_PRESS_MS);
    }
  }

  function dragContext(d: KitchenDesign, id: string) {
    for (const run of d.runs) {
      const pms = runModules(run).filter((p) => p.module.type !== "filler");
      const from = pms.findIndex((p) => p.module.id === id);
      if (from < 0) continue;
      const f = wallFrame(d.room, run.wall);
      const depth = runDepth(run, d.standards, d.brief.appliances.fridge);
      const startU = (pms[from]!.start + pms[from]!.end) / 2;
      return { axis: { dir: f.dir, origin: f.start }, placements: pms.map((p) => ({ id: p.module.id, start: p.start, end: p.end })), from, startU, depth, frame: f };
    }
    if (d.island) {
      const pms = placeModules(d.island.modules, islandModuleOrigin(d.island)).filter((p) => p.module.type !== "filler");
      const from = pms.findIndex((p) => p.module.id === id);
      if (from >= 0) {
        const alongX = islandLongAxis(d.island) === "x";
        const r = islandRect(d.island);
        return {
          axis: { dir: alongX ? { x: 1, z: 0 } : { x: 0, z: 1 }, origin: { x: 0, z: 0 } },
          placements: pms.map((p) => ({ id: p.module.id, start: p.start, end: p.end })),
          from,
          startU: (pms[from]!.start + pms[from]!.end) / 2,
          depth: alongX ? r.z1 - r.z0 : r.x1 - r.x0,
          frame: null,
        };
      }
    }
    return null;
  }

  const uAt = (clientX: number, clientY: number) => {
    const p = toPlan(clientX, clientY);
    const a = drag!.axis;
    return (p.x - a.origin.x) * a.dir.x + (p.z - a.origin.z) * a.dir.z;
  };

  function beginDrag(pointerId: number) {
    if (!drag || !svg) return;
    window.clearTimeout(drag.timer);
    drag.active = true;
    try {
      svg.setPointerCapture(pointerId);
    } catch {
      /* el puntero ya terminó */
    }
    const source = el(drag.id)!;
    source.classList.add("is-drag-source");
    svg.classList.add("is-dragging");
    const g = document.createElementNS(SVG_NS, "g");
    g.setAttribute("class", "fp-ghost");
    g.setAttribute("pointer-events", "none");
    const copy = document.createElementNS(SVG_NS, "rect");
    for (const a of ["x", "y", "width", "height"]) copy.setAttribute(a, source.getAttribute(a) ?? "0");
    g.append(copy);
    const line = document.createElementNS(SVG_NS, "line");
    line.setAttribute("class", "fp-insert");
    line.setAttribute("pointer-events", "none");
    svg.append(g, line);
    drag.ghost = g;
    drag.indicator = line;
    opts.onSelect(drag.id, "pointer");
    updateDrag(drag.startClient.x, drag.startClient.y);
    (navigator as Navigator & { vibrate?: (n: number) => void }).vibrate?.(8);
  }

  function updateDrag(clientX: number, clientY: number) {
    if (!drag || !drag.ghost || !drag.indicator || !design) return;
    const du = uAt(clientX, clientY) - uAt(drag.startClient.x, drag.startClient.y);
    drag.ghost.setAttribute("transform", `translate(${roundCm(du * drag.axis.dir.x)} ${roundCm(du * drag.axis.dir.z)})`);
    const mid = drag.startU + du;
    const others = drag.placements.filter((p) => p.id !== drag!.id);
    let k = others.filter((p) => (p.start + p.end) / 2 < mid).length;
    k = Math.max(0, Math.min(others.length, k));
    drag.target = k;
    const edge = k === 0 ? others[0]!.start : others[k - 1]!.end;
    // El indicador cruza el fondo del tramo en la posición de inserción.
    const ext = 6;
    let a: { x: number; z: number };
    let b: { x: number; z: number };
    if (drag.frame) {
      a = toWorld(drag.frame, edge, -ext / 2);
      b = toWorld(drag.frame, edge, drag.depth + ext);
    } else {
      const src = el(drag.id)!;
      const horizontalAxis = drag.axis.dir.x === 1;
      if (horizontalAxis) {
        a = { x: edge, z: num(src, "y") - ext / 2 };
        b = { x: edge, z: num(src, "y") + num(src, "height") + ext / 2 };
      } else {
        a = { x: num(src, "x") - ext / 2, z: edge };
        b = { x: num(src, "x") + num(src, "width") + ext / 2, z: edge };
      }
    }
    drag.indicator.setAttribute("x1", String(roundCm(a.x)));
    drag.indicator.setAttribute("y1", String(roundCm(a.z)));
    drag.indicator.setAttribute("x2", String(roundCm(b.x)));
    drag.indicator.setAttribute("y2", String(roundCm(b.z)));
    drag.indicator.toggleAttribute("data-noop", drag.target === drag.from);
  }

  function endDrag(commit: boolean) {
    if (!drag) return;
    const d = drag;
    drag = null;
    window.clearTimeout(d.timer);
    d.ghost?.remove();
    d.indicator?.remove();
    svg?.classList.remove("is-dragging");
    el(d.id)?.classList.remove("is-drag-source");
    try {
      svg?.releasePointerCapture(d.pointerId);
    } catch {
      /* ya liberado */
    }
    if (commit && d.active && d.target !== d.from) opts.onDrop(d.id, d.target);
  }

  function onPointerMove(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (!drag.active) {
      const moved = Math.hypot(e.clientX - drag.startClient.x, e.clientY - drag.startClient.y);
      if (drag.touch) {
        // Un gesto antes de la pulsación larga es un desplazamiento, no un arrastre.
        if (moved > 8) {
          window.clearTimeout(drag.timer);
          drag = null;
        }
        return;
      }
      if (moved < DRAG_THRESHOLD) return;
      beginDrag(e.pointerId);
    }
    e.preventDefault();
    updateDrag(e.clientX, e.clientY);
  }

  function onPointerUp(e: PointerEvent) {
    if (!enabled) return;
    const d = drag;
    if (d && e.pointerId === d.pointerId) {
      if (d.active) {
        endDrag(true);
        return;
      }
      window.clearTimeout(d.timer);
      drag = null;
      opts.onSelect(d.id, "pointer");
      return;
    }
    const optionEl = (e.target as Element).closest?.('[role="option"]') as SVGElement | null;
    const it = optionEl ? items.find((i) => i.el === optionEl) : undefined;
    // Toque sobre un alto (sin arrastre) o sobre un hueco vacío.
    if (it) opts.onSelect(it.id, "pointer");
    else if (e.button === 0 || e.pointerType !== "mouse") opts.onSelect(null, "pointer");
  }

  function onPointerCancel() {
    if (drag) endDrag(false);
  }

  const onTouchMove = (e: TouchEvent) => {
    if (drag?.active && e.cancelable) e.preventDefault();
  };
  const onContextMenu = (e: Event) => {
    if (drag?.touch) e.preventDefault();
  };

  function bind(root: SVGSVGElement) {
    root.addEventListener("keydown", onKeyDown);
    root.addEventListener("pointerdown", onPointerDown);
    root.addEventListener("pointermove", onPointerMove);
    root.addEventListener("pointerup", onPointerUp);
    root.addEventListener("pointercancel", onPointerCancel);
    root.addEventListener("lostpointercapture", onPointerCancel);
    root.addEventListener("touchmove", onTouchMove, { passive: false });
    root.addEventListener("contextmenu", onContextMenu);
  }

  return {
    /** Engancha la capa a un SVG recién creado. Si no está activa, deja la planta intacta. */
    attach(root: SVGSVGElement, d: KitchenDesign, id: string | null) {
      endDrag(false);
      svg = root;
      design = d;
      selectedId = id;
      items = [];
      overlay = null;
      bind(root);
      if (enabled) decorate();
    },
    setEnabled(on: boolean) {
      enabled = on;
      if (!svg) return;
      if (on) decorate();
      else {
        endDrag(false);
        overlay?.remove();
        overlay = null;
        svg.classList.remove("fp--edit", "fp--layer-base", "fp--layer-upper", "is-dragging");
        svg.removeAttribute("role");
        svg.removeAttribute("aria-label");
        svg.setAttribute("role", "img");
        for (const it of items) {
          for (const a of ["role", "tabindex", "aria-label", "aria-selected", "data-layer"]) it.el.removeAttribute(a);
        }
        items = [];
      }
    },
    setSelected(id: string | null, scroll = false) {
      selectedId = id;
      if (!enabled) return;
      syncTabStops();
      paintSelection();
      if (scroll && id) el(id)?.scrollIntoView({ block: "nearest", inline: "nearest" });
    },
    setLayer(next: PlanLayerName) {
      layer = next;
      syncTabStops();
      applyLayer();
    },
    /** Devuelve el foco al elemento seleccionado (tras regenerar la planta). */
    focusSelected() {
      const it = items.find((i) => i.id === selectedId);
      if (it) (it.el as unknown as HTMLElement).focus({ preventScroll: true });
    },
    reveal() {
      if (selectedId) el(selectedId)?.scrollIntoView({ block: "nearest", inline: "nearest" });
    },
    hasFocus: () => Boolean(svg && svg.contains(document.activeElement) && svg !== document.activeElement),
    isDragging: () => Boolean(drag?.active),
    cancelDrag: () => endDrag(false),
    /** Ids interactivos en orden de lectura (para pruebas y ayudas). */
    ids: () => items.map((i) => i.id),
  };
}

export type PlanLayer = ReturnType<typeof createPlanLayer>;
