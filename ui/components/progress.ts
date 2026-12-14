import { brand } from "../../config/brand";
import type { ProgressStep } from "../api";
import { h, svgIcon } from "../dom";
import { ICONS } from "../icons";

type UiStep = "analyzing" | "generating" | "validating" | "viewer";

const STEP_TEXT: Record<UiStep, string> = {
  analyzing: "Analizando tus medidas y tomas",
  generating: `${brand.assistant.name} está diseñando la distribución`,
  validating: "Comprobando pasillos, ergonomía y medidas",
  viewer: "Preparando la vista 3D",
};

const TIPS = [
  "Un pasillo cómodo entre muebles mide entre 100 y 120 cm.",
  "El fregadero suele ir bajo la ventana: más luz donde más se trabaja.",
  "La placa debe quedar al menos a 30 cm de una esquina.",
  "El lavavajillas junto al fregadero ahorra pasos y salpicaduras.",
  "Fregadero, placa y nevera forman el triángulo de trabajo: cada lado entre 120 y 270 cm.",
];

/** Diálogo modal con el progreso del diseño paso a paso. Se puede cancelar. */
export function createProgressDialog(onCancel: () => void) {
  const items = new Map<UiStep, HTMLLIElement>();
  const list = h(
    "ol",
    { class: "progress-steps", role: "list" },
    ...(Object.keys(STEP_TEXT) as UiStep[]).map((k) => {
      const li = h("li", { class: "progress-step" }, h("span", { class: "progress-step__dot", "aria-hidden": "true" }), h("span", { class: "progress-step__text" }, STEP_TEXT[k]));
      items.set(k, li);
      return li;
    }),
  );
  const status = h("p", { class: "sr-only", role: "status" });
  const fixing = h("p", { class: "progress-fixing", hidden: true }, "Ajustando detalles para que todo encaje al centímetro…");
  const tip = h("p", { class: "progress-tip" });
  const cancel = h("button", { type: "button", class: "btn btn--ghost", onclick: () => onCancel() }, "Cancelar");
  const dialog = h(
    "dialog",
    { class: "progress-dialog", "aria-labelledby": "progress-title", "aria-describedby": "progress-desc" },
    h(
      "div",
      { class: "progress-dialog__body" },
      h("div", { class: "progress-mark", "aria-hidden": "true" }, svgIcon(ICONS.sparkle, "progress-mark__icon")),
      h("h2", { id: "progress-title", class: "progress-dialog__title" }, `${brand.assistant.name} está trabajando`),
      h("p", { id: "progress-desc", class: "progress-dialog__lead" }, "Suele tardar menos de un minuto. Puedes cancelar cuando quieras."),
      list,
      fixing,
      tip,
      status,
      h("div", { class: "progress-dialog__actions" }, cancel),
    ),
  );
  dialog.addEventListener("cancel", (e) => {
    e.preventDefault();
    onCancel();
  });
  document.body.append(dialog);

  let tipTimer = 0;
  let tipIndex = 0;
  const order: UiStep[] = ["analyzing", "generating", "validating", "viewer"];

  function mark(current: UiStep) {
    const idx = order.indexOf(current);
    order.forEach((k, i) => {
      const li = items.get(k)!;
      li.classList.toggle("is-done", i < idx);
      li.classList.toggle("is-active", i === idx);
      if (i === idx) li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
    });
    status.textContent = STEP_TEXT[current];
  }

  return {
    open() {
      fixing.hidden = true;
      tipIndex = Math.floor(Math.random() * TIPS.length);
      tip.textContent = `Consejo: ${TIPS[tipIndex]}`;
      window.clearInterval(tipTimer);
      tipTimer = window.setInterval(() => {
        tipIndex = (tipIndex + 1) % TIPS.length;
        tip.textContent = `Consejo: ${TIPS[tipIndex]}`;
      }, 6000);
      mark("analyzing");
      if (!dialog.open) dialog.showModal();
      cancel.focus();
    },
    step(s: ProgressStep | "viewer") {
      if (s === "fixing") {
        fixing.hidden = false;
        mark("validating");
        status.textContent = "Ajustando detalles";
        return;
      }
      if (s === "done") return mark("viewer");
      mark(s);
    },
    close() {
      window.clearInterval(tipTimer);
      if (dialog.open) dialog.close();
    },
  };
}
