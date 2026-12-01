// Topic colors (decisions D25): the branch palette, color values a topic can carry
// (`mmColor`), and the light/dark variants derived from them. No draw.io dependency.
//
// A color value is one of
//   - a palette name ('blue', 'green', ...)
//   - a hex color ('#e11d48'): the dark-theme variant and the fills are derived
//   - a light-dark pair ('light-dark(#e11d48,#fb7185)'), as draw.io's color picker writes
// Every scheme is checked against draw.io's light and dark canvas: lines ≥ 3:1, text on
// fills ≥ 4.5:1 (WCAG). Derived colors are adjusted until they pass.

/**
 * Branch palette: one color per first-level branch, inherited by its descendants.
 * Each value is a [light, dark] pair for draw.io's light and dark theme.
 */
export const PALETTE = [
  { name: 'blue', stroke: ['#2563eb', '#60a5fa'], fill: ['#dbeafe', '#1e3a8a'] },
  { name: 'green', stroke: ['#16a34a', '#4ade80'], fill: ['#dcfce7', '#14532d'] },
  { name: 'orange', stroke: ['#ea580c', '#fb923c'], fill: ['#ffedd5', '#7c2d12'] },
  { name: 'purple', stroke: ['#9333ea', '#c084fc'], fill: ['#f3e8ff', '#581c87'] },
  { name: 'teal', stroke: ['#0d9488', '#2dd4bf'], fill: ['#ccfbf1', '#134e4a'] },
  { name: 'red', stroke: ['#dc2626', '#f87171'], fill: ['#fee2e2', '#7f1d1d'] },
  { name: 'amber', stroke: ['#a16207', '#facc15'], fill: ['#fef9c3', '#713f12'] },
  { name: 'pink', stroke: ['#db2777', '#f472b6'], fill: ['#fce7f3', '#831843'] },
];

export const PALETTE_NAMES = PALETTE.map((p) => p.name);

/** Canvas and default text colors of draw.io's light and dark themes. */
export const THEMES = {
  light: { canvas: '#ffffff', text: '#000000' },
  dark: { canvas: '#121212', text: '#f0f0f0' },
};
export const MIN_LINE_CONTRAST = 3;
export const MIN_TEXT_CONTRAST = 4.5;

export const lightDark = ([light, dark]) => `light-dark(${light},${dark})`;

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const PAIR = /^light-dark\(\s*(#[0-9a-f]{3,6})\s*,\s*(#[0-9a-f]{3,6})\s*\)$/i;

/** '#ABC' → '#aabbcc'; null if not a 3- or 6-digit hex color. */
export function normalizeHex(value) {
  if (typeof value !== 'string' || !HEX.test(value.trim())) return null;
  const hex = value.trim().toLowerCase();
  return hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex;
}

/** Palette index of a palette name, or null. */
export function paletteIndex(value) {
  const i = PALETTE_NAMES.indexOf(String(value ?? '').toLowerCase());
  return i < 0 ? null : i;
}

/**
 * Canonical form of a color value, or null if it isn't one. Values matching a palette
 * color (its name, its light stroke or its stroke pair) become the palette name.
 */
export function normalizeColor(value) {
  if (typeof value !== 'string') return null;
  const v = value.trim();
  if (paletteIndex(v) != null) return v.toLowerCase();
  const hex = normalizeHex(v);
  if (hex != null) return PALETTE.find((p) => p.stroke[0] === hex)?.name ?? hex;
  const pair = PAIR.exec(v);
  if (pair == null) return null;
  const light = normalizeHex(pair[1]);
  const dark = normalizeHex(pair[2]);
  if (light == null || dark == null) return null;
  const match = PALETTE.find((p) => p.stroke[0] === light && p.stroke[1] === dark);
  return match?.name ?? lightDark([light, dark]);
}

// WCAG relative luminance and contrast ratio.
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export function luminance(hex) {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = channels(hex).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

/** Mixes two hex colors in sRGB; t = 0 gives `a`, t = 1 gives `b`. */
export function mix(a, b, t) {
  const ca = channels(a);
  const cb = channels(b);
  return `#${ca
    .map((c, i) => Math.round(c + (cb[i] - c) * t))
    .map((c) => c.toString(16).padStart(2, '0'))
    .join('')}`;
}

/** Moves `color` towards `target` in small steps until `ok` holds (at the latest: target). */
function adjust(color, target, ok) {
  for (let step = 0; step <= 20; step++) {
    const c = mix(color, target, step / 20);
    if (ok(c)) return c;
  }
  return target;
}

/**
 * Full scheme {stroke: [light, dark], fill: [light, dark]} from a light-theme color and
 * an optional dark-theme one, readable in both themes.
 */
export function deriveScheme(light, dark = light) {
  const { light: L, dark: D } = THEMES;
  return {
    stroke: [
      adjust(light, '#000000', (c) => contrast(c, L.canvas) >= MIN_LINE_CONTRAST),
      adjust(dark, '#ffffff', (c) => contrast(c, D.canvas) >= MIN_LINE_CONTRAST),
    ],
    fill: [
      adjust(
        mix(light, '#ffffff', 0.8),
        '#ffffff',
        (c) => contrast(c, L.text) >= MIN_TEXT_CONTRAST,
      ),
      adjust(mix(dark, '#000000', 0.6), '#000000', (c) => contrast(c, D.text) >= MIN_TEXT_CONTRAST),
    ],
  };
}

const schemeCache = new Map();

/** Scheme of a color value (palette name, hex or light-dark pair), or null if invalid. */
export function colorScheme(value) {
  const color = normalizeColor(value);
  if (color == null) return null;
  const i = paletteIndex(color);
  if (i != null) return PALETTE[i];
  if (!schemeCache.has(color)) {
    const pair = PAIR.exec(color);
    schemeCache.set(color, pair ? deriveScheme(pair[1], pair[2]) : deriveScheme(color));
  }
  return schemeCache.get(color);
}
