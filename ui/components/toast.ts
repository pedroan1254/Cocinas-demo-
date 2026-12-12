import { h, svgIcon } from "../dom";
import { ICONS } from "../icons";

type Kind = "error" | "info" | "success";

/** Avisos breves no bloqueantes. Los errores se anuncian de forma asertiva. */
export function toast(message: string, kind: Kind = "info", timeout = kind === "error" ? 8000 : 4000) {
  const host = document.querySelector<HTMLElement>("[data-toasts]");
  if (!host) return;
  const close = () => {
    el.classList.add("is-leaving");
    window.setTimeout(() => el.remove(), 250);
  };
  const el = h(
    "div",
    { class: `toast toast--${kind}`, role: kind === "error" ? "alert" : "status" },
    svgIcon(kind === "error" ? ICONS.alert : kind === "success" ? ICONS.check : ICONS.info),
    h("p", { class: "toast__text" }, message),
    h("button", { type: "button", class: "toast__close", "aria-label": "Cerrar aviso", onclick: close }, svgIcon(ICONS.close)),
  );
  host.append(el);
  if (timeout) window.setTimeout(close, timeout);
}
