/* ==================================================
 * Landing / Help Page
 *
 * Rendered as the root landing page and inside the
 * Ctrl+Shift+H help overlay.
 * ================================================== */

import { Fragment } from "react";
import { styled } from "../../stitches.config";
import { ActionButton } from "./ui/primitives";

/* ==================================================
 * Content
 * ================================================== */

const FEATURES: ReadonlyArray<readonly [string, string]> = [
  [
    "Dual lanes (A/B)",
    "monthly compound growth with contributions, withdrawals, fees, and inflation adjustment. Enable Advanced to unlock contributions, withdrawals, Investment B, and the tool toggles.",
  ],
  [
    "Partial years",
    "horizon, contribution stop year, and withdrawal start year accept fractional values such as 10.5, resolved to whole months.",
  ],
  ["Rollover", "roll Investment A's ending balance into B at A's finish year."],
  [
    "Target value",
    "mark a goal for the ending balance: a dashed line on the chart, and the info panel reports the first year the plan reaches it. In Advanced mode with fixed withdrawals the app also solves the monthly withdrawal that lands on the goal. It never moves the return, the contribution or any other input.",
  ],
  [
    "Dynamic Withdrawal",
    "withdraw a percentage of the balance, re-evaluated each withdrawal year and clamped between a floor and a ceiling; the same policy is applied in Monte Carlo.",
  ],
  [
    "Taxes",
    "one flat effective rate on every dollar drawn. With it on, the withdrawal figures are what you get to spend and the plan sells spending ÷ (1 − rate) to deliver it; the info panel prints both figures.",
  ],
  [
    "Indexed Spending",
    "the fixed monthly withdrawal becomes a today's-dollars figure that rises with inflation, instead of a flat nominal amount whose purchasing power quietly falls every year.",
  ],
  [
    "SEPP Limit",
    "for withdrawals that begin before 59½, compares the first one with the most the IRS's equal-payment rule (a SEPP) could allow and names whatever in the plan would break it. You type your age and the interest rate; nothing is looked up, and the PDF report leaves the age out. An estimate, not tax advice.",
  ],
  [
    "Early Access",
    "draws on an account before its withdrawals begin, first from Roth contributions and then from yearly conversions once each has aged five years. The info panel says when the reachable money first falls short.",
  ],
  [
    "Monte Carlo",
    "P10–P90 percentile bands from randomized annual returns, in combined, individual, or rollover modes. Like every tool toggle it runs in Advanced mode only, so turning Advanced off stops the simulation as well as hiding it. The percentile rows describe the summed portfolio and the depletion rows describe the individual accounts — each row says which.",
  ],
  [
    "Return model",
    "Clustered (the default) or Independent. Both hold the average return and the volatility exactly as set, at every horizon; what changes is when the bad years arrive and how deep the worst of them go. Clustered switches between a calm and a crisis market that each tend to persist, so bad years come in runs the way 1973–74, 2000–02 and 2008–09 did — which is what actually empties a portfolio being drawn down.",
  ],
  [
    "Portfolio capital preservation",
    "required share prices per holding to keep pace with the projection, with live quotes via a configurable stock API.",
  ],
  [
    "FIRE, Budget, Scenarios, PDF",
    "FIRE number and years to FIRE, a monthly budget by category that feeds FIRE, named snapshots for side-by-side comparison, and a downloadable PDF report.",
  ],
  [
    "Themes",
    "the theme switcher applies the selected palette across the app and persists it when local storage is enabled.",
  ],
];

const STEPS: ReadonlyArray<string> = [
  "Start with Investment A: current amount, expected annual return, and time horizon. Year fields accept partial years such as 10.5.",
  "Enable Advanced to unlock monthly contributions, contribution stop year, withdrawals, withdrawal start year, the tool toggles, and the Investment B comparison lane.",
  "Use Target Value to mark a goal for the ending balance: it draws a dashed line on the chart and the info panel reports the first year the plan reaches it. In Advanced mode with fixed withdrawals it also solves the monthly withdrawal that lands on the goal; it never changes the return, the contribution or any other input.",
  "Toggle Inflated for inflation-adjusted numbers and Rollover to roll A into B at A's finish year.",
  "Toggle Portfolio to map the calculated total into a stock allocation model: add symbols, fetch prices, set allocations to 100%, and read the capital preservation schedule.",
  "Read the notes above the chart: once a plan takes money out, they say what its line leaves out while Monte Carlo or Indexed Spending is off.",
  "Turn on Monte Carlo to see the range of outcomes rather than one line. Read the depletion rows per account, not as a statement about the summed total: they are different pools.",
];

const OUTPUTS: ReadonlyArray<string> = [
  "Click an ending total to open the year-by-year table with nominal value, inflation-adjusted value, and percent change.",
  "The projection chart overlays Investment A and B, highlights weak performance, and shows dashed target lines.",
  "Info panels surface target hit timing, contribution and withdrawal milestones, and preservation timing.",
];

const SHORTCUTS: ReadonlyArray<readonly [readonly string[], string]> = [
  [["Ctrl", "Shift", "F"], "Open the calculator from any page"],
  [["Ctrl", "Shift", "S"], "Open or close the stock data modal"],
  [["Ctrl", "Shift", "H"], "Toggle this help overlay"],
  [["Enter"], "Submit the ticker list in the stock modal symbol field"],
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
  color: "$cyan",
  variants: { level: { page: { fontSize: "1.6rem", color: "$foreground" } } },
});

const Text = styled("p", {
  margin: 0,
  color: "$comment",
  fontSize: "0.92rem",
  lineHeight: 1.65,
});

const Section = styled("section", { display: "grid", gap: "10px" });

const FeatureList = styled("ul", {
  margin: 0,
  padding: "0 0 0 1.2rem",
  display: "grid",
  gap: "8px",
  color: "$comment",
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
  color: "$comment",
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

const StorageBar = styled("div", {
  display: "flex",
  alignItems: "flex-start",
  gap: "14px",
  padding: "14px 16px",
  borderRadius: "10px",
  border: "1px solid $orange",
  "& strong": {
    display: "block",
    marginBottom: "4px",
    fontSize: "0.85rem",
    color: "$orange",
  },
  "& p": { fontSize: "0.78rem", lineHeight: 1.5 },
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
  color: "$comment",
  fontSize: "0.78rem",
  lineHeight: 1.5,
  "& strong": { color: "$orange", fontWeight: 600 },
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
          A client-side investment planning tool: project two investment lanes
          over decades, compare them, and stress-test the plan. Everything runs
          in your browser with no backend and no accounts, and nothing is stored
          unless you opt in below.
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
        <Heading>Features</Heading>
        <FeatureList>
          {FEATURES.map(([name, text]) => (
            <li key={name}>
              <strong>{name}</strong> — {text}
            </li>
          ))}
        </FeatureList>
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
        <Heading>Outputs</Heading>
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

      <Section>
        <Heading>Storage and privacy</Heading>
        <StorageBar>
          <div>
            <strong>
              {localStorageEnabled
                ? "Local storage is ON"
                : "Local storage: off (default)"}
            </strong>
            <Text>
              {localStorageEnabled
                ? "All tool state (inputs, portfolio, theme, and the stock API URL including any key in it) is being saved to this browser. Disable to stop storing data and clear what has been saved."
                : "No data is stored in this browser. All session data is lost on page reload. Enable to persist your data locally — data stays on your machine only and is never transmitted."}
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
          Export and Import in the sidebar save and restore the full state as a
          JSON file, encrypted by default, without storing anything in the
          browser. An unencrypted export is readable by anyone who opens it and
          includes the stock API URL, so it carries any API key embedded in that
          URL — encrypt it, or replace the key, before sharing the file.
        </Text>
      </Section>
    </Page>
  );
}
