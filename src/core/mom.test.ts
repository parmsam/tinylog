import { describe, expect, it } from 'vitest';
import { momentFor } from '../companion/mood';
import { momHtml } from '../viz/momView';
import { parseBackup, toBackup } from './backup';
import { cardById } from './cards';
import { createEvent, patchEvent } from './events';
import { growthSeries, gramsFrom } from './growth';
import { hourHeatmap } from './heatmap';
import { parseLinkAction } from './linkActions';
import { toMarkdown } from './markdown';
import { formatMomWeight, momWeightIn, momWeightInRange, recentSnacks, snackDays } from './mom';
import { logCard } from './ops';
import { patterns } from './stats';
import { cardStatus, summary } from './status';

const at = (h: number, m = 0, d = 30) => new Date(2026, 8, d, h, m).getTime();
const prefs = { units: 'ml', clock: '24h', dayStartHour: 0, babyName: 'Pip' } as const;
const now = at(18);
const weight = (ts: number, grams: number) => createEvent('momweight', ts, { grams }, 0);
const snack = (ts: number, name?: string) => createEvent('snack', ts, name ? { snack: name } : undefined, 0);

describe("mom's weight", () => {
  it('shows kg or decimal pounds, and a typed value comes back the same', () => {
    expect(formatMomWeight(68_450, 'metric')).toBe('68.45 kg');
    const g = gramsFrom({ lb: 150.8 })!;
    expect(formatMomWeight(g, 'imperial')).toBe('150.8 lb');
    expect(momWeightIn(g, 'imperial')).toBe(150.8);
    // Through kg and back (flipping the unit switch in the sheet).
    expect(formatMomWeight(gramsFrom({ kg: momWeightIn(g, 'metric') })!, 'imperial')).toBe('150.8 lb');
    expect([7_000, 68_000, 680_000].map(momWeightInRange)).toEqual([false, true, false]);
  });

  it("is never mixed up with the baby's weight", () => {
    const events = [weight(at(9), 68_400), createEvent('weight', at(10), { grams: 6400 }, 0)];
    expect(growthSeries(events, 'weight').map((p) => p.value)).toEqual([6400]);
    expect(growthSeries(events, 'momweight').map((p) => p.value)).toEqual([68_400]);
    expect(cardStatus(cardById('weight'), events, '2026-09-30', now, prefs).primary).toBe('6.4 kg');
    expect(cardStatus(cardById('momweight'), events, '2026-09-30', now, prefs).primary).toBe('68.4 kg');
  });

  it('needs a number', () => {
    expect(logCard('momweight')).toMatchObject({ kind: 'noop' });
  });
});

describe("mom's snacks", () => {
  const events = [snack(at(9), 'Apple'), snack(at(15), ' apple '), snack(at(16)), snack(at(8, 0, 28), 'Toast'), patchEvent(snack(at(17), 'Gone'), { deleted: true }, 1), snack(at(23), 'Later')];

  it('lists recent ones once each, and days with snacks', () => {
    expect(recentSnacks(events, now).map((s) => s.name)).toEqual(['apple', 'Toast']);
    expect(snackDays(events, '2026-09-30', 7, 0, now)).toEqual([
      { day: '2026-09-30', count: 3, names: ['Apple', 'apple'] },
      { day: '2026-09-28', count: 1, names: ['Toast'] },
    ]);
  });

  it('shows the last one on the card, named or not', () => {
    const status = (e: typeof events, day = '2026-09-30') => cardStatus(cardById('snack'), e, day, now, prefs);
    expect(status([])).toMatchObject({ primary: 'Tap to log' });
    expect(status(events)).toMatchObject({ primary: '2h ago', secondary: '16:00 · 3 today' });
    expect(status(events.slice(0, 2))).toMatchObject({ secondary: 'apple · 15:00 · 2 today' });
    expect(status(events, '2026-09-28')).toMatchObject({ primary: '1 snack', secondary: 'Toast' });
    expect(summary(events[0], prefs)).toBe('Apple');
  });
});

describe("the parent's entries and the baby's record", () => {
  it("stay out of the baby's Markdown", () => {
    const md = toMarkdown([weight(at(9), 68_400), snack(at(10), 'Apple')], {}, '2026-09-30', '2026-09-30', prefs, now);
    expect(md).toContain('_Nothing logged._');
    expect(md).not.toMatch(/Apple|68\.4|snack/i);
  });

  it("don't count as the start of the baby's log, which would dilute the averages", () => {
    const feeds = [27, 28, 29].map((d) => createEvent('feed', at(9, 0, d), { method: 'breast' }, 0));
    const old = weight(at(9, 0, 10), 70_000);
    expect(patterns([old, ...feeds], '2026-09-30', 28, 0, now)).toEqual(patterns(feeds, '2026-09-30', 28, 0, now));
    expect(hourHeatmap([old, ...feeds], '2026-09-30', 28, 0, now).days).toBe(hourHeatmap(feeds, '2026-09-30', 28, 0, now).days);
  });

  it('survive an export and import', () => {
    const events = [weight(at(9), 68_400), snack(at(10), 'Apple')];
    const back = parseBackup(JSON.stringify(toBackup({ events, notes: [] }, now)));
    expect(back.skipped).toBe(0);
    expect(back.events).toEqual(events);
  });
});

describe('links', () => {
  const p = (s: string) => parseLinkAction(s, now);
  it('take a weight and an optional snack name', () => {
    expect(p('?do=log&what=mom-weight&kg=68.4')).toMatchObject({ card: 'momweight', detail: { grams: 68_400 } });
    expect(p('?do=log&what=my+weight&lb=150.8')).toMatchObject({ card: 'momweight' });
    expect(p('?do=log&what=mom-weight&lb=150&oz=8')).toEqual({ kind: 'log', card: 'momweight', detail: { grams: gramsFrom({ lb: 150.5 }) }, minutesAgo: 0 });
    expect(p('?do=log&what=mom-weight')).toMatchObject({ kind: 'invalid', reason: expect.stringContaining('say the weight') });
    expect(p('?do=log&what=mom-weight&kg=6.8')).toMatchObject({ kind: 'invalid', reason: expect.stringContaining('30–300') });
    expect(p('?do=log&what=snack&name=Apple')).toEqual({ kind: 'log', card: 'snack', detail: { snack: 'Apple' }, minutesAgo: 0 });
    expect(p('?do=log&what=snack')).toEqual({ kind: 'log', card: 'snack', detail: {}, minutesAgo: 0 });
    expect(p('?do=log&what=snack&dose=2')).toMatchObject({ kind: 'invalid' });
    expect(p('?do=log&what=wet&name=Apple')).toMatchObject({ kind: 'invalid' });
  });
});

describe('Trends and the companion', () => {
  it('charts the weights, lists the snacks by day and escapes names', () => {
    const html = momHtml([weight(at(9, 0, 20), 69_000), weight(at(9), 68_400), snack(at(10), '<b>Apple</b>')], '2026-09-30', 7, prefs, now);
    expect(html.match(/gc-mark/g)).toHaveLength(2);
    expect(html).toContain('68.4 kg');
    expect(html).not.toContain('<b>Apple');
    expect(momHtml([], '2026-09-30', 7, prefs, now)).not.toContain('<table');
  });

  it('says the same kind of thing whatever the weight', () => {
    const note = (g: number) => {
      const e = weight(at(9), g);
      return momentFor([e], 'momweight', 'log', e, now, { dayStartHour: 0, name: 'Pip', buddy: 'Puff' })!.note;
    };
    expect(note(50_000)).toBe(note(120_000));
  });
});
