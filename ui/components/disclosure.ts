export interface Disclosure {
  close: (restoreFocus?: boolean) => void;
  readonly isOpen: boolean;
}

const ITEMS = "button:not(:disabled):not([hidden])";

/**
 * Menú desplegable por divulgación: el botón alterna `aria-expanded` y muestra el panel.
 * Escape cierra y devuelve el foco al botón; también cierra al hacer clic fuera o al
 * sacar el foco del conjunto. Con el panel abierto, las flechas recorren sus botones.
 */
export function disclosure(wrap: HTMLElement, trigger: HTMLElement, panel: HTMLElement): Disclosure {
  let open = false;
  const onOutside = (e: Event) => {
    if (!wrap.contains(e.target as Node)) close(false);
  };
  function close(restoreFocus = false) {
    if (!open) return;
    open = false;
    panel.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", onOutside, true);
    if (restoreFocus) trigger.focus();
  }
  trigger.addEventListener("click", () => {
    if (open) return close(true);
    open = true;
    panel.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    document.addEventListener("pointerdown", onOutside, true);
    panel.querySelector<HTMLElement>(ITEMS)?.focus();
  });
  wrap.addEventListener("keydown", (e) => {
    if (!open) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && panel.contains(document.activeElement)) {
      e.preventDefault();
      const items = [...panel.querySelectorAll<HTMLElement>(ITEMS)];
      const at = items.indexOf(document.activeElement as HTMLElement);
      items[(at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    }
  });
  wrap.addEventListener("focusout", (e) => {
    const to = e.relatedTarget as Node | null;
    if (open && to && !wrap.contains(to)) close(false);
  });
  return {
    close,
    get isOpen() {
      return open;
    },
  };
}
