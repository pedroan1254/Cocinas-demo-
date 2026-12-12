import { h, nextId, svgIcon } from "../dom";
import { ICONS } from "../icons";
import { toast } from "../components/toast";

/** Abre un <dialog> modal; al cerrarse se elimina del DOM y el foco vuelve al disparador. */
export function openModal(dialog: HTMLDialogElement, opts: { backdropClose?: boolean } = {}): void {
  document.body.append(dialog);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  if (opts.backdropClose !== false) {
    dialog.addEventListener("mousedown", (e) => {
      if (e.target === dialog) dialog.close("cancel");
    });
  }
  dialog.showModal();
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* se prueba el respaldo */
  }
  const ta = h("textarea", { "aria-hidden": "true", tabindex: -1, readonly: true, class: "sr-only" });
  ta.value = text;
  document.body.append(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

interface ConfirmOptions {
  title: string;
  body: string;
  confirmLabel: string;
  danger?: boolean;
  /** Si se indica, hay que escribir exactamente este texto para confirmar. */
  typeToConfirm?: string;
  /** Acción asíncrona: mientras corre el botón muestra carga; si lanza, se enseña el error y el diálogo sigue abierto. */
  run: () => Promise<void>;
}

/** Confirmación modal. Devuelve true si la acción se ejecutó. */
export function confirmDialog(o: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    const titleId = nextId("dlg-t");
    const descId = nextId("dlg-d");
    const errId = nextId("dlg-e");
    let done = false;
    const err = h("p", { id: errId, class: "form-error", role: "alert", hidden: true });
    const confirmBtn = h("button", { type: "submit", class: `btn ${o.danger ? "btn--danger" : "btn--primary"}` }, o.confirmLabel);
    let input: HTMLInputElement | null = null;
    let typeField: HTMLElement | null = null;
    if (o.typeToConfirm) {
      const id = nextId("confirm");
      input = h("input", { id, class: "input", type: "text", autocomplete: "off", spellcheck: false, "aria-describedby": descId });
      confirmBtn.disabled = true;
      input.addEventListener("input", () => {
        confirmBtn.disabled = input!.value.trim() !== o.typeToConfirm;
      });
      typeField = h("div", { class: "field" }, h("label", { class: "field__label", for: id }, `Escribe «${o.typeToConfirm}» para confirmar`), input);
    }
    const cancelBtn = h("button", { type: "button", class: "btn btn--quiet", onclick: () => dialog.close("cancel") }, "Cancelar");
    const form = h(
      "form",
      {
        class: "dialog__form",
        method: "dialog",
        onsubmit: async (e: Event) => {
          e.preventDefault();
          if (confirmBtn.disabled) return;
          err.hidden = true;
          setBusy(confirmBtn, true);
          cancelBtn.disabled = true;
          try {
            await o.run();
            done = true;
            dialog.close("ok");
          } catch (ex) {
            err.textContent = ex instanceof Error ? ex.message : "No se pudo completar la acción.";
            err.hidden = false;
            cancelBtn.disabled = false;
            setBusy(confirmBtn, false);
            if (input && input.value.trim() !== o.typeToConfirm) confirmBtn.disabled = true;
          }
        },
      },
      h("h2", { id: titleId, class: "dialog__title" }, o.title),
      h("p", { id: descId, class: "dialog__text" }, o.body),
      typeField,
      err,
      h("div", { class: "dialog__actions" }, cancelBtn, confirmBtn),
    );
    const dialog = h("dialog", { class: "dialog dialog--sm", "aria-labelledby": titleId, "aria-describedby": descId }, form);
    dialog.addEventListener("close", () => resolve(done));
    openModal(dialog);
  });
}

/** Botón con estado de carga (conserva el ancho y avisa con aria-busy). */
export function setBusy(btn: HTMLButtonElement, busy: boolean, label?: string) {
  if (busy) {
    btn.dataset.label = btn.textContent ?? "";
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    btn.classList.add("is-busy");
    if (label) btn.textContent = label;
  } else {
    btn.disabled = false;
    btn.removeAttribute("aria-busy");
    btn.classList.remove("is-busy");
    if (btn.dataset.label != null) btn.textContent = btn.dataset.label;
  }
}

/** Muestra una contraseña generada una sola vez. */
export function showPasswordDialog(opts: { username: string; password: string; storeName: string; intro?: string }): void {
  const titleId = nextId("dlg-t");
  const descId = nextId("dlg-d");
  const origin = location.origin;
  const flash = (btn: HTMLButtonElement, ok: boolean, idle: string) => {
    btn.textContent = ok ? "Copiado" : "No se pudo copiar";
    if (!ok) toast("No se pudo copiar automáticamente. Selecciona la contraseña y cópiala a mano.", "error");
    window.setTimeout(() => (btn.textContent = idle), 2000);
  };
  const copyPw = h("button", { type: "button", class: "btn btn--secondary" }, "Copiar");
  copyPw.addEventListener("click", async () => flash(copyPw, await copyText(opts.password), "Copiar"));
  const copyAll = h("button", { type: "button", class: "btn btn--primary" }, "Copiar acceso");
  copyAll.addEventListener("click", async () =>
    flash(copyAll, await copyText(`Usuario: ${opts.username} / Contraseña: ${opts.password} / URL: ${origin}`), "Copiar acceso"),
  );
  const dialog = h(
    "dialog",
    { class: "dialog dialog--sm", "aria-labelledby": titleId, "aria-describedby": descId },
    h(
      "div",
      { class: "dialog__form" },
      h("h2", { id: titleId, class: "dialog__title" }, "Contraseña generada"),
      h("p", { id: descId, class: "dialog__text" }, opts.intro ?? `Entrega estos datos a ${opts.storeName}. Tendrá que cambiar la contraseña en su primer acceso.`),
      h("p", { class: "callout", role: "note" }, svgIcon(ICONS.alert), h("span", {}, h("strong", {}, "No se volverá a mostrar."), " Cópiala ahora; si se pierde, tendrás que restablecerla.")),
      h(
        "dl",
        { class: "credentials" },
        h("div", {}, h("dt", {}, "Usuario"), h("dd", { class: "mono" }, opts.username)),
        h("div", {}, h("dt", {}, "Contraseña"), h("dd", { class: "mono" }, h("span", { class: "credentials__value" }, opts.password), copyPw)),
        h("div", {}, h("dt", {}, "Dirección"), h("dd", { class: "mono" }, origin)),
      ),
      h("div", { class: "dialog__actions" }, h("button", { type: "button", class: "btn btn--quiet", onclick: () => dialog.close("ok") }, "Ya la he guardado"), copyAll),
    ),
  );
  openModal(dialog, { backdropClose: false });
}
