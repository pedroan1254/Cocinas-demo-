import { h } from "../dom";

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
  /** Acción destructiva: el botón se pinta en tono de aviso y el foco empieza en «Cancelar». */
  danger?: boolean;
}

/** Diálogo modal de confirmación accesible. Resuelve `true` solo si se confirma; Escape o «Cancelar» → `false`. */
export function confirmDialog(o: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const cancel = h("button", { type: "button", class: "btn btn--ghost", onclick: () => dialog.close("cancel") }, "Cancelar");
    const ok = h("button", { type: "button", class: `btn ${o.danger ? "btn--danger" : "btn--primary"}`, onclick: () => dialog.close("ok") }, o.confirmLabel);
    const dialog = h(
      "dialog",
      { class: "auth-dialog confirm-dialog", "aria-labelledby": "confirm-title", "aria-describedby": "confirm-desc" },
      h(
        "div",
        { class: "auth-dialog__body" },
        h("h2", { id: "confirm-title", class: "auth-dialog__title" }, o.title),
        h("p", { id: "confirm-desc", class: "auth-dialog__lead" }, o.message),
        h("div", { class: "auth-actions" }, cancel, ok),
      ),
    );
    dialog.addEventListener("close", () => {
      const result = dialog.returnValue === "ok";
      dialog.remove();
      resolve(result);
    });
    document.body.append(dialog);
    dialog.showModal();
    (o.danger ? cancel : ok).focus();
  });
}
