/* ==================================================
 * Ink
 *
 * A palette's accents are chosen to be seen as blocks
 * of colour. Set as small text, most of them are too
 * faint: yellow on a light theme's page is 1.3:1 where
 * 4.5:1 is what small print needs. This finds the
 * nearest shade of an accent that can be read.
 * ================================================== */

/** WCAG 2: small text against what is behind it */
const READABLE = 4.5;
/** Steps between the accent itself and pure black or white */
const STEPS = 50;

const channels = (hex: string): number[] =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

const toHex = (rgb: number[]): string =>
  `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

const luminance = (hex: string): number => {
  const [r, g, b] = channels(hex)
    .map((c) => c / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (a: string, b: string): number => {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
};

/**
 * `accent`, darkened on a light theme or lightened on a dark one until it can
 * be read on every one of `surfaces`. An accent that already can comes back as
 * it is, so a palette is only changed where it has to be.
 * @param text - The theme's own text colour, which says which way is readable
 */
export function inkFor(
  accent: string,
  text: string,
  surfaces: string[],
): string {
  const limit = luminance(text) > luminance(surfaces[0]) ? 255 : 0;
  for (let step = 0; step < STEPS; step++) {
    const shade = toHex(
      channels(accent).map((c) => c + ((limit - c) * step) / STEPS),
    );
    if (surfaces.every((surface) => contrast(shade, surface) >= READABLE))
      return shade;
  }
  return toHex([limit, limit, limit]);
}
