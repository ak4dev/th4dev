/* ==================================================
 * Spending Guide Panel
 *
 * How spending is set, how much it can be, and when to
 * change it. One panel for all three, because they are one
 * question asked at different times.
 *
 * With a fixed withdrawal the answers are simulated: the
 * largest one with the chosen chance of lasting, and the
 * balances at which it is worth cutting or has room to
 * rise. With a share of the balance the rule itself says
 * when it changes, and this puts that in dollars.
 *
 * Only the buttons move an input, and only when pressed.
 * ================================================== */

import type { ReactNode } from "react";
import { styled } from "../../../stitches.config";
import {
  DEFAULT_GUIDE_CUT,
  DEFAULT_GUIDE_RAISE,
  DEFAULT_GUIDE_TARGET,
  MAX_GUIDE_CHANCE,
  MIN_GUIDE_TARGET,
  MIN_VALUE,
  MONTE_CARLO_SIM_COUNT,
  PERCENTAGE_DIVISOR,
  laneKey,
} from "../../common/constants/app-constants";
import type { SliderKey } from "../../common/constants/app-constants";
import {
  formatAbout,
  formatChance,
  formatCurrency,
} from "../../common/helpers/format";
import type { Lane } from "../../common/helpers/lane-model";
import {
  describeLasting,
  describeMost,
  ruleGuide,
  usedChances,
  type Guide,
  type GuideInput,
} from "../../common/helpers/spending-guide";
import type { Answered } from "../../common/hooks/useWorkerAnswer";
import type { SliderValues } from "../../common/types/types";
import { CautionNote, HelperText, PanelButton } from "../ui/primitives";
import { InvestmentSlider, ToggleSwitch } from "./NumericInputs";

/* ---------- Styled Components ---------- */

/** One investment's answer, at the size of text that is there to be read */
const Answer = styled("p", {
  margin: 0,
  fontSize: "0.8rem",
  lineHeight: 1.45,
  color: "$foreground",
});

const Lines = styled("div", {
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  gap: "6px",
});

/* ---------- Fixed withdrawal ---------- */

function FixedAnswer({
  lane,
  latest,
  onSet,
}: {
  lane: Lane;
  latest: Answered<GuideInput, Guide> | null;
  onSet: (withdrawal: number) => void;
}) {
  const { id } = lane;
  if (latest === null) return <Answer>Investment {id}: working it out…</Answer>;
  const { input, answer } = latest;
  const guide = answer[id];
  if (!guide) {
    return (
      <HelperText>
        Investment {id} pays no withdrawal: withdrawals would begin as it ends.
      </HelperText>
    );
  }
  // From the question that was answered, never from the lane as it is now: the
  // two differ for the moment it takes to work out the next
  const now = (id === "A" ? input.a : input.b).monthlyWithdrawal;
  const { target, cut, raise } = input.chances;
  const { chance, withdrawal } = guide;
  const lasts = describeLasting(lane, input);

  if (!withdrawal) {
    return (
      <CautionNote>
        {withdrawal === 0
          ? `Investment ${id} cannot pay a withdrawal that ${lasts}`
          : `Even with no withdrawal, Investment ${id} does not ${describeLasting(lane, input, "")}`}{" "}
        in {target}% of simulated markets.
      </CautionNote>
    );
  }

  const most = describeMost(withdrawal);
  const withdrawing = now > 0;
  const under = withdrawing && chance < cut / PERCENTAGE_DIVISOR;
  const over =
    withdrawing && chance >= raise / PERCENTAGE_DIVISOR && withdrawal > now;
  const Text = under ? CautionNote : Answer;
  return (
    <Lines>
      <Text>
        {withdrawing ? (
          <>
            Investment {id}: {formatCurrency(now)} a month {lasts} in{" "}
            {formatChance(chance)} of simulated markets.{" "}
            {withdrawal === now
              ? `That is the most that does in ${target}%.`
              : `The most that does in ${target}% is ${most}.`}
          </>
        ) : (
          <>
            Investment {id}: {most} a month {lasts} in {target}% of simulated
            markets.
          </>
        )}
        {under && ` That is under your ${cut}% line, so cut it now.`}
        {over && ` That is over your ${raise}% line, so there is room now.`}
      </Text>
      {(guide.cut || guide.raise) && (
        <Answer>
          {guide.cut &&
            `Cut to ${formatAbout(guide.cut.withdrawal)} if today's balance falls below ${formatAbout(guide.cut.balance)}. `}
          {guide.raise &&
            `There is room for ${formatAbout(guide.raise.withdrawal)} once it passes ${formatAbout(guide.raise.balance)}.`}
        </Answer>
      )}
      {/* Never switched off while a newer answer is on its way: it does what it
          says, and a button switched off as a box is left loses the click */}
      {withdrawal !== now && (
        <PanelButton size="sm" color="muted" onClick={() => onSet(withdrawal)}>
          Set {id} to {formatCurrency(withdrawal)}
        </PanelButton>
      )}
    </Lines>
  );
}

/* ---------- Share of balance ---------- */

function RuleAnswer({ lane }: { lane: Lane }) {
  const { id, plan } = lane;
  const guide = ruleGuide(lane);
  const rule = plan.dynamicWithdrawal;
  if (!guide || !rule) {
    return (
      <HelperText>
        Investment {id} pays no withdrawal: withdrawals would begin as it ends.
      </HelperText>
    );
  }
  const { first, cut, raise, floorBelow, ceilingAbove } = guide;
  const width = rule.widthPct ?? 0;
  const changes: string[] = [
    width > 0
      ? `It is left alone while it stands within ${width}% of that share.`
      : "It is reset to that share every year.",
    ...(cut
      ? [
          `At the first review: below ${formatAbout(cut.balance)}, cut to ${formatAbout(cut.withdrawal)} or less.`,
        ]
      : []),
    ...(raise
      ? [
          `${cut ? "Above" : "At the first review: above"} ${formatAbout(raise.balance)}, raised to ${formatAbout(raise.withdrawal)} or more.`,
        ]
      : []),
    ...(floorBelow !== undefined
      ? [`Below ${formatAbout(floorBelow)} the floor holds it up.`]
      : []),
    ...(ceilingAbove !== undefined
      ? [`Above ${formatAbout(ceilingAbove)} the ceiling holds it down.`]
      : []),
  ];
  return (
    <Answer>
      Investment {id} pays {rule.ratePct}% of its balance a year,{" "}
      {formatCurrency(first)} a month to spend at first. {changes.join(" ")}
    </Answer>
  );
}

/* ---------- Panel ---------- */

interface SpendingGuidePanelProps {
  lanes: readonly Lane[];
  /** Whether the spending rule is a share of the balance */
  dynamic: boolean;
  latest: Answered<GuideInput, Guide> | null;
  sliders: SliderValues;
  updateSlider: (key: SliderKey, val: number) => void;
  updateToggle: (key: "dynamicWithdrawal", val: boolean) => void;
}

export default function SpendingGuidePanel({
  lanes,
  dynamic,
  latest,
  sliders,
  updateSlider,
  updateToggle,
}: SpendingGuidePanelProps) {
  const chances = usedChances({
    target: sliders.guideTarget ?? DEFAULT_GUIDE_TARGET,
    cut: sliders.guideCut ?? DEFAULT_GUIDE_CUT,
    raise: sliders.guideRaise ?? DEFAULT_GUIDE_RAISE,
  });
  let answers: ReactNode;
  if (dynamic) {
    answers = lanes.map((lane) => <RuleAnswer key={lane.id} lane={lane} />);
  } else {
    answers = lanes.map((lane) => (
      <FixedAnswer
        key={lane.id}
        lane={lane}
        latest={latest}
        onSet={(withdrawal) =>
          updateSlider(laneKey("monthlyWithdrawal", lane.id), withdrawal)
        }
      />
    ));
  }
  return (
    <>
      <ToggleSwitch
        label="Spending rule"
        hint="Fixed pays the Monthly Withdrawal whatever the market does. Share of balance pays a percentage of what is there, reviewed once a year and held between a floor and a ceiling."
        suffix={dynamic ? "Share of balance" : "Fixed"}
        checked={dynamic}
        onCheckedChange={(v) => updateToggle("dynamicWithdrawal", v)}
      />
      {!dynamic && (
        <>
          <InvestmentSlider
            label="Chance of Lasting (%)"
            value={chances.target}
            min={MIN_GUIDE_TARGET}
            max={MAX_GUIDE_CHANCE}
            onChange={(v) => updateSlider("guideTarget", v)}
          />
          <InvestmentSlider
            label="Cut Below (%)"
            value={chances.cut}
            min={MIN_VALUE}
            max={chances.target}
            onChange={(v) => updateSlider("guideCut", v)}
          />
          <InvestmentSlider
            label="Raise Above (%)"
            value={chances.raise}
            min={chances.target}
            max={MAX_GUIDE_CHANCE}
            onChange={(v) => updateSlider("guideRaise", v)}
          />
        </>
      )}
      {answers}
      <HelperText>
        {dynamic
          ? "The plan line and every simulated market follow this rule. Rate, width, floor and ceiling are among each investment's own controls. What a review does depends on the balance it finds, so the figures here are for the first one, a year after withdrawals begin, in the dollars of that day."
          : `Worked out for today's balance, so come back about once a year with the new balance and the years that are left. Each answer puts the plan through the same ${MONTE_CARLO_SIM_COUNT.toLocaleString("en-US")} markets Monte Carlo draws, and lasting means that nothing it has to pay is ever missed. The plan itself keeps the withdrawal fixed: this says when you would change it. To simulate spending that adjusts itself, switch the rule to Share of balance. An estimate, not advice.`}
      </HelperText>
    </>
  );
}
