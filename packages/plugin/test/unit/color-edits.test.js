import { describe, expect, it } from 'vitest';
import { detectColorEdits } from '../../src/color-edits.js';

const TOPIC = 'mindmap=1;mmRole=topic;mmStyle=1.2.0;';
const topic = (extra = '') =>
  `${TOPIC}strokeColor=light-dark(#2563eb,#60a5fa);fillColor=default;${extra}`;
const change = (before, after, more = {}) => ({ id: 't', edge: false, before, after, ...more });

describe('detectColorEdits', () => {
  it('takes a changed line color as the topic color', () => {
    const after = topic()
      .replace('light-dark(#2563eb,#60a5fa)', '#6c8ebf')
      .replace('fillColor=default', 'fillColor=#dae8fc');
    expect(detectColorEdits([change(topic(), after)])).toEqual(new Map([['t', '#6c8ebf']]));
  });

  it('turns palette swatches into palette names', () => {
    const after = topic().replace('#2563eb,#60a5fa', '#16a34a,#4ade80');
    expect(detectColorEdits([change(topic(), after)]).get('t')).toBe('green');
  });

  it('treats removing line and fill (Branch style / Default swatch) as a reset', () => {
    expect(detectColorEdits([change(topic(), TOPIC)])).toEqual(new Map([['t', null]]));
  });

  it('follows mmColor changes made through the API or Edit style', () => {
    expect(detectColorEdits([change(topic(), `${topic()}mmColor=red;`)]).get('t')).toBe('red');
    expect(detectColorEdits([change(`${topic()}mmColor=red;`, topic())]).get('t')).toBeNull();
  });

  it('ignores fill, font and other tweaks, invalid colors and non-topics', () => {
    const edits = detectColorEdits([
      change(topic(), topic('fontColor=#ff0000;')),
      change(topic(), topic().replace('fillColor=default', 'fillColor=#ffff00')),
      change(topic(), topic().replace('light-dark(#2563eb,#60a5fa)', 'none')),
      change('rounded=1;', 'rounded=1;strokeColor=#ff0000;'),
      change('rounded=1;', `${TOPIC}strokeColor=#ff0000;`), // converted, not recolored
    ]);
    expect(edits.size).toBe(0);
  });

  it('colors the topic a tree edge leads to; the topic itself wins', () => {
    const edge = (stroke) => `mmEdge=1;strokeColor=${stroke};`;
    const onEdge = {
      id: 'e',
      edge: true,
      target: 't',
      before: edge('#2563eb'),
      after: edge('#ff0000'),
    };
    expect(detectColorEdits([onEdge])).toEqual(new Map([['t', '#ff0000']]));
    const onTopic = change(topic(), topic().replace('light-dark(#2563eb,#60a5fa)', '#00ff00'));
    expect(detectColorEdits([onEdge, onTopic]).get('t')).toBe('#00ff00');
  });
});
