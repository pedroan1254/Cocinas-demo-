import { h, nextId, svgIcon } from "../dom";
import { ICONS } from "../icons";
import "../styles/proposal.css";

export interface ProposalOptions {
  includeQuote: boolean;
  includeCutList: boolean;
  note: string;
}

export interface ProposalDialogOptions {
  /** Genera y descarga el PDF. Debe llamar a `progress` con el paso actual y lanzar un Error con texto en español si falla. */
  onGenerate: (options: ProposalOptions, progress: (text: string) => void) => Promise<void>;
}

const NOTE_MAX = 700;

/** Diálogo previo a la propuesta en PDF: qué incluir y una nota opcional para el cliente. */
export function createProposalDialog(opts: ProposalDialogOptions) {
  const titleId = nextId("proposal-title");
  const descId = nextId("proposal-desc");
  const noteId = nextId("proposal-note");
  const countId = nextId("proposal-count");
  let busy = false;
  let opener: HTMLElement | null = null;

  const quoteBox = h("input", { type: "checkbox", class: "checkbox", checked: true });
  const cutBox = h("input", { type: "checkbox", class: "checkbox" });
  const note = h("textarea", { id: noteId, class: "input input--textarea", rows: 4, maxlength: NOTE_MAX, "aria-describedby": countId, placeholder: "Por ejemplo: gracias por la visita; esta propuesta incluye las dos opciones de encimera que vimos." });
  const count = h("p", { id: countId, class: "proposal__count" }, `0 de ${NOTE_MAX} caracteres`);
  note.addEventListener("input", () => {
    count.textContent = `${note.value.length} de ${NOTE_MAX} caracteres`;
  });
  const status = h("p", { class: "proposal__status", role: "status", hidden: true });
  const spinner = h("span", { class: "proposal__spinner", "aria-hidden": "true" });
  const statusRow = h("div", { class: "proposal__progress", hidden: true }, spinner, status);
  const errorEl = h("p", { class: "proposal__error", role: "alert", hidden: true });

  const cancelBtn = h("button", { type: "button", class: "btn btn--ghost", onclick: () => dialog.close() }, "Cancelar");
  const goBtn = h("button", { type: "submit", class: "btn btn--primary" }, svgIcon(ICONS.download), h("span", {}, "Generar PDF"));
  const form = h(
    "form",
    { class: "proposal", method: "dialog", novalidate: true },
    h(
      "div",
      { class: "proposal__head" },
      h("div", {}, h("h2", { id: titleId, class: "proposal__title" }, "Propuesta para el cliente"), h("p", { id: descId, class: "proposal__lead" }, "Documento en PDF listo para imprimir o enviar. Incluye portada, vistas 3D, planta y acabados.")),
      h("button", { type: "button", class: "btn btn--ghost btn--icon", "aria-label": "Cerrar", onclick: () => dialog.close() }, svgIcon(ICONS.close)),
    ),
    h(
      "fieldset",
      { class: "proposal__group" },
      h("legend", { class: "field__label" }, "Qué incluir además"),
      h("label", { class: "check proposal__check" }, quoteBox, h("span", {}, "Presupuesto orientativo", h("small", {}, "Total con IVA, horquilla y partidas."))),
      h("label", { class: "check proposal__check" }, cutBox, h("span", {}, "Despiece técnico", h("small", {}, "Tabla de módulos con medidas, para taller o tienda."))),
    ),
    h("div", { class: "field proposal__field" }, h("label", { class: "field__label", for: noteId }, "Nota para el cliente ", h("span", { class: "proposal__optional" }, "(opcional)")), note, count),
    errorEl,
    statusRow,
    h("div", { class: "proposal__foot" }, cancelBtn, goBtn),
  );
  const dialog = h("dialog", { class: "proposal-dialog", "aria-labelledby": titleId, "aria-describedby": descId }, form);
  document.body.append(dialog);

  function setBusy(on: boolean) {
    busy = on;
    goBtn.disabled = on;
    cancelBtn.disabled = on;
    quoteBox.disabled = on;
    cutBox.disabled = on;
    note.disabled = on;
    statusRow.hidden = !on;
    status.hidden = !on;
    dialog.setAttribute("aria-busy", String(on));
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    errorEl.hidden = true;
    setBusy(true);
    status.textContent = "Preparando el documento…";
    try {
      await opts.onGenerate({ includeQuote: quoteBox.checked, includeCutList: cutBox.checked, note: note.value.trim() }, (t) => {
        status.textContent = t;
      });
      setBusy(false);
      dialog.close();
    } catch (err) {
      setBusy(false);
      errorEl.textContent = err instanceof Error && err.message ? err.message : "No se ha podido generar el PDF. Inténtalo de nuevo.";
      errorEl.hidden = false;
      goBtn.focus();
    }
  });
  // Mientras se genera el PDF no se puede cerrar con Esc.
  dialog.addEventListener("cancel", (e) => {
    if (busy) e.preventDefault();
  });
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog && !busy) dialog.close();
  });
  dialog.addEventListener("close", () => {
    opener?.focus({ preventScroll: true });
    opener = null;
  });

  return {
    open(from?: HTMLElement | null) {
      if (dialog.open) return;
      opener = from ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
      errorEl.hidden = true;
      setBusy(false);
      statusRow.hidden = true;
      dialog.showModal();
      quoteBox.focus();
    },
    close() {
      if (!busy) dialog.close();
    },
  };
}
