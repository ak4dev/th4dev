/* ==================================================
 * Scenario Manager
 *
 * Pure CRUD helpers for named scenario snapshots.
 * Functions compute and return new arrays without
 * side effects — persistence is handled by the
 * consent-gated useEffect in App.tsx.
 * ================================================== */

import {
  DEFAULT_PROJECTED_GAIN,
  DEFAULT_YEARS_OF_GROWTH,
} from "../constants/app-constants";
import type { TH4State } from "../types/types";

/* ---------- Types ---------- */

export interface ScenarioSnapshot {
  id: string;
  name: string;
  createdAt: string;
  state: TH4State;
}

/* ---------- Constants ---------- */

export const MAX_SCENARIOS = 20;

/* ---------- CRUD ---------- */

export function saveScenario(
  name: string,
  state: TH4State,
  existing: ScenarioSnapshot[],
): ScenarioSnapshot[] {
  if (existing.length >= MAX_SCENARIOS) {
    throw new Error(`Maximum of ${MAX_SCENARIOS} scenarios reached.`);
  }

  const snapshot: ScenarioSnapshot = {
    id: `scenario-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    createdAt: new Date().toISOString(),
    state: structuredClone(state),
  };
  return [...existing, snapshot];
}

export function deleteScenario(
  id: string,
  existing: ScenarioSnapshot[],
): ScenarioSnapshot[] {
  return existing.filter((s) => s.id !== id);
}

/** Puts a deleted snapshot back where it was, whatever else has changed since */
export function restoreScenario(
  snapshot: ScenarioSnapshot,
  index: number,
  existing: ScenarioSnapshot[],
): ScenarioSnapshot[] {
  if (existing.some((s) => s.id === snapshot.id)) return existing;
  return [...existing.slice(0, index), snapshot, ...existing.slice(index)];
}

export function renameScenario(
  id: string,
  newName: string,
  existing: ScenarioSnapshot[],
): ScenarioSnapshot[] {
  return existing.map((s) => (s.id === id ? { ...s, name: newName } : s));
}

/**
 * The three figures of Investment A that tell one saved plan from another in
 * the list: what it starts with, its return and its length.
 *
 * A snapshot is boundary data — it may predate a slider, or have been
 * hand-edited — so each field still has a fallback, but the fallbacks are the
 * app's own defaults rather than a second copy of them written out here.
 */
export function getSnapshotPreview(snapshot: ScenarioSnapshot): {
  investmentA: string;
  returnPct: number;
  years: number;
} {
  const s = snapshot.state.sliders;
  return {
    investmentA: snapshot.state.inputs?.currentAmountA ?? "0",
    returnPct: s?.projectedGainA ?? DEFAULT_PROJECTED_GAIN,
    years: s?.yearsOfGrowthA ?? DEFAULT_YEARS_OF_GROWTH,
  };
}
