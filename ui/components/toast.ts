import { h, svgIcon } from "../dom";
import { ICONS } from "../icons";

type Kind = "error" | "info" | "success";

/**
 * El contenedor es un popover manual: vive en la capa superior del navegador y se ve por
 * encima de un `<dialog>` modal. Se vuelve a mostrar con cada aviso para quedar encima del
 * último diálogo abierto. (Un diálogo modal deja inertes los controles ajenos, así que el
 * botón de cerrar no responde mientras dura; los avisos se cierran solos.)
 */
function raise(host: HTMLElement) {
  if (typeof host.showPopover !== "function") return;
  host.setAttribute("popover", "manual");
  if (host.matches(":popover-open")) host.hidePopover();
  host.showPopover();
}

let watching = false;
/** Si se abre un diálogo modal con avisos en pantalla, los vuelve a poner por encima. */
function watchDialogs(host: HTMLElement) {
  if (watching) return;
  watching = true;
  new MutationObserver((records) => {
    const opened = records.some((r) => r.target instanceof HTMLDialogElement && r.target.open);
    if (opened && host.childElementCount) raise(host);
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"] });
}

function settle(host: HTMLElement) {
  if (!host.childElementCount && typeof host.hidePopover === "function" && host.matches(":popover-open")) host.hidePopover();
}

/** Avisos breves no bloqueantes. Los errores se anuncian de forma asertiva. */
export function toast(message: string, kind: Kind = "info", timeout = kind === "error" ? 8000 : 4000) {
  const host = document.querySelector<HTMLElement>("[data-toasts]");
  if (!host) return;
  const close = () => {
    el.classList.add("is-leaving");
    window.setTimeout(() => {
      el.remove();
      settle(host);
    }, 250);
  };
  const el = h(
    "div",
    { class: `toast toast--${kind}`, role: kind === "error" ? "alert" : "status" },
    svgIcon(kind === "error" ? ICONS.alert : kind === "success" ? ICONS.check : ICONS.info),
    h("p", { class: "toast__text" }, message),
    h("button", { type: "button", class: "toast__close", "aria-label": "Cerrar aviso", onclick: close }, svgIcon(ICONS.close)),
  );
  watchDialogs(host);
  raise(host);
  host.append(el);
  if (timeout) window.setTimeout(close, timeout);
}
