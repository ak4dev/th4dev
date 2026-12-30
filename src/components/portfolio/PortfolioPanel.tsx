/* ==================================================
 * Portfolio Panel
 * ================================================== */

import { useMemo, useState, type Dispatch, type SetStateAction } from "react";
import * as Icons from "@radix-ui/react-icons";
import { styled } from "../../../stitches.config";
import { compactModernInputStyles } from "../../common/constants/input-styles";
import {
  parseFieldValue,
  sanitizeNumericText,
  type NumericFieldPolicy,
} from "../../common/helpers/numeric-field";
import { formatCurrency } from "../../common/helpers/format";
import {
  computePortfolioProjection,
  targetPriceNow,
} from "../../common/helpers/portfolio-projection";
import {
  stockHost,
  validateStockUrlTemplate,
} from "../../common/helpers/stock-client";
import type { PortfolioHolding } from "../../common/types/portfolio-types";
import type { PortfolioLane } from "./portfolio-lane";
import PortfolioProjectionChart from "./PortfolioProjectionChart";
import CapitalPreservationSchedule from "./CapitalPreservationSchedule";
import { useFetchPrices } from "./useFetchPrices";
import {
  ActionButton,
  ErrorText,
  IconButton,
  PanelContainer,
  focusRing,
} from "../ui/primitives";

/* ==================================================
 * Styled Components
 * ================================================== */

const SectionTitle = styled("h3", {
  margin: 0,
  fontSize: "0.875rem",
  fontWeight: 600,
  color: "$foreground",
});

const HoldingsTable = styled("div", {
  display: "flex",
  flexDirection: "column",
  gap: "8px",
});

/**
 * Below this the six columns no longer fit, and each holding becomes a card:
 * its symbol and remove button on top, then one labelled line per figure.
 */
const CARDS = "@media(max-width:760px)";

const GRID = {
  display: "grid",
  gridTemplateColumns: "6rem 7.25rem 6rem 6rem minmax(6rem, 1fr) auto",
  gap: "8px",
} as const;

const HoldingRow = styled("div", {
  ...GRID,
  alignItems: "center",
  [CARDS]: {
    gridTemplateColumns: "1fr auto",
    gap: "4px 8px",
    paddingBottom: "8px",
    borderBottom: "1px solid $comment",
  },
});

const HeaderRow = styled("div", {
  ...GRID,
  paddingBottom: "4px",
  borderBottom: "1px solid $comment",
  [CARDS]: { display: "none" },
});

const ColLabel = styled("span", {
  fontSize: "0.7rem",
  color: "$label",
  fontWeight: 500,
  variants: {
    align: {
      right: { textAlign: "right" },
    },
  },
});

const SymbolTag = styled("span", {
  fontSize: "0.875rem",
  fontWeight: 600,
  color: "$cyanInk",
});

const NumberInput = styled("input", {
  ...compactModernInputStyles,
  width: "5ch",
  maxWidth: "5ch",
  minWidth: 0,
  textAlign: "right",
});

/** One figure of a holding; on a card it brings its column's name with it */
const Cell = styled("span", {
  fontSize: "0.8rem",
  textAlign: "right",
  color: "$label",
  variants: {
    tone: {
      input: { textAlign: "left" },
      price: { color: "$greenInk" },
      met: { color: "$greenInk" },
      unmet: { color: "$redInk" },
    },
  },
  [CARDS]: {
    gridColumn: "1 / -1",
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    "&::before": { content: "attr(data-label)", color: "$label" },
  },
});

const RemoveButton = styled(IconButton, {
  padding: "2px",
  [CARDS]: { gridRow: 1, gridColumn: 2 },
});

const Row = styled("div", {
  display: "flex",
  gap: "8px",
  alignItems: "center",
  flexWrap: "wrap",
});

const AllocationSum = styled("span", {
  fontSize: "0.75rem",
  variants: {
    valid: {
      true: { color: "$greenInk" },
      false: { color: "$orangeInk" },
    },
  },
});

const InfoText = styled("p", {
  color: "$label",
  fontSize: "0.75rem",
  margin: 0,
});

const PortfolioValueRow = styled("div", {
  display: "flex",
  flexWrap: "wrap",
  gap: "4px 8px",
  alignItems: "center",
});

const PortfolioLabel = styled("span", {
  fontSize: "0.75rem",
  color: "$label",
  whiteSpace: "nowrap",
});

const PortfolioValueValue = styled("span", {
  minWidth: 0,
  textAlign: "left",
  fontSize: "0.75rem",
  fontWeight: 700,
  letterSpacing: "0.01em",
  color: "$greenInk",
});

const PortfolioMeta = styled("span", {
  color: "$label",
  fontSize: "0.75rem",
});

const InvestmentToggleGroup = styled("div", {
  display: "flex",
  gap: "4px",
});

const InvestmentToggleButton = styled("button", {
  all: "unset",
  cursor: "pointer",
  fontSize: "0.72rem",
  padding: "3px 10px",
  borderRadius: 4,
  border: "1px solid $comment",
  color: "$label",
  ...focusRing,
  variants: {
    active: {
      true: {
        backgroundColor: "$purple",
        borderColor: "$purple",
        color: "$onPurple",
        fontWeight: 600,
      },
    },
  },
});

const SectionTitleRow = styled("div", {
  display: "flex",
  flexWrap: "wrap",
  gap: "8px",
  justifyContent: "space-between",
  alignItems: "center",
});

/* ==================================================
 * Helpers
 * ================================================== */

/**
 * The allocation box reads a share of the portfolio: fractions of a percent
 * are typed, anything above the whole portfolio is pulled back to it, and a
 * box the user has emptied allocates nothing to that holding.
 */
const ALLOCATION_FIELD = {
  decimal: true,
  max: 100,
  fallback: 0,
} satisfies NumericFieldPolicy;

/** A share price, or a dash for one nobody has fetched */
const price = (n: number | undefined): string =>
  n === undefined ? "—" : `$${n.toFixed(2)}`;

/* ==================================================
 * Props
 * ================================================== */

type LaneKey = "A" | "B";

interface PortfolioPanelProps {
  /** Holdings state (symbol + allocation + optional fetched price) */
  holdings: PortfolioHolding[];
  setHoldings: Dispatch<SetStateAction<PortfolioHolding[]>>;
  /** API URL template with {symbol} placeholder */
  stockApiUrl: string;
  /** Investment A is always present; B only while advanced mode is on */
  lanes: { A: PortfolioLane; B?: PortfolioLane };
}

/* ==================================================
 * Component
 * ================================================== */

export default function PortfolioPanel({
  holdings,
  setHoldings,
  stockApiUrl,
  lanes,
}: PortfolioPanelProps) {
  const [selectedLane, setSelectedLane] = useState<LaneKey>("A");
  // Fall back to A when B becomes unavailable
  const activeKey: LaneKey = lanes.B && selectedLane === "B" ? "B" : "A";
  const otherKey: LaneKey = activeKey === "A" ? "B" : "A";
  const active = lanes[activeKey] ?? lanes.A;
  const other = lanes[otherKey];

  // Raw allocation text per symbol while its input is being edited
  const [allocDrafts, setAllocDrafts] = useState<Record<string, string>>({});
  const {
    fetchPrices,
    loading,
    error: fetchError,
  } = useFetchPrices(stockApiUrl, setHoldings);

  // The same template drives this button and the modal's, so the check lives
  // in the client and is only surfaced here — a UI-only guard on one form
  // would leave the other Fetch button firing requests the client rejects.
  const urlError = useMemo(
    () => validateStockUrlTemplate(stockApiUrl),
    [stockApiUrl],
  );

  const host = stockHost(stockApiUrl);

  const updateAllocation = (symbol: string, pct: number) =>
    setHoldings((prev) =>
      prev.map((h) => (h.symbol === symbol ? { ...h, allocationPct: pct } : h)),
    );

  const dropDraft = (symbol: string) =>
    setAllocDrafts((prev) =>
      Object.fromEntries(Object.entries(prev).filter(([s]) => s !== symbol)),
    );

  const removeHolding = (symbol: string) => {
    setHoldings((prev) => prev.filter((h) => h.symbol !== symbol));
    dropDraft(symbol);
  };

  // Keep the raw text while typing so "12." and "0.5" survive the controlled
  // re-render, and write each keystroke through so the "Allocated: x%"
  // indicator answers while the user is still typing.
  const editAllocation = (symbol: string, raw: string) => {
    const cleaned = sanitizeNumericText(raw, ALLOCATION_FIELD.decimal);
    setAllocDrafts((prev) => ({ ...prev, [symbol]: cleaned }));
    // Mid-word the field's own fallback does not apply: a "." on its way to
    // ".5" is not yet a number, and zeroing the holding for that keystroke
    // would reallocate a portfolio the user is in the middle of describing.
    // Only an emptied box means nothing is allocated.
    const live = parseFieldValue(cleaned, {
      ...ALLOCATION_FIELD,
      fallback: cleaned === "" ? 0 : "revert",
    });
    if (live !== "revert") updateAllocation(symbol, live);
  };

  const commitAllocation = (symbol: string) => {
    const draft = allocDrafts[symbol];
    if (draft === undefined) return;
    updateAllocation(symbol, parseFieldValue(draft, ALLOCATION_FIELD));
    dropDraft(symbol);
  };

  const totalAllocation = holdings.reduce((s, h) => s + h.allocationPct, 0);
  const allocationValid = Math.abs(totalAllocation - 100) < 0.01;

  const holdingsWithPrice = holdings.filter(
    (h) => h.currentPrice != null && h.currentPrice > 0,
  );

  const projection =
    holdingsWithPrice.length > 0 && active.portfolioValue > 0
      ? computePortfolioProjection({
          holdings: holdingsWithPrice,
          totalPortfolioValue: active.portfolioValue,
          outflow: active.outflow,
          yearsForward: active.years,
        })
      : {};

  const showChart = allocationValid && Object.keys(projection).length > 0;
  const projectionHint = !holdingsWithPrice.length
    ? "Fetch current prices to generate the projection."
    : !allocationValid
      ? "Set allocations that sum to 100% to see the projection."
      : null;

  return (
    <PanelContainer surface="stack">
      <SectionTitleRow>
        <SectionTitle>Portfolio Capital Preservation</SectionTitle>
        {lanes.B && (
          <InvestmentToggleGroup>
            {(["A", "B"] as const).map((key) => (
              <InvestmentToggleButton
                key={key}
                active={activeKey === key}
                aria-pressed={activeKey === key}
                onClick={() => setSelectedLane(key)}
              >
                Investment {key}
              </InvestmentToggleButton>
            ))}
          </InvestmentToggleGroup>
        )}
      </SectionTitleRow>

      <PortfolioValueRow>
        <PortfolioLabel>Total Portfolio Value</PortfolioLabel>
        <PortfolioValueValue aria-live="polite">
          {formatCurrency(Math.max(0, active.portfolioValue))}
        </PortfolioValueValue>
        <PortfolioMeta>
          {active.earlyDraw > 0 &&
            `· Early draw: ${formatCurrency(active.earlyDraw)} `}
          · Monthly withdrawal: {formatCurrency(active.monthlyWithdrawal)} ·
          Horizon: {active.years} yrs
        </PortfolioMeta>
      </PortfolioValueRow>

      {/* Holdings table */}
      {holdings.length > 0 ? (
        <HoldingsTable>
          <HeaderRow>
            <ColLabel>Symbol</ColLabel>
            <ColLabel>Allocation %</ColLabel>
            <ColLabel align="right">Target price</ColLabel>
            <ColLabel align="right">Proj. start</ColLabel>
            <ColLabel align="right">Current Price</ColLabel>
            <ColLabel />
          </HeaderRow>
          {holdings.map((h) => {
            const targetPrice = targetPriceNow(
              h,
              active.portfolioValue,
              active.outflow,
            );
            const target =
              targetPrice === undefined || h.currentPrice === undefined
                ? undefined
                : h.currentPrice >= targetPrice
                  ? "met"
                  : "unmet";
            return (
              <HoldingRow key={h.symbol}>
                <SymbolTag>{h.symbol}</SymbolTag>
                <Cell tone="input" data-label="Allocation %">
                  <NumberInput
                    type="text"
                    inputMode="decimal"
                    aria-label={`${h.symbol} allocation percent`}
                    value={allocDrafts[h.symbol] ?? (h.allocationPct || "")}
                    onChange={(e) => editAllocation(h.symbol, e.target.value)}
                    onBlur={() => commitAllocation(h.symbol)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                    }}
                    placeholder="0"
                  />
                </Cell>
                <Cell tone={target} data-label="Target price">
                  {price(targetPrice)}
                </Cell>
                <Cell data-label="Proj. start">{price(h.startPrice)}</Cell>
                <Cell tone="price" data-label="Current Price">
                  {price(h.currentPrice)}
                </Cell>
                <RemoveButton
                  onClick={() => removeHolding(h.symbol)}
                  aria-label={`Remove ${h.symbol}`}
                >
                  <Icons.Cross2Icon width={12} height={12} />
                </RemoveButton>
              </HoldingRow>
            );
          })}
        </HoldingsTable>
      ) : (
        <InfoText>
          Add stock symbols via the Stock Fetcher (Ctrl+Shift+S) to build your
          portfolio.
        </InfoText>
      )}

      {/* Allocation sum indicator + actions */}
      <Row>
        <ActionButton
          size="sm"
          onClick={() => void fetchPrices(holdings.map((h) => h.symbol))}
          disabled={loading || holdings.length === 0 || urlError !== null}
        >
          {loading ? "Fetching…" : "Fetch Current Prices"}
        </ActionButton>
        {holdings.length > 0 && (
          <AllocationSum valid={allocationValid}>
            Allocated: {totalAllocation.toFixed(1)}%{" "}
            {allocationValid ? "(OK)" : "(must equal 100%)"}
          </AllocationSum>
        )}
      </Row>

      {/* Named before it is contacted: an imported plan brings its own server */}
      {holdings.length > 0 && urlError === null && (
        <InfoText>Fetching sends these ticker symbols to {host}.</InfoText>
      )}

      {urlError ? (
        <ErrorText>
          Stock API URL: {urlError} Edit it in the Stock Fetcher (Ctrl+Shift+S).
        </ErrorText>
      ) : (
        fetchError && <ErrorText>{fetchError}</ErrorText>
      )}

      {/* Withdrawal-based projection chart */}
      {holdings.length > 0 &&
        (showChart ? (
          <PortfolioProjectionChart projection={projection} />
        ) : (
          projectionHint && <InfoText>{projectionHint}</InfoText>
        ))}

      {/* Capital preservation schedule — requires fetched prices */}
      <CapitalPreservationSchedule
        growthMatrix={active.growthMatrix}
        monthlyMatrix={active.monthlyMatrix}
        monthlyGrowth={active.monthlyGrowth}
        initialValue={active.portfolioValue}
        holdings={holdings}
        withdrawalStartYear={active.withdrawalStartYear}
        withdrawalStartYearB={other?.withdrawalStartYear}
        primaryWithdrawalLabel={activeKey}
        secondaryWithdrawalLabel={otherKey}
      />
    </PanelContainer>
  );
}
