// FreeMind / Freeplane .mm files: <map><node TEXT="..." POSITION="left" FOLDED="true">.
// Keeps first-level sides (POSITION), collapsed state (FOLDED) and colors set by hand
// (<edge COLOR>, D25) in both directions. Rich-text nodes (<richcontent TYPE="NODE">) are
// imported as plain text.
import { colorScheme, normalizeHex } from '../colors.js';
import { childElements, node, parseXml, xmlAttr } from './outline.js';

/** Branch color of a node: COLOR of its <edge> child, normalized, or null. */
const edgeColorOf = (el) => normalizeHex(childElements(el, 'edge')[0]?.getAttribute('COLOR'));

function labelOf(el) {
  const text = el.getAttribute('TEXT');
  if (text != null) return text.trim();
  const rich = childElements(el, 'richcontent').find(
    (r) => (r.getAttribute('TYPE') ?? 'NODE') === 'NODE',
  );
  return (rich?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** @returns {Outline} the root node */
export function parseFreemind(text, parser) {
  const doc = parseXml(text, parser);
  const map = doc.documentElement;
  if (map.nodeName !== 'map') throw new Error('Not a FreeMind file (no <map> element).');
  const rootEl = childElements(map, 'node')[0];
  if (!rootEl) throw new Error('The FreeMind file has no nodes.');
  // FreeMind inherits edge colors; only a color that differs from the parent's is a
  // color set on that node.
  const visit = (el, depth, inherited) => {
    const color = edgeColorOf(el);
    const n = node(
      labelOf(el),
      childElements(el, 'node').map((c) => visit(c, depth + 1, color ?? inherited)),
    );
    if (depth > 0 && color != null && color !== inherited) n.color = color;
    const position = el.getAttribute('POSITION');
    if (depth === 1 && (position === 'left' || position === 'right')) n.side = position;
    if (el.getAttribute('FOLDED') === 'true') n.collapsed = true;
    return n;
  };
  return visit(rootEl, 0, null);
}

export function serializeFreemind(root) {
  const lines = ['<map version="1.0.1">'];
  const visit = (n, depth) => {
    const pad = '  '.repeat(depth + 1);
    let attrs = `TEXT="${xmlAttr(n.label)}"`;
    if (depth === 1 && n.side) attrs += ` POSITION="${n.side}"`;
    if (n.collapsed && n.children.length > 0) attrs += ' FOLDED="true"';
    const color = depth > 0 && n.color ? colorScheme(n.color)?.stroke[0] : null;
    if (n.children.length === 0 && color == null) {
      lines.push(`${pad}<node ${attrs}/>`);
      return;
    }
    lines.push(`${pad}<node ${attrs}>`);
    if (color != null) lines.push(`${pad}  <edge COLOR="${color}"/>`);
    n.children.forEach((c) => visit(c, depth + 1));
    lines.push(`${pad}</node>`);
  };
  visit(root, 0);
  lines.push('</map>');
  return `${lines.join('\n')}\n`;
}
