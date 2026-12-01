// Style tab of draw.io's Format panel (D25): while only topics are selected, the first
// page of style swatches holds "Branch style" and the branch palette. draw.io applies a
// swatch itself (fill, line and font color, one undo step); the listener turns the line
// color into the topic's color and "Branch style" into a reset (color-edits.js).
import { swatches } from './styles.js';

/* global StyleFormatPanel */

export function registerFormatPanel(ui, commands) {
  if (typeof StyleFormatPanel === 'undefined') return;
  const proto = StyleFormatPanel.prototype;
  const drawioSchemes = proto.defaultColorSchemes;
  const init = proto.init;
  proto.init = function (...args) {
    if (this.editorUi === ui && drawioSchemes != null) {
      const cells = ui.getSelectionState().cells;
      const topics = cells.length > 0 && cells.every((c) => commands.isTopic(c));
      // An own property hides draw.io's pages; ours comes first, draw.io's follow.
      if (topics) this.defaultColorSchemes = [swatches(), ...drawioSchemes];
      // The current page is shared by all selections: open ours when topics get selected
      // and draw.io's default again afterwards, but keep the user's choice in between.
      if (this.format.mindmapSwatches !== topics) {
        this.format.currentScheme = topics ? 0 : null;
        this.format.mindmapSwatches = topics;
      }
    }
    return init.apply(this, args);
  };
}
