/* ================= icons ================= */
const P = {
  bot: 'M5 8h14v11H5zM12 8V4M10 4h4M9 12v2M15 12v2M2 12v3M22 12v3',
  sel: 'M5 3l14 8-6 2-2 6z',
  hand: 'M8 13V5.5a1.5 1.5 0 013 0V12M11 11V4a1.5 1.5 0 013 0v7M14 11V5.5a1.5 1.5 0 013 0V14a7 7 0 01-7 7h-.5a6 6 0 01-4.6-2.2L3.5 15.5a1.6 1.6 0 012.4-2.1L8 15',
  card: 'M4 4h16v12l-4 4H4zM16 20v-4h4M8 9h8M8 13h5',
  cl: 'M15 6l-6 6 6 6',
  cr: 'M9 6l6 6-6 6',
  qm: 'M8.3 8.2a3.8 3.8 0 017.4 1.3c0 2.6-3.7 3-3.7 5.4M12 18.6a.9.9 0 100 1.8.9.9 0 100-1.8z',
  rea: 'M11 14h2a2 2 0 100-4h-3c-.6 0-1.1.2-1.4.6L3 16M7 20l1.6-1.4c.3-.4.8-.6 1.4-.6h4c1.1 0 2.1-.4 2.8-1.2l4.6-4.4a2 2 0 00-2.75-2.91l-4.2 3.9M2 15l6 6M19.5 8.5c.7-.7 1.5-1.6 1.5-2.7A2.73 2.73 0 0016 4a2.78 2.78 0 00-5 1.8c0 1.2.8 2 1.5 2.8L16 12z',
  frage: 'M12 21a9 9 0 100-18 9 9 0 000 18zM9.5 9a2.5 2.5 0 015 .5c0 1.7-2.5 2-2.5 3.5M12 17h.01',
  q_ans: 'M5 5v6a4 4 0 004 4h10M15 11l4 4-4 4',
  q_ok: 'M5.5 12.5l4.2 4.2L18.5 7.8',
  regel: 'M12 3v18M7 21h10M5 7h14M5 7l-3 7a3 3 0 006 0zM19 7l-3 7a3 3 0 006 0z',
  merken: 'M6 3h12v18l-6-4-6 4z',
  aufgabe: 'M5 5h14v14H5z',
  k_aufgabe: 'M9 4h6v3H9zM9 5.5H6v15h12v-15h-3M9 13.5l2 2 4-4',
  wunsch:
    'M7.9 20A9 9 0 104 16.1L2 22zM15.8 9.2a2.5 2.5 0 00-3.5 0l-.3.4-.3-.4a2.5 2.5 0 00-3.5 3.5L12 16.3l3.8-3.6a2.5 2.5 0 000-3.5z',
  zeitpunkt: 'M5 21V4M5 4h11l-2 4 2 4H5',
  abschnitt: 'M6 3h12M6 21h12M7.5 3c0 4.5 4.5 6 4.5 9s-4.5 4.5-4.5 9M16.5 3c0 4.5-4.5 6-4.5 9s4.5 4.5 4.5 9',
  agr: 'M2 12l5 5L18 6M12 16l1 1 9-9',
  ref: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1',
  ans: 'M4 4v7a4 4 0 004 4h12M15 10l5 5-5 5',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3',
  redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z',
  eyeoff: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6zM3 3l18 18',
  plus: 'M12 5v14M5 12h14',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  msg: 'M4 5h16v11H9l-5 4z',
  pen: 'M4 20h4L19 9l-4-4L4 16z',
  check: 'M5 12l5 5L20 7',
  doublecheck: 'M2 12l5 5L18 6M12 17l2 2L22 11',
  link: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1',
  x: 'M6 6l12 12M18 6L6 18',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  delta: 'M12 4L3 20h18z',
  hl: 'M9 15l-5 5h5l2-2M9 15l8-8 3 3-8 8z',
  revert: 'M3 12a9 9 0 109-9 9.7 9.7 0 00-6.7 2.7L3 8M3 3v5h5',
  detach: 'M14 4h6v6M20 4l-8 8M18 14v6H4V6h6',
  toflow: 'M4 6h11M4 12h11M4 18h11M19 4v16',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  bi: 'M4 12h16M8 8l-4 4 4 4M16 8l4 4-4 4',
  hist: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 7v5l3 2',
  go: 'M12 21a9 9 0 100-18 9 9 0 000 18zM12 15a3 3 0 100-6 3 3 0 000 6z',
  broken: 'M12 9v4M12 17h.01M10.3 3.9L2 18a2 2 0 001.7 3h16.6a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z',
  inn: 'M19 12H5M11 6l-6 6 6 6',
  out: 'M5 12h14M13 6l6 6-6 6',
  boxc: 'M5 5h14v14H5zM9 12l2 2 4-4',
  cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  histo: 'M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5M3.5 4v4.5H8M12 7.5V12l3 2',
  klaeren: 'M20 11.5a8 8 0 01-11.6 7.1L4 20l1.4-4.4A8 8 0 1120 11.5zM9.8 9.4a2.3 2.3 0 014.5.6c0 1.5-2.3 1.8-2.3 3M12 15.6h.01',
  flask: 'M9 3h6M10 3v6l-5 9a2 2 0 001.8 3h10.4a2 2 0 001.8-3l-5-9V3M7.6 15h8.8',
  signpost: 'M12 3v18M5 5h11l3 3-3 3H5zM9 21h6',
  tag: 'M4 4h8l8 8-8 8-8-8zM8 8h.01',
  search: 'M11 18a7 7 0 100-14 7 7 0 000 14zM16 16l5 5',
  layout: 'M4 4h7v7H4zM4 15h7v5H4zM15 4h5v5h-5zM15 13h5v7h-5z',
  cd: 'M6 9l6 6 6-6',
  commentlayout: 'M3 4h11v16H3zM6 8h5M6 12h5M6 16h5M17 6h4v5h-4zM17 14h4v5h-4z',
  promptcopy: 'M8 3h7l4 4v13H8zM15 3v5h4M5 6H3v16h13M11 12h5M11 15h5',
  boardcopy: 'M7 3h14v15H7zM3 7v14h14M10 7h8M10 11h8M10 15h5',
  paste: 'M8 5H5v16h14V5h-3M8 3h8v4H8zM12 10v7M9 14l3 3 3-3',
  audiofile: 'M5 3h10l4 4v14H5zM15 3v5h4M10 15v-4l5-1v6M10 15a1.7 1.7 0 1 0 0 .1M15 16a1.7 1.7 0 1 0 0 .1',
  transcript: 'M5 3h10l4 4v14H5zM15 3v5h4M8 11h8M8 14h8M8 17h5',
  spinner: 'M12 3a9 9 0 109 9',
  swap: 'M7 4L3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7',
  split: 'M5 4h14v5H5zM5 15h14v5H5zM3 12h18',
  merge: 'M12 2v8M8 6l4 4 4-4M12 22v-8M8 18l4-4 4 4',
  mic: 'M12 3a3 3 0 00-3 3v6a3 3 0 006 0V6a3 3 0 00-3-3zM19 11a7 7 0 01-14 0M12 18v3M9 21h6',
  play: 'M8 5l12 7-12 7z',
  stopq: 'M8 8h8v8H8z',
  both: 'M3 5h18v11H3zM8 20h8M9.2 10.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM14.8 10.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM6.8 13.5a2.6 2.6 0 014.8 0M12.4 13.5a2.6 2.6 0 014.8 0',
  yy: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 3a4.5 4.5 0 000 9 4.5 4.5 0 010 9',
  rin: 'M7 7l10 10M17 9v8H9',
  bez: 'M19 4.5a2 2 0 100 4 2 2 0 000-4zM5 15.5a2 2 0 100 4 2 2 0 000-4zM6.2 15.8C8 10 12 7.5 17.2 6.8',
  filter: 'M4 5h16l-6 7v6l-4 2v-8z',
  rout: 'M7 17L17 7M9 7h8v8',
  unlink: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1M4 4l16 16'
};
const CE = (() => {
  const d = document.createElement('div');
  d.contentEditable = 'plaintext-only';
  return d.contentEditable === 'plaintext-only' ? 'plaintext-only' : 'true';
})();
const ic = n =>
  n === 'yy'
    ? `<svg class="i yyi" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18a4.5 4.5 0 0 1 0-9a4.5 4.5 0 0 0 0-9z" style="fill:currentColor;stroke:none"/><circle cx="12" cy="7.5" r="1.4" style="fill:currentColor;stroke:none"/><circle cx="12" cy="16.5" r="1.4" style="fill:var(--card);stroke:none"/></svg>`
    : `<svg class="i${VOL.has(n) ? ' vol' : ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n]}"/></svg>`;
const VOL = new Set(['i_wichtig', 'i_aussage']);
const btn = (act, icon, title, extra = '') =>
  `<button data-act="${act}" title="${title}" aria-label="${title}" ${extra}>${ic(icon)}</button>`;


