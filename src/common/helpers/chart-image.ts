/* ==================================================
 * Chart Image
 *
 * Turns a chart on screen into a picture for the PDF.
 *
 * A chart is an SVG drawing, which every browser can
 * load as an image by itself. What it cannot do is bring
 * the page's theme and fonts along, so those are written
 * onto a copy first. Its legend is HTML beside the
 * drawing, and is set again as SVG.
 * ================================================== */

const SVG = "http://www.w3.org/2000/svg";

/** Pixels in the picture for each one on screen, so that it prints sharply */
const SCALE = 2;

/** What the page decides about how a piece of a drawing looks */
const LOOK = [
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-dasharray",
  "stroke-opacity",
  "stroke-width",
  "opacity",
  "font-family",
  "font-size",
  "font-weight",
  "text-anchor",
];

/** A copy of `drawing` that looks the same without the page around it */
function standalone(drawing: SVGElement): SVGElement {
  const copy = drawing.cloneNode(true) as SVGElement;
  const originals = [drawing, ...drawing.querySelectorAll("*")];
  const copies = [copy, ...copy.querySelectorAll<SVGElement>("*")];
  originals.forEach((original, i) => {
    const look = getComputedStyle(original);
    for (const property of LOOK)
      copies[i].style.setProperty(property, look.getPropertyValue(property));
  });
  return copy;
}

/** Each name in the legend with the mark in front of it, where they stand */
function legend(chart: HTMLElement, frame: DOMRect): SVGElement[] {
  return [...chart.querySelectorAll(".recharts-legend-item")].flatMap(
    (item) => {
      const mark = item.querySelector("svg");
      const name = item.querySelector("span");
      if (!mark || !name) return [];

      const markBox = mark.getBoundingClientRect();
      const markCopy = standalone(mark);
      markCopy.setAttribute("x", String(markBox.left - frame.left));
      markCopy.setAttribute("y", String(markBox.top - frame.top));

      const nameBox = name.getBoundingClientRect();
      const { color, fontFamily, fontSize, fontWeight } =
        getComputedStyle(name);
      const text = document.createElementNS(SVG, "text");
      text.textContent = name.textContent;
      text.setAttribute("x", String(nameBox.left - frame.left));
      text.setAttribute(
        "y",
        String(nameBox.top - frame.top + nameBox.height / 2),
      );
      text.setAttribute("dominant-baseline", "central");
      Object.assign(text.style, {
        fill: color,
        fontFamily,
        fontSize,
        fontWeight,
      });
      return [markCopy, text];
    },
  );
}

/**
 * What the chart is actually drawn on. It is transparent itself, so this walks
 * up to the nearest painted ancestor (the themed panel) instead of assuming a
 * particular theme.
 */
export function paintedBackground(element: HTMLElement): string | null {
  for (
    let node: HTMLElement | null = element;
    node;
    node = node.parentElement
  ) {
    const { backgroundColor } = getComputedStyle(node);
    if (
      backgroundColor &&
      backgroundColor !== "transparent" &&
      backgroundColor !== "rgba(0, 0, 0, 0)"
    )
      return backgroundColor;
  }
  return null;
}

const load = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      resolve(image);
    };
    image.onerror = () => {
      reject(new Error("The chart could not be drawn."));
    };
    image.src = src;
  });

/** Draws a Recharts chart, legend included, the way it looks on screen */
export async function chartImage(
  chart: HTMLElement,
): Promise<HTMLCanvasElement> {
  const drawing = chart.querySelector<SVGElement>(":scope > svg");
  const canvas = document.createElement("canvas");
  const paint = canvas.getContext("2d");
  if (!drawing || !paint) throw new Error("There is no chart to draw.");

  const frame = chart.getBoundingClientRect();
  canvas.width = Math.round(frame.width * SCALE);
  canvas.height = Math.round(frame.height * SCALE);

  const copy = standalone(drawing);
  copy.append(...legend(chart, frame));
  copy.setAttribute("viewBox", `0 0 ${frame.width} ${frame.height}`);
  copy.setAttribute("width", String(canvas.width));
  copy.setAttribute("height", String(canvas.height));
  // The size on screen is a style of its own, which would win over those two
  copy.removeAttribute("style");

  const picture = await load(
    `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`,
  );
  const background = paintedBackground(chart);
  if (background !== null) {
    paint.fillStyle = background;
    paint.fillRect(0, 0, canvas.width, canvas.height);
  }
  paint.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas;
}
