/* ==================================================
 * Capital Preservation Schedule
 * ================================================== */

import { useState, useMemo, Fragment } from "react";
import { format } from "date-fns/format";
import { styled } from "../../../stitches.config";
import type { LineGraphEntry } from "../../common/types/types";
import type { PortfolioHolding } from "../../common/types/portfolio-types";
import {
  buildScheduleRows,
  dailyRows,
  withdrawalRowIndex,
  type ScheduleGranularity,
} from "../../common/helpers/preservation-schedule";
import { planAnchor } from "../../common/helpers/investment-growth-calculator";
import { formatPrice, formatSignedPercent } from "../../common/helpers/format";
import { HelperText, focusRing } from "../ui/primitives";

/* ==================================================
 * Styled Components
 * ================================================== */

/** Theme token at `pct`% opacity, so row tints follow the active theme */
const tint = (token: string, pct: number) =>
  `color-mix(in srgb, var(--colors-${token}) ${pct}%, transparent)`;

const Container = styled("div", {
  marginTop: "16px",
});

const Header = styled("div", {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  marginBottom: "8px",
  flexWrap: "wrap",
  gap: "8px",
});

const Heading = styled("h4", {
  margin: 0,
  fontSize: "0.8rem",
  fontWeight: 600,
  color: "$label",
});

const ToggleGroup = styled("div", {
  display: "flex",
  gap: "4px",
});

const ToggleButton = styled("button", {
  all: "unset",
  cursor: "pointer",
  fontSize: "0.7rem",
  padding: "2px 8px",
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
      },
    },
  },
});

const StatusBanner = styled("div", {
  display: "flex",
  flexWrap: "wrap",
  gap: "8px",
  marginBottom: "8px",
});

const StatusChip = styled("div", {
  display: "flex",
  alignItems: "center",
  gap: "6px",
  fontSize: "0.75rem",
  backgroundColor: "$currentLine",
  borderRadius: 5,
  padding: "5px 10px",
  border: "1px solid transparent",
  variants: {
    status: {
      safe: { borderColor: "$greenInk", color: "$greenInk" },
      warn: { borderColor: "$orangeInk", color: "$orangeInk" },
      danger: { borderColor: "$redInk", color: "$redInk" },
    },
  },
});

const TableWrap = styled("div", {
  marginTop: "8px",
  maxHeight: 360,
  // Both ways: on a phone a column per holding is wider than the screen, and
  // the table should scroll inside its frame rather than push the page out
  overflow: "auto",
  borderRadius: 6,
  border: "1px solid $comment",
  ...focusRing,
});

const Table = styled("table", {
  width: "100%",
  borderCollapse: "collapse",
  fontSize: "0.75rem",
});

const Th = styled("th", {
  position: "sticky",
  top: 0,
  textAlign: "right",
  padding: "4px 10px",
  borderBottom: "1px solid $comment",
  color: "$label",
  backgroundColor: "$background",
  fontWeight: 500,
  whiteSpace: "nowrap",
  "&:first-child": { textAlign: "left" },
});

const Td = styled("td", {
  padding: "3px 10px",
  borderBottom: `1px solid ${tint("comment", 25)}`,
  textAlign: "right",
  fontVariantNumeric: "tabular-nums",
  "&:first-child": { textAlign: "left", color: "$label" },
  // Marked rows sit on the page colour, not on a tint: every ink can be read
  // on the page colour, and a tint of anything takes that away again
  variants: {
    highlight: {
      true: {
        backgroundColor: "$background",
        fontWeight: 600,
        "&:first-child": { boxShadow: "inset 3px 0 0 $colors$purple" },
      },
    },
    highlightB: {
      true: {
        backgroundColor: "$background",
        fontWeight: 600,
        "&:first-child": { boxShadow: "inset 3px 0 0 $colors$green" },
      },
    },
    daily: {
      true: {
        backgroundColor: "$background",
        fontSize: "0.7rem",
      },
    },
    tone: {
      neutral: { color: "$foreground" },
      safe: { color: "$greenInk" },
      warn: { color: "$yellowInk" },
      high: { color: "$orangeInk" },
      danger: { color: "$redInk" },
    },
  },
});

const RowNote = styled("span", {
  marginLeft: 6,
  fontSize: "0.65rem",
  variants: {
    tone: {
      primary: { color: "$purpleInk" },
      secondary: { color: "$greenInk" },
    },
  },
});

const Pct = styled("span", {
  marginLeft: 4,
  fontSize: "0.68rem",
  variants: {
    daily: {
      true: { marginLeft: 3, fontSize: "0.65rem" },
    },
  },
});

const ExpandBtn = styled("button", {
  all: "unset",
  cursor: "pointer",
  fontSize: "0.65rem",
  marginLeft: 6,
  "&:hover": { color: "$foreground" },
  ...focusRing,
});

/* ==================================================
 * Helpers
 * ================================================== */

type GrowthTone = "safe" | "warn" | "high" | "danger";

/** Colour band for the growth still required to reach a target price. */
function growthTone(pct: number): GrowthTone {
  if (pct <= 0) return "safe";
  if (pct <= 50) return "warn";
  if (pct <= 100) return "high";
  return "danger";
}

type StatusLevel = "safe" | "warn" | "danger";

function statusLevel(pct: number): StatusLevel {
  if (pct <= 0) return "safe";
  if (pct <= 50) return "warn";
  return "danger";
}

function statusIcon(level: StatusLevel): string {
  if (level === "safe") return "[OK]";
  if (level === "warn") return "[!]";
  return "[X]";
}

interface CellVariants {
  daily?: boolean;
  highlight?: boolean;
  highlightB?: boolean;
}

/* ==================================================
 * Props
 * ================================================== */

interface CapitalPreservationScheduleProps {
  /** The lane's year-end checkpoints; see PortfolioLane */
  growthMatrix: LineGraphEntry[];
  /** The lane's every simulated month, for the monthly view */
  monthlyMatrix: LineGraphEntry[];
  /** What one month multiplies an untouched balance by, after fees */
  monthlyGrowth: number;
  /** The lane's balance today (the calculator's starting amount) */
  initialValue: number;
  /** Holdings — those with currentPrice are included in the schedule */
  holdings: PortfolioHolding[];
  /**
   * Year offset at which primary withdrawals begin.
   * This row is highlighted in purple.
   */
  withdrawalStartYear: number;
  /** Optional secondary withdrawal start year — highlighted in green */
  withdrawalStartYearB?: number;
  /** Lane letter on the primary withdrawal row */
  primaryWithdrawalLabel: string;
  /** Lane letter on the secondary withdrawal row */
  secondaryWithdrawalLabel: string;
}

/* ==================================================
 * Component
 * ================================================== */

/**
 * Capital Preservation Schedule
 *
 * Shows the share price each holding has to reach by each future date for the
 * plan's line to hold: today's price, grown at the plan's own return after
 * fees. Money paid in or taken out changes how many shares there are, not what
 * each has to be worth, so it moves the balance beside the prices and not the
 * prices themselves.
 *
 * Formula:  requiredPrice(t) = currentPrice × growth(t)
 *
 * Features:
 * - Yearly / monthly granularity toggle
 * - Status banner: current price vs. required at withdrawal start date
 * - Highlighted row at the configured withdrawal start year
 * - Color-coded growth % remaining per cell
 */
export default function CapitalPreservationSchedule({
  growthMatrix,
  monthlyMatrix,
  monthlyGrowth,
  initialValue,
  holdings,
  withdrawalStartYear,
  withdrawalStartYearB,
  primaryWithdrawalLabel,
  secondaryWithdrawalLabel,
}: CapitalPreservationScheduleProps) {
  const [granularity, setGranularity] = useState<ScheduleGranularity>("yearly");
  // One clock for the life of this panel, so flipping granularity or opening
  // a day breakdown cannot re-date the today row against the matrices it
  // heads. Mount-scoped on purpose: a timer that re-anchored the schedule
  // mid-session would move rows under the reader.
  const today = useMemo(() => planAnchor(), []);
  // Set of month-row indices that are expanded to show daily breakdown
  const [expandedMonths, setExpandedMonths] = useState<Set<number>>(new Set());

  const toggleMonth = (idx: number) =>
    setExpandedMonths((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });

  const pricedHoldings = holdings.filter(
    (h) => h.currentPrice != null && h.currentPrice > 0,
  );

  if (
    growthMatrix.length === 0 ||
    pricedHoldings.length === 0 ||
    !(initialValue > 0)
  ) {
    return null;
  }

  const rows = buildScheduleRows({
    yearly: growthMatrix,
    monthly: monthlyMatrix,
    initialValue,
    monthlyGrowth,
    granularity,
    today,
  });
  const withdrawalRowIdx = withdrawalRowIndex(
    withdrawalStartYear,
    granularity,
    rows.length,
  );
  const withdrawalRowIdxB = withdrawalRowIndex(
    withdrawalStartYearB,
    granularity,
    rows.length,
  );
  // Withdrawals that start at year 0 are measured against today's row
  const { growth: growthByWithdrawal } = rows[Math.max(withdrawalRowIdx, 0)];
  const pctNeeded = (growthByWithdrawal - 1) * 100;
  const level = statusLevel(pctNeeded);

  const holdingCells = (factor: number, cell: CellVariants) =>
    pricedHoldings.map((h) => {
      const pct = (factor - 1) * 100;
      return (
        <Td key={h.symbol} {...cell} tone={growthTone(pct)}>
          {formatPrice(h.currentPrice! * factor)}
          <Pct daily={cell.daily}>{formatSignedPercent(pct)}</Pct>
        </Td>
      );
    });

  return (
    <Container>
      <Header>
        <Heading>Capital Preservation Schedule</Heading>
        <ToggleGroup>
          <ToggleButton
            active={granularity === "yearly"}
            aria-pressed={granularity === "yearly"}
            onClick={() => {
              setGranularity("yearly");
              setExpandedMonths(new Set());
            }}
          >
            Yearly
          </ToggleButton>
          <ToggleButton
            active={granularity === "monthly"}
            aria-pressed={granularity === "monthly"}
            onClick={() => setGranularity("monthly")}
          >
            Monthly
          </ToggleButton>
        </ToggleGroup>
      </Header>

      <StatusBanner>
        {pricedHoldings.map((h) => (
          <StatusChip key={h.symbol} status={level}>
            {statusIcon(level)} {h.symbol}: needs{" "}
            {formatPrice(h.currentPrice! * growthByWithdrawal)} at withdrawal (
            {formatSignedPercent(pctNeeded)} from {formatPrice(h.currentPrice!)}
            )
          </StatusChip>
        ))}
      </StatusBanner>
      <HelperText>
        Prices are what a quote would have to read on the day, so Inflated does
        not change them. They grow at the plan's own return after fees, whatever
        is paid in or taken out.
      </HelperText>

      {/* Focusable, because otherwise only a mouse or a finger can scroll it */}
      <TableWrap
        role="region"
        aria-label="Capital preservation schedule"
        tabIndex={0}
      >
        <Table>
          <thead>
            <tr>
              <Th>{granularity === "monthly" ? "Month" : "Year"}</Th>
              <Th>Plan Balance</Th>
              {pricedHoldings.map((h) => (
                <Th key={h.symbol}>{h.symbol}</Th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, idx) => {
              const isWithdrawalRow = idx === withdrawalRowIdx;
              const isWithdrawalRowB =
                idx === withdrawalRowIdxB &&
                withdrawalRowIdxB !== withdrawalRowIdx;
              const rowCell: CellVariants = {
                highlight: isWithdrawalRow,
                highlightB: isWithdrawalRowB,
              };
              const next = rows[idx + 1];
              const isExpanded =
                granularity === "monthly" && expandedMonths.has(idx);
              const days = isExpanded && next ? dailyRows(row, next) : [];

              return (
                <Fragment key={idx}>
                  <tr>
                    <Td {...rowCell}>
                      {granularity === "monthly" && next && (
                        <ExpandBtn
                          title={isExpanded ? "Collapse days" : "Expand days"}
                          onClick={() => toggleMonth(idx)}
                        >
                          {isExpanded ? "▼" : "▶"}
                        </ExpandBtn>
                      )}
                      {format(
                        row.x,
                        granularity === "monthly" ? "MMM yyyy" : "yyyy",
                      )}
                      {isWithdrawalRow && (
                        <RowNote tone="primary">
                          ← {primaryWithdrawalLabel} withdrawal start
                        </RowNote>
                      )}
                      {isWithdrawalRowB && (
                        <RowNote tone="secondary">
                          ← {secondaryWithdrawalLabel} withdrawal start
                        </RowNote>
                      )}
                    </Td>
                    <Td {...rowCell} tone="neutral">
                      {formatPrice(row.balance)}
                    </Td>
                    {holdingCells(row.growth, rowCell)}
                  </tr>

                  {days.map((day, dIdx) => (
                    <tr key={`${idx}-d${dIdx}`}>
                      <Td daily>
                        &nbsp;&nbsp;&nbsp;{format(day.x, "EEE, MMM d")}
                      </Td>
                      <Td daily tone="neutral">
                        {formatPrice(day.balance)}
                      </Td>
                      {holdingCells(day.growth, { daily: true })}
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </Table>
      </TableWrap>
    </Container>
  );
}
