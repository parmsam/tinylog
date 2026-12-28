import { lastFor, lastWake, nextUpcoming, ongoingFor, type CardDef } from './cards';
import { dayKey, dayRange, overlap } from './days';
import { ago, amount, clockTime, duration, shortDate, stopwatch, until } from './format';
import { formatHeight, formatWeight, growthUnits } from './growth';
import { medKey, medSummary } from './meds';
import { cleanSnack, formatMomWeight } from './mom';
import { diaperKind, poopSummary } from './poop';
import { parseVaccines, vaccineSummary } from './vaccines';
import { tempSummary, tempUnit } from './temperature';
import { moodInfo, moodSummary } from './wellbeing';
import { SLEEP_PLACES, type LogEvent, type Settings } from './types';

type Prefs = Pick<Settings, 'units' | 'clock' | 'dayStartHour'> & Partial<Pick<Settings, 'growthUnits' | 'tempUnit'>>;
/** Units for summaries (growth units fall back to matching the volume unit). */
export type SummaryPrefs = Pick<Settings, 'units'> & Partial<Pick<Settings, 'growthUnits' | 'tempUnit'>>;

const SIDE = { L: 'L', R: 'R', both: 'both sides' } as const;

/** Total breastfeeding minutes for a feed: the per-side lengths, or the single total. */
export function feedMinutes(d: { minL?: number; minR?: number; min?: number } | undefined): number {
  if (!d) return 0;
  return (d.minL ?? 0) + (d.minR ?? 0) || (d.min ?? 0);
}

/** One-line description of an event's details, e.g. "Bottle · 90 ml · formula". */
export function summary(e: LogEvent, prefs: SummaryPrefs): string {
  const d = e.detail ?? {};
  const bits: string[] = [];
  switch (e.type) {
    case 'feed':
      if (d.method === 'bottle') {
        bits.push('Bottle');
        if (d.amount) bits.push(amount(d.amount, prefs.units));
        if (d.milk) bits.push(d.milk === 'formula' ? 'formula' : 'breast milk');
      } else {
        bits.push('Breast');
        // "Breast · L 12m · R 8m", or "Breast · both · 20m" with a single length.
        if (d.minL || d.minR) {
          if (d.minL) bits.push(`L ${d.minL}m`);
          if (d.minR) bits.push(`R ${d.minR}m`);
        } else if (d.side) bits.push(SIDE[d.side]);
        if (d.min && !(d.minL || d.minR)) bits.push(`${d.min}m`);
      }
      break;
    case 'diaper':
      bits.push(diaperKind(d));
      if (poopSummary(d)) bits.push(poopSummary(d));
      break;
    case 'sleep': {
      const place = SLEEP_PLACES.find(([id]) => id === d.where);
      if (place) bits.push(place[1]);
      break;
    }
    case 'pump':
      if (d.side) bits.push(SIDE[d.side]);
      if (d.amount) bits.push(amount(d.amount, prefs.units));
      break;
    case 'weight':
      if (d.grams) bits.push(formatWeight(d.grams, growthUnits(prefs)));
      break;
    case 'momweight':
      if (d.grams) bits.push(formatMomWeight(d.grams, growthUnits(prefs)));
      break;
    case 'snack':
      if (cleanSnack(d.snack)) bits.push(cleanSnack(d.snack));
      break;
    case 'height':
      if (d.cm) bits.push(formatHeight(d.cm, growthUnits(prefs)));
      break;
    case 'mood': {
      const m = moodSummary(d.mood, d.feelings);
      if (m) bits.push(m);
      break;
    }
    case 'med': {
      const m = medSummary(d);
      if (m) bits.push(m);
      break;
    }
    case 'vaccine':
      bits.push(vaccineSummary(d.vaccines));
      break;
    case 'temp': {
      const s = tempSummary(d, tempUnit(prefs));
      if (s) bits.push(s);
      break;
    }
  }
  return bits.join(' · ');
}

/** An entry's title: the card's label, or the diaper's kind ("Wet + dirty diaper"). */
export function entryLabel(e: LogEvent, card: CardDef): string {
  return e.type === 'diaper' ? `${diaperKind(e.detail)} diaper` : card.label;
}

/** The summary to show beside `entryLabel` (a diaper's kind is already in its title). */
export function entrySummary(e: LogEvent, prefs: SummaryPrefs): string {
  return e.type === 'diaper' ? poopSummary(e.detail) : summary(e, prefs);
}

export interface CardStatus {
  primary: string;
  secondary: string;
  ongoing: boolean;
}

/** Events that started within a day. */
function startedIn(events: LogEvent[], card: CardDef, start: number, end: number) {
  return events.filter((e) => !e.deleted && card.matches(e) && e.at >= start && e.at < end);
}

function totalIn(events: LogEvent[], card: CardDef, start: number, end: number, now: number) {
  return events.filter((e) => !e.deleted && card.matches(e)).reduce((ms, e) => ms + overlap(e, start, end, now), 0);
}

function sumAmount(events: LogEvent[]) {
  return events.reduce((ml, e) => ml + (e.detail?.amount ?? 0), 0);
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** What a card shows. Today it's "when did we last…"; on a past day it's that day's totals. */
export function cardStatus(card: CardDef, events: LogEvent[], day: string, now: number, prefs: Prefs): CardStatus {
  const [start, end] = dayRange(day, prefs.dayStartHour);
  const isToday = dayKey(now, prefs.dayStartHour) === day;
  const inDay = startedIn(events, card, start, end);
  const t = (ts: number) => clockTime(ts, prefs.clock);

  if (!isToday) return pastStatus(card, events, inDay, start, end, now, prefs);

  const on = card.timed ? ongoingFor(events, card) : undefined;
  if (on) {
    const elapsed = now - on.at;
    const primary = card.type === 'sleep' ? `asleep ${duration(elapsed)}` : stopwatch(elapsed);
    return { primary, secondary: `since ${t(on.at)} · tap to stop`, ongoing: true };
  }

  const last = lastFor(events, card, now);
  switch (card.id) {
    case 'feed': {
      if (!last) return { primary: 'Tap to log', secondary: 'hold for bottle or side', ongoing: false };
      const side = last.detail?.method !== 'bottle' ? last.detail?.side : undefined;
      const next = side === 'L' ? ' · next R' : side === 'R' ? ' · next L' : '';
      return { primary: ago(last.at, now), secondary: `${t(last.at)} · ${summary(last, prefs)}${next}`, ongoing: false };
    }
    case 'wet':
    case 'dirty':
      if (!last) return { primary: 'Tap to log', secondary: '', ongoing: false };
      return { primary: ago(last.at, now), secondary: `${t(last.at)} · ${inDay.length} today`, ongoing: false };
    case 'nap': {
      const wake = lastWake(events, now);
      const napTotal = totalIn(events, card, start, end, now);
      const secondary = inDay.length ? `${plural(inDay.length, 'nap')} · ${duration(napTotal)} today` : wake !== undefined ? 'tap to start' : '';
      return { primary: wake !== undefined ? `awake ${duration(now - wake)}` : 'Tap to start', secondary, ongoing: false };
    }
    case 'night':
      if (!last || last.endAt === undefined) return { primary: 'Tap at bedtime', secondary: '', ongoing: false };
      return {
        primary: duration(last.endAt - last.at),
        secondary: `last night · woke ${t(last.endAt)}`,
        ongoing: false,
      };
    case 'tummy': {
      const total = totalIn(events, card, start, end, now);
      return {
        primary: total ? `${duration(total)} today` : 'None yet today',
        secondary: last ? `last ${ago(last.endAt ?? last.at, now)}` : 'tap to start',
        ongoing: false,
      };
    }
    case 'pump': {
      if (!last) return { primary: 'Tap to start', secondary: '', ongoing: false };
      const ml = sumAmount(inDay);
      const info = summary(last, prefs);
      return {
        primary: ago(last.endAt ?? last.at, now),
        secondary: [info, ml ? `${amount(ml, prefs.units)} today` : ''].filter(Boolean).join(' · '),
        ongoing: false,
      };
    }
    case 'fussy': {
      const total = totalIn(events, card, start, end, now);
      if (!last) return { primary: 'Tap when fussy', secondary: 'tap again when settled', ongoing: false };
      return {
        primary: ago(last.endAt ?? last.at, now),
        secondary: total ? `${duration(total)} today` : `last ${duration((last.endAt ?? last.at) - last.at)}`,
        ongoing: false,
      };
    }
    case 'spitup':
    case 'books':
    case 'music':
      if (!last) return { primary: 'Tap to log', secondary: card.id === 'books' ? 'one tap per book' : card.id === 'music' ? 'one tap per song' : '', ongoing: false };
      return { primary: ago(last.at, now), secondary: `${t(last.at)} · ${inDay.length} today`, ongoing: false };
    case 'bath':
      return last ? { primary: ago(last.at, now), secondary: t(last.at), ongoing: false } : { primary: 'Tap to log', secondary: '', ongoing: false };
    case 'doctor': {
      const next = nextUpcoming(events, card, now);
      if (next) return { primary: until(next.at, now), secondary: next.detail?.note || shortDate(next.at), ongoing: false };
      if (last) return { primary: `last ${shortDate(last.at)}`, secondary: last.detail?.note ?? '', ongoing: false };
      return { primary: 'Add a visit', secondary: '', ongoing: false };
    }
    case 'weight':
    case 'momweight':
    case 'height': {
      // The latest measurement and when it was taken. No change-since-last: deltas read as judgments.
      if (!last) return { primary: card.id === 'height' ? 'Add a height' : 'Add a weight', secondary: '', ongoing: false };
      return { primary: summary(last, prefs) || '—', secondary: `${shortDate(last.at)} · ${ago(last.at, now)}`, ongoing: false };
    }
    case 'snack': {
      if (!last) return { primary: 'Tap to log', secondary: 'hold to say what', ongoing: false };
      const n = inDay.filter((e) => e.at <= now).length;
      return { primary: ago(last.at, now), secondary: [summary(last, prefs), t(last.at), n ? `${n} today` : ''].filter(Boolean).join(' · '), ongoing: false };
    }
    case 'mood': {
      // Today's latest check-in; an earlier day's mood isn't carried onto today's card.
      const latest = inDay.filter((e) => e.at <= now).reduce<LogEvent | undefined>((a, b) => (!a || b.at > a.at ? b : a), undefined);
      const m = moodInfo(latest?.detail?.mood);
      if (!latest || !m) return { primary: 'How are you?', secondary: last ? `last check-in ${shortDate(last.at)}` : 'tap to check in', ongoing: false };
      return { primary: `${m.emoji} ${m.label}`, secondary: `${t(latest.at)}${inDay.length > 1 ? ` · ${inDay.length} today` : ''}`, ongoing: false };
    }
    case 'med': {
      // When the last medicine was given, and what. Never a "next dose": that's for the doctor or the label.
      if (!last) return { primary: 'Add a medicine', secondary: 'or a vitamin', ongoing: false };
      const name = medSummary({ med: last.detail?.med }) || 'Medicine';
      const n = inDay.filter((e) => e.at <= now).length;
      return { primary: ago(last.at, now), secondary: `${name} · ${t(last.at)}${n > 1 ? ` · ${n} today` : ''}`, ongoing: false };
    }
    case 'vaccine': {
      // The last vaccines given and when. Never what's due next: that's for the baby's doctor.
      if (!last) return { primary: 'Add vaccines', secondary: 'a record of shots given', ongoing: false };
      return { primary: `last ${shortDate(last.at)}`, secondary: vaccineSummary(last.detail?.vaccines), ongoing: false };
    }
    case 'temp': {
      // The latest reading as it was taken. No labels or thresholds: that's for the doctor.
      if (!last) return { primary: 'Add a reading', secondary: '', ongoing: false };
      const n = inDay.filter((e) => e.at <= now).length;
      return { primary: summary(last, prefs) || '—', secondary: `${ago(last.at, now)} · ${t(last.at)}${n > 1 ? ` · ${n} today` : ''}`, ongoing: false };
    }
  }
}

function pastStatus(
  card: CardDef,
  events: LogEvent[],
  inDay: LogEvent[],
  start: number,
  end: number,
  now: number,
  prefs: Prefs,
): CardStatus {
  const n = inDay.length;
  const none = { primary: '—', secondary: 'tap to add', ongoing: false };
  switch (card.id) {
    case 'feed': {
      if (!n) return none;
      const ml = sumAmount(inDay.filter((e) => e.detail?.method === 'bottle'));
      return { primary: plural(n, 'feed'), secondary: ml ? `${amount(ml, prefs.units)} by bottle` : '', ongoing: false };
    }
    case 'wet':
    case 'dirty':
      return n ? { primary: plural(n, 'diaper'), secondary: '', ongoing: false } : none;
    case 'nap':
    case 'night':
    case 'tummy':
    case 'fussy': {
      const total = totalIn(events, card, start, end, now);
      if (!total && !n) return none;
      const secondary = card.id === 'nap' ? plural(n, 'nap') : card.id === 'fussy' ? plural(n, 'spell') : '';
      return { primary: duration(total), secondary, ongoing: false };
    }
    case 'pump': {
      if (!n) return none;
      const ml = sumAmount(inDay);
      return { primary: plural(n, 'session'), secondary: ml ? amount(ml, prefs.units) : '', ongoing: false };
    }
    case 'spitup':
      return n ? { primary: plural(n, 'spit-up'), secondary: '', ongoing: false } : none;
    case 'books':
      return n ? { primary: plural(n, 'book'), secondary: '', ongoing: false } : none;
    case 'music':
      return n ? { primary: plural(n, 'song'), secondary: '', ongoing: false } : none;
    case 'bath':
      return n ? { primary: 'Bath ✓', secondary: '', ongoing: false } : none;
    case 'doctor':
      return n ? { primary: plural(n, 'visit'), secondary: inDay[0].detail?.note ?? '', ongoing: false } : none;
    case 'weight':
    case 'momweight':
    case 'height': {
      if (!n) return none;
      const latest = inDay.reduce((a, b) => (b.at > a.at ? b : a));
      return { primary: summary(latest, prefs) || '—', secondary: n > 1 ? `${n} measurements` : '', ongoing: false };
    }
    case 'snack':
      return n ? { primary: plural(n, 'snack'), secondary: inDay.map((e) => summary(e, prefs)).filter(Boolean).join(', '), ongoing: false } : none;
    case 'mood': {
      if (!n) return none;
      const m = moodInfo(inDay.reduce((a, b) => (b.at > a.at ? b : a)).detail?.mood);
      return { primary: m ? `${m.emoji} ${m.label}` : '—', secondary: n > 1 ? plural(n, 'check-in') : '', ongoing: false };
    }
    case 'med': {
      if (!n) return none;
      const names = [...new Map(inDay.map((e) => [medKey(e.detail?.med ?? ''), medSummary({ med: e.detail?.med })])).values()].filter(Boolean);
      return { primary: plural(n, 'dose'), secondary: names.join(', '), ongoing: false };
    }
    case 'vaccine': {
      if (!n) return none;
      const names = parseVaccines(inDay.flatMap((e) => e.detail?.vaccines ?? []), Infinity);
      return { primary: names.length ? plural(names.length, 'vaccine') : 'Vaccines', secondary: names.join(', '), ongoing: false };
    }
    case 'temp': {
      if (!n) return none;
      const latest = inDay.reduce((a, b) => (b.at > a.at ? b : a));
      return { primary: summary(latest, prefs) || '—', secondary: n > 1 ? plural(n, 'reading') : '', ongoing: false };
    }
  }
}
