import type { Detail, EventType, LogEvent } from './types';

/** A home-screen card: one tappable thing to log. Several cards can share an event type (wet/dirty, nap/night). */
export interface CardDef {
  id: CardId;
  label: string;
  emoji: string;
  type: EventType;
  /** Detail a new event from this card starts with. */
  preset?: Detail;
  timed: boolean;
  /** Tapping opens the sheet instead of logging straight away. */
  sheetFirst?: boolean;
  /** Does an event belong to this card? */
  matches(e: LogEvent): boolean;
  key: string;
  /** A small pill next to the label, e.g. "For you" on the parent's own card. */
  tag?: string;
  /** Starts hidden on the home screen (once per phone; Settings → Buttons turns it on). */
  offByDefault?: boolean;
}

export type CardId = 'feed' | 'wet' | 'dirty' | 'nap' | 'night' | 'tummy' | 'pump' | 'fussy' | 'spitup' | 'bath' | 'books' | 'music' | 'doctor' | 'weight' | 'height' | 'mood' | 'med' | 'vaccine' | 'temp' | 'momweight' | 'snack';

const of = (type: EventType) => (e: LogEvent) => e.type === type;

export const CARDS: readonly CardDef[] = [
  { id: 'feed', label: 'Feed', emoji: '🍼', type: 'feed', timed: false, matches: of('feed'), key: 'f' },
  {
    id: 'wet',
    label: 'Wet',
    emoji: '💧',
    type: 'diaper',
    preset: { diaper: 'wet' },
    timed: false,
    matches: (e) => e.type === 'diaper' && e.detail?.diaper !== 'dirty',
    key: 'w',
  },
  {
    id: 'dirty',
    label: 'Dirty',
    emoji: '💩',
    type: 'diaper',
    preset: { diaper: 'dirty' },
    timed: false,
    matches: (e) => e.type === 'diaper' && (e.detail?.diaper === 'dirty' || e.detail?.diaper === 'both'),
    key: 'd',
  },
  {
    id: 'nap',
    label: 'Nap',
    emoji: '😴',
    type: 'sleep',
    preset: { sleep: 'nap' },
    timed: true,
    matches: (e) => e.type === 'sleep' && e.detail?.sleep !== 'night',
    key: 'n',
  },
  {
    id: 'night',
    label: 'Night sleep',
    emoji: '🌙',
    type: 'sleep',
    preset: { sleep: 'night' },
    timed: true,
    matches: (e) => e.type === 'sleep' && e.detail?.sleep === 'night',
    key: 's',
  },
  { id: 'tummy', label: 'Tummy time', emoji: '🤸', type: 'tummy', timed: true, matches: of('tummy'), key: 't' },
  { id: 'pump', label: 'Pump', emoji: '🫗', type: 'pump', timed: true, matches: of('pump'), key: 'p' },
  { id: 'fussy', label: 'Fussy', emoji: '😣', type: 'fussy', timed: true, matches: of('fussy'), key: 'c' },
  { id: 'spitup', label: 'Spit-up', emoji: '🫧', type: 'spitup', timed: false, matches: of('spitup'), key: 'x' },
  { id: 'bath', label: 'Bath', emoji: '🛁', type: 'bath', timed: false, matches: of('bath'), key: 'b' },
  { id: 'books', label: 'Books', emoji: '📚', type: 'book', timed: false, matches: of('book'), key: 'l' },
  { id: 'music', label: 'Music', emoji: '🎵', type: 'music', timed: false, matches: of('music'), key: 'j', offByDefault: true },
  { id: 'doctor', label: 'Doctor', emoji: '🩺', type: 'doctor', timed: false, sheetFirst: true, matches: of('doctor'), key: 'o' },
  // Medicines and vitamins: tapping opens the sheet to pick or name one (recent ones are a tap away).
  { id: 'med', label: 'Medicine', emoji: '💊', type: 'med', timed: false, sheetFirst: true, matches: of('med'), key: 'v' },
  // Vaccines: tapping opens the sheet to tick which ones (any number per visit, or none named). Rare, so off by default.
  { id: 'vaccine', label: 'Vaccines', emoji: '💉', type: 'vaccine', timed: false, sheetFirst: true, matches: of('vaccine'), key: 'z', offByDefault: true },
  // Measurements: tapping opens the sheet, since they need a number.
  { id: 'temp', label: 'Temperature', emoji: '🌡️', type: 'temp', timed: false, sheetFirst: true, matches: of('temp'), key: 'y' },
  { id: 'weight', label: 'Weight', emoji: '⚖️', type: 'weight', timed: false, sheetFirst: true, matches: of('weight'), key: 'e' },
  { id: 'height', label: 'Height', emoji: '📏', type: 'height', timed: false, sheetFirst: true, matches: of('height'), key: 'h' },
  // The parent's own check-in (postpartum mood), not the baby's: the label and a "For you" tag say so.
  { id: 'mood', label: 'Parent mood', emoji: '🌷', type: 'mood', timed: false, sheetFirst: true, matches: of('mood'), key: 'i', tag: 'For you' },
  // The mother's own weight and snacks. A snack is one tap; hold (or Details) to say what it was.
  { id: 'momweight', label: "Mom's weight", emoji: '👩', type: 'momweight', timed: false, sheetFirst: true, matches: of('momweight'), key: '1', tag: 'For you' },
  { id: 'snack', label: "Mom's snacks", emoji: '🍎', type: 'snack', timed: false, matches: of('snack'), key: 'q', tag: 'For you' },
];

const PARENT_TYPES: ReadonlySet<EventType> = new Set(['mood', 'momweight', 'snack']);
/** The parent's own entries: kept out of the baby's Markdown, and they don't count as the start of the baby's log. */
export const isParentEvent = (e: LogEvent) => PARENT_TYPES.has(e.type);

/**
 * The cards in the order the home screen shows them: the saved order, with unknown ids dropped. A card
 * missing from it (new in an update) goes right after the card it follows by default, so it lands
 * near its neighbours instead of at the end.
 */
export function orderCards(order: readonly string[]): CardDef[] {
  const out = order.map((id) => CARDS.find((c) => c.id === id)).filter((c, i, all): c is CardDef => !!c && all.indexOf(c) === i);
  CARDS.forEach((card, i) => {
    if (out.includes(card)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const k = out.indexOf(CARDS[j]);
      if (k >= 0) {
        at = k + 1;
        break;
      }
    }
    out.splice(at, 0, card);
  });
  return out;
}

export const cardById = (id: CardId) => CARDS.find((c) => c.id === id)!;

/** The card an event is shown under (for its emoji, label and color). */
export function cardFor(e: LogEvent): CardDef | undefined {
  if (e.type === 'diaper') return cardById(e.detail?.diaper === 'wet' || !e.detail?.diaper ? 'wet' : 'dirty');
  return CARDS.find((c) => c.matches(e));
}

/** Most recent event for a card that has started by `now` (future doctor visits don't count). */
export function lastFor(events: LogEvent[], card: CardDef, now: number): LogEvent | undefined {
  let best: LogEvent | undefined;
  for (const e of events) {
    if (e.deleted || e.at > now || !card.matches(e)) continue;
    if (!best || e.at > best.at) best = e;
  }
  return best;
}

export function ongoingFor(events: LogEvent[], card: CardDef): LogEvent | undefined {
  return events.find((e) => !e.deleted && card.matches(e) && e.endAt === undefined && card.timed);
}

export function nextUpcoming(events: LogEvent[], card: CardDef, now: number): LogEvent | undefined {
  let best: LogEvent | undefined;
  for (const e of events) {
    if (e.deleted || e.at <= now || !card.matches(e)) continue;
    if (!best || e.at < best.at) best = e;
  }
  return best;
}

/** Detail for a one-tap feed: same method as last time, and the other breast. */
export function feedDefaults(events: LogEvent[], now: number): Detail {
  const last = lastFor(events, cardById('feed'), now);
  if (!last?.detail?.method || last.detail.method === 'breast') {
    const side = last?.detail?.side;
    return { method: 'breast', side: side === 'L' ? 'R' : side === 'R' ? 'L' : undefined };
  }
  return { method: 'bottle', milk: last.detail.milk };
}

/** Most recent end of any sleep, for "awake for …". */
export function lastWake(events: LogEvent[], now: number): number | undefined {
  let best: number | undefined;
  for (const e of events) {
    if (e.deleted || e.type !== 'sleep' || e.endAt === undefined || e.endAt > now) continue;
    if (best === undefined || e.endAt > best) best = e.endAt;
  }
  return best;
}
