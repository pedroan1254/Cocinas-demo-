import { h, nextId, svgIcon } from "../dom";
import { ICONS } from "../icons";
import { toast } from "../components/toast";
import { AdminApiError, api, type AdminConfig, type Tenant, type TenantInput } from "./api";
import { confirmDialog, openModal, setBusy, showPasswordDialog } from "./dialogs";

interface FormOptions {
  config: AdminConfig;
  /** Si se pasa, el formulario edita esa tienda; si no, crea una nueva. */
  tenant?: Tenant;
  /** Se llama con la tienda guardada (crear o editar) o actualizada por acciones de clave. */
  onSaved: (tenant: Tenant, created: boolean) => void;
}

type Validate = () => string | null;

interface FieldRef {
  name: string;
  el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
  error: HTMLElement;
  validate?: Validate;
}

const num = (v: string): number | null => (v.trim() === "" ? null : Number(v.replace(",", ".")));

export function openTenantForm(opts: FormOptions): void {
  const { config } = opts;
  let tenant = opts.tenant;
  const editing = Boolean(tenant);
  const fields: FieldRef[] = [];
  const titleId = nextId("tf-t");

  /** Crea una fila etiquetada con ayuda y error en línea. */
  function field(
    name: string,
    label: string,
    control: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
    o: { hint?: string; required?: boolean; validate?: Validate } = {},
  ) {
    const id = nextId("f");
    const errId = `${id}-e`;
    const hintId = `${id}-h`;
    control.id = id;
    control.classList.add(control instanceof HTMLSelectElement ? "select" : control instanceof HTMLTextAreaElement ? "textarea" : "input");
    const described = [o.hint ? hintId : "", errId].filter(Boolean).join(" ");
    control.setAttribute("aria-describedby", described);
    if (o.required) control.setAttribute("aria-required", "true");
    const error = h("p", { id: errId, class: "field__error", hidden: true });
    fields.push({ name, el: control, error, validate: o.validate });
    control.addEventListener("input", () => clearError(name));
    return h(
      "div",
      { class: "field" },
      h("label", { class: "field__label", for: id }, label, o.required ? h("span", { class: "field__req", "aria-hidden": "true" }, " *") : null),
      control,
      o.hint ? h("p", { id: hintId, class: "field__hint" }, o.hint) : null,
      error,
    );
  }
  function setError(name: string, message: string) {
    const f = fields.find((x) => x.name === name);
    if (!f) return false;
    f.error.textContent = message;
    f.error.hidden = false;
    f.el.setAttribute("aria-invalid", "true");
    return true;
  }
  function clearError(name: string) {
    const f = fields.find((x) => x.name === name);
    if (!f) return;
    f.error.hidden = true;
    f.el.removeAttribute("aria-invalid");
  }

  const text = (name: string, value = "", attrs: Record<string, string> = {}) => h("input", { type: "text", name, value, ...attrs });
  const numeric = (name: string, value: number | null, attrs: Record<string, string> = {}) =>
    h("input", { type: "number", name, inputmode: "decimal", value: value == null ? "" : String(value), ...attrs });

  /* ---- Datos ---- */
  const name = text("name", tenant?.name ?? "", { autocomplete: "off", maxlength: "100" });
  const email = h("input", { type: "email", name: "contactEmail", value: tenant?.contactEmail ?? "", autocomplete: "off", maxlength: "200", spellcheck: false });
  const phone = h("input", { type: "tel", name: "contactPhone", value: tenant?.contactPhone ?? "", autocomplete: "off", maxlength: "30" });
  const dataSection = section(
    "Datos de la tienda",
    undefined,
    field("name", "Nombre de la tienda", name, {
      required: true,
      validate: () => (name.value.trim().length < 2 ? "El nombre es demasiado corto." : null),
    }),
    h(
      "div",
      { class: "grid2" },
      field("contactEmail", "Correo de contacto", email, {
        validate: () => (email.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim()) ? "Correo no válido." : null),
      }),
      field("contactPhone", "Teléfono de contacto", phone),
    ),
  );

  /* ---- Acceso ---- */
  let username: HTMLInputElement | null = null;
  let genCheck: HTMLInputElement | null = null;
  let password: HTMLInputElement | null = null;
  let mustChange: HTMLInputElement | null = null;
  let accessSection: HTMLElement;
  if (!editing) {
    username = text("username", "", { autocomplete: "off", autocapitalize: "none", spellcheck: "false", maxlength: "40" });
    genCheck = h("input", { type: "checkbox", checked: true, id: nextId("chk") });
    password = h("input", { type: "password", name: "password", autocomplete: "new-password", maxlength: "200" });
    mustChange = h("input", { type: "checkbox", checked: true, id: nextId("chk") });
    const pwWrap = h("div", { class: "reveal", hidden: true });
    const pwField = field("password", "Contraseña", password, {
      hint: `Mínimo ${config.passwordMinLength} caracteres.`,
      validate: () => (genCheck!.checked ? null : password!.value.length < config.passwordMinLength ? `Debe tener al menos ${config.passwordMinLength} caracteres.` : null),
    });
    const toggle = h("button", { type: "button", class: "btn btn--quiet btn--sm", "aria-pressed": "false" }, "Mostrar");
    toggle.addEventListener("click", () => {
      const show = password!.type === "password";
      password!.type = show ? "text" : "password";
      toggle.textContent = show ? "Ocultar" : "Mostrar";
      toggle.setAttribute("aria-pressed", String(show));
    });
    pwWrap.append(pwField, toggle);
    genCheck.addEventListener("change", () => {
      pwWrap.hidden = genCheck!.checked;
      if (genCheck!.checked) clearError("password");
      else password!.focus();
    });
    accessSection = section(
      "Acceso de la tienda",
      undefined,
      field("username", "Usuario", username, {
        required: true,
        hint: "Letras, números, punto, guion y guion bajo.",
        validate: () => {
          const v = username!.value.trim();
          if (v.length < 3) return "El usuario debe tener al menos 3 caracteres.";
          if (!/^[A-Za-z0-9._-]+$/.test(v)) return "Solo letras, números, punto, guion y guion bajo.";
          return null;
        },
      }),
      check(genCheck, "Generar contraseña segura", "Se mostrará una sola vez al guardar."),
      pwWrap,
      check(mustChange, "Obligar a cambiarla en el primer acceso"),
    );
  } else {
    accessSection = section(
      "Acceso de la tienda",
      undefined,
      h(
        "p",
        { class: "static-line" },
        "Usuario: ",
        h("strong", { class: "mono" }, tenant!.user?.username ?? "—"),
      ),
      h("p", { class: "field__hint" }, "Para cambiar la contraseña usa «Restablecer contraseña» en la ficha de la tienda."),
    );
  }

  /* ---- Cuenta de IA ---- */
  const keyInput = h("input", {
    type: "password",
    name: "aiKey",
    autocomplete: "new-password",
    autocapitalize: "none",
    spellcheck: "false",
    "data-lpignore": "true",
    "data-1p-ignore": "true",
    maxlength: "300",
  });
  const keyValidate: Validate = () => {
    const v = keyInput.value.trim();
    if (!v) return null;
    if (v.length < 20) return "La clave no parece válida.";
    if (/\s/.test(v)) return "La clave no puede tener espacios.";
    return null;
  };
  const keyField = field("aiKey", editing ? "Clave de la cuenta de IA" : "Clave de la cuenta de IA (opcional)", keyInput, {
    hint: "Se guarda cifrada y no se vuelve a mostrar nunca.",
    validate: keyValidate,
  });
  const aiBody = h("div", { class: "ai-account" });
  const testResult = h("p", { class: "test-result", role: "status", hidden: true });

  function renderAi() {
    aiBody.replaceChildren();
    if (!editing) {
      aiBody.append(keyField, h("p", { class: "field__hint" }, "Sin clave, la tienda usará el modo de demostración si el servidor lo permite."));
      return;
    }
    keyInput.value = "";
    clearError("aiKey");
    if (tenant!.hasKey) {
      const replaceBox = h("div", { class: "reveal", hidden: true });
      const saveKey = h("button", { type: "button", class: "btn btn--primary btn--sm" }, "Guardar clave nueva");
      const cancel = h("button", { type: "button", class: "btn btn--quiet btn--sm" }, "Cancelar");
      replaceBox.append(keyField, h("div", { class: "row" }, saveKey, cancel));
      const replaceBtn = h("button", { type: "button", class: "btn btn--secondary btn--sm" }, "Reemplazar");
      const removeBtn = h("button", { type: "button", class: "btn btn--secondary btn--sm" }, "Quitar");
      const testBtn = h("button", { type: "button", class: "btn btn--secondary btn--sm" }, "Probar conexión");
      replaceBtn.addEventListener("click", () => {
        replaceBox.hidden = false;
        replaceBtn.hidden = true;
        keyInput.focus();
      });
      cancel.addEventListener("click", () => {
        keyInput.value = "";
        clearError("aiKey");
        replaceBox.hidden = true;
        replaceBtn.hidden = false;
        replaceBtn.focus();
      });
      saveKey.addEventListener("click", () => storeKey(saveKey));
      removeBtn.addEventListener("click", () => {
        void confirmDialog({
          title: "Quitar la clave de IA",
          body: `${tenant!.name} dejará de poder generar diseños con su cuenta de IA hasta que añadas otra clave.`,
          confirmLabel: "Quitar clave",
          danger: true,
          run: async () => {
            tenant = await api.removeKey(tenant!.id);
            opts.onSaved(tenant, false);
            toast("Clave quitada.", "success");
          },
        }).then((ok) => {
          if (ok) renderAi();
        });
      });
      testBtn.addEventListener("click", async () => {
        setBusy(testBtn, true, "Probando…");
        testResult.hidden = true;
        try {
          const r = await api.testKey(tenant!.id);
          showTest(r.ok, r.ok ? "Conexión correcta. La clave funciona." : r.error || "La clave no funciona. Revísala o sustitúyela.");
        } catch (e) {
          showTest(false, e instanceof Error ? e.message : "No se pudo probar la conexión.");
        } finally {
          setBusy(testBtn, false);
        }
      });
      aiBody.append(
        h("p", { class: "key-status" }, svgIcon(ICONS.check), h("span", {}, "Configurada · ", h("span", { class: "mono" }, `****${tenant!.aiKeyLast4 ?? ""}`))),
        h("div", { class: "row" }, replaceBtn, removeBtn, testBtn),
        testResult,
        replaceBox,
      );
    } else {
      const saveKey = h("button", { type: "button", class: "btn btn--primary btn--sm" }, "Guardar clave");
      saveKey.addEventListener("click", () => storeKey(saveKey));
      aiBody.append(h("p", { class: "key-status key-status--none" }, "Sin configurar"), keyField, h("div", { class: "row" }, saveKey));
    }
  }
  function showTest(ok: boolean, msg: string) {
    testResult.hidden = false;
    testResult.className = `test-result ${ok ? "test-result--ok" : "test-result--bad"}`;
    testResult.replaceChildren(svgIcon(ok ? ICONS.check : ICONS.alert), h("span", {}, msg));
  }
  async function storeKey(btn: HTMLButtonElement) {
    const msg = keyInput.value.trim() ? keyValidate() : "Indica la clave de la cuenta de IA.";
    if (msg) {
      setError("aiKey", msg);
      keyInput.focus();
      return;
    }
    setBusy(btn, true, "Guardando…");
    try {
      tenant = await api.setKey(tenant!.id, keyInput.value.trim());
      opts.onSaved(tenant, false);
      toast("Clave guardada.", "success");
      renderAi();
    } catch (e) {
      setBusy(btn, false);
      applyServerError(e);
    }
  }

  const aiSection = section("Cuenta de IA", "Cada tienda usa su propia clave y se factura aparte.", aiBody);

  /* ---- Modelo ---- */
  const model = h("select", { name: "aiModel" });
  model.append(h("option", { value: "" }, "Predeterminado"));
  for (const m of config.allowedModels) model.append(h("option", { value: m }, m));
  if (tenant?.aiModel && !config.allowedModels.includes(tenant.aiModel)) model.append(h("option", { value: tenant.aiModel }, tenant.aiModel));
  model.value = tenant?.aiModel ?? "";
  const modelSection = section("Modelo", undefined, field("aiModel", "Modelo de la cuenta de IA", model, { hint: "«Predeterminado» usa el que tenga configurado el servidor." }));

  /* ---- Límites ---- */
  const limitValidate = (el: HTMLInputElement): Validate => () => {
    const n = num(el.value);
    if (n == null) return "Indica un número.";
    if (!Number.isInteger(n)) return "Debe ser un número entero.";
    if (n < 0) return "No puede ser negativo.";
    if (n > 100000) return "Valor demasiado alto.";
    return null;
  };
  const d = config.defaults;
  const lDesign = numeric("limitDesignsDay", tenant?.limitDesignsDay ?? d.limitDesignsDay, { min: "0", step: "1" });
  const lRefine = numeric("limitRefinesDay", tenant?.limitRefinesDay ?? d.limitRefinesDay, { min: "0", step: "1" });
  const lVar = numeric("limitVariantsDay", tenant?.limitVariantsDay ?? d.limitVariantsDay, { min: "0", step: "1" });
  const budget = numeric("monthlyBudgetUsd", tenant?.monthlyBudgetUsd ?? null, { min: "0", step: "0.01" });
  const limitsSection = section(
    "Límites",
    "Por día y por tienda. Un 0 bloquea esa acción.",
    h(
      "div",
      { class: "grid3" },
      field("limitDesignsDay", "Diseños al día", lDesign, { hint: `Por defecto ${d.limitDesignsDay}`, validate: limitValidate(lDesign) }),
      field("limitRefinesDay", "Ajustes al día", lRefine, { hint: `Por defecto ${d.limitRefinesDay}`, validate: limitValidate(lRefine) }),
      field("limitVariantsDay", "Variantes al día", lVar, { hint: `Por defecto ${d.limitVariantsDay}`, validate: limitValidate(lVar) }),
    ),
    field("monthlyBudgetUsd", "Presupuesto mensual (USD, opcional)", budget, {
      hint: "Sirve de referencia en la tabla. Déjalo vacío si no hay tope.",
      validate: () => {
        const n = num(budget.value);
        if (n == null) return null;
        if (!(n > 0)) return "Debe ser mayor que 0.";
        if (n > 1_000_000) return "Valor demasiado alto.";
        return null;
      },
    }),
  );

  /* ---- Notas ---- */
  const notes = h("textarea", { name: "notes", rows: 3, maxlength: "2000" });
  notes.value = tenant?.notes ?? "";
  const notesSection = section("Notas internas", undefined, field("notes", "Notas", notes, { hint: "Solo las ve el equipo de administración." }));

  /* ---- Envío ---- */
  const formError = h("p", { class: "form-error", role: "alert", hidden: true });
  const submit = h("button", { type: "submit", class: "btn btn--primary" }, editing ? "Guardar cambios" : "Crear tienda");
  const cancel = h("button", { type: "button", class: "btn btn--quiet", onclick: () => dialog.close("cancel") }, "Cancelar");

  function applyServerError(e: unknown) {
    if (!(e instanceof AdminApiError)) {
      formError.textContent = "Ha ocurrido un error inesperado.";
      formError.hidden = false;
      return;
    }
    let first: FieldRef | undefined;
    const leftovers: string[] = [];
    for (const f of e.fields) {
      if (setError(f.path, f.message)) first ??= fields.find((x) => x.name === f.path);
      else leftovers.push(f.message);
    }
    if (e.status === 409) {
      setError("username", e.message);
      first = fields.find((x) => x.name === "username");
    } else if (!e.fields.length || leftovers.length) {
      formError.textContent = leftovers.length ? leftovers.join(" ") : e.message;
      formError.hidden = false;
    }
    first?.el.focus();
  }

  const form = h(
    "form",
    {
      class: "dialog__form dialog__form--tall",
      novalidate: true,
      onsubmit: async (ev: Event) => {
        ev.preventDefault();
        formError.hidden = true;
        let firstBad: FieldRef | undefined;
        for (const f of fields) {
          // En edición, la clave se guarda con sus propios botones.
          if (f.name === "aiKey" && editing) continue;
          const msg = f.validate?.();
          if (msg) {
            setError(f.name, msg);
            firstBad ??= f;
          } else clearError(f.name);
        }
        if (firstBad) {
          firstBad.el.focus();
          return;
        }
        const body: TenantInput = {
          name: name.value.trim(),
          contactEmail: email.value.trim() || null,
          contactPhone: phone.value.trim() || null,
          aiModel: model.value || null,
          limitDesignsDay: num(lDesign.value) ?? 0,
          limitRefinesDay: num(lRefine.value) ?? 0,
          limitVariantsDay: num(lVar.value) ?? 0,
          monthlyBudgetUsd: num(budget.value),
          notes: notes.value.trim(),
        };
        setBusy(submit, true, editing ? "Guardando…" : "Creando…");
        cancel.disabled = true;
        try {
          if (!editing) {
            const create: TenantInput = { ...body, username: username!.value.trim(), mustChangePassword: mustChange!.checked };
            if (!genCheck!.checked) create.password = password!.value;
            if (keyInput.value.trim()) create.aiKey = keyInput.value.trim();
            if (create.contactEmail == null) delete create.contactEmail;
            if (create.contactPhone == null) delete create.contactPhone;
            const r = await api.create(create);
            dialog.close("ok");
            opts.onSaved(r.tenant, true);
            toast(`Tienda «${r.tenant.name}» creada.`, "success");
            if (r.generatedPassword) showPasswordDialog({ username: r.tenant.user?.username ?? create.username!, password: r.generatedPassword, storeName: r.tenant.name });
          } else {
            const saved = await api.update(tenant!.id, body);
            dialog.close("ok");
            opts.onSaved(saved, false);
            toast("Cambios guardados.", "success");
          }
        } catch (e) {
          setBusy(submit, false);
          cancel.disabled = false;
          applyServerError(e);
        }
      },
    },
    h(
      "header",
      { class: "dialog__head" },
      h("h2", { id: titleId, class: "dialog__title" }, editing ? `Editar ${tenant!.name}` : "Nueva tienda"),
      h("button", { type: "button", class: "icon-btn", "aria-label": "Cerrar", onclick: () => dialog.close("cancel") }, svgIcon(ICONS.close)),
    ),
    h("div", { class: "dialog__body" }, dataSection, accessSection, aiSection, modelSection, limitsSection, notesSection),
    h("footer", { class: "dialog__foot" }, formError, h("div", { class: "dialog__actions" }, cancel, submit)),
  );
  const dialog = h("dialog", { class: "dialog dialog--lg", "aria-labelledby": titleId }, form);
  renderAi();
  openModal(dialog, { backdropClose: false });
  name.focus();
}

function section(title: string, desc: string | undefined, ...children: (Node | null)[]) {
  const id = nextId("sec");
  return h(
    "section",
    { class: "form-section", "aria-labelledby": id },
    h("h3", { id, class: "form-section__title" }, title),
    desc ? h("p", { class: "form-section__desc" }, desc) : null,
    ...children,
  );
}

function check(input: HTMLInputElement, label: string, hint?: string) {
  return h("div", { class: "check" }, input, h("label", { for: input.id }, label, hint ? h("span", { class: "field__hint" }, hint) : null));
}
