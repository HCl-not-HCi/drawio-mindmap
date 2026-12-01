// Recognizes color changes made with draw.io's own tools (D25): a swatch in the Style tab
// of the Format panel, the line color, or "Edit style". No draw.io dependency.
import { normalizeColor } from './colors.js';
import { isMindmapEdgeStyle, isTopicStyle, KEY_COLOR } from './model.js';
import { getStyleValue } from './style.js';

const STROKE = 'strokeColor';
const FILL = 'fillColor';

/**
 * Color edits per topic id: a color value to set, or null to reset the topic to its
 * branch style.
 * - `mmColor` changed (API, Edit style): that value; removed means reset.
 * - Line and fill both removed (the "Branch style" or "Default" swatch): reset.
 * - Line color changed to a color (any other swatch, the line color): that color. On a
 *   tree edge, it colors the topic the edge leads to.
 * Other style changes (fill, font, ...) are local tweaks and not reported.
 * @param {{id: string, edge: boolean, target?: string, before: string, after: string}[]} changes
 *   style changes of one edit: style before the edit and now
 * @returns {Map<string, string | null>}
 */
export function detectColorEdits(changes) {
  const edits = new Map();
  const topicEdits = new Map();
  for (const { id, edge, target, before, after } of changes) {
    const get = (style, key) => getStyleValue(style, key) ?? null;
    const stroke0 = get(before, STROKE);
    const stroke1 = get(after, STROKE);
    if (edge) {
      if (!isMindmapEdgeStyle(before) || !isMindmapEdgeStyle(after) || target == null) continue;
      if (stroke1 === stroke0) continue;
      if (stroke1 == null) edits.set(target, null);
      else if (normalizeColor(stroke1) != null) edits.set(target, normalizeColor(stroke1));
      continue;
    }
    if (!isTopicStyle(before) || !isTopicStyle(after)) continue;
    const color0 = get(before, KEY_COLOR);
    const color1 = get(after, KEY_COLOR);
    if (color1 !== color0) {
      if (color1 == null) topicEdits.set(id, null);
      else if (normalizeColor(color1) != null) topicEdits.set(id, normalizeColor(color1));
      continue;
    }
    const fill0 = get(before, FILL);
    const fill1 = get(after, FILL);
    if (stroke1 == null && fill1 == null && (stroke0 != null || fill0 != null)) {
      topicEdits.set(id, null);
    } else if (stroke1 !== stroke0 && normalizeColor(stroke1) != null) {
      topicEdits.set(id, normalizeColor(stroke1));
    }
  }
  // A change on the topic itself wins over one on its edge.
  for (const [id, color] of topicEdits) edits.set(id, color);
  return edits;
}
