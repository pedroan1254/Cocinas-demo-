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

const OBSTACLES = "button, a[href], input, select, textarea, summary, [role='tab'], [role='menuitem'], [role='button']";
const GAP = 12;
/** Móvil o móvil apaisado: los avisos van abajo. */
const COMPACT = "(max-width: 640px), (max-height: 500px) and (orientation: landscape)";

interface Box {
  l: number;
  t: number;
  r: number;
  b: number;
}

const overlap = (a: Box, b: Box) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));

/**
 * Coloca los avisos en un hueco de la ventana donde no tapen ningún control (botones, enlaces,
 * campos). Prueba de arriba abajo y de derecha a izquierda; si hay un diálogo modal abierto,
 * solo cuentan sus controles. Si no hay hueco libre, elige el de menor solape.
 */
function place(host: HTMLElement) {
  if (!host.childElementCount) return;
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const hostBox = host.getBoundingClientRect();
  const w = hostBox.width;
  const h = hostBox.height;
  const header = document.querySelector<HTMLElement>("[data-header]")?.getBoundingClientRect();
  const top0 = Math.max(GAP, header ? header.bottom + GAP : GAP);
  const scope: ParentNode = Array.from(document.querySelectorAll<HTMLDialogElement>("dialog[open]")).pop() ?? document;
  const boxes: Box[] = [];
  scope.querySelectorAll<HTMLElement>(OBSTACLES).forEach((el) => {
    if (host.contains(el)) return;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > vh || r.right < 0 || r.left > vw) return;
    if (getComputedStyle(el).visibility === "hidden") return;
    boxes.push({ l: r.left, t: r.top, r: r.right, b: r.bottom });
  });
  const cur = host.getBoundingClientRect();
  const inView = cur.top >= 0 && cur.bottom <= vh && cur.left >= 0 && cur.right <= vw;
  // Si donde está ya no tapa nada, se queda: los avisos no saltan de sitio sin motivo.
  if (inView && host.style.inset && boxes.every((b) => overlap({ l: cur.left - 4, t: cur.top - 4, r: cur.right + 4, b: cur.bottom + 4 }, b) === 0)) return;
  const xs = [vw - w - GAP, (vw - w) / 2, GAP].map((x) => Math.max(GAP / 2, Math.round(x)));
  const maxY = Math.max(top0, vh - h - GAP);
  // En móvil se busca de abajo arriba: así no tapan el título ni la barra de acciones.
  const bottomFirst = window.matchMedia(COMPACT).matches;
  let best = { x: xs[0]!, y: bottomFirst ? maxY : top0, area: Infinity };
  const ys: number[] = [];
  // En móvil solo se consideran huecos de la zona baja (nunca encima del título ni de la barra de acciones).
  const minY = bottomFirst ? Math.max(top0, Math.round(vh * 0.55)) : top0;
  for (let y = minY; y <= maxY + 0.5; y += 8) ys.push(y);
  if (bottomFirst) {
    ys.reverse();
    if (ys[0] !== maxY) ys.unshift(maxY);
  }
  search: for (const y of ys) {
    for (const x of xs) {
      const area = boxes.reduce((n, b) => n + overlap({ l: x - 4, t: y - 4, r: x + w + 4, b: y + h + 4 }, b), 0);
      if (area < best.area) best = { x, y, area };
      if (area === 0) break search;
    }
  }
  host.style.inset = `${best.y}px auto auto ${best.x}px`;
}

let watching = false;
/** Si se abre un diálogo modal con avisos en pantalla, los vuelve a poner por encima. */
function watchDialogs(host: HTMLElement) {
  if (watching) return;
  watching = true;
  new MutationObserver((records) => {
    const opened = records.some((r) => r.target instanceof HTMLDialogElement && r.target.open);
    if (opened && host.childElementCount) {
      raise(host);
      place(host);
    }
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"] });
  let timer = 0;
  const later = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => place(host), 150);
  };
  window.addEventListener("resize", later);
  window.addEventListener("scroll", later, { passive: true });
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
  place(host);
  // La interfaz puede cambiar justo después (p. ej. el espacio de trabajo se muestra a la vez que el aviso).
  for (const ms of [60, 350, 900]) window.setTimeout(() => place(host), ms);
  if (timeout) window.setTimeout(close, timeout);
}
