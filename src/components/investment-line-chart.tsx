/* ==================================================
 * Investment Line Chart Component
 * ================================================== */

import { Fragment, memo } from "react";
import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  Area,
  Curve,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
  useYAxisScale,
  type CurveProps,
} from "recharts";
import type {
  DisplayTrack,
  LineGraphEntry,
  RolloverLanding,
} from "../common/types/types";
import type { PercentileBand } from "../common/helpers/monte-carlo";
import {
  buildChartRows,
  MC_SERIES_KEYS,
  type ChartRow,
  type McSeriesKey,
} from "../common/helpers/growth-rows";
import { chartYAxis, targetLineY } from "../common/helpers/chart-domain";
import { styled } from "../../stitches.config";
import { CHART_HEIGHT } from "../common/constants/app-constants";
import {
  CHART_TOOLTIP_CONTENT_STYLE,
  CHART_TOOLTIP_ITEM_STYLE,
  tooltipYear,
} from "./ui/primitives";

/* ==================================================
 * Styled Components
 * ================================================== */

const ChartContainer = styled("div", {
  width: "100%",
  height: CHART_HEIGHT,
  marginTop: 32,
  backgroundColor: "$currentLine",
  borderRadius: "8px",
  padding: "16px",
  transition: "background-color 0.25s ease",
});

const ChartTitle = styled("h3", {
  margin: 0,
  marginBottom: "10px",
  fontSize: "0.875rem",
  fontWeight: 600,
  color: "$foreground",
});

/* ==================================================
 * Constants
 * ================================================== */

const CHART_PADDING_MULTIPLIER = 1.05;
const COMPACT_MAX_FRACTION_DIGITS = 1;

/** Grid lines: the theme's comment colour, faint enough to stay behind the data */
const GRID_STROKE =
  "color-mix(in srgb, var(--colors-comment) 25%, transparent)";

/** Colour and legend labels for each Monte Carlo series */
const MC_SERIES: Record<
  McSeriesKey,
  { color: string; label: string; bandPrefix: string }
> = {
  mc: {
    color: "var(--colors-purpleInk)",
    label: "Median (MC)",
    bandPrefix: "",
  },
  mcB: {
    color: "var(--colors-greenInk)",
    label: "Median B (MC)",
    bandPrefix: "B ",
  },
};

/* ==================================================
 * Number Formatting
 * ================================================== */

const numberFormatter = new Intl.NumberFormat("en-US", {
  notation: "compact",
  compactDisplay: "short",
  maximumFractionDigits: COMPACT_MAX_FRACTION_DIGITS,
});

const compact = (value: number) => `$${numberFormatter.format(value)}`;

/* ==================================================
 * Helpers
 * ================================================== */

/**
 * Determines line color based on investment performance
 * @param matrix - Growth matrix for the investment
 * @param track - The track being plotted, so the colour reads the drawn line
 * @param defaultColor - Default color to use for positive performance
 * @param initialAmount - Starting balance; falls back to the first matrix entry
 * @returns CSS color value
 */
function getPerformanceColor(
  matrix: LineGraphEntry[] | undefined,
  track: DisplayTrack,
  defaultColor: string,
  initialAmount?: number,
): string {
  if (!matrix || matrix.length === 0) return defaultColor;

  const start = initialAmount ?? matrix[0][track];
  const end = matrix[matrix.length - 1][track];

  if (end < 0) return "var(--colors-redInk)";
  if (end < start) return "var(--colors-orangeInk)";

  return defaultColor;
}

/**
 * Largest PLAN value in a row: the two deterministic lines and the simulated
 * medians. The edge of a cone is deliberately not here - see rowBandMax and
 * BAND_HEADROOM.
 */
function rowPlanMax(row: ChartRow): number {
  return Math.max(
    row.investmentA ?? 0,
    row.investmentB ?? 0,
    row.mc?.p50 ?? 0,
    row.mcB?.p50 ?? 0,
  );
}

/** Largest band edge in a row, which the axis bounds rather than follows */
function rowBandMax(row: ChartRow): number {
  return Math.max(row.mc?.outer[1] ?? 0, row.mcB?.outer[1] ?? 0);
}

/**
 * Investment B's line. Where A rolls in it is two curves with an upright between
 * them, from the balance before to the one after: put through a jump, a single
 * smooth curve bends for it on either side, and B sagged in the year before A
 * arrived and bulged in the year after.
 */
function CurveWithJump({
  at,
  from,
  points = [],
  ...line
}: CurveProps & {
  /** Index of the point the jump lands on */
  at: number;
  /** The balance it starts from; absent when B's line has no jump */
  from?: number;
}) {
  const scale = useYAxisScale();
  const y = from === undefined ? undefined : scale?.(from);
  if (y === undefined) return <Curve {...line} points={points} />;
  const top = points[at];
  const foot = { x: top.x, y };
  return (
    <>
      <Curve {...line} points={[...points.slice(0, at), foot]} />
      <Curve
        {...line}
        type="linear"
        strokeLinecap="round"
        points={[foot, top]}
      />
      <Curve {...line} points={points.slice(at)} />
    </>
  );
}

/* ==================================================
 * Chart Component
 * ================================================== */

/**
 * Props for the InvestmentLineChart component
 */
interface InvestmentLineChartProps {
  /** Growth matrix for investment A */
  growthMatrixA: LineGraphEntry[];
  /** Growth matrix for investment B (optional) */
  growthMatrixB?: LineGraphEntry[];
  /**
   * The anchor the matrices were simulated against. Required, because the
   * alternative is a second clock: a tab left open past the end of a month
   * read a later "today" than its own plan, and every year came out as two
   * rows a month apart, the lines on one and the cone on the other.
   */
  today: Date;
  /**
   * Which of each entry's two tracks to plot. The matrices carry both, so the
   * Inflated toggle is resolved here, at the view, and not in the engine.
   */
  track: DisplayTrack;
  /** Whether advanced mode is enabled */
  advanced?: boolean;
  /** Where A rolls into B, if it does — B's line jumps there, under a dashed marker */
  rollover?: RolloverLanding;
  /** Optional target value for Investment A — rendered as a dashed reference line */
  targetValueA?: number;
  /** Optional target value for Investment B — rendered as a dashed reference line */
  targetValueB?: number;
  /** Monte Carlo percentile bands for Investment A */
  mcBandsA?: PercentileBand[];
  /** Monte Carlo percentile bands for Investment B */
  mcBandsB?: PercentileBand[];
  /** Starting balance of Investment A: anchors the line at today and the performance colour */
  initialAmountA?: number;
  /** Starting balance of Investment B */
  initialAmountB?: number;
}

/**
 * Line chart component for visualizing investment growth over time
 * Supports dual investment tracking with performance-based color coding
 *
 * Memoized because it is by far the most expensive thing on the page to draw,
 * and the page around it renders on every step of a slider drag.
 */
export const InvestmentLineChart = memo(function InvestmentLineChart({
  growthMatrixA,
  growthMatrixB,
  today,
  track,
  advanced = false,
  rollover,
  targetValueA,
  targetValueB,
  mcBandsA,
  mcBandsB,
  initialAmountA,
  initialAmountB,
}: InvestmentLineChartProps) {
  const rows = buildChartRows({
    matrixA: growthMatrixA,
    matrixB: growthMatrixB,
    track,
    advanced,
    initialA: initialAmountA,
    initialB: initialAmountB,
    rollover,
    bands: { mc: mcBandsA, mcB: mcBandsB },
    today,
  });
  const rollsAt = rows.findIndex((row) => row.investmentBBefore !== undefined);
  const landing = rollsAt < 0 ? undefined : rows[rollsAt];
  const activeSeries = MC_SERIES_KEYS.filter((key) =>
    rows.some((row) => row[key] !== undefined),
  );

  // CSS color variables
  const fg = "var(--colors-foreground)";
  const cyan = "var(--colors-cyanInk)";
  const green = "var(--colors-greenInk)";

  // Determine line colors based on performance
  const investmentAColor = getPerformanceColor(
    growthMatrixA,
    track,
    cyan,
    initialAmountA,
  );
  const investmentBColor = getPerformanceColor(
    growthMatrixB,
    track,
    green,
    initialAmountB,
  );

  const targets = [
    {
      tag: "A",
      value: targetValueA,
      color: investmentAColor,
      position: "insideTopRight",
    },
    {
      tag: "B",
      value: advanced ? targetValueB : undefined,
      color: investmentBColor,
      position: "insideBottomRight",
    },
  ] as const;

  // The y-axis follows the PLAN (with 5% padding), and bounds the two things
  // that would otherwise set it from far above. A goal used to squash both
  // lines to a hairline and is now drawn no higher than TARGET_HEADROOM times
  // the balances; a Monte Carlo cone did the same thing through its P90 edge
  // and is now bounded by BAND_HEADROOM. Both are still drawn - the cone runs
  // off the top of the plot rather than flattening everything under it.
  const rowsMax = Math.max(0, ...rows.map(rowPlanMax));
  const bandsMax = Math.max(0, ...rows.map(rowBandMax));
  const { max: maxValue, cap } = chartYAxis(
    rowsMax,
    targets.map((t) => t.value),
    CHART_PADDING_MULTIPLIER,
    bandsMax,
  );

  return (
    <ChartContainer>
      <ChartTitle>Investment Growth Projection</ChartTitle>
      <ResponsiveContainer width="100%" height="92%">
        <ComposedChart data={rows}>
          <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} />
          <XAxis
            dataKey="date"
            // Room for the axis title below the years, not on the last one
            height={44}
            tick={{ fontSize: 12, fill: fg }}
            label={{ value: "Year", position: "insideBottomRight", fill: fg }}
          />
          <YAxis
            domain={[0, maxValue]}
            tickFormatter={compact}
            tick={{ fontSize: 12, fill: fg }}
            label={{
              value: "Value",
              angle: -90,
              position: "insideLeft",
              fill: fg,
            }}
          />
          <Tooltip
            formatter={(value: unknown) => {
              if (typeof value === "number") return compact(value);
              if (Array.isArray(value) && value.length === 2)
                return `${compact(Number(value[0]))} - ${compact(Number(value[1]))}`;
              return "";
            }}
            labelFormatter={tooltipYear}
            contentStyle={CHART_TOOLTIP_CONTENT_STYLE}
            itemStyle={CHART_TOOLTIP_ITEM_STYLE}
          />
          <Legend
            verticalAlign="top"
            align="right"
            wrapperStyle={{ color: fg }}
          />

          {/* Target reference lines */}
          {targets.map(({ tag, value, color, position }) =>
            value != null && value > 0 ? (
              <ReferenceLine
                key={tag}
                y={targetLineY(value, cap)}
                stroke={color}
                strokeDasharray="6 3"
                strokeOpacity={0.7}
                label={{
                  value: `Target ${tag}: ${compact(value)}${value > cap ? " (above chart)" : ""}`,
                  fill: color,
                  fontSize: 11,
                  position,
                }}
              />
            ) : null,
          )}

          {/* Where A's line ends and its money goes on in B's. The words go on
              the side with room for them */}
          {landing && (
            <ReferenceLine
              x={landing.date}
              stroke={investmentAColor}
              strokeDasharray="6 3"
              strokeOpacity={0.7}
              label={{
                value: "A rolls into B",
                fill: investmentAColor,
                fontSize: 11,
                position:
                  rollsAt <= rows.length / 2
                    ? "insideTopLeft"
                    : "insideTopRight",
              }}
            />
          )}

          {/* Monte Carlo confidence bands (P10-P90 outer, P25-P75 inner) */}
          {activeSeries.map((key) => {
            const { color, label, bandPrefix } = MC_SERIES[key];
            return (
              <Fragment key={key}>
                <Area
                  type="monotone"
                  dataKey={`${key}.outer`}
                  connectNulls
                  fill={color}
                  fillOpacity={0.08}
                  stroke="none"
                  name={`${bandPrefix}P10-P90`}
                  legendType="none"
                  isAnimationActive={false}
                />
                <Area
                  type="monotone"
                  dataKey={`${key}.inner`}
                  connectNulls
                  fill={color}
                  fillOpacity={0.12}
                  stroke="none"
                  name={`${bandPrefix}P25-P75`}
                  legendType="none"
                  isAnimationActive={false}
                />
                <Line
                  type="monotone"
                  dataKey={`${key}.p50`}
                  connectNulls
                  stroke={color}
                  strokeWidth={1.5}
                  strokeDasharray="4 3"
                  dot={false}
                  name={label}
                  isAnimationActive={false}
                />
              </Fragment>
            );
          })}

          {/* Investment A Line */}
          <Line
            type="monotone"
            dataKey="investmentA"
            connectNulls
            stroke={investmentAColor}
            strokeWidth={3}
            dot={false}
            name="Investment A"
            isAnimationActive={false}
          />

          {/* Investment B Line */}
          {advanced && growthMatrixB && (
            <Line
              type="monotone"
              dataKey="investmentB"
              shape={(line) => (
                <CurveWithJump
                  {...line}
                  at={rollsAt}
                  from={landing?.investmentBBefore}
                />
              )}
              connectNulls
              stroke={investmentBColor}
              strokeWidth={3}
              dot={false}
              name="Investment B"
              isAnimationActive={false}
            />
          )}
        </ComposedChart>
      </ResponsiveContainer>
    </ChartContainer>
  );
});
