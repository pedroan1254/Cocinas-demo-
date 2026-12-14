/** Iconos de trazo (24×24) propios. */
const s = (body: string) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICONS = {
  arrowLeft: s('<path d="M19 12H5M11 6l-6 6 6 6"/>'),
  arrowRight: s('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  plus: s('<path d="M12 5v14M5 12h14"/>'),
  trash: s('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>'),
  check: s('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  sparkle: s('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.7 1.8 1.8.7-1.8.7L19 20l-.7-1.8-1.8-.7 1.8-.7z"/>'),
  cube: s('<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12L4 7.5M12 12v9"/>'),
  front: s('<rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M3 12h18M9 12v7M15 12v7"/>'),
  top: s('<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 9h16M15 9v11"/>'),
  sun: s('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  moon: s('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>'),
  ruler: s('<path d="M3 17L17 3l4 4L7 21z"/><path d="M7 13l2 2M10 10l2 2M13 7l2 2"/>'),
  door: s('<path d="M5 21V4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17"/><path d="M5 21h14M15 12v.5"/>'),
  download: s('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>'),
  edit: s('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>'),
  refresh: s('<path d="M20 11a8 8 0 0 0-14.3-4.6L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.6L20 16M20 20v-4h-4"/>'),
  alert: s('<path d="M12 3l10 18H2z"/><path d="M12 10v4M12 17.5v.5"/>'),
  info: s('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>'),
  close: s('<path d="M6 6l12 12M18 6L6 18"/>'),
  water: s('<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>'),
  fan: s('<circle cx="12" cy="12" r="2"/><path d="M12 10c0-4 1-7 4-7 2 0 2 3-1 5M14 12c4 0 7 1 7 4 0 2-3 2-5-1M12 14c0 4-1 7-4 7-2 0-2-3 1-5M10 12c-4 0-7-1-7-4 0-2 3-2 5 1"/>'),
  undo: s('<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),
  redo: s('<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>'),
  send: s('<path d="M4 12l16-8-6 16-3-7z"/><path d="M11 13l9-9"/>'),
  stop: s('<rect x="6" y="6" width="12" height="12" rx="2"/>'),
  layers: s('<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>'),
  printer: s('<path d="M7 9V3h10v6"/><rect x="4" y="9" width="16" height="8" rx="1.5"/><path d="M7 14h10v7H7z"/>'),
  plan: s('<rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/><path d="M3.5 10h8M11.5 10V3.5M11.5 14v6.5M16 14h4.5"/>'),
  chat: s('<path d="M4 5h16v11H9l-5 4z"/>'),
  zoomIn: s('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5M11 8v6M8 11h6"/>'),
  zoomOut: s('<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5M8 11h6"/>'),
  chevron: s('<path d="M6 9l6 6 6-6"/>'),
  pointer: s('<path d="M6 3l12 8-5.2 1.3L16 19l-2.6 1.2-3.1-6.5L6 17z"/>'),
  eye: s('<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: s('<path d="M3 3l18 18M10.6 6a9 9 0 0 1 1.4-.1c6.4 0 10 6.1 10 6.1a17 17 0 0 1-3.2 3.9M6.6 7.6A17 17 0 0 0 2 12s3.6 6.5 10 6.5a9.6 9.6 0 0 0 4.2-1M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'),
  logout: s('<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/>'),
  key: s('<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3M14 9l2 2"/>'),
  user: s('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
  present: s('<rect x="3" y="4" width="18" height="12" rx="1.8"/><path d="M12 16v4M8 20h8M10 9.5l4 2-4 2z"/>'),
  fullscreen: s('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  fullscreenExit: s('<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>'),
  file: s('<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>'),
  braces: s('<path d="M9 4c-2 0-3 1-3 3v2c0 1.5-1 3-3 3 2 0 3 1.5 3 3v2c0 2 1 3 3 3M15 4c2 0 3 1 3 3v2c0 1.5 1 3 3 3-2 0-3 1.5-3 3v2c0 2-1 3-3 3"/>'),
  palette: s('<path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-.9 2-1.8 0-.9-.6-1.4-.6-2.2 0-.9.7-1.5 1.6-1.5H17a4 4 0 0 0 4-4C21 6.7 17 3 12 3z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="14.5" cy="7" r="1"/>'),
  euro: s('<path d="M18 6.5A7 7 0 1 0 18 17.5M4 10h10M4 14h10"/>'),
  copy: s('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  more: s('<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>'),
} as const;

/** Pictogramas en planta de cada distribución (64×64). */
const p = (body: string) =>
  `<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="6" y="6" width="52" height="52" rx="2" stroke-width="1.5" opacity=".45"/>${body}</svg>`;
const fill = 'fill="currentColor" fill-opacity=".18"';

export const LAYOUT_PICTOS: Record<string, string> = {
  lineal: p(`<rect x="6" y="6" width="52" height="12" ${fill}/>`),
  l: p(`<path d="M6 6h52v52H46V18H6z" ${fill}/>`),
  u: p(`<path d="M6 6h52v52H46V18H18v40H6z" ${fill}/>`),
  paralela: p(`<rect x="6" y="6" width="52" height="12" ${fill}/><rect x="6" y="46" width="52" height="12" ${fill}/>`),
  isla: p(`<rect x="6" y="6" width="52" height="12" ${fill}/><rect x="18" y="32" width="28" height="12" rx="1" ${fill}/>`),
  peninsula: p(`<rect x="6" y="6" width="52" height="12" ${fill}/><rect x="38" y="18" width="12" height="28" ${fill}/>`),
};
