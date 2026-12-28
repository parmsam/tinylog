export type EventType = 'feed' | 'diaper' | 'sleep' | 'tummy' | 'pump' | 'fussy' | 'spitup' | 'bath' | 'book' | 'music' | 'doctor' | 'weight' | 'height' | 'mood' | 'med' | 'vaccine' | 'temp' | 'momweight' | 'snack' | 'note';

export type Side = 'L' | 'R' | 'both';

/** Where a sleep happened ('contact' = held, on someone). */
export type SleepPlace = 'bassinet' | 'crib' | 'contact' | 'stroller' | 'car';
export const SLEEP_PLACES: [SleepPlace, string][] = [
  ['bassinet', 'Bassinet'],
  ['crib', 'Crib'],
  ['contact', 'Held'],
  ['stroller', 'Stroller'],
  ['car', 'Car'],
];

/** Body temperature unit, and where a reading was taken. */
export type TempUnit = 'C' | 'F';
export type TempSite = 'forehead' | 'ear' | 'armpit' | 'rectal' | 'mouth';

/** A dirty diaper's color and how much there was (both optional). */
export type PoopColor = 'yellow' | 'orange' | 'green' | 'brown' | 'black' | 'red' | 'white';
export type PoopAmount = 'small' | 'medium' | 'large';

/** Unit of a medicine dose. */
export type DoseUnit = 'ml' | 'drops' | 'mg';

export type MoodLevel = 1 | 2 | 3 | 4 | 5;
export type Feeling = 'calm' | 'hopeful' | 'connected' | 'anxious' | 'tearful' | 'irritable' | 'overwhelmed' | 'numb' | 'lonely';

/** Optional detail. Nothing here is ever required to log an event. */
export interface Detail {
  method?: 'breast' | 'bottle'; // feed
  side?: Side; // breast feed, pump
  milk?: 'breast' | 'formula'; // bottle
  amount?: number; // ml (bottle, pump); displayed in the user's unit
  /** Breastfeeding length in minutes: per side, or one total (e.g. when both sides weren't timed separately). */
  minL?: number;
  minR?: number;
  min?: number;
  diaper?: 'wet' | 'dirty' | 'both';
  /** Dirty (or wet + dirty) diaper: what it looked like, optional. */
  poopColor?: PoopColor;
  poopAmount?: PoopAmount;
  sleep?: 'nap' | 'night';
  where?: SleepPlace; // sleep
  /** Weight in grams, the baby's or the mother's (0.1 g steps, so lb/oz round-trip); displayed in the user's growth units. */
  grams?: number;
  /** Height (length) in cm (0.01 cm steps, so inches round-trip). */
  cm?: number;
  /** A parent's mood check-in: 1 (very low) to 5 (great). */
  mood?: MoodLevel;
  /** Mood check-in: any feelings picked, optional. */
  feelings?: Feeling[];
  /** Medicine or vitamin given (free text, e.g. "Vitamin D"). */
  med?: string;
  /** Medicine: the dose, optional, in `doseUnit`. */
  dose?: number;
  doseUnit?: DoseUnit;
  /** Vaccines given at one visit (free text, e.g. "DTaP"); none named is fine. */
  vaccines?: string[];
  /** Body temperature in °C (to 0.01, so °F readings round-trip), and optionally where it was taken. */
  tempC?: number;
  tempSite?: TempSite;
  /** The mother's snack: what it was (free text), optional. */
  snack?: string;
  note?: string;
}

export interface LogEvent {
  id: string;
  type: EventType;
  /** Start time, epoch ms. */
  at: number;
  /** End time for timed events; undefined while one is still going. */
  endAt?: number;
  detail?: Detail;
  createdAt: number;
  /** Newest wins when merging two phones' exports. */
  updatedAt: number;
  /** Soft delete, so undo and merging work. */
  deleted?: boolean;
}

export interface DayNote {
  /** Local day key, YYYY-MM-DD. */
  day: string;
  text: string;
  updatedAt: number;
}

export interface LogData {
  events: LogEvent[];
  notes: DayNote[];
}

export type Units = 'ml' | 'oz';
/** Weight and height: kg + cm, or lb/oz + inches. */
export type GrowthUnits = 'metric' | 'imperial';
export type ClockFormat = 'auto' | '12h' | '24h';
export type ThemeChoice = 'auto' | 'day' | 'dusk' | 'night';
export type GridMarks = 'dots' | 'checks' | 'crosses';
export type CompanionChoice = 'puff' | 'sadie' | 'moon' | 'bunny' | 'duck' | 'peanut' | 'star' | 'unicorn' | 'bee' | 'random' | 'off';
/** Things a companion can wear, unlocked at coin milestones (see companion/rewards.ts). */
export type AccessoryId = 'bowtie' | 'partyhat' | 'flowers' | 'crown' | 'rainbow';
export type Background = 'glow' | 'none' | 'sky' | 'fireflies' | 'bubbles' | 'mobile' | 'snow';

export interface Settings {
  babyName: string;
  units: Units;
  growthUnits: GrowthUnits;
  /** Body temperature: °C or °F. */
  tempUnit: TempUnit;
  clock: ClockFormat;
  /** Hour (0–23) a "day" starts at, for day views and daily totals. */
  dayStartHour: number;
  theme: ThemeChoice;
  lastBackupAt: number | null;
  /** New-entry count at which the backup reminder was last put off ("Not now"); 0 after a backup. */
  backupSnoozedAt: number;
  /** When the every-few-days backup reminder was last put off ("Not now"); it waits a day. 0 after a backup. */
  backupLaterAt: number;
  /** Remind to back up after this many days without one; 0 = only the every-50-entries reminder. */
  backupEveryDays: number;
  /** One-time tips already dismissed ("Show tips again" clears this). */
  tipsSeen: string[];
  /** How the day grid marks feeds and diapers. */
  gridMarks: GridMarks;
  /** Taps buzz (Android vibration, iOS switch haptics). */
  haptics: boolean;
  /** The little companion under the date, 'random' for a different one each day, or 'off'. */
  companion: CompanionChoice;
  /** What the companion is wearing (one per slot); only unlocked ones show. */
  accessories: AccessoryId[];
  /** Page background: soft glow (default), three.js night sky, or plain. */
  background: Background;
  /** Home-screen buttons turned off in Settings (card ids). Their entries, links and keys still work. */
  hiddenCards: string[];
  /** Home-screen button order (card ids), set by arranging them; empty = the default order. */
  cardOrder: string[];
  /** Off-by-default cards already hidden once on this phone, so turning one on in Settings sticks. */
  cardsOffered: string[];
  /** A short branded splash while the app opens. */
  splash: boolean;
  /** Ask before deleting an entry (sheet Delete or swiping a log row). */
  confirmDeletes: boolean;
}
