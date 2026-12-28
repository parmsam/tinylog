import { dayDate } from '../core/days';
import { clockTime, dayTitle, shortDate } from '../core/format';
import { growthSeries, growthUnits } from '../core/growth';
import { formatMomWeight, snackDays } from '../core/mom';
import type { LogEvent, Settings } from '../core/types';
import { growthChartSvg } from './growthChart';

type Prefs = Pick<Settings, 'units' | 'clock' | 'dayStartHour'> & Partial<Pick<Settings, 'growthUnits'>>;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The Trends "For mom" card: every weight as a chart and a table, and the range's snacks by day. No deltas or goals. */
export function momHtml(events: LogEvent[], lastDay: string, days: number, prefs: Prefs, now: number): string {
  const units = growthUnits(prefs);
  const points = growthSeries(events, 'momweight', now);
  const weight = points.length
    ? `<figure class="growth-fig"><figcaption>👩 Mom's weight</figcaption><div class="viz-box">${growthChartSvg(points, 'momweight', units)}</div></figure>
      <div class="table-wrap"><table class="totals mom-weight-table">
        <caption>Mom's weight</caption>
        <thead><tr><th scope="col">When</th><th scope="col">Weight</th></tr></thead>
        <tbody>${[...points]
          .reverse()
          .map((p) => `<tr><th scope="row">${shortDate(p.at)} · ${clockTime(p.at, prefs.clock)}</th><td>${formatMomWeight(p.value, units)}</td></tr>`)
          .join('')}</tbody></table></div>`
    : '<p class="hint">Add a weight with the 👩 Mom’s weight button and it shows up here over time.</p>';

  const list = snackDays(events, lastDay, days, prefs.dayStartHour, now);
  const snacks = list.length
    ? `<div class="table-wrap"><table class="totals snack-table">
        <caption>Mom's snacks, last ${days} days</caption>
        <thead><tr><th scope="col">Day</th><th scope="col">Snacks</th><th scope="col">What</th></tr></thead>
        <tbody>${list.map((d) => `<tr><th scope="row">${dayTitle(dayDate(d.day))}</th><td>${d.count}</td><td>${esc(d.names.join(', ')) || '—'}</td></tr>`).join('')}</tbody></table></div>`
    : `<p class="hint">Snacks from the last ${days} days are listed here: tap 🍎 Mom’s snacks to log one.</p>`;
  return weight + snacks;
}
