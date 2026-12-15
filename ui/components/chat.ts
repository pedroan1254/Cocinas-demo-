import { brand } from "../../config/brand";
import type { ChatTurn, ProgressStep, RefineResult } from "../api";
import { ApiError } from "../api";
import { h, nextId, prefersReducedMotion, svgIcon } from "../dom";
import { ICONS } from "../icons";

/** Longitud máxima de un mensaje (igual que en el servidor por defecto). */
export const CHAT_MAX_CHARS = 500;
const WARN_AT = 450;
const HISTORY_TURNS = 10;
const HISTORY_TEXT = 600;

export interface ChatMessage {
  id: string;
  role: "user" | "nova" | "system";
  text: string;
  /** Solo en respuestas de Nova: el diseño se modificó. */
  changed?: boolean;
}

export interface ChatOptions {
  /** Envía el mensaje a Nova. Lanza `ApiError` o un error de aborto. */
  send: (message: string, history: ChatTurn[], o: { signal: AbortSignal; onProgress: (step: ProgressStep) => void }) => Promise<RefineResult>;
  /** Aplica el resultado al espacio de trabajo y devuelve la revisión resultante del diseño. */
  onResult: (r: RefineResult) => number;
  onUndo: () => void;
  onEdit: () => void;
  onBusyChange?: (busy: boolean) => void;
  /** Mensajes persistibles (sin errores ni avisos del sistema). */
  onMessagesChange: (messages: ChatMessage[]) => void;
  announce: (msg: string) => void;
}

export const CHAT_SUGGESTIONS = ["Encimera negra", "Cajones en vez de puertas", "Más encimera libre", "Frentes de madera", "Sin tiradores"];

const STEP_TEXT: Record<ProgressStep, string> = {
  analyzing: `${brand.assistant.name} está pensando…`,
  generating: `${brand.assistant.name} está ajustando el diseño…`,
  validating: "Validando medidas…",
  fixing: "Afinando los últimos detalles…",
  done: "Terminando…",
};

export function createChat(opts: ChatOptions) {
  let messages: ChatMessage[] = [];
  let busy = false;
  let quotaLeft: number | null = null;
  let controller: AbortController | null = null;
  let currentRev = 0;
  let canUndo = false;
  /** Revisión del diseño que produjo cada respuesta con cambios (solo en esta sesión). */
  const appliedRev = new Map<string, number>();
  const undoButtons = new Map<string, HTMLButtonElement>();
  const retryJobs = new Map<string, () => void>();
  let msgSeq = 0;
  const newId = () => `m${Date.now().toString(36)}${++msgSeq}`;

  /* ---------- Estructura ---------- */
  const inputId = nextId("chat-in");
  const countId = nextId("chat-count");
  const helpId = nextId("chat-help");

  const log = h("div", { class: "chat__log", role: "log", "aria-live": "polite", "aria-relevant": "additions text", "aria-label": "Conversación con Nova", tabindex: 0 });
  const typingText = h("span", { class: "chat-typing__text" });
  const typing = h(
    "div",
    { class: "chat-row chat-row--nova chat-typing", hidden: true },
    h("div", { class: "chat-bubble chat-bubble--nova" }, h("span", { class: "chat-dots", "aria-hidden": "true" }, h("i"), h("i"), h("i")), typingText),
  );
  const chips = h("div", { class: "chat__chips", role: "group", "aria-label": "Sugerencias" });
  for (const text of CHAT_SUGGESTIONS) {
    chips.append(h("button", { type: "button", class: "suggest", onclick: () => void submit(text) }, text));
  }
  // Degradado en el borde con más contenido; con el teclado, las flechas pasan de una sugerencia a otra.
  const updateChipsFade = () => {
    const max = chips.scrollWidth - chips.clientWidth;
    chips.classList.toggle("has-more-start", max > 1 && chips.scrollLeft > 1);
    chips.classList.toggle("has-more-end", max > 1 && chips.scrollLeft < max - 1);
  };
  chips.addEventListener("scroll", updateChipsFade, { passive: true });
  new ResizeObserver(updateChipsFade).observe(chips);
  chips.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const all = [...chips.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    e.preventDefault();
    all[Math.min(all.length - 1, Math.max(0, at + (e.key === "ArrowRight" ? 1 : -1)))]!.focus();
  });

  const textarea = h("textarea", {
    id: inputId,
    class: "input input--textarea chat__input",
    rows: 1,
    maxlength: CHAT_MAX_CHARS,
    placeholder: "Pide un cambio en tu cocina…",
    "aria-describedby": `${countId} ${helpId}`,
    autocomplete: "off",
    enterkeyhint: "send",
  });
  const counter = h("span", { id: countId, class: "chat__count" }, `0/${CHAT_MAX_CHARS}`);
  const sendBtn = h("button", { type: "submit", class: "btn btn--ghost chat__send", "aria-label": "Enviar", title: "Enviar (Intro)" }, svgIcon(ICONS.send));
  const stopBtn = h("button", { type: "button", class: "btn btn--ghost chat__send chat__stop", hidden: true, "aria-label": "Detener", title: "Detener", onclick: () => controller?.abort() }, svgIcon(ICONS.stop));
  const quotaEl = h("p", { class: "chat__quota" });
  const form = h(
    "form",
    { class: "chat__form", novalidate: true },
    h("label", { class: "sr-only", for: inputId }, `Mensaje para ${brand.assistant.name} sobre tu cocina`),
    h("p", { id: helpId, class: "sr-only" }, "Intro envía el mensaje. Mayúsculas más Intro añade un salto de línea."),
    h("div", { class: "chat__field" }, textarea, h("div", { class: "chat__actions" }, sendBtn, stopBtn)),
    h("div", { class: "chat__meta" }, quotaEl, counter),
  );

  const el = h(
    "div",
    { class: "chat" },
    h(
      "div",
      { class: "chat__head" },
      h("span", { class: "nova-mono", "aria-hidden": "true" }, brand.assistant.name.charAt(0)),
      h("div", {}, h("p", { class: "chat__title" }, `${brand.assistant.name} · Diseñadora con IA`), h("p", { class: "chat__subtitle" }, "Cuéntame qué quieres cambiar")),
    ),
    log,
    chips,
    form,
    h("p", { class: "chat__ai" }, svgIcon(ICONS.info), h("span", {}, brand.legal.aiNotice, h("br"), `${brand.assistant.name} solo responde sobre el diseño de tu cocina.`)),
  );

  /* ---------- Mensajes ---------- */
  function greeting(): HTMLElement {
    return h(
      "div",
      { class: "chat-row chat-row--nova" },
      h(
        "div",
        { class: "chat-bubble chat-bubble--nova chat-bubble--greeting" },
        h("span", { class: "sr-only" }, `${brand.assistant.name}: `),
        h("p", {}, `Hola, soy ${brand.assistant.name}. Puedo ajustar tu diseño: acabados, electrodomésticos, distribución o resolver dudas sobre tu cocina.`),
        h(
          "p",
          {},
          "Para cambiar las medidas de la sala usa ",
          h("button", { type: "button", class: "link-btn", onclick: () => opts.onEdit() }, "Editar datos"),
          ".",
        ),
      ),
    );
  }

  function undoBtn(m: ChatMessage) {
    const b = h("button", { type: "button", class: "btn btn--quiet btn--xs", onclick: () => opts.onUndo() }, svgIcon(ICONS.undo), h("span", {}, "Deshacer"));
    undoButtons.set(m.id, b);
    refreshUndo();
    return b;
  }

  function messageEl(m: ChatMessage, animate: boolean): HTMLElement {
    const cls = animate ? " is-new" : "";
    if (m.role === "user") {
      return h("div", { class: `chat-row chat-row--user${cls}`, "data-id": m.id }, h("div", { class: "chat-bubble chat-bubble--user" }, h("span", { class: "sr-only" }, "Tú: "), m.text));
    }
    if (m.role === "system") {
      const retry = retryJobs.get(m.id);
      return h(
        "div",
        { class: `chat-row chat-row--system${cls}`, "data-id": m.id },
        h(
          "div",
          { class: "chat-bubble chat-bubble--system" },
          svgIcon(ICONS.alert),
          h("span", { class: "chat-bubble__text" }, m.text),
          retry
            ? h(
                "button",
                {
                  type: "button",
                  class: "btn btn--quiet btn--xs",
                  onclick: () => {
                    removeMessage(m.id);
                    retry();
                  },
                },
                svgIcon(ICONS.refresh),
                h("span", {}, "Reintentar"),
              )
            : null,
        ),
      );
    }
    return h(
      "div",
      { class: `chat-row chat-row--nova${cls}`, "data-id": m.id },
      h(
        "div",
        { class: "chat-bubble chat-bubble--nova" },
        h("span", { class: "sr-only" }, `${brand.assistant.name}: `),
        h("p", { class: "chat-bubble__text" }, m.text),
        m.changed ? h("div", { class: "chat-bubble__foot" }, h("span", { class: "chat-tag" }, svgIcon(ICONS.check), "Diseño actualizado"), undoBtn(m)) : null,
      ),
    );
  }

  const isNearBottom = () => log.scrollHeight - log.scrollTop - log.clientHeight < 48;
  /** `true` si la persona ha subido a leer mensajes antiguos: entonces no se la lleva al final. */
  let userScrolledUp = false;
  function scrollToEnd() {
    log.scrollTo({ top: log.scrollHeight, behavior: prefersReducedMotion() ? "auto" : "smooth" });
  }
  /** Baja al final sin animar, cuando el contenido ya está pintado (la respuesta, la fila de estado y el fin del indicador de escritura). */
  function pinToEnd() {
    if (userScrolledUp) return;
    requestAnimationFrame(() => {
      log.scrollTop = log.scrollHeight;
      requestAnimationFrame(() => {
        if (!userScrolledUp) log.scrollTop = log.scrollHeight;
      });
    });
  }
  log.addEventListener(
    "scroll",
    () => {
      userScrolledUp = !isNearBottom();
    },
    { passive: true },
  );

  function persist() {
    opts.onMessagesChange(messages.filter((m) => m.role !== "system"));
  }

  function addMessage(m: ChatMessage, o: { stick?: boolean } = {}) {
    const follow = o.stick || isNearBottom();
    messages.push(m);
    log.insertBefore(messageEl(m, true), typing);
    if (follow) scrollToEnd();
    persist();
    refreshChips();
  }

  function removeMessage(id: string) {
    messages = messages.filter((m) => m.id !== id);
    retryJobs.delete(id);
    log.querySelector(`[data-id="${id}"]`)?.remove();
    persist();
  }

  function refreshUndo() {
    for (const [id, b] of undoButtons) {
      if (!b.isConnected) {
        undoButtons.delete(id);
        continue;
      }
      b.disabled = !(canUndo && appliedRev.get(id) === currentRev);
    }
  }

  /* ---------- Estado de la interfaz ---------- */
  function refreshChips() {
    // Sugerencias con el chat vacío o tras cada respuesta, nunca mientras Nova trabaja.
    chips.hidden = busy || quotaLeft === 0;
    // Con el chat vacío, las sugerencias van completas; después, en una sola fila desplazable.
    chips.classList.toggle("is-compact", messages.length > 0);
    updateChipsFade();
  }

  function refreshQuota() {
    const out = quotaLeft === 0;
    textarea.disabled = busy || out;
    sendBtn.disabled = busy || out;
    textarea.placeholder = out ? "Has agotado los ajustes de hoy" : "Pide un cambio en tu cocina…";
    if (quotaLeft == null) quotaEl.textContent = "";
    else if (out) quotaEl.textContent = "Has agotado tus ajustes de hoy. Mañana podrás pedirme más; mientras tanto, cambia los acabados en «Acabados» o ajusta tus datos con «Editar datos».";
    else quotaEl.textContent = `Te quedan ${quotaLeft} ${quotaLeft === 1 ? "ajuste" : "ajustes"} hoy`;
    quotaEl.classList.toggle("is-out", out);
    refreshChips();
  }

  function refreshCounter() {
    const n = textarea.value.length;
    counter.textContent = `${n}/${CHAT_MAX_CHARS}`;
    counter.classList.toggle("is-warn", n > WARN_AT);
    // Autoaltura hasta 5 líneas (el tope lo da el CSS con max-height).
    textarea.style.height = "auto";
    textarea.style.height = `${textarea.scrollHeight + 2}px`;
  }

  function setBusy(on: boolean) {
    busy = on;
    opts.onBusyChange?.(on);
    el.classList.toggle("is-busy", on);
    log.setAttribute("aria-busy", String(on));
    typing.hidden = !on;
    stopBtn.hidden = !on;
    sendBtn.hidden = on;
    chips.querySelectorAll("button").forEach((b) => (b.disabled = on));
    refreshQuota();
    if (on) {
      typingText.textContent = STEP_TEXT.analyzing;
      scrollToEnd();
    }
  }

  /* ---------- Envío ---------- */
  function historyBefore(list: ChatMessage[]): ChatTurn[] {
    return list
      .filter((m) => m.role !== "system")
      .slice(-HISTORY_TURNS)
      .map((m) => ({ role: m.role === "user" ? ("user" as const) : ("assistant" as const), text: m.text.slice(0, HISTORY_TEXT) }));
  }

  async function run(text: string, history: ChatTurn[]) {
    controller = new AbortController();
    const signal = controller.signal;
    const restoreFocus = el.contains(document.activeElement) || document.activeElement === document.body;
    setBusy(true);
    if (restoreFocus) stopBtn.focus({ preventScroll: true });
    try {
      const result = await opts.send(text, history, {
        signal,
        onProgress: (step) => {
          typingText.textContent = STEP_TEXT[step] ?? STEP_TEXT.analyzing;
        },
      });
      const nova: ChatMessage = { id: newId(), role: "nova", text: result.reply, changed: result.changed || undefined };
      if (result.changed) appliedRev.set(nova.id, opts.onResult(result));
      else opts.onResult(result);
      addMessage(nova, { stick: true });
      if (result.changed) opts.announce("Diseño actualizado");
    } catch (err) {
      const sys: ChatMessage = {
        id: newId(),
        role: "system",
        text: signal.aborted ? "Has detenido el ajuste. No se ha cambiado nada." : err instanceof ApiError ? err.message : "No he podido aplicar ese ajuste. Inténtalo de nuevo.",
      };
      retryJobs.set(sys.id, () => void run(text, history));
      addMessage(sys, { stick: true });
    } finally {
      controller = null;
      setBusy(false);
      pinToEnd();
      if (restoreFocus && !textarea.disabled) textarea.focus({ preventScroll: true });
    }
  }

  async function submit(raw: string) {
    const text = raw.trim();
    if (!text || busy || quotaLeft === 0) return;
    const history = historyBefore(messages);
    textarea.value = "";
    refreshCounter();
    userScrolledUp = false;
    addMessage({ id: newId(), role: "user", text }, { stick: true });
    await run(text, history);
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    void submit(textarea.value);
  });
  textarea.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void submit(textarea.value);
    }
  });
  textarea.addEventListener("input", refreshCounter);

  function renderAll() {
    log.replaceChildren(greeting(), typing);
    undoButtons.clear();
    for (const m of messages) log.insertBefore(messageEl(m, false), typing);
    log.scrollTop = log.scrollHeight;
  }

  renderAll();
  refreshQuota();
  refreshCounter();

  return {
    el,
    /** Restaura mensajes guardados (sin animar). */
    restore(saved: ChatMessage[]) {
      messages = saved.map((m) => ({ ...m }));
      appliedRev.clear();
      retryJobs.clear();
      renderAll();
      refreshChips();
    },
    /** Vacía el chat (diseño nuevo desde el formulario). */
    reset() {
      controller?.abort();
      messages = [];
      appliedRev.clear();
      retryJobs.clear();
      renderAll();
      refreshChips();
      persist();
    },
    setQuota(remaining: number | null) {
      quotaLeft = remaining;
      refreshQuota();
    },
    /** El espacio de trabajo informa de la revisión actual y de si se puede deshacer. */
    setUndoState(rev: number, can: boolean) {
      currentRev = rev;
      canUndo = can;
      refreshUndo();
    },
    scrollToEnd() {
      log.scrollTop = log.scrollHeight;
    },
    focusInput() {
      textarea.focus({ preventScroll: true });
    },
    /** Deja una petición preparada en el campo (sin enviarla) y lleva el foco allí. */
    prefill(text: string) {
      textarea.value = text.slice(0, CHAT_MAX_CHARS);
      refreshCounter();
      textarea.focus({ preventScroll: true });
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    },
    abort() {
      controller?.abort();
    },
  };
}

export type Chat = ReturnType<typeof createChat>;
