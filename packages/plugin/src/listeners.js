// Automatic re-layout. Runs on the model's BEFORE_UNDO event, i.e. at the end of the
// outermost transaction but before the edit is handed to the undo manager. Changes made
// here are appended to the same edit, so a command (or a manual edit, or typing a label)
// and the layout it triggers are one undo step. mxLayoutManager uses the same mechanism.
import { applyLayout } from './apply-layout.js';
import { detectColorEdits } from './color-edits.js';
import { planDrop } from './drop.js';
import { snapshot } from './graph-adapter.js';
import { log } from './log.js';
import {
  buildIndex,
  getParent,
  getSubtree,
  isMindmapEdgeStyle,
  isRootStyle,
  isTopicStyle,
} from './model.js';

/* global mxEvent, mxRootChange, mxChildChange, mxStyleChange */

const isMindmapStyle = (style) => isTopicStyle(style) || isMindmapEdgeStyle(style);

/**
 * Whether an edit touches a mindmap. Root changes (opening a file, switching pages)
 * never trigger a layout, so viewing a diagram doesn't modify it.
 */
export function isRelevantEdit(changes) {
  let relevant = false;
  for (const change of changes) {
    if (change instanceof mxRootChange) return false;
    if (relevant) continue;
    const cell = change instanceof mxChildChange ? change.child : change.cell;
    if (cell == null) continue;
    if (isMindmapStyle(cell.style)) relevant = true;
    else if (change instanceof mxStyleChange && isMindmapStyle(change.previous)) relevant = true;
  }
  return relevant;
}

/**
 * Style changes of an edit as {id, edge, target, before, after}: the style before the
 * edit and the cell's style now. A cell changed several times is reported once.
 */
export function styleChangesOf(model, changes) {
  const out = new Map();
  for (const change of changes) {
    if (!(change instanceof mxStyleChange) || change.cell == null) continue;
    const cell = change.cell;
    if (out.has(cell.id)) continue;
    const edge = model.isEdge(cell);
    out.set(cell.id, {
      id: cell.id,
      edge,
      target: edge ? (model.getTerminal(cell, false)?.id ?? null) : null,
      // After execute(), `previous` holds the style the change replaced.
      before: change.previous ?? '',
      after: model.getStyle(cell) ?? '',
    });
  }
  return [...out.values()];
}

export function registerListeners(ui, { stats, commands } = {}) {
  const graph = ui.editor.graph;
  const model = graph.getModel();
  let running = false;

  // Drag to reparent/reorder: runs inside draw.io's move transaction, so the drag, the
  // move and the layout that follows are one undo step. A drag of one topic, or of one
  // topic with (some of) its descendants, e.g. a pasted branch, counts as moving that
  // topic. Copies (Ctrl+drag) and other multi-topic drags are left to the layout.
  graph.addListener(mxEvent.MOVE_CELLS, (sender, evt) => {
    if (commands == null || evt.getProperty('clone')) return;
    const ids = new Set(
      (evt.getProperty('cells') ?? [])
        .filter((c) => model.isVertex(c) && isTopicStyle(model.getStyle(c)))
        .map((c) => c.id),
    );
    if (ids.size === 0) return;
    try {
      const index = buildIndex(snapshot(graph));
      const tops = [...ids].filter((id) => !ids.has(getParent(index, id)));
      if (tops.length !== 1 || isRootStyle(index.topics.get(tops[0]).style)) return;
      const top = tops[0];
      const subtree = new Set(getSubtree(index, top).topicIds);
      if (![...ids].every((id) => subtree.has(id))) return;
      const plan = planDrop(index, top);
      if (plan != null) {
        commands.moveTopic(top, plan.parentId, {
          beforeId: plan.beforeId,
          side: plan.side,
        });
      }
    } catch (e) {
      log.error('drop failed', e);
    }
  });

  model.addListener(mxEvent.BEFORE_UNDO, (sender, evt) => {
    if (running) return;
    const edit = evt.getProperty('edit');
    if (edit == null || !isRelevantEdit(edit.changes)) return;
    running = true;
    const start = performance.now();
    try {
      const colorEdits = detectColorEdits(styleChangesOf(model, edit.changes));
      const changed = applyLayout(graph, undefined, colorEdits);
      if (stats != null) {
        stats.lastLayoutMs = performance.now() - start;
        stats.lastLayoutChanges = changed;
        stats.layoutRuns = (stats.layoutRuns ?? 0) + 1;
      }
    } catch (e) {
      log.error('layout failed', e);
    } finally {
      running = false;
    }
  });
}
