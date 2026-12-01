// D25: topic colors set by hand, through the Format panel's style swatches and the API.
import { test, expect } from './fixtures.js';

async function buildMap(page) {
  return page.evaluate(() => {
    const m = window.mindmap;
    const root = m.createMindmap({ label: 'Root', x: 400, y: 300 });
    const ids = { root };
    for (const name of ['A', 'B']) ids[name] = m.addChild(root, name);
    ids.A1 = m.addChild(ids.A, 'A1');
    ids.A11 = m.addChild(ids.A1, 'A11');
    ids.A2 = m.addChild(ids.A, 'A2');
    window.mindmapDebug.graph.clearSelection();
    return ids;
  });
}

const styleValue = (page, id, key) =>
  page.evaluate(
    ([cellId, k]) => {
      const style = window.mindmapDebug.graph.getModel().getCell(cellId).style;
      return new RegExp(`(?:^|;)${k}=([^;]*)`).exec(style)?.[1] ?? null;
    },
    [id, key],
  );
const strokeOf = (page, id) => styleValue(page, id, 'strokeColor');
const edgeStrokeOf = (page, id) =>
  page.evaluate((cellId) => {
    const { graph } = window.mindmapDebug;
    const edge = graph.getModel().getIncomingEdges(graph.getModel().getCell(cellId))[0];
    return /strokeColor=([^;]*)/.exec(edge.style)[1];
  }, id);

const select = (page, ids) =>
  page.evaluate((cellIds) => {
    const { graph } = window.mindmapDebug;
    graph.setSelectionCells(cellIds.map((id) => graph.getModel().getCell(id)));
  }, ids);

/** Clicks a style swatch in the Format panel's Style tab. */
async function clickSwatch(page, title) {
  const tab = page.locator('.geFormatContainer .geFormatTitle', { hasText: /^Style$/ });
  if (await tab.count()) await tab.first().click();
  await page.locator(`.geFormatContainer .geStyleButton[title="${title}"]`).click();
}

const GREEN = 'light-dark(#16a34a,#4ade80)';

test('a swatch colors the topic and its subtree; Branch style resets it', async ({ drawio }) => {
  const { page } = drawio;
  const ids = await buildMap(page);
  const branchStroke = await strokeOf(page, ids.A);
  expect(branchStroke).not.toBe(GREEN);

  await select(page, [ids.A1]);
  await clickSwatch(page, 'Green');
  expect(await styleValue(page, ids.A1, 'mmColor')).toBe('green');
  for (const id of [ids.A1, ids.A11]) {
    expect(await strokeOf(page, id)).toBe(GREEN);
    expect(await edgeStrokeOf(page, id)).toBe(GREEN);
  }
  // The rest of the branch keeps its color; the clicked topic has the swatch's fill.
  expect(await strokeOf(page, ids.A2)).toBe(branchStroke);
  expect(await styleValue(page, ids.A1, 'fillColor')).toBe('light-dark(#dcfce7,#14532d)');
  expect(await styleValue(page, ids.A11, 'fillColor')).toBe('default');

  // One undo step for the swatch and the recoloring.
  await page.evaluate(() => window.mindmapDebug.ui.actions.get('undo').funct());
  expect(await strokeOf(page, ids.A11)).toBe(branchStroke);
  await page.evaluate(() => window.mindmapDebug.ui.actions.get('redo').funct());
  expect(await strokeOf(page, ids.A11)).toBe(GREEN);

  // The color moves with the topic.
  await page.evaluate((i) => window.mindmap.moveTopic(i.A1, i.B), ids);
  expect(await strokeOf(page, ids.A11)).toBe(GREEN);

  await select(page, [ids.A1]);
  await clickSwatch(page, 'Branch style');
  expect(await styleValue(page, ids.A1, 'mmColor')).toBeNull();
  const bStroke = await strokeOf(page, ids.B);
  for (const id of [ids.A1, ids.A11]) expect(await strokeOf(page, id)).toBe(bStroke);
  expect(await styleValue(page, ids.A1, 'fillColor')).toBe('default');
});

test("draw.io's own swatches and the line color work too", async ({ drawio }) => {
  const { page } = drawio;
  const ids = await buildMap(page);
  // A plain hex line color becomes the topic's color, with a derived dark variant.
  await page.evaluate((id) => {
    const { graph } = window.mindmapDebug;
    graph.setCellStyles('strokeColor', '#e11d48', [graph.getModel().getCell(id)]);
  }, ids.A);
  expect(await styleValue(page, ids.A, 'mmColor')).toBe('#e11d48');
  expect(await strokeOf(page, ids.A11)).toMatch(/^light-dark\(#e11d48,#[0-9a-f]{6}\)$/);
  // The fill of a first-level topic follows its new color.
  expect(await styleValue(page, ids.A, 'fillColor')).toMatch(
    /^light-dark\(#[0-9a-f]{6},#[0-9a-f]{6}\)$/,
  );
  expect(await styleValue(page, ids.A, 'fillColor')).not.toBe(
    await styleValue(page, ids.B, 'fillColor'),
  );
});

test('the swatch page shows the branch palette only while topics are selected', async ({
  drawio,
}) => {
  const { page } = drawio;
  const ids = await buildMap(page);
  await select(page, [ids.A2]);
  await expect(page.locator('.geStyleButton[title="Branch style"]')).toBeVisible();
  await page.evaluate(() => {
    const { graph } = window.mindmapDebug;
    graph.setSelectionCell(graph.insertVertex(graph.getDefaultParent(), null, 'x', 50, 50, 80, 40));
  });
  await expect(page.locator('.geStyleButton[title="Branch style"]')).toHaveCount(0);
  await expect(page.locator('.geStyleButton').first()).toBeVisible();
});

test('setColor, getColor and new branches avoid palette colors in use', async ({ drawio }) => {
  const { page } = drawio;
  const ids = await buildMap(page);
  const result = await page.evaluate((i) => {
    const m = window.mindmap;
    const before = m.getColor(i.A11);
    m.setColor([i.A1], 'teal');
    m.setColor(i.root, '#e11d48');
    const after = {
      A11: m.getColor(i.A11),
      A1: m.getColor(i.A1),
      root: m.getColor(i.root),
      outline: m.getMindmap(i.root).children[0].children[0].color,
    };
    // A has blue (0), B green (1); a branch colored orange by hand reserves orange.
    m.setColor(i.B, 'orange');
    const c = m.addChild(i.root, 'C');
    let error = null;
    try {
      m.setColor(i.A, 'chartreuse');
    } catch (e) {
      error = e.message;
    }
    m.setColor(i.A1, 'auto');
    return { before, after, cColor: m.getColor(c), error, reset: m.getColor(i.A11) };
  }, ids);
  expect(result.before).toEqual({ color: 'blue', source: 'branch' });
  expect(result.after).toEqual({
    A11: { color: 'teal', source: 'inherited', from: ids.A1 },
    A1: { color: 'teal', source: 'own' },
    root: { color: '#e11d48', source: 'own' },
    outline: 'teal',
  });
  expect(result.cColor).toEqual({ color: 'purple', source: 'branch' });
  expect(result.error).toMatch(/Unknown color: chartreuse/);
  expect(result.reset).toEqual({ color: 'blue', source: 'branch' });
  // The root's color doesn't spread to the branches.
  expect(await strokeOf(page, ids.B)).toBe('light-dark(#ea580c,#fb923c)');
});
