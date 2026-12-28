import { addDays, dayRange } from './days';
import { G_PER_OZ } from './growth';
import type { GrowthUnits, LogEvent } from './types';

/**
 * The mother's own entries: her weight (`momweight`) and snacks (`snack`). Like the mood check-ins,
 * they're hers and not the baby's, so they stay out of the baby's Markdown, totals and patterns.
 * Descriptive only: no goals, calories, change-since-last or advice.
 */

/** Plausible adult weights, to catch typos. */
export const MOM_WEIGHT_RANGE_G: readonly [number, number] = [30_000, 300_000];
export const momWeightInRange = (g: number) => g >= MOM_WEIGHT_RANGE_G[0] && g <= MOM_WEIGHT_RANGE_G[1];

const G_PER_LB = G_PER_OZ * 16;

/** The number to show in the sheet's field: two decimals, so switching units doesn't drift. */
export const momWeightIn = (g: number, units: GrowthUnits) => Math.round((units === 'imperial' ? g / G_PER_LB : g / 1000) * 100) / 100;

/** "68.45 kg" or "150.9 lb": decimal pounds, as adult scales show them (not lb + oz). */
export function formatMomWeight(g: number, units: GrowthUnits): string {
  return units === 'imperial' ? `${Math.round((g / G_PER_LB) * 10) / 10} lb` : `${momWeightIn(g, 'metric')} kg`;
}

export const MAX_SNACK = 60;

/** Trimmed, single-spaced, capped; '' when there's nothing. */
export function cleanSnack(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_SNACK);
}

/** Named snacks, each once (ignoring case, as last written), most recent first. */
export function recentSnacks(events: readonly LogEvent[], now: number, limit = 6): { name: string; at: number }[] {
  const byName = new Map<string, { name: string; at: number }>();
  for (const e of events) {
    if (e.deleted || e.type !== 'snack' || e.at > now) continue;
    const name = cleanSnack(e.detail?.snack);
    if (!name) continue;
    const seen = byName.get(name.toLowerCase());
    if (!seen || e.at > seen.at) byName.set(name.toLowerCase(), { name, at: e.at });
  }
  return [...byName.values()].sort((a, b) => b.at - a.at).slice(0, limit);
}

export interface SnackDay {
  day: string;
  count: number;
  /** What was named, in the order eaten; unnamed snacks only count. */
  names: string[];
}

/** Days with snacks among the last `days`, newest first. */
export function snackDays(events: readonly LogEvent[], lastDay: string, days: number, dayStartHour: number, now: number): SnackDay[] {
  const snacks = events.filter((e) => !e.deleted && e.type === 'snack' && e.at <= now).sort((a, b) => a.at - b.at);
  const out: SnackDay[] = [];
  for (let i = 0; i < days; i++) {
    const day = addDays(lastDay, -i);
    const [start, end] = dayRange(day, dayStartHour);
    const list = snacks.filter((e) => e.at >= start && e.at < end);
    if (list.length) out.push({ day, count: list.length, names: list.map((e) => cleanSnack(e.detail?.snack)).filter(Boolean) });
  }
  return out;
}
