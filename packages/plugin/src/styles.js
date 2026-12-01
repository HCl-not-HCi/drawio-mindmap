// Styles: level styles, branch colors, sizing and connectors, all configured here.
// The palette and color derivation live in colors.js.
import { colorScheme, lightDark, PALETTE } from './colors.js';
import { setStyleValues } from './style.js';
import {
  KEY_EDGE,
  KEY_MINDMAP,
  KEY_ORDER,
  KEY_ROLE,
  KEY_SIDE,
  ROLE_ROOT,
  ROLE_TOPIC,
} from './model.js';

/** Initial sizes; the layout then fits every topic to its label (see SIZING). */
export const SIZES = {
  root: { width: 160, height: 60 },
  topic: { width: 120, height: 36 },
};

/**
 * Topics grow with their label up to maxWidth, then wrap. Padding is added to the
 * label's measured size; the ellipse of the root needs more room than a rounded box.
 */
export const SIZING = {
  root: { minWidth: 120, minHeight: 56, maxWidth: 280, padX: 36, padY: 24 },
  topic: { minWidth: 60, minHeight: 32, maxWidth: 220, padX: 20, padY: 10 },
};

export const DEFAULT_LABELS = { root: 'Central Topic', topic: 'Topic' };

export { PALETTE, lightDark } from './colors.js';

/**
 * Palette indexes for first-level branches, in order. Existing indexes are kept, so
 * colors never change when branches are added, removed or moved; new branches get the
 * lowest unused index (wrapping around once all are used). `reserved` are palette
 * indexes that are in use otherwise, e.g. picked by hand for a branch (D25).
 * @param {(number|null)[]} existing current index per branch, null if none
 * @param {number[]} [reserved]
 */
export function assignBranches(existing, size = PALETTE.length, reserved = []) {
  const valid = (b) => Number.isInteger(b) && b >= 0;
  const used = new Set([...existing, ...reserved].filter(valid).map((b) => b % size));
  let wrap = 0;
  return existing.map((b) => {
    if (valid(b)) return b;
    for (let i = 0; i < size; i++) {
      if (!used.has(i)) {
        used.add(i);
        return i;
      }
    }
    return wrap++ % size;
  });
}

/**
 * Style keys the plugin manages per level. They are applied when a topic is created or
 * its level or color changes; keys changed by hand in between are kept (D18, D25).
 * Bump STYLE_VERSION to restyle existing maps after changing these.
 */
export const STYLE_VERSION = 1;
export const LEVEL_STYLES = {
  root: { fontSize: 18, fontStyle: 1, strokeWidth: 2, fillColor: 'default' },
  1: { fontSize: 14, fontStyle: 1, strokeWidth: 2 },
  2: { fontSize: 12, fontStyle: 0, strokeWidth: 1.5, fillColor: 'default' },
};
export const EDGE_LEVEL_STYLES = {
  1: { strokeWidth: 2.5 },
  2: { strokeWidth: 1.5 },
};

const levelKey = (level) => (level === 0 ? 'root' : level === 1 ? 1 : 2);
const levelOfKey = { root: 0, 1: 1, 2: 2 };

/**
 * A topic's color: a palette index (the automatic branch color) or a color value set
 * by hand (palette name, hex or light-dark pair, see colors.js). Roots only have a
 * color when one was set by hand.
 * @typedef {number | string | null} TopicColor
 */
function schemeOf(level, color) {
  if (typeof color === 'number') return level === 0 ? null : PALETTE[color % PALETTE.length];
  return colorScheme(color);
}

/** Managed style values for a topic at `level` (0 = root) with `color`. */
export function topicStyleValues(level, color) {
  const values = { ...LEVEL_STYLES[levelKey(level)] };
  const scheme = schemeOf(level, color);
  if (scheme != null) {
    values.strokeColor = lightDark(scheme.stroke);
    if (level <= 1) values.fillColor = lightDark(scheme.fill);
  }
  return values;
}

/** Managed style values for the edge leading to a topic at `level` with `color`. */
export function edgeStyleValues(level, color) {
  const values = { ...EDGE_LEVEL_STYLES[level === 1 ? 1 : 2] };
  const scheme = schemeOf(level, color);
  if (scheme != null) values.strokeColor = lightDark(scheme.stroke);
  return values;
}

/**
 * Marker of what was applied last; restyling happens when it changes. It holds enough
 * to recompute the values applied (see managedValues), e.g. '1.root', '1.1.3' (level 1,
 * palette index 3), '1.2.#e11d48' (deeper level, color set by hand).
 */
export function styleSignature(level, color) {
  const key = levelKey(level);
  if (key === 'root')
    return color == null || typeof color === 'number'
      ? `${STYLE_VERSION}.root`
      : `${STYLE_VERSION}.root.${color}`;
  return `${STYLE_VERSION}.${key}.${color}`;
}

/** {level, color} from a signature of the current STYLE_VERSION, or null. */
export function parseSignature(signature) {
  const m = /^(\d+)\.(root|1|2)(?:\.(.+))?$/.exec(signature ?? '');
  if (m == null || Number(m[1]) !== STYLE_VERSION) return null;
  const level = levelOfKey[m[2]];
  if (m[3] == null) return level === 0 ? { level, color: null } : null;
  const color = /^\d+$/.test(m[3]) ? Number(m[3]) : m[3];
  return { level, color };
}

/** The values applied under `signature` to a topic or edge, or null if unknown. */
export function managedValues(kind, signature) {
  const parsed = parseSignature(signature);
  if (parsed == null) return null;
  return kind === 'edge'
    ? edgeStyleValues(parsed.level, parsed.color)
    : topicStyleValues(parsed.level, parsed.color);
}

/**
 * Swatches for the Style tab of draw.io's Format panel (first page when topics are
 * selected, D25). The first one resets topics to their branch style.
 */
export const swatches = () => [
  { fill: '', stroke: '', title: 'Branch style' },
  ...PALETTE.map((p) => ({
    fill: lightDark(p.fill),
    stroke: lightDark(p.stroke),
    title: p.name[0].toUpperCase() + p.name.slice(1),
  })),
];

const ROOT_BASE = 'ellipse;whiteSpace=wrap;html=1;';
const TOPIC_BASE = 'rounded=1;arcSize=40;whiteSpace=wrap;html=1;';

/**
 * Curved connectors. entityRelationEdgeStyle always leaves and enters on the left or
 * right side, facing the other end, so it attaches correctly on both sides of the map.
 */
export const EDGE_STYLE_VALUES = {
  edgeStyle: 'entityRelationEdgeStyle',
  curved: 1,
  // Straight stub at each end. The default (~30px) overlaps within the topic gap and
  // makes the curve loop back; draw.io's own mindmap template uses 10.
  segment: 10,
  endArrow: 'none',
  startArrow: 'none',
  html: 1,
  rounded: 0,
  [KEY_EDGE]: 1,
};

export const rootStyle = () =>
  setStyleValues(ROOT_BASE, { [KEY_MINDMAP]: 1, [KEY_ROLE]: ROLE_ROOT });

export const topicStyle = (order, side) =>
  setStyleValues(TOPIC_BASE, {
    [KEY_MINDMAP]: 1,
    [KEY_ROLE]: ROLE_TOPIC,
    [KEY_ORDER]: order,
    [KEY_SIDE]: side,
  });

export const edgeStyle = () => setStyleValues('', EDGE_STYLE_VALUES);
