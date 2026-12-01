import { describe, expect, it } from 'vitest';
import {
  colorScheme,
  contrast,
  deriveScheme,
  MIN_LINE_CONTRAST,
  MIN_TEXT_CONTRAST,
  normalizeColor,
  PALETTE,
  THEMES,
} from '../../src/colors.js';

const expectReadable = (scheme) => {
  expect(contrast(scheme.stroke[0], THEMES.light.canvas)).toBeGreaterThanOrEqual(MIN_LINE_CONTRAST);
  expect(contrast(scheme.stroke[1], THEMES.dark.canvas)).toBeGreaterThanOrEqual(MIN_LINE_CONTRAST);
  expect(contrast(scheme.fill[0], THEMES.light.text)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
  expect(contrast(scheme.fill[1], THEMES.dark.text)).toBeGreaterThanOrEqual(MIN_TEXT_CONTRAST);
};

describe('normalizeColor', () => {
  it('accepts palette names, hex colors and light-dark pairs', () => {
    expect(normalizeColor('Green')).toBe('green');
    expect(normalizeColor('#E11D48')).toBe('#e11d48');
    expect(normalizeColor('#abc')).toBe('#aabbcc');
    expect(normalizeColor('light-dark(#E11D48, #fb7185)')).toBe('light-dark(#e11d48,#fb7185)');
  });

  it('turns palette colors into their names', () => {
    expect(normalizeColor(PALETTE[2].stroke[0])).toBe(PALETTE[2].name);
    expect(normalizeColor(`light-dark(${PALETTE[3].stroke.join(',')})`)).toBe(PALETTE[3].name);
  });

  it('rejects anything else', () => {
    for (const v of [
      null,
      undefined,
      '',
      'none',
      'default',
      'chartreuse',
      '#12345',
      'rgb(1,2,3)',
    ]) {
      expect(normalizeColor(v)).toBeNull();
    }
  });
});

describe('derived colors', () => {
  it.each(['#e11d48', '#ffff00', '#ffffff', '#000000', '#1e3a8a', '#7dd3fc', '#808080'])(
    '%s is readable in both themes',
    (hex) => expectReadable(deriveScheme(hex)),
  );

  it('keeps colors that are readable already', () => {
    expect(deriveScheme('#e11d48').stroke[0]).toBe('#e11d48');
  });

  it('uses both colors of a light-dark pair', () => {
    const scheme = colorScheme('light-dark(#e11d48,#fb7185)');
    expect(scheme.stroke).toEqual(['#e11d48', '#fb7185']);
    expectReadable(scheme);
  });

  it('returns the palette entry for palette names, null for invalid values', () => {
    expect(colorScheme('teal')).toBe(PALETTE[4]);
    expect(colorScheme('nope')).toBeNull();
  });
});
