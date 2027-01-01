/* ==================================================
 * Landing / Help Page
 *
 * Rendered as the root landing page and inside the
 * Ctrl+Shift+H help overlay.
 * ================================================== */

import { Fragment } from "react";
import { styled } from "../../stitches.config";
import { ActionButton, focusRing } from "./ui/primitives";

/* ==================================================
 * Content
 * ================================================== */

/**
 * What the app does, grouped by when a reader would want it, one sentence
 * each. The detail lives on the switch itself: every one in the calculator
 * has an info button, and a second copy here only drifted from it.
 */
const FEATURES: ReadonlyArray<{
  title: string;
  items: ReadonlyArray<readonly [name: string, text: string]>;
}> = [
  {
    title: "Build the plan",
    items: [
      [
        "Two investments",
        "monthly compounding for A and B, each with its own return, length, contributions, withdrawals and fees.",
      ],
      [
        "Target value",
        "mark a goal and see the first year the plan reaches it. With fixed withdrawals, the app also works out the monthly amount that lands on it.",
      ],
      ["Rollover", "move A's ending balance into B in the year A finishes."],
      [
        "Partial years",
        "every year field takes values such as 10.5, counted in whole months.",
      ],
    ],
  },
  {
    title: "Take money out",
    items: [
      [
        "Spending Guide",
        "pick a chance of lasting and see the monthly withdrawal that has it, and the balances at which to cut or raise it.",
      ],
      [
        "Share of balance",
        "or let spending follow the market: a percentage of the balance, reviewed once a year between a floor and a ceiling.",
      ],
      [
        "Cashflows",
        "income and expenses with dates, such as a pension, school fees or a house sale. Income pays for the withdrawal first.",
      ],
      [
        "Taxes",
        "one flat rate on what you draw. Your figures are what you spend; the plan sells enough to cover both.",
      ],
      [
        "Indexed Spending",
        "raise a fixed withdrawal with inflation, so it keeps buying the same.",
      ],
      [
        "SEPP Limit",
        "check withdrawals before 59½ against the most the IRS's equal-payment rule could allow. An estimate, not tax advice.",
      ],
      [
        "Early Access",
        "draw first on Roth contributions, then on conversions five years after each one.",
      ],
    ],
  },
  {
    title: "Test it",
    items: [
      [
        "Monte Carlo",
        "two thousand random markets instead of one straight line, with each account's chance of running out.",
      ],
      [
        "Return model",
        "let bad years arrive in runs, as in 1973–74, 2000–02 and 2008–09, or make every year independent.",
      ],
      [
        "What the line leaves out",
        "once a plan takes money out, notes above the chart say what its line does not show.",
      ],
    ],
  },
  {
    title: "Use the result",
    items: [
      [
        "FIRE and Budget",
        "the balance that would carry your expenses, and the age the plan reaches it.",
      ],
      [
        "Portfolio",
        "the share price each holding must reach for the plan to hold, with live quotes from a provider you choose.",
      ],
      [
        "Scenarios",
        "save the whole plan under a name and switch between versions.",
      ],
      [
        "PDF report",
        "the assumptions and results in a file you can share. Your age is never in it.",
      ],
      ["Themes", "fourteen palettes, light and dark."],
    ],
  },
];

const STEPS: ReadonlyArray<string> = [
  "Enter Investment A's amount, expected return and number of years.",
  "Switch on Advanced for contributions, withdrawals, Investment B and the tools. Every switch has an info button that says what it changes.",
  "Switch on Inflated to see balances in today's dollars.",
  "If the plan takes money out, read the notes above the chart, then switch on Monte Carlo to see the range around the line and Spending Guide to see what it can pay.",
];

const OUTPUTS: ReadonlyArray<string> = [
  "Click an ending total for the year-by-year table.",
  "A line turns orange when an investment ends below where it started. A level dashed line is a target, and an upright one is the day A rolls into B.",
  "Percentile rows describe the total. Chance of Running Out rows describe one account each: they are different pools of money.",
];

const SHORTCUTS: ReadonlyArray<readonly [readonly string[], string]> = [
  [["Ctrl", "Shift", "F"], "Open the calculator from any page"],
  [["Ctrl", "Shift", "S"], "Open or close the share price settings"],
  [["Ctrl", "Shift", "H"], "Open or close this page as an overlay"],
];

/* ==================================================
 * Styled Components
 * ================================================== */

const Page = styled("main", {
  width: "min(760px, 100%)",
  margin: "24px auto",
  padding: "28px 24px 32px",
  display: "grid",
  gap: "24px",
  borderRadius: "12px",
  border: "1px solid $currentLine",
  backgroundColor: "$background",
  color: "$foreground",
});

const Heading = styled("h2", {
  margin: 0,
  fontSize: "0.95rem",
  fontWeight: 600,
  color: "$cyanInk",
  variants: {
    level: {
      page: { fontSize: "1.6rem", color: "$foreground" },
      group: { fontSize: "0.9rem", color: "$foreground" },
    },
  },
});

const Text = styled("p", {
  margin: 0,
  color: "$label",
  fontSize: "0.92rem",
  lineHeight: 1.65,
});

const Section = styled("section", { display: "grid", gap: "10px" });

/** The feature groups, two abreast where the page is wide enough for it */
const Groups = styled("div", {
  display: "grid",
  gap: "20px 32px",
  gridTemplateColumns: "1fr",
  "@media(min-width:760px)": { gridTemplateColumns: "1fr 1fr" },
});

const FeatureGroup = styled("div", {
  display: "grid",
  gap: "8px",
  alignContent: "start",
});

const FeatureList = styled("ul", {
  margin: 0,
  padding: "0 0 0 1.2rem",
  display: "grid",
  gap: "8px",
  color: "$label",
  fontSize: "0.9rem",
  lineHeight: 1.6,
  "& strong": { color: "$foreground" },
});

const ShortcutList = styled("dl", {
  margin: 0,
  display: "grid",
  gridTemplateColumns: "auto minmax(0, 1fr)",
  gap: "8px 16px",
  alignItems: "center",
  color: "$label",
  fontSize: "0.88rem",
  "& dd": { margin: 0 },
  "& kbd": {
    padding: "2px 8px",
    borderRadius: "6px",
    backgroundColor: "$currentLine",
    color: "$foreground",
    fontFamily: "inherit",
    fontSize: "0.8rem",
    fontWeight: 600,
  },
});

/**
 * The one choice this page offers. Quiet while nothing is stored, which is the
 * default and the safe state; orange once something is.
 */
const StorageBar = styled("div", {
  display: "flex",
  alignItems: "flex-start",
  justifyContent: "space-between",
  gap: "14px",
  padding: "14px 16px",
  borderRadius: "10px",
  border: "1px solid $comment",
  "& strong": {
    display: "block",
    marginBottom: "4px",
    fontSize: "0.85rem",
    color: "$foreground",
  },
  "& p": { fontSize: "0.78rem", lineHeight: 1.5 },
  variants: {
    on: {
      true: { borderColor: "$orange", "& strong": { color: "$orangeInk" } },
    },
  },
});

/**
 * The disclosure. Deliberately prose in the page's own voice rather than a
 * boxed legal notice, and placed directly under the call to action so it is
 * read before the tool is opened rather than scrolled past at the bottom.
 *
 * It leads with what this repository IS — a coding project — because that
 * reframes everything after it. A page headed "Investment Growth Calculator"
 * otherwise reads as a financial product, and no amount of hedging further
 * down undoes a first impression.
 */
const Notice = styled("p", {
  margin: 0,
  padding: "10px 12px",
  borderRadius: "8px",
  border: "1px solid $orange",
  color: "$label",
  fontSize: "0.78rem",
  lineHeight: 1.5,
  "& strong": { color: "$orangeInk", fontWeight: 600 },
});

const ToggleSwitch = styled("button", {
  all: "unset",
  cursor: "pointer",
  flexShrink: 0,
  width: "40px",
  height: "22px",
  borderRadius: "999px",
  position: "relative",
  transition: "background-color 0.2s",
  "&::after": {
    content: '""',
    position: "absolute",
    top: "3px",
    width: "16px",
    height: "16px",
    borderRadius: "50%",
    backgroundColor: "$background",
    transition: "left 0.2s",
  },
  ...focusRing,
  variants: {
    on: {
      true: { backgroundColor: "$orange", "&::after": { left: "21px" } },
      false: { backgroundColor: "$comment", "&::after": { left: "3px" } },
    },
  },
});

/* ==================================================
 * Component
 * ================================================== */

interface LandingReadmeProps {
  onNavigate: (page: string) => void;
  localStorageEnabled: boolean;
  onLocalStorageToggle: (enabled: boolean) => void;
}

export default function LandingReadme({
  onNavigate,
  localStorageEnabled,
  onLocalStorageToggle,
}: LandingReadmeProps) {
  return (
    <Page>
      <Section>
        <Heading as="h1" level="page">
          Investment Growth Calculator
        </Heading>
        <Text>
          Project two investments over decades, compare them, and test whether
          the plan holds up. It all runs in your browser: no account, no server,
          and nothing stored unless you say so.
        </Text>
        <div>
          <ActionButton onClick={() => onNavigate("f")}>
            Open calculator
          </ActionButton>
        </div>
        <Notice>
          <strong>A coding project, not a financial tool.</strong> Built by AI
          to exercise the engineering, not reviewed by an adviser. It projects
          the assumptions you type; it does not predict markets and it is not
          investment advice. Expect errors, and take real decisions to someone
          licensed.
        </Notice>
      </Section>

      <Section>
        <Heading>Your data</Heading>
        <StorageBar on={localStorageEnabled}>
          <div>
            <strong>
              {localStorageEnabled
                ? "Local storage is ON"
                : "Local storage: off (default)"}
            </strong>
            <Text>
              {localStorageEnabled
                ? "Everything you enter, your theme and your price server, with any API key in its address, are being saved to this browser. Switch this off to stop and to delete what has been saved."
                : "No data is stored in this browser, and a reload clears everything. Switch this on to keep your plan here, on this device."}
            </Text>
          </div>
          <ToggleSwitch
            on={localStorageEnabled}
            role="switch"
            aria-checked={localStorageEnabled}
            aria-label="Local storage"
            onClick={() => onLocalStorageToggle(!localStorageEnabled)}
          />
        </StorageBar>
        <Text>
          Nothing you enter is sent anywhere, with one exception you start
          yourself: fetching share prices sends the ticker symbols and your API
          key to the price provider you choose.
        </Text>
        <Text>
          Export, in the sidebar, saves everything to a file you keep. It is
          encrypted unless you turn that off, and an unencrypted file can be
          read by anyone who has it, API key included.
        </Text>
      </Section>

      <Section>
        <Heading>Features</Heading>
        <Groups>
          {FEATURES.map(({ title, items }) => (
            <FeatureGroup key={title}>
              <Heading as="h3" level="group">
                {title}
              </Heading>
              <FeatureList>
                {items.map(([name, text]) => (
                  <li key={name}>
                    <strong>{name}</strong>: {text}
                  </li>
                ))}
              </FeatureList>
            </FeatureGroup>
          ))}
        </Groups>
      </Section>

      <Section>
        <Heading>How to use it</Heading>
        <FeatureList as="ol">
          {STEPS.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </FeatureList>
      </Section>

      <Section>
        <Heading>Reading the results</Heading>
        <FeatureList>
          {OUTPUTS.map((output) => (
            <li key={output}>{output}</li>
          ))}
        </FeatureList>
      </Section>

      <Section>
        <Heading>Keyboard shortcuts</Heading>
        <ShortcutList>
          {SHORTCUTS.map(([keys, text]) => (
            <Fragment key={text}>
              <dt>
                {keys.map((key, i) => (
                  <Fragment key={key}>
                    {i > 0 && " + "}
                    <kbd>{key}</kbd>
                  </Fragment>
                ))}
              </dt>
              <dd>{text}</dd>
            </Fragment>
          ))}
        </ShortcutList>
      </Section>
    </Page>
  );
}
