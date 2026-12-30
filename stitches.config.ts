/* ==================================================
 * Stitches Configuration
 * ================================================== */

import { createStitches } from "@stitches/react";
import { DEFAULT_THEME } from "./src/common/constants/app-constants";
import { inkFor } from "./src/common/helpers/ink";

/* ==================================================
 * Theme Definitions
 * ================================================== */

/**
 * Theme color definitions for all available themes.
 *
 * `comment` is each palette's quiet colour, for borders, tracks and fills.
 * `label` is for TEXT that should be quieter than `foreground`: `comment`
 * moved towards it until small print reads at 4.5:1 on both `background` and
 * `currentLine`, which `comment` itself manages in one theme out of fourteen
 * (1.4:1 in Nord). `onPurple` is the text on a purple button, which is the page
 * colour where that is dark enough to read and black where it is not.
 *
 * The accents are for fills. Coloured TEXT and chart lines use the accent's
 * `Ink` (`greenInk`), which `withInks` below works out for every theme. A test
 * holds each of them to 4.5:1 as well.
 */
export const themeObjects = {
  dracula: {
    colors: {
      background: "#282a36",
      currentLine: "#44475a",
      foreground: "#f8f8f2",
      comment: "#6272a4",
      label: "#b0b8cd",
      cyan: "#8be9fd",
      green: "#50fa7b",
      orange: "#ffb86c",
      pink: "#ff79c6",
      purple: "#bd93f9",
      onPurple: "#282a36",
      red: "#ff5555",
      yellow: "#f1fa8c",
    },
  },
  gruvbox: {
    colors: {
      background: "#282828",
      currentLine: "#3c3836",
      foreground: "#ebdbb2",
      comment: "#928374",
      label: "#b1a28a",
      cyan: "#8ec07c",
      green: "#b8bb26",
      orange: "#fe8019",
      pink: "#d3869b",
      purple: "#b16286",
      onPurple: "#000000",
      red: "#fb4934",
      yellow: "#fabd2f",
    },
  },
  nord: {
    colors: {
      background: "#2e3440",
      currentLine: "#3b4252",
      foreground: "#d8dee9",
      comment: "#4c566a",
      label: "#a8b0be",
      cyan: "#88c0d0",
      green: "#a3be8c",
      orange: "#d08770",
      pink: "#b48ead",
      purple: "#5e81ac",
      onPurple: "#000000",
      red: "#bf616a",
      yellow: "#ebcb8b",
    },
  },
  solarizedDark: {
    colors: {
      background: "#002b36",
      currentLine: "#073642",
      foreground: "#8d9d9e",
      comment: "#586e75",
      label: "#8c9d9e",
      cyan: "#2aa198",
      green: "#859900",
      orange: "#cb4b16",
      pink: "#d33682",
      purple: "#6c71c4",
      onPurple: "#000000",
      red: "#dc322f",
      yellow: "#b58900",
    },
  },
  solarizedLight: {
    colors: {
      background: "#fdf6e3",
      currentLine: "#eee8d5",
      foreground: "#576a71",
      comment: "#93a1a1",
      label: "#576a71",
      cyan: "#2aa198",
      green: "#859900",
      orange: "#cb4b16",
      pink: "#d33682",
      purple: "#6c71c4",
      onPurple: "#000000",
      red: "#dc322f",
      yellow: "#b58900",
    },
  },
  catpuccinoLight: {
    colors: {
      background: "#f5f0e1",
      currentLine: "#e4dfd0",
      foreground: "#2c2c2c",
      comment: "#99968b",
      label: "#62615b",
      cyan: "#65b3c3",
      green: "#7fa57f",
      orange: "#d8985c",
      pink: "#c98fb5",
      purple: "#a980cc",
      onPurple: "#000000",
      red: "#d1575c",
      yellow: "#e0c25a",
    },
  },
  catpuccinoDark: {
    colors: {
      background: "#2b2a27",
      currentLine: "#3b3a36",
      foreground: "#f0e6d2",
      comment: "#7d7a68",
      label: "#aba592",
      cyan: "#6ab0c0",
      green: "#8fa88f",
      orange: "#d6985c",
      pink: "#c98fb5",
      purple: "#ab88c8",
      onPurple: "#2b2a27",
      red: "#d1575c",
      yellow: "#e0c25a",
    },
  },
  oneDark: {
    colors: {
      background: "#282c34",
      currentLine: "#2c313c",
      foreground: "#abb2bf",
      comment: "#5c6370",
      label: "#939aa7",
      cyan: "#56b6c2",
      green: "#98c379",
      orange: "#d19a66",
      pink: "#c678dd",
      purple: "#a9a1e1",
      onPurple: "#282c34",
      red: "#e06c75",
      yellow: "#e5c07b",
    },
  },
  oneLight: {
    colors: {
      background: "#fafafa",
      currentLine: "#e5e5e5",
      foreground: "#383a42",
      comment: "#a0a1a7",
      label: "#64656c",
      cyan: "#0184bc",
      green: "#50a14f",
      orange: "#986801",
      pink: "#a626a4",
      purple: "#4078f2",
      onPurple: "#000000",
      red: "#e45649",
      yellow: "#c18401",
    },
  },
  tomorrowNight: {
    colors: {
      background: "#1d1f21",
      currentLine: "#282a2e",
      foreground: "#c5c8c6",
      comment: "#969896",
      label: "#969896",
      cyan: "#8abeb7",
      green: "#b5bd68",
      orange: "#de935f",
      pink: "#cc6666",
      purple: "#b294bb",
      onPurple: "#1d1f21",
      red: "#cc6666",
      yellow: "#f0c674",
    },
  },
  molokai: {
    colors: {
      background: "#272822",
      currentLine: "#3e3d32",
      foreground: "#f8f8f2",
      comment: "#75715e",
      label: "#acaa9c",
      cyan: "#66d9ef",
      green: "#a6e22e",
      orange: "#fd971f",
      pink: "#f92672",
      purple: "#ae81ff",
      onPurple: "#272822",
      red: "#f92672",
      yellow: "#e6db74",
    },
  },
  tokyoNight: {
    colors: {
      background: "#1a1b26",
      currentLine: "#16161e",
      foreground: "#c0caf5",
      comment: "#565f89",
      label: "#7a83ae",
      cyan: "#7dcfff",
      green: "#9ece6a",
      orange: "#ff9e64",
      pink: "#bb9af7",
      purple: "#7aa2f7",
      onPurple: "#1a1b26",
      red: "#f7768e",
      yellow: "#e0af68",
    },
  },
  tokyoNightStorm: {
    colors: {
      background: "#1f2335",
      currentLine: "#16161e",
      foreground: "#c0caf5",
      comment: "#565f89",
      label: "#808ab4",
      cyan: "#7dcfff",
      green: "#9ece6a",
      orange: "#ff9e64",
      pink: "#bb9af7",
      purple: "#7aa2f7",
      onPurple: "#1f2335",
      red: "#f7768e",
      yellow: "#e0af68",
    },
  },
  tokyoNightDay: {
    colors: {
      background: "#ffffff",
      currentLine: "#e5e9f0",
      foreground: "#3b4261",
      comment: "#a0a8c7",
      label: "#5e6685",
      cyan: "#0db9d7",
      green: "#40a02b",
      orange: "#ff7e20",
      pink: "#f38ba8",
      purple: "#8839ef",
      onPurple: "#ffffff",
      red: "#d20f39",
      yellow: "#df8e1d",
    },
  },
};

export type ThemeKey = keyof typeof themeObjects;

type Accent =
  "cyan" | "green" | "orange" | "pink" | "purple" | "red" | "yellow";
type Palette = (typeof themeObjects)[ThemeKey]["colors"];

/** A palette with a readable shade of each accent beside it */
export const withInks = (
  colors: Palette,
): Palette & Record<`${Accent}Ink`, string> => {
  const ink = (accent: Accent) =>
    inkFor(colors[accent], colors.foreground, [
      colors.background,
      colors.currentLine,
    ]);
  return {
    ...colors,
    cyanInk: ink("cyan"),
    greenInk: ink("green"),
    orangeInk: ink("orange"),
    pinkInk: ink("pink"),
    purpleInk: ink("purple"),
    redInk: ink("red"),
    yellowInk: ink("yellow"),
  };
};

/* ==================================================
 * Stitches Setup
 * ================================================== */

/**
 * Create Stitches instance with default theme and configuration
 */
export const { styled, globalCss, createTheme, keyframes } = createStitches({
  theme: {
    colors: withInks(themeObjects[DEFAULT_THEME].colors),
    fonts: { body: "Fira Code, monospace" },
  },
});

/* ==================================================
 * Theme Classes
 * ================================================== */

/**
 * Dynamically create theme classes for all defined themes
 */
export const themeClasses: Record<string, string> = Object.fromEntries(
  Object.entries(themeObjects).map(([key, themeObj]) => [
    key,
    createTheme(`${key}-theme`, { colors: withInks(themeObj.colors) }),
  ]),
);

/* ==================================================
 * Global Styles
 * ================================================== */

/**
 * Global CSS styles applied to the entire application
 */
export const globalStyles = globalCss({
  "*": {
    boxSizing: "border-box",
    margin: 0,
    padding: 0,
  },
  body: {
    fontFamily: "$body",
    backgroundColor: "$background",
    color: "$foreground",
    transition: "all 0.25s ease",
  },
});
