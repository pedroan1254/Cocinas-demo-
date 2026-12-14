import { brand } from "../../config/brand";
import { ProjectClientSchema } from "../../schema/project";
import { ApiError } from "../api";
import { h } from "../dom";
import type { ClientData } from "../projectsApi";
import { paintErrors, textField } from "./fields";

export interface ClientDialogValue {
  title: string;
  client: ClientData;
}

export interface ClientDialogOptions {
  mode: "create" | "edit";
  initial?: ClientDialogValue;
  /** Guarda los datos. Si lanza `ApiError` se muestra el mensaje y los errores por campo del servidor. */
  onSubmit: (value: ClientDialogValue) => Promise<void>;
}

const TITLE_MAX = 120;

/** Valida la ficha con el mismo esquema del servidor. Devuelve errores por campo (vacío = válida). */
export function validateClientForm(v: { title: string; name: string; phone: string; email: string; address: string; notes: string; privacy: boolean }): Map<string, string> {
  const errors = new Map<string, string>();
  const parsed = ProjectClientSchema.safeParse({ name: v.name, phone: v.phone, email: v.email, address: v.address, notes: v.notes, privacyInformed: v.privacy });
  if (!parsed.success) {
    for (const i of parsed.error.issues) {
      const key = String(i.path[0] ?? "");
      if (key && !errors.has(key)) errors.set(key, i.message);
    }
  }
  if (!v.name.trim()) errors.set("name", "Indica el nombre del cliente.");
  if (v.title.trim().length > TITLE_MAX) errors.set("title", `Máximo ${TITLE_MAX} caracteres.`);
  return errors;
}

/** Ficha del cliente: diálogo accesible para crear o editar los datos de un proyecto. */
export function openClientDialog(o: ClientDialogOptions) {
  const init = o.initial;
  const values = {
    title: init?.title ?? "",
    name: init?.client.name ?? "",
    phone: init?.client.phone ?? "",
    email: init?.client.email ?? "",
    address: init?.client.address ?? "",
    notes: init?.client.notes ?? "",
    privacy: o.mode === "edit",
  };
  const touched = new Set<string>();
  let submitted = false;
  let busy = false;

  const revalidate = () => paintErrors(form, validateClientForm(values), (p) => submitted || touched.has(p));
  const field = (key: keyof typeof values, opts: Omit<Parameters<typeof textField>[0], "value" | "path" | "onInput" | "onBlur">) =>
    textField({
      ...opts,
      path: key,
      value: String(values[key]),
      onInput: (v) => {
        (values[key] as string) = v;
        if (touched.has(key) || submitted) revalidate();
      },
      onBlur: () => {
        touched.add(key);
        revalidate();
      },
    });

  const fTitle = field("title", { label: "Título del proyecto", optional: true, maxlength: TITLE_MAX + 20, hint: "Si lo dejas vacío será «Cocina de» y el nombre del cliente." });
  const fName = field("name", { label: "Nombre del cliente", maxlength: 100, autocomplete: "off" });
  const fPhone = field("phone", { label: "Teléfono", type: "tel", optional: true, maxlength: 30 });
  const fEmail = field("email", { label: "Correo electrónico", type: "email", optional: true, maxlength: 140 });
  const fAddress = field("address", { label: "Dirección de la obra", optional: true, maxlength: 220 });
  const fNotes = field("notes", { label: "Notas", optional: true, multiline: true, maxlength: 2100 });

  const privacy = h("input", { type: "checkbox", id: "client-privacy", class: "checkbox", "data-path": "privacyInformed", checked: values.privacy, "aria-describedby": "client-privacy-error" });
  privacy.addEventListener("change", () => {
    values.privacy = privacy.checked;
    touched.add("privacyInformed");
    revalidate();
  });
  const privacyField = h(
    "div",
    { class: "field client-form__privacy" },
    h(
      "label",
      { class: "check", for: "client-privacy" },
      privacy,
      h(
        "span",
        {},
        "He informado al cliente del tratamiento de sus datos (",
        h("a", { href: brand.legal.privacyUrl, target: "_blank", rel: "noopener noreferrer" }, "política de privacidad"),
        ").",
      ),
    ),
    h("p", { class: "field__error", id: "client-privacy-error", "aria-live": "polite" }),
  );

  const error = h("p", { class: "auth-error", "aria-live": "polite" });
  const submit = h("button", { type: "submit", class: "btn btn--primary btn--lg auth-submit" }, h("span", { class: "auth-submit__label" }, o.mode === "create" ? "Crear proyecto" : "Guardar cambios"));
  const cancel = h("button", { type: "button", class: "btn btn--ghost", onclick: () => dialog.close("cancel") }, "Cancelar");

  const form = h(
    "form",
    { class: "auth-form client-form", novalidate: true },
    fName.root,
    h("div", { class: "client-form__row" }, fPhone.root, fEmail.root),
    fAddress.root,
    fNotes.root,
    fTitle.root,
    privacyField,
    error,
    h("div", { class: "auth-actions" }, cancel, submit),
  );
  const dialog = h(
    "dialog",
    { class: "auth-dialog client-dialog", "aria-labelledby": "client-title", "aria-describedby": "client-desc" },
    h(
      "div",
      { class: "auth-dialog__body" },
      h("h2", { id: "client-title", class: "auth-dialog__title" }, o.mode === "create" ? "Nuevo proyecto" : "Datos del cliente"),
      h("p", { id: "client-desc", class: "auth-dialog__lead" }, o.mode === "create" ? "Empieza por los datos del cliente. Después diseñarás su cocina." : "Corrige los datos del cliente de este proyecto."),
      form,
    ),
  );

  const setBusy = (b: boolean) => {
    busy = b;
    submit.setAttribute("aria-busy", String(b));
    submit.classList.toggle("is-loading", b);
    submit.disabled = b;
  };

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    submitted = true;
    error.textContent = "";
    const errors = validateClientForm(values);
    paintErrors(form, errors, () => true);
    if (errors.size) {
      const first = form.querySelector<HTMLElement>('[aria-invalid="true"]');
      first?.focus();
      return;
    }
    setBusy(true);
    try {
      await o.onSubmit({
        title: values.title.trim(),
        client: { name: values.name.trim(), phone: values.phone.trim() || null, email: values.email.trim() || null, address: values.address.trim() || null, notes: values.notes.trim() || null },
      });
      setBusy(false);
      dialog.close("ok");
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiError) {
        const server = new Map<string, string>();
        for (const f of err.fields) {
          const key = f.path.replace(/^client\./, "");
          if (!server.has(key)) server.set(key, f.message);
        }
        if (server.size) paintErrors(form, server, () => true);
        error.textContent = err.message;
        form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      } else {
        error.textContent = "No hemos podido guardar los datos. Inténtalo de nuevo.";
      }
    }
  });
  dialog.addEventListener("cancel", (e) => {
    if (busy) e.preventDefault();
  });
  dialog.addEventListener("close", () => dialog.remove());

  document.body.append(dialog);
  dialog.showModal();
  fName.input.focus();
}
