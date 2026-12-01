# Decisions and findings

Decisions made during implementation that refine or change [PLAN.md](PLAN.md). Newest last.

## D1 – Pinned versions (M0, 2026-11-13)

- **Node.js 26 LTS** (26.13.1 at the start of M0), recorded in `.nvmrc` and the dev container image `javascript-node:26-bookworm`.
- **draw.io 32.6.10** (`jgraph/drawio:32.6.10`, released 2026-11-04), recorded in `docker-compose.yml`. draw.io Desktop 32.6.10 is the matching release, but see D5.
- Tool versions are pinned exactly in `package.json`. npm 11 requires install scripts to be approved; `esbuild` is approved via `allowScripts`.

## D2 – Load the plugin with `?p=mindmap` via a registry entry (M0)

Findings for `jgraph/drawio:32.6.10`:

- Custom (non built-in) plugins only load when `window.ALLOW_CUSTOM_PLUGINS` is true, and the entrypoint has no environment variable for it.
- Even with it set, adding a custom plugin through **Extras → Plugins → Custom…** is broken: the URL dialog closes itself and its callback then calls `hideDialog()` a second time, which closes the Plugins dialog before **Apply**, so nothing is saved. (Upstream bug; worth reporting to jgraph/drawio.)

**Decision:** mount our own `js/PostConfig.js` (`docker/drawio/PostConfig.js`): the image's original file plus one line that registers the plugin as `App.pluginRegistry.mindmap = 'plugins/custom/mindmap.js'`. The plugin then loads with **`http://localhost:8080/?p=mindmap`**, with no per-browser setup and without `ALLOW_CUSTOM_PLUGINS`. This replaces the one-time "Extras → Plugins → Add" step from PLAN §4.

`PostConfig.js` is draw.io's documented customization hook, runs after the app code is loaded and before `App.main`, and is not rewritten by the entrypoint (unlike `PreConfig.js`). So this counts as configuration, not a patch of the image (PLAN §9.7).

**On image bumps:** compare the image's `PostConfig.js` with ours and copy over any changes; the e2e suite fails if the registry hook stops working.

> **Changed in v1.2.0:** `?p=mindmap` is no longer needed; `PostConfig.js` adds it by default (D24).

## D3 – Don't use `?offline=1` (M0)

draw.io skips plugin loading entirely when `offline=1` is set, so the URL in PLAN §4 (`http://localhost:8080/?offline=1`) never loads the plugin. Use `http://localhost:8080/?p=mindmap` instead (D2). The image already disables the cloud storage integrations (Google Drive, OneDrive, Dropbox, GitHub, Trello) and real-time sync in `PreConfig.js`.

## D4 – WebSocket spike, Docker: works, needs CSP config (M0)

- The image injects a Content-Security-Policy whose `connect-src` does **not** allow `ws://127.0.0.1`. A WebSocket from the plugin to localhost is blocked by default.
- The CSP is configurable with `DRAWIO_CSP_HEADER`. `docker-compose.yml` sets the image's default policy plus `ws://127.0.0.1:47100 ws://localhost:47100` in `connect-src`.
- **Bridge port: 47100** (spike now, MCP bridge in M6). Other ports stay blocked.
- Verified by `test/e2e/websocket-spike.spec.js`: echo on port 47100 succeeds; port 47101 is refused with a CSP violation.
- **Consequence for M6:** anyone self-hosting draw.io for live LLM control must add the bridge URL to `DRAWIO_CSP_HEADER` (documented in the README). The spike itself was replaced by the bridge in M6 (D22).

## D5 – Drop draw.io Desktop as a target (M0, decided 2026-11-13)

Findings from the Desktop source (`app.asar` of 32.4.1, confirmed by the changelog):

- draw.io Desktop **removed external plugin support in 31.1.4 (2026-07-29)**. `--enable-plugins` is now ignored, and the `isPluginsEnabled` IPC call is hard-coded to `false`. Only built-in plugins remain.
- Desktop also sends its own CSP header with `connect-src 'self'`, so a localhost WebSocket would be blocked even if plugins loaded.

So the plan's secondary target ("Desktop started with `--enable-plugins`") is not possible with any current Desktop release. Only Desktop ≤ 31.1.3 could load the plugin, which would mean staying on an outdated, unpatched Electron app.

**Decision:** Desktop is dropped as a target. The self-hosted web app (Docker) is the only target; it can be installed as a browser app/PWA for a desktop-like window. The manual release checklist, M0 and M6 are checked on Docker only.

## D6 – Dev container shares draw.io's network (M0)

The VS Code dev container (`.devcontainer/`) runs Node 26 next to the `drawio` service from `docker-compose.yml`, with `network_mode: service:drawio`. Inside the container, draw.io is on `localhost:8080`, and the Playwright browser, the WebSocket echo server and later the MCP server share one `127.0.0.1`. This matches a normal host setup, so tests use the same URLs everywhere (dev container, CI, host).

## D7 – Keyboard behavior details (M1)

Refines the MVP keyboard list in PLAN §2:

- **New mindmap: Alt+Shift+M** (⌥⇧M on macOS). Ctrl+M and Ctrl+Shift+M are taken by draw.io (Edit Data, Edit Geometry); Alt+Shift+M is free.
- **Enter while editing a topic label finishes editing**; Shift+Enter inserts a line break. A second Enter then adds a sibling. Esc also finishes editing and keeps the topic selected (draw.io's default: Esc applies the text).
- **Tab while editing a topic label** finishes editing and adds a child right away, so a branch can be typed without leaving the keyboard.
- New topics get a default label (`Central Topic`, `Topic`). Editing starts with the text selected, so typing replaces it.
- **Delete/Backspace** with several topics selected deletes all their subtrees in one undo step. Afterwards the parent of the first deleted topic is selected.
- The shortcuts apply only when every selected cell is a topic and no label is being edited (except Tab and Enter above). Mixed selections and normal shapes keep draw.io's behavior; e2e tests cover this.
- **Hook points:** draw.io handles Tab in `EditorUi.onKeyDown` and consumes it before the key handler sees it, so the plugin wraps both `ui.onKeyDown` and `ui.keyHandler.getFunction`. Enter-to-finish wraps `graph.cellEditor.isStopEditingEvent`. All three hooks are in `src/keys.js`.

## D8 – Public API and labels (M1)

- `window.mindmap`: `createMindmap({label, x, y})`, `addChild(parentId, label)`, `addSibling(topicId, label)`, `deleteTopic(id)`, `deleteTopics(ids)`, `renameTopic(id, label)`, `getMindmap(topicId?)` (outline `{id, label, children}`), `listMindmaps()`, `getSelectedTopics()`, `selectTopic(id)`, `version`.
- Beyond the plan: `deleteTopics` (multi-selection delete), and `getSelectedTopics` / `selectTopic` (needed by M6's `get_selection` and by tests). Selection changes are not undo steps.
- Unknown ids throw `Error("Unknown topic: <id>")` before anything changes.
- Labels are draw.io HTML labels (`html=1`). The API takes and returns **plain text**; `src/text.js` escapes text and turns newlines into `<br>`, and reads labels back through an inert `DOMParser`.
- `?mindmapDebug=1` (or a dev build) exposes `window.mindmapDebug` (`ui`, `graph`, `commands`). The e2e tests use it on the production build.

## D9 – Placement until the layout exists (M1)

Without M2's layout, a new child goes to the right of its parent, below the lowest topic of the last sibling subtree. A new sibling goes below the subtree of the topic it follows. Siblings inserted in the middle can overlap topics further down; M2 replaces this placement.

**Superseded by M2 (D11):** the layout now runs in the same transaction, so this placement is only the starting point before the layout pass.

## D10 – Own layout instead of mxCompactTreeLayout (M2)

The plan left this open for M2. **Decision:** own layout in `src/layout.js`. It is a pure function (unit-tested without a browser, including a property test that random trees never overlap), balances the two sides itself, and keeps full control over spacing. `mxCompactTreeLayout` would need to run once per side with the sides split and mirrored by hand anyway.

The algorithm is a block layout (as in XMind): each subtree is a vertical block, children stack with `vGap` between their blocks, the parent is centred on its children, and children sit `hGap` beyond the parent's outer edge. Unlike Reingold–Tilford it doesn't pack a deep branch under a shallow neighbour, which keeps the shape stable while typing. Spacing defaults: `rootGap` 70, `hGap` 50, `vGap` 12 (per-diagram settings in v1.0).

## D11 – Automatic re-layout in the same undo step (M2)

- The layout runs on the model's `BEFORE_UNDO` event, at the end of the outermost transaction but before the edit reaches the undo manager. Its changes join that edit, so any change (command, typed label, manual drag) and the layout it causes are **one undo step**. draw.io's `mxLayoutManager` uses the same mechanism.
- It runs when the edit touches a topic or tree edge (added, removed, moved, resized, relabelled or restyled). Edits that replace the model root (opening a file, switching pages) never trigger it, so **viewing a diagram doesn't modify it**; a hand-placed map is laid out on its first edit.
- **Layout wins:** a dragged or resized topic snaps back. The **root is the anchor**: moving it moves the whole map.
- The layout also persists `mmSide` on first-level topics that lack it, sets the curved connector style on tree edges and removes waypoints from them.

## D12 – Topic sizes and sides (M2)

- Topics are sized to their label: root 120–280 px wide, topics 60–220 px; longer labels wrap and the topic grows in height. Sizes are measured with `graph.getPreferredSizeForCell` and cached by style + label (measuring dominated layout time).
- A new first-level topic gets a fixed `mmSide` when it's created: the side of the sibling it was added after (Enter), otherwise the currently shorter side (Tab on the root). Branches never jump sides as the map grows; moving a branch is the v1.0 side control.
- Connectors: `edgeStyle=entityRelationEdgeStyle;curved=1;segment=10`. This style leaves and enters topics on their left/right side facing each other, so one style works on both sides of the map. The default stub length (~30 px) made curves loop within the gap, hence `segment=10`.

## D13 – Performance baseline (M2)

On a ~310-topic map in the dev container (headless Chromium): adding a topic takes about 45 ms median end to end, of which the layout pass is about 25 ms. With level styles and colors (M4), about 50 ms. Every change re-lays out all maps on the page. If this becomes a problem, re-layout only the affected map or side (PLAN §8).

## D14 – Arrow-key navigation (M3)

- Left/Right follow the geometry, not the tree: on the right side Right goes to the children and Left to the parent; on the left side it's mirrored. From the root, Left/Right enter that side.
- Of several children, the one closest vertically to the current topic is selected (usually the middle one), as in XMind. Ties go to the upper one.
- Up/Down move between siblings; on the first level, only between siblings on the same side. At the end of a list, the selection stays. Moving to the adjacent topic of a neighbouring branch is left for later.
- Arrows on a single selected topic never nudge it (the layout would undo that anyway). With several topics selected, draw.io's arrow handling applies.
- New API method: `getAdjacentTopic(id, direction)`.

## D15 – Releases (M3)

- The release checklist and its results per release live in [release-checklist.md](release-checklist.md); the changelog is [CHANGELOG.md](../CHANGELOG.md) (hand-written from the conventional commits).
- `.github/workflows/release.yml` runs on `v*` tags: lint, unit tests, build, a check that the tag matches the package version, the e2e suite, then a GitHub release with `mindmap.js` and the changelog entry as notes.
- v0.1.0 is tagged locally. The repository has no GitHub remote yet, so the release workflow runs once the repo and tag are pushed.

## D16 – Collapse uses draw.io's own tree folding (M4)

The plan had an `mmCollapsed` style key. **Decision:** use draw.io's built-in tree folding instead. Topics with children get `treeFolding=1`, which shows draw.io's +/- toggle; the collapsed state is the cell's standard `collapsed` attribute, and hidden descendants are ordinary invisible cells. So folding also works for people **without** the plugin, and the file stays a plain draw.io diagram.

- Shortcut: **Ctrl+.** (⌘. on macOS), replacing draw.io's superscript shortcut only while topics are selected. Space stays draw.io's pan key.
- Collapsing/expanding is one undo step including the re-layout. Adding a child to a collapsed topic expands it first. Nested collapsed states are kept when an ancestor is expanded.
- API: `setCollapsed(ids, collapsed)`, `toggleCollapsed(ids)`; outlines mark collapsed topics with `collapsed: true`.

## D17 – Layout options and configuration (M4)

- Per-map options are **style keys on the root topic** (`mmLayout=right|left`, `mmRootGap`, `mmHGap`, `mmVGap`), not XML attributes as the plan suggested: style keys travel with copy/paste and need no conversion of the root's value into an object.
- Menu: Extras → Mindmap → Layout → Both Sides / Right Only / Left Only, and Compact / Normal / Wide spacing. API: `getLayoutOptions(id)`, `setLayoutOptions(id, {mode, spacing})`.
- One-sided modes don't overwrite the stored `mmSide` of branches, so switching back to both sides restores the previous arrangement.
- **Configuration question from PLAN §8:** only the per-diagram level is implemented. Per-browser defaults for new maps (local storage) are not needed by any v1.0 feature and stay open until a user asks for them.
- **Side control:** Ctrl+←/→ (⌘ on macOS) on any topic moves its whole first-level branch; API `setSide(ids, side)`.

## D18 – Level styles and branch colors (M4)

- All look-related settings are in `src/styles.js`: `LEVEL_STYLES` (root, level 1, level 2+), `EDGE_LEVEL_STYLES` and the branch `PALETTE`.
- Each first-level branch gets a palette index (`mmBranch`) once and keeps it, so colors don't shift when branches are added, removed or moved. Descendants use their branch's color for outline and connector; first-level topics are also filled.
- **Theme:** colors are `light-dark(light, dark)` pairs, which draw.io resolves for its light and dark theme. A unit test checks every pair: lines ≥ 3:1 against the canvas, text on fills ≥ 4.5:1 (WCAG).
- **Manual changes survive:** managed keys are applied only when a topic's level or branch changes (or `STYLE_VERSION` is bumped), tracked by an `mmStyle` signature. Colors changed in the Format panel are kept until the topic moves to another level or branch.

## D19 – Drag to reparent (M4)

- Rules in `src/drop.js` (pure): dropping a topic's centre onto another topic makes it the last child (on a sibling, only the middle half; its top/bottom quarter reorders). Dropping in the siblings' column reorders by vertical position; on the first level, the side of the root's centre decides the side. Anywhere else, the layout puts the topic back.
- The move runs inside draw.io's own move transaction (`MOVE_CELLS`), so drag, move and layout are one undo step. Ctrl+drag (copy) is left to draw.io.
- A drag of a topic together with its descendants (e.g. a pasted branch) counts as moving that topic. A **detached branch** (pasted without its map) can be attached by dropping it onto a topic; this resolves the v0.1 copy/paste limitation.
- API: `moveTopic(id, parentId, {beforeId, side})`, which M6's `move_topic` will use.

## D20 – Convert selection to mindmap (M4)

- The central topic is the shape at the graph's centre (smallest maximum distance to the others); ties go to shapes without incoming connectors, then to the most connected. Connectors pointing towards the centre are flipped; connectors that would close a cycle stay normal connectors.
- Sibling order follows vertical position; first-level sides follow where they were drawn. Shapes keep their look (shape, fill); level styles and branch colors are applied on top.
- The selection must be one connected tree; otherwise a message explains why nothing happened.

## D21 – Import, export and paste outline (M5)

- **Outline** (`src/io/outline.js`) is the format-neutral tree `{label, children, side?, collapsed?}` shared by import, export and, in M6, the LLM bridge's `insert_outline`. `getMindmap()` outlines now also carry `side` on first-level topics.
- **Markdown:** headings nest by level; list items and plain lines nest by indentation of any width (2/4 spaces, tabs) under the closest heading. Blank lines and fenced code blocks are skipped. Export writes the root as `#` heading and the rest as a nested `-` list; a line break inside a topic is written as `<br>`. Markdown has no notion of sides or collapsed state.
- **OPML 2.0:** `<outline text>` (or `title`). Several top-level outlines get a new root named after the document title. Export writes the root as the single top-level outline.
- **FreeMind/Freeplane `.mm`:** `TEXT` or rich-text node content; `POSITION` ↔ first-level side and `FOLDED` ↔ collapsed, in both directions. Notes, icons and styles are ignored.
- **Import** creates a new map at the centre of the view (or under a topic via the API), as one undo step; positions, colors and sizes come from the layout. Format: file extension, else content sniffing.
- **Paste outline:** plain text pasted while exactly one topic is selected becomes child topics, one per line, nested by indentation. draw.io's own clipboard content (copied cells) and pastes without a selected topic are left to draw.io.
- XML parsing uses the browser's `DOMParser` (unit tests inject jsdom's; jsdom is a dev dependency only, not bundled).
- API: `importOutline(outline, {parentId, x, y})`, `importText(text, {format, filename, parentId})`, `exportMindmap(topicId, format)`.

## D22 – Live LLM control (M6)

- **Pieces:** `packages/mcp-server` (TypeScript, `@modelcontextprotocol/sdk`, stdio) runs a WebSocket bridge on `127.0.0.1:47100`; `src/bridge.js` in the plugin connects to it while the user has the toggle on. Requests run one at a time through the plugin's normal commands, each in its own transaction, so every tool call is **one undo step** with layout and colors.
- **Tools:** `list_windows`, `get_mindmap`, `get_selection`, `add_topics` (several labels in one step), `rename_topic`, `move_topic`, `delete_topic`, `insert_outline` (Markdown; new map without `parent_id`). Inputs are validated with Zod before anything reaches draw.io; plugin errors come back as tool errors (`isError`). The LLM never sees shapes or coordinates.
- **Security:** listens on `127.0.0.1` only; WebSocket upgrades must come from an allowed `Origin` (default `http://localhost:8080`, `MINDMAP_BRIDGE_ORIGINS`), which keeps other websites out; the first message must carry the token (compared in constant time) or the connection is closed with 4401. The token is generated once into `~/.config/drawio-mindmap/bridge-token` (mode 0600) and pasted into the plugin, which stores it in the browser's local storage. The toggle is **off on every page load** (not remembered) so access is always a conscious choice.
- **Status:** the "LLM ●" indicator in the menubar shows off / connecting / connected / error with the reason as tooltip; clicking it toggles. The plugin reconnects with backoff (1–10 s) while on, except after a rejected token.
- **Windows:** each tab registers with a random window id and its file title; with several windows connected, tools require `window_id`.
- **Concurrency:** LLM changes and the user's typing are separate transactions. A label being edited is not interrupted; if the LLM deletes that topic, draw.io ends the edit.
- **Tests:** contract tests run the MCP client and server in memory against a fake plugin socket (token, origin, validation, several windows, disconnect mid-call, timeout); the e2e test starts the real server over stdio and drives the open diagram, including one-step undo.
- The M0 WebSocket spike (menu entry, `window.mindmap.spike`, echo server) is removed; the bridge e2e test keeps the CSP check (other ports stay blocked).

## D23 – Several MCP server processes share one bridge (M6 fix)

Claude Desktop starts the MCP server more than once (for chats and separately for its Cowork/Code session pool), and Claude Code may start another. Only one process can listen on port 47100, so the others used to exit with `EADDRINUSE`, which Claude Desktop logged as "Couldn't start … Connection closed" over and over.

- **Fix:** the first process becomes the **hub** and owns the port. Later processes notice the port is taken and connect to the hub as **relays** over the same WebSocket (`hello` with `role: "relay"`), forwarding `windows` and tool requests. Browser windows only ever talk to the port.
- **Failover:** when the hub process exits, its relays race (with jitter) to take over the port; the winner becomes the hub, the others relay through it, and draw.io windows reconnect on their own.
- **Security:** relays need the token, like windows. A relay must be a local non-browser process (no `Origin` header); a window must come from an allowed origin. So a web page can't pose as a relay, and a local process can't pose as a window. If the port belongs to something else (or a hub with a different token), the process keeps retrying and its tools answer "Reconnecting…".
- An MCP server started inside the dev container and one on the host are in different network namespaces; they don't share a hub unless the container's port is forwarded to the host first. Use one place to run MCP clients.

## D24 – Load the plugin by default (v1.2.0)

Needing `?p=mindmap` in every URL was easy to miss: a plain bookmark or a browser-installed app (whose start URL comes from draw.io's manifest) opened draw.io without the plugin.

- **Decision:** `PostConfig.js` also adds `mindmap` to `urlParams.p` unless it is already listed. `App.main` reads `urlParams.p` after `PostConfig.js` has run, so the plugin loads through the same registry entry as before (D2), and other plugins in `?p=` still load.
- **Opt-out:** `?mindmap=0` leaves `p` alone and opens plain draw.io, e.g. to check that a map renders without the plugin (e2e).
- `?p=mindmap` keeps working and doesn't load the plugin twice (e2e). `?offline=1` still skips all plugins (D3).
- The server setup no longer needs its own web app manifest with `?p=mindmap` in the start URL.

## D25 – Topic colors set by hand

Branch colors were automatic only; a color changed in the Format panel stayed on that one shape and was lost when the topic moved (D18). Topics can now carry a color of their own, set with draw.io's own tools.

- **Color of a topic:** `mmColor` holds a palette name (`blue` … `pink`), a hex color or a `light-dark(#light,#dark)` pair. The nearest color set on the topic or an ancestor wins, else the first-level branch's automatic palette color. A root's color applies to the root only; branches never inherit it.
- **Automatic colors** stay as in D18: only first-level topics get one (`mmBranch`, lowest free palette index, kept while on level 1). A palette color set by hand on a branch counts as used, so new branches don't get it again. A branch keeps its `mmBranch` while it has a color of its own, so a reset brings back its old color.
- **Light and dark theme:** palette colors use their checked pairs. For a hex color, `colors.js` derives the dark-theme line and both fills, adjusting lightness until lines reach 3:1 against the canvas and text on fills 4.5:1 (unit-tested on extreme colors). A picked pair is used as given for the lines, adjusted only if unreadable.
- **Format panel:** while only topics are selected, the first page of the Style tab's swatches is "Branch style" plus the palette (`format-panel.js`, wrapping `StyleFormatPanel.prototype.init`); draw.io's own pages follow. draw.io applies the swatch itself. The listener (`color-edits.js`) then reads the edit:
  - line color changed to a color (a swatch, the line color picker, Edit style): it becomes the topic's color; on a tree connector, the color of the topic it leads to;
  - line and fill both removed (the "Branch style" swatch or draw.io's "Default"): reset — `mmColor`, font and gradient colors are removed and all managed keys are applied again;
  - `mmColor` changed (API, Edit style): that value.
    Recoloring the subtree happens in the same undo step. Fill, font and other changes stay on that topic only. With Alt held, draw.io keeps the line color, so a swatch then only changes fill and font.
- **Manual changes survive moves (changes D18):** the signature now contains the resolved color (`1.2.#e11d48`; old signatures stay valid), so the values applied last can be recomputed. On a restyle, a managed key whose value differs from those is kept as a manual change. A `STYLE_VERSION` bump still overwrites everything.
- **API and LLM:** `setColor(ids, color | 'auto')`, `getColor(id) → {color, source: own|inherited|branch|none}`; outlines carry `color` on topics with a color of their own; `importOutline` sets it. MCP tool `set_color` (palette name, hex, or `auto`).
- **FreeMind:** a node's color is written as `<edge COLOR>` (its light-theme line color). On import, only edge colors that differ from the parent's become topic colors, since Freeplane writes inherited ones on every node. Markdown and OPML have no colors.
- **Not done:** a separate panel section showing where a color comes from; the swatch tooltips and `getColor` cover it for now.
