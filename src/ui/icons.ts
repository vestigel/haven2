const icons: Record<string, string> = {
  pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.7"/>',
  invite: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-7.7 14-7.7 14 0M19 7v7m-3.5-3.5h7"/>',
  volume: '<path d="M11 4 5 9H2v6h3l6 5zM15 8q4 4 0 8M18 4q8 8 0 16"/>',
  mute: '<path d="M11 4 5 9H2v6h3l6 5zM16 9l6 6m0-6-6 6"/>',
  fullscreen: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  infinity: '<path d="M12 12C8-4-4 15 5 17c6 2 8-12 14-10s4 11-1 10q-3 0-6-5Z"/>',
  heart: '<path fill="currentColor" d="M12 21 3 12C-3 3 8 0 12 7c4-7 15-4 9 5Z"/>',
  fire: '<circle cx="12" cy="12" r="8"/><path d="M12 1v6m0 10v6M1 12h6m10 0h6"/><circle cx="12" cy="12" r="1"/>',
  hand: '<path d="M7 12V4a1.5 1.5 0 0 1 3 0v7-8a1.5 1.5 0 0 1 3 0v8-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v9c-2 7-10 6-13 1L2 12q0-3 3-1l2 2Z"/>',
  jump: '<path d="M12 18V3m-7 8 7-8 7 8M4 21h16"/>',
  close: '<path d="m5 5 14 14M5 19 19 5"/>',
  mouse: '<rect x="5" y="2" width="14" height="20" rx="7"/><path d="M12 3v6"/>',
}
export const icon = (s: string) =>
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
  icons[s] +
  '</svg>'
const guns = [
  'M1 16h10l6-3h6v-2h3V8h9v4h-4v1h11v-2h2v2h5v-3h2v5h7v-1h5v4h-6v-1h-9v2H36l-1 2h-2l4 8-6 2-4-10h-3l-1 3h-3l-2 6h-5l3-10-5-1-9 6H1z',
  'M2 10h4v2h13v-2h2v2h9V9h6v4h9v-2h6l11 5-11 5h-6v-2H35v8h-4l-1-7h-5v3h-4l-1 6h-5l2-10H6v2H2z',
  'M17 16h3v-2h22v2h3v12h-3v2H20v-2h-3z M22 17v10h2V17z M38 17v10h2V17z M45 20v3c9 0 9-12 2-13-4 0-8 2-8-3h-3c0 8 8 6 11 6 4 1 4 7-2 7z',
  'M6 15h7v-4h5v3h8l5-4h7v3h6V9l10-4 5 3-6 1-6 4v3h4v6h-5l6 5h6l-4 3-11-4v-3h-6v3h-7l-3-3h-7l-4 8h-6l3-9H6z M31 15v7h3v-7z M37 15v6h3v-6z',
  'M3 9h22v3H3zM39 9h22v3H39zM11 13h6v3l8 3 1-3h12l1 3 8-3v-3h6v6l-13 5h-1l4 8h-4l-4-7h-6l-4 7h-4l4-8-14-5z M30 19v3h4v-3z',
  'M4 16a9 9 0 0 1 17-4h16v-2h5v4h9l-4-5-5 1 4-6 16 12-16 12-4-6 5 1 4-5h-9v4h-5v-2H26l-3 5h-4l-2 8H8l4-9a9 9 0 0 1-8-8z M9 16a4 4 0 1 0 8 0 4 4 0 1 0-8 0z',
  'M2 9h4v3h14V8h9v4h10l6-5h10l8 9-8 9H45l-6-5h-7v7h-4v-7h-6l-3 10h-6l3-10H6v3H2z M44 16l4 4 4-4-4-4z M50 11l3 3 3-3-3-2z M50 21l3 2 3-2-3-3z M54 16l3 3 3-3-3-3z',
]
export const weaponIcon = (i: number) =>
  '<svg viewBox="0 0 64 38"><path fill-rule="evenodd" fill="currentColor" d="' + guns[i] + '"/></svg>'
