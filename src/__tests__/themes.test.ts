import { describe, expect, it } from "vitest";
import { themeObjects, withInks } from "../../stitches.config";

/**
 * WCAG 2 contrast. Small print needs 4.5:1, and most of what this app prints
 * is small print: every control's label, every caption, every row of the info
 * panel. They used to be set in each palette's comment colour, which reached
 * it in one theme out of fourteen.
 */
const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string): number => {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
};

describe("every theme can be read", () => {
  it("measures contrast the way the guideline does", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  });

  it("leaves an accent alone where it can be read already", () => {
    const { colors } = themeObjects.tokyoNight;
    const { greenInk, redInk } = withInks(colors);
    expect([greenInk, redInk]).toEqual([colors.green, colors.red]);
  });

  for (const [name, { colors }] of Object.entries(themeObjects)) {
    it(`${name}: coloured text and chart lines, and text on a coloured button`, () => {
      const inks = Object.entries(withInks(colors)).filter(([token]) =>
        token.endsWith("Ink"),
      );
      expect(inks).toHaveLength(7);
      for (const [token, ink] of inks)
        for (const surface of [colors.background, colors.currentLine])
          expect(contrast(ink, surface), token).toBeGreaterThanOrEqual(4.5);
    });

    it(`${name}: labels and text on the page and on a panel`, () => {
      for (const surface of [colors.background, colors.currentLine]) {
        expect(contrast(colors.label, surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(colors.foreground, surface)).toBeGreaterThanOrEqual(
          4.5,
        );
      }
      expect(contrast(colors.onPurple, colors.purple)).toBeGreaterThanOrEqual(
        4.5,
      );
      // A muted button prints the page colour on the label colour
      expect(contrast(colors.background, colors.label)).toBeGreaterThanOrEqual(
        4.5,
      );
    });
  }
});
