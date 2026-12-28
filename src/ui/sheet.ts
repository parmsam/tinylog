import { CARDS, cardById, cardFor, lastFor, type CardDef, type CardId } from '../core/cards';
import { createEvent } from '../core/events';
import { ago, fromLocalInput, fromMl, toLocalInput, toMl } from '../core/format';
import { cmFrom, CM_PER_IN, formatHeight, formatWeight, gramsFrom, growthUnits, heightInRange, toLbOz, weightInRange } from '../core/growth';
import { cleanMedName, DOSE_UNITS, formatDose, MAX_MED_NAME, parseDose, recentMeds } from '../core/meds';
import { cleanSnack, formatMomWeight, MAX_SNACK, momWeightIn, momWeightInRange, recentSnacks } from '../core/mom';
import { formatTemp, parseTempSite, TEMP_SITES, tempFrom, tempIn, tempInRange, tempUnit } from '../core/temperature';
import { parsePoopAmount, parsePoopColor, POOP_AMOUNTS, POOP_COLORS } from '../core/poop';
import { MAX_VACCINE_NAME, parseVaccines, vaccineOptions } from '../core/vaccines';
import { addEvent, app, deleteEvent, getEvent, revertTo, settings, updateEvent } from '../core/log';
import { SLEEP_PLACES, type Detail, type DoseUnit, type Feeling, type GrowthUnits, type LogEvent, type TempUnit, type Units } from '../core/types';
import { FEELINGS, MOODS, parseMood } from '../core/wellbeing';
import { supportHtml } from '../viz/moodChart';
import { toast } from './toast';
import { companionReact } from './companion';
import { requestPersistence } from './persist';
import { removeEntry } from './removeEntry';

export interface SheetOpts {
  /** Edit this event. */
  event?: LogEvent;
  /** Or start a new one from this card. */
  cardId?: CardId;
  at?: number;
  detail?: Detail;
  /** New timed entry that's still going (today). */
  ongoing?: boolean;
}

interface Draft {
  cardId: CardId;
  at: string;
  endAt: string;
  ongoing: boolean;
  detail: Detail;
  /** Units for typing a weight or height. Starts at the setting; switchable per entry, since providers mix kg and lb. */
  growthUnits: GrowthUnits;
  /** Unit for typing a temperature: starts at the setting, switchable per entry. */
  tempUnit: TempUnit;
  /** Unit for a bottle or pump amount: the volume setting, and switching it here changes (and remembers) that setting. */
  volUnit: Units;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function seg<T extends string>(name: string, options: [T, string][], value: T | undefined, legend: string) {
  return `<fieldset class="field"><legend>${legend}</legend><div class="seg">${options
    .map(
      ([v, label]) =>
        `<label><input type="radio" name="${name}" value="${v}" ${v === value ? 'checked' : ''} /><span>${label}</span></label>`,
    )
    .join('')}</div></fieldset>`;
}

/** Pick any number of options (checkboxes styled like `seg`). */
function chips<T extends string>(name: string, options: readonly (readonly [T, string])[], values: readonly T[] | undefined, legend: string) {
  return `<fieldset class="field"><legend>${legend}</legend><div class="seg chips">${options
    .map(([v, label]) => `<label><input type="checkbox" name="${name}" value="${v}" ${values?.includes(v) ? 'checked' : ''} /><span>${label}</span></label>`)
    .join('')}</div></fieldset>`;
}

const FOR_MOM = '<p class="hint mood-for">This one’s about you, not the baby.</p>';

function moodFields(d: Detail): string {
  const faces = seg(
    'mood',
    MOODS.map((m) => [String(m.level), `<span class="mood-face" aria-hidden="true">${m.emoji}</span>${m.label}`] as [string, string]),
    d.mood ? String(d.mood) : undefined,
    'How are you feeling?',
  ).replace('class="seg"', 'class="seg mood-seg"');
  return FOR_MOM + faces + chips('feelings', FEELINGS, d.feelings, 'Any of these? (optional)') + supportHtml();
}

/**
 * Medicine: recently given ones are one tap away (fills in the name and its last dose, to check
 * before saving), or type any name. The dose is optional. Nothing here suggests a dose or a time.
 */
function medFields(d: Detail): string {
  const now = Date.now();
  const recent = recentMeds(app.get().events, now);
  const picks = recent.length
    ? `<fieldset class="field"><legend>Recent</legend><div class="med-picks">${recent
        .map(
          (m) =>
            `<button type="button" class="med-pick" aria-pressed="false" data-med="${esc(m.name)}" data-dose="${m.dose ?? ''}" data-unit="${m.doseUnit ?? ''}">
              <span class="med-pick-name">${esc([m.name, formatDose(m.dose, m.doseUnit)].filter(Boolean).join(' · '))}</span>
              <span class="med-pick-ago">${ago(m.at, now)}</span></button>`,
        )
        .join('')}</div></fieldset>`
    : '';
  const names = recentMeds(app.get().events, now, 50);
  return `${picks}
    <label class="field"><span class="field-label">Which medicine?</span>
      <input type="text" name="med" list="med-names" maxlength="${MAX_MED_NAME}" autocomplete="off" autocapitalize="words" enterkeyhint="done" value="${esc(d.med ?? '')}" placeholder="e.g. Vitamin D" /></label>
    <datalist id="med-names">${names.map((m) => `<option value="${esc(m.name)}"></option>`).join('')}</datalist>
    <div class="row">${numField('dose', 'Dose', d.dose, 'any', 'optional')}${seg('doseUnit', DOSE_UNITS, d.doseUnit, 'Unit')}</div>
    <p class="hint">A record of what was given. For doses and timing, follow the label or your doctor.</p>`;
}

/** The mother's snack: what it was is optional; recent ones are one tap away. No amounts or calories. */
function snackFields(d: Detail): string {
  const now = Date.now();
  const recent = recentSnacks(app.get().events, now);
  const picks = recent.length
    ? `<fieldset class="field"><legend>Recent</legend><div class="med-picks">${recent
        .map(
          (s) =>
            `<button type="button" class="med-pick" aria-pressed="false" data-snack="${esc(s.name)}"><span class="med-pick-name">${esc(s.name)}</span><span class="med-pick-ago">${ago(s.at, now)}</span></button>`,
        )
        .join('')}</div></fieldset>`
    : '';
  return `${FOR_MOM}${picks}
    <label class="field"><span class="field-label">What was it?</span>
      <input type="text" name="snack" maxlength="${MAX_SNACK}" autocomplete="off" autocapitalize="sentences" enterkeyhint="done" value="${esc(d.snack ?? '')}" placeholder="optional · e.g. Apple" /></label>`;
}

/**
 * Vaccines: tick any given at this visit (common names plus every name used before), and type others.
 * Naming them is optional. Nothing here says what's due or when.
 */
function vaccineFields(d: Detail): string {
  const picked = new Set((d.vaccines ?? []).map((v) => v.toLowerCase()));
  const options = vaccineOptions(app.get().events, d.vaccines);
  return `<fieldset class="field"><legend>Which vaccines? (optional)</legend><div class="seg chips vaccine-chips">${options
    .map((v) => `<label><input type="checkbox" name="vaccines" value="${esc(v)}" ${picked.has(v.toLowerCase()) ? 'checked' : ''} /><span>${esc(v)}</span></label>`)
    .join('')}</div></fieldset>
    <label class="field"><span class="field-label">Others</span>
      <input type="text" name="vaccineOther" maxlength="${MAX_VACCINE_NAME * 3}" autocomplete="off" enterkeyhint="done" placeholder="optional · e.g. 6-in-1, MenB" /></label>
    <p class="hint">Names differ by country; use whatever is on the baby’s record. A record of what was given: for what’s due and when, ask your doctor.</p>`;
}

/**
 * Diaper: wet, dirty or both; a dirty one can say what it looked like (color, amount), both optional.
 * Colors are a record, never labelled normal or not.
 */
function diaperFields(card: CardDef, d: Detail): string {
  const kind = d.diaper ?? card.preset?.diaper;
  const base = seg('diaper', [['wet', '💧 Wet'], ['dirty', '💩 Dirty'], ['both', 'Both']], kind, 'Diaper');
  if (kind === 'wet') return base;
  const colors = seg(
    'poopColor',
    POOP_COLORS.map(([c, label, hex]) => [c, `<i class="poop-swatch" style="--sw: ${hex}" aria-hidden="true"></i>${label}`] as [string, string]),
    d.poopColor,
    'Color (optional)',
  ).replace('class="seg"', 'class="seg chips poop-colors"');
  const amount = seg('poopAmount', POOP_AMOUNTS, d.poopAmount, 'Amount (optional)');
  return `${base}${colors}${amount}
    <p class="hint">A record of what you saw. If you’re worried about a color, call your doctor.</p>`;
}

/** Temperature: the reading in either unit (with the other shown live) and, optionally, where it was taken. */
function tempFields(d: Detail, unit: TempUnit): string {
  const name = unit === 'F' ? 'tf' : 'tc';
  return `${seg('tunit', [['C', '°C'], ['F', '°F']] as [TempUnit, string][], unit, 'Units')}
    ${numField(name, `Temperature (°${unit})`, d.tempC ? tempIn(d.tempC, unit) : undefined, '0.1', unit === 'F' ? 'e.g. 98.6' : 'e.g. 37.0')}
    <p class="hint conv" data-conv aria-live="polite">${tempConversion(d, unit)}</p>
    ${seg('tempSite', TEMP_SITES, d.tempSite, 'Where (optional)')}
    <p class="hint">A record of the reading. If you’re worried about a temperature, call your doctor.</p>`;
}

function tempConversion(d: Detail, unit: TempUnit): string {
  return d.tempC ? `= ${formatTemp(d.tempC, unit === 'C' ? 'F' : 'C')}` : '';
}

function amountField(ml: number | undefined, label: string, units: Units) {
  const v = ml ? fromMl(ml, units) : '';
  return `<label class="field"><span class="field-label">${label} (${units === 'oz' ? 'fl oz' : 'ml'})</span>
    <input type="number" name="amount" inputmode="decimal" min="0" step="${units === 'oz' ? 0.5 : 5}" value="${v}" placeholder="optional" /></label>`;
}

function volUnitSeg(units: Units): string {
  return seg('vunit', [['ml', 'ml'], ['oz', 'fl oz']] as [Units, string][], units, 'Units');
}

function minutesField(name: 'minL' | 'minR' | 'min', label: string, value: number | undefined, placeholder = 'optional') {
  return `<label class="field"><span class="field-label">${label}</span>
    <input type="number" name="${name}" inputmode="numeric" min="1" max="180" step="1" value="${value ?? ''}" placeholder="${placeholder}" /></label>`;
}

/** Optional breastfeeding length: per side, or one total when both sides weren't timed separately. */
function lengthFields(d: Detail): string {
  if (d.side === 'L') return minutesField('minL', 'Left (min)', d.minL);
  if (d.side === 'R') return minutesField('minR', 'Right (min)', d.minR);
  if (d.side === 'both')
    return `<div class="row">${minutesField('minL', 'Left (min)', d.minL)}${minutesField('minR', 'Right (min)', d.minR)}</div>
      ${minutesField('min', 'Or total (min)', d.min, 'if sides weren’t timed')}`;
  return minutesField('min', 'Length (min)', d.min);
}

function numField(name: string, label: string, value: number | string | undefined, step: string, placeholder = '') {
  return `<label class="field"><span class="field-label">${label}</span>
    <input type="number" name="${name}" inputmode="decimal" min="0" step="${step}" value="${value ?? ''}" placeholder="${placeholder}" /></label>`;
}

/** "last 7.2 kg" as a placeholder, so the previous measurement is in view (never prefilled: it'd be easy to save unchanged). */
function lastHint(card: CardDef): string {
  const last = lastFor(app.get().events, card, Date.now());
  if (card.id === 'momweight') return last?.detail?.grams ? `last ${formatMomWeight(last.detail.grams, growthUnits(settings.get()))}` : '';
  const s = last ? (card.id === 'weight' ? last.detail?.grams && formatWeight(last.detail.grams, growthUnits(settings.get())) : last.detail?.cm && formatHeight(last.detail.cm, growthUnits(settings.get()))) : '';
  return s ? `last ${s}` : '';
}

function unitSeg(card: CardDef, units: GrowthUnits): string {
  const opts: [GrowthUnits, string][] = card.id === 'weight' ? [['metric', 'kg'], ['imperial', 'lb · oz']] : card.id === 'momweight' ? [['metric', 'kg'], ['imperial', 'lb']] : [['metric', 'cm'], ['imperial', 'in']];
  return seg('gunit', opts, units, 'Units');
}

function weightFields(card: CardDef, d: Detail, units: GrowthUnits): string {
  const hint = lastHint(card);
  if (units === 'imperial') {
    const v = d.grams ? toLbOz(d.grams) : undefined;
    return `<div class="row">${numField('lb', 'Weight (lb)', v?.lb, '1', hint)}${numField('wOz', 'and oz', v?.oz, '0.1')}</div>`;
  }
  return numField('kg', 'Weight (kg)', d.grams ? Math.round(d.grams) / 1000 : undefined, '0.001', hint);
}

/** Adult scales show decimal pounds, so there's one field either way. */
function momWeightFields(card: CardDef, d: Detail, units: GrowthUnits): string {
  const [name, unit] = units === 'imperial' ? ['lb', 'lb'] : ['kg', 'kg'];
  return numField(name, `Weight (${unit})`, d.grams ? momWeightIn(d.grams, units) : undefined, '0.01', lastHint(card));
}

function heightFields(card: CardDef, d: Detail, units: GrowthUnits): string {
  const hint = lastHint(card);
  if (units === 'imperial') return numField('inches', 'Height (in)', d.cm ? Math.round((d.cm / CM_PER_IN) * 100) / 100 : undefined, '0.01', hint);
  return numField('cm', 'Height (cm)', d.cm ? Math.round(d.cm * 10) / 10 : undefined, '0.1', hint);
}

/** The typed measurement in the other unit ("= 15 lb 14 oz"), so either can be checked against a provider's note. */
function conversion(card: CardDef, d: Detail, units: GrowthUnits): string {
  const other: GrowthUnits = units === 'metric' ? 'imperial' : 'metric';
  if (card.id === 'weight' && d.grams) return `= ${formatWeight(d.grams, other)}`;
  if (card.id === 'momweight' && d.grams) return `= ${formatMomWeight(d.grams, other)}`;
  if (card.id === 'height' && d.cm) return `= ${formatHeight(d.cm, other)}`;
  return '';
}

function fieldsFor(card: CardDef, d: Detail, units: GrowthUnits, tUnit: TempUnit, vUnit: Units): string {
  switch (card.id) {
    case 'feed': {
      const method = d.method ?? 'breast';
      const parts = [seg('method', [['breast', 'Breast'], ['bottle', 'Bottle']], method, 'Feed')];
      if (method === 'breast') {
        parts.push(seg('side', [['L', 'Left'], ['R', 'Right'], ['both', 'Both']], d.side, 'Side'));
        parts.push(lengthFields(d));
      }
      else {
        parts.push(volUnitSeg(vUnit));
        parts.push(`<div class="row">${amountField(d.amount, 'Amount', vUnit)}${seg('milk', [['breast', 'Breast milk'], ['formula', 'Formula']], d.milk, 'Milk')}</div>`);
      }
      return parts.join('');
    }
    case 'wet':
    case 'dirty':
      return diaperFields(card, d);
    case 'nap':
    case 'night':
      return seg('sleep', [['nap', '😴 Nap'], ['night', '🌙 Night']], d.sleep ?? card.preset?.sleep, 'Sleep') + seg('where', SLEEP_PLACES, d.where, 'Where (optional)');
    case 'pump':
      return seg('side', [['L', 'Left'], ['R', 'Right'], ['both', 'Both']], d.side, 'Side') + volUnitSeg(vUnit) + amountField(d.amount, 'Volume', vUnit);
    case 'weight':
      return unitSeg(card, units) + weightFields(card, d, units) + `<p class="hint conv" data-conv aria-live="polite">${conversion(card, d, units)}</p>`;
    case 'height':
      return unitSeg(card, units) + heightFields(card, d, units) + `<p class="hint conv" data-conv aria-live="polite">${conversion(card, d, units)}</p>`;
    case 'momweight':
      return FOR_MOM + unitSeg(card, units) + momWeightFields(card, d, units) + `<p class="hint conv" data-conv aria-live="polite">${conversion(card, d, units)}</p>`;
    case 'snack':
      return snackFields(d);
    case 'mood':
      return moodFields(d);
    case 'med':
      return medFields(d);
    case 'vaccine':
      return vaccineFields(d);
    case 'temp':
      return tempFields(d, tUnit);
    default:
      return '';
  }
}

function render(dialog: HTMLDialogElement, draft: Draft, existing: LogEvent | undefined, error = '') {
  const card = cardById(draft.cardId);
  const title = existing ? `${card.emoji} ${card.label}` : 'New entry';
  const picker = existing
    ? ''
    : seg(
        'card',
        CARDS.map((c) => [c.id, `${c.emoji} ${c.label}`] as [CardId, string]),
        draft.cardId,
        'What',
      );
  const timeLabel = card.timed ? 'Started' : card.id === 'doctor' || card.sheetFirst ? 'When' : 'Time';
  const end = card.timed
    ? `<div class="field">
        <label class="field"><span class="field-label">Ended</span>
          <input type="datetime-local" name="endAt" value="${draft.endAt}" ${draft.ongoing ? 'disabled' : ''} /></label>
        <label class="check"><input type="checkbox" name="ongoing" ${draft.ongoing ? 'checked' : ''} /> Still going</label>
      </div>`
    : '';
  const notePh = card.id === 'doctor' ? 'What is the visit for? Weight, questions, vaccines…' : card.id === 'mood' ? 'optional · anything on your mind' : card.id === 'vaccine' ? 'optional · e.g. lot numbers, how it went' : 'optional';

  dialog.innerHTML = `<form novalidate>
    <div class="sheet-head"><h2 id="sheet-title">${title}</h2>
      <button type="button" class="icon-btn" data-close aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
    </div>
    ${picker}
    ${fieldsFor(card, draft.detail, draft.growthUnits, draft.tempUnit, draft.volUnit)}
    <div class="${card.timed ? 'row' : ''}">
      <label class="field"><span class="field-label">${timeLabel}</span>
        <input type="datetime-local" name="at" value="${draft.at}" required /></label>
      ${end}
    </div>
    <label class="field"><span class="field-label">Note</span>
      <textarea name="note" rows="2" placeholder="${notePh}">${esc(draft.detail.note ?? '')}</textarea></label>
    ${error ? `<p class="error" role="alert">${esc(error)}</p>` : ''}
    <div class="actions">
      ${existing ? '<button type="button" class="btn danger" data-delete>Delete</button>' : ''}
      <span class="spacer"></span>
      <button type="button" class="btn" data-close>Cancel</button>
      <button type="submit" class="btn primary">Save</button>
    </div>
  </form>`;
}

/** Reads the form into the draft (so re-rendering after a change keeps what was typed). */
function read(form: HTMLFormElement, draft: Draft): Draft {
  const f = new FormData(form);
  const str = (k: string) => (f.get(k) as string | null) ?? undefined;
  const cardId = (str('card') as CardId | undefined) ?? draft.cardId;
  const detail: Detail = { note: str('note') };
  const method = str('method') as Detail['method'];
  if (method) detail.method = method;
  const side = str('side') as Detail['side'];
  if (side) detail.side = side;
  const milk = str('milk') as Detail['milk'];
  if (milk) detail.milk = milk;
  const diaper = str('diaper') as Detail['diaper'];
  if (diaper) detail.diaper = diaper;
  // Hidden while "Wet" is picked: keep what was chosen, in case it's switched back.
  const poopShown = !!form.querySelector('[name="poopColor"]');
  const poopColor = poopShown ? parsePoopColor(str('poopColor')) : draft.detail.poopColor;
  if (poopColor) detail.poopColor = poopColor;
  const poopAmount = poopShown ? parsePoopAmount(str('poopAmount')) : draft.detail.poopAmount;
  if (poopAmount) detail.poopAmount = poopAmount;
  const sleep = str('sleep') as Detail['sleep'];
  if (sleep) detail.sleep = sleep;
  const where = str('where') as Detail['where'];
  if (where) detail.where = where;
  for (const k of ['minL', 'minR', 'min'] as const) {
    const v = Math.round(parseFloat(str(k) ?? ''));
    if (v > 0 && v <= 180) detail[k] = v;
  }
  const n = (k: string) => {
    const v = parseFloat(str(k) ?? '');
    return Number.isFinite(v) ? v : undefined;
  };
  if (f.has('kg') || f.has('lb') || f.has('wOz')) detail.grams = gramsFrom({ kg: n('kg'), lb: n('lb'), oz: n('wOz') });
  else if (draft.detail.grams) detail.grams = draft.detail.grams;
  if (f.has('cm') || f.has('inches')) detail.cm = cmFrom({ cm: n('cm'), inches: n('inches') });
  else if (draft.detail.cm) detail.cm = draft.detail.cm;
  if (f.has('tc') || f.has('tf')) detail.tempC = tempFrom({ c: n('tc'), f: n('tf') });
  else if (draft.detail.tempC) detail.tempC = draft.detail.tempC;
  const tempSite = parseTempSite(str('tempSite'));
  if (tempSite) detail.tempSite = tempSite;
  const mood = parseMood(str('mood'));
  if (mood) detail.mood = mood;
  if (f.has('mood') || cardId === 'mood') {
    const feelings = f.getAll('feelings').map(String) as Feeling[];
    if (feelings.length) detail.feelings = feelings;
  }
  const med = cleanMedName(str('med'));
  if (med) detail.med = med;
  const snack = cleanSnack(str('snack'));
  if (snack) detail.snack = snack;
  const dose = parseDose(str('dose'));
  if (dose) detail.dose = dose;
  const doseUnit = str('doseUnit') as DoseUnit | undefined;
  if (doseUnit) detail.doseUnit = doseUnit;
  if (f.has('vaccineOther') || cardId === 'vaccine') {
    const vaccines = parseVaccines([...f.getAll('vaccines').map(String), ...(str('vaccineOther') ?? '').split(/[,;\n]/)]);
    if (vaccines.length) detail.vaccines = vaccines;
  }
  const amount = parseFloat(str('amount') ?? '');
  // The number was typed in the unit the field showed, before any switch.
  if (amount > 0) detail.amount = toMl(amount, draft.volUnit);
  // Switching cards in the picker resets card-specific choices to that card's preset.
  const next = cardId !== draft.cardId ? { note: detail.note, ...cardById(cardId).preset } : detail;
  return {
    cardId,
    growthUnits: (str('gunit') as GrowthUnits | undefined) ?? draft.growthUnits,
    tempUnit: (str('tunit') as TempUnit | undefined) ?? draft.tempUnit,
    volUnit: (str('vunit') as Units | undefined) ?? draft.volUnit,
    at: str('at') ?? draft.at,
    endAt: str('endAt') ?? draft.endAt,
    ongoing: f.get('ongoing') === 'on',
    detail: next,
  };
}

/** Only the fields that apply to the chosen card are saved. */
function detailFor(card: CardDef, d: Detail): Detail {
  const out: Detail = { note: d.note };
  switch (card.id) {
    case 'feed':
      out.method = d.method ?? 'breast';
      if (out.method === 'breast') {
        out.side = d.side;
        if (d.side === 'L' || d.side === 'both') out.minL = d.minL;
        if (d.side === 'R' || d.side === 'both') out.minR = d.minR;
        // A total only counts when there are no per-side lengths.
        if ((d.side === 'both' || !d.side) && !out.minL && !out.minR) out.min = d.min;
      }
      else Object.assign(out, { amount: d.amount, milk: d.milk });
      break;
    case 'wet':
    case 'dirty':
      out.diaper = d.diaper ?? card.preset?.diaper;
      // Color and amount only describe a dirty one.
      if (out.diaper !== 'wet') {
        if (d.poopColor) out.poopColor = d.poopColor;
        if (d.poopAmount) out.poopAmount = d.poopAmount;
      }
      break;
    case 'nap':
    case 'night':
      out.sleep = d.sleep ?? card.preset?.sleep;
      out.where = d.where;
      break;
    case 'pump':
      Object.assign(out, { side: d.side, amount: d.amount });
      break;
    case 'snack':
      if (d.snack) out.snack = d.snack;
      break;
    case 'weight':
    case 'momweight':
      out.grams = d.grams;
      break;
    case 'height':
      out.cm = d.cm;
      break;
    case 'mood':
      out.mood = d.mood;
      if (d.feelings?.length) out.feelings = d.feelings;
      break;
    case 'med':
      out.med = d.med;
      // A unit only means something with a dose.
      if (d.dose) Object.assign(out, { dose: d.dose, doseUnit: d.doseUnit });
      break;
    case 'vaccine':
      if (d.vaccines?.length) out.vaccines = d.vaccines;
      break;
    case 'temp':
      out.tempC = d.tempC;
      if (d.tempSite) out.tempSite = d.tempSite;
      break;
  }
  return out;
}

/**
 * A timed entry that isn't still going always shows an end time: an empty date field on iPhone
 * displays a placeholder date that looks like a real (and wrong) value.
 */
function withEnd(d: Draft): Draft {
  if (!cardById(d.cardId).timed || d.ongoing || d.endAt) return d;
  const at = fromLocalInput(d.at) ?? Date.now();
  const end = Math.max(at, Math.min(at + 30 * 60_000, Math.max(Date.now(), at)));
  return { ...d, endAt: toLocalInput(end) };
}

export function openSheet(opts: SheetOpts) {
  const dialog = document.getElementById('sheet') as HTMLDialogElement;
  const existing = opts.event;
  const card = existing ? cardFor(existing)! : cardById(opts.cardId ?? 'feed');
  const now = Date.now();
  let draft: Draft = {
    cardId: card.id,
    at: toLocalInput(existing?.at ?? opts.at ?? now),
    endAt: existing?.endAt !== undefined ? toLocalInput(existing.endAt) : '',
    ongoing: existing ? existing.endAt === undefined : !!opts.ongoing,
    detail: { ...card.preset, ...(existing?.detail ?? opts.detail) },
    growthUnits: growthUnits(settings.get()),
    tempUnit: tempUnit(settings.get()),
    volUnit: settings.get().units,
  };
  draft = withEnd(draft);
  render(dialog, draft, existing);

  const form = () => dialog.querySelector('form')!;

  dialog.onchange = (e) => {
    const t = e.target as HTMLInputElement;
    if (['card', 'method', 'ongoing', 'side', 'gunit', 'tunit', 'vunit', 'diaper'].includes(t.name)) {
      draft = withEnd(read(form(), draft));
      // The volume switch is the volume setting: remembered for the next bottle, and used everywhere amounts show.
      if (t.name === 'vunit' && draft.volUnit !== settings.get().units) settings.set({ units: draft.volUnit });
      render(dialog, draft, existing);
      form().querySelector<HTMLElement>(`[name="${t.name}"]:checked, [name="${t.name}"]`)?.focus();
    }
  };

  // Live conversion while typing a weight or height.
  dialog.oninput = (e) => {
    const t = e.target as HTMLInputElement;
    if (!['kg', 'lb', 'wOz', 'cm', 'inches', 'tc', 'tf'].includes(t.name)) return;
    const d = read(form(), draft);
    const out = dialog.querySelector<HTMLElement>('[data-conv]');
    if (out) out.textContent = d.cardId === 'temp' ? tempConversion(d.detail, d.tempUnit) : conversion(cardById(d.cardId), d.detail, d.growthUnits);
  };

  dialog.onclick = (e) => {
    const t = e.target as HTMLElement;
    const pick = t.closest<HTMLElement>('[data-med]');
    if (pick) {
      // Fill in a recent medicine and its last dose; the person checks it and saves.
      const f = form();
      f.querySelector<HTMLInputElement>('[name="med"]')!.value = pick.dataset.med ?? '';
      f.querySelector<HTMLInputElement>('[name="dose"]')!.value = pick.dataset.dose ?? '';
      f.querySelectorAll<HTMLInputElement>('[name="doseUnit"]').forEach((r) => (r.checked = r.value === pick.dataset.unit));
      f.querySelectorAll('.med-pick').forEach((b) => b.setAttribute('aria-pressed', String(b === pick)));
      return;
    }
    const snackPick = t.closest<HTMLElement>('[data-snack]');
    if (snackPick) {
      form().querySelector<HTMLInputElement>('[name="snack"]')!.value = snackPick.dataset.snack ?? '';
      form().querySelectorAll('.med-pick').forEach((b) => b.setAttribute('aria-pressed', String(b === snackPick)));
      return;
    }
    if (t === dialog || t.closest('[data-close]')) dialog.close();
    else if (t.closest('[data-delete]') && existing) {
      void removeEntry(existing.id, { beforeToast: () => dialog.close() });
    }
  };

  dialog.onsubmit = (e) => {
    e.preventDefault();
    draft = read(form(), draft);
    const chosen = cardById(draft.cardId);
    const at = fromLocalInput(draft.at);
    const endAt = chosen.timed && !draft.ongoing ? fromLocalInput(draft.endAt) : undefined;
    const fail = (msg: string) => render(dialog, draft, existing, msg);
    if (at === undefined) return fail('Pick a time.');
    if (chosen.timed && !draft.ongoing) {
      if (endAt === undefined) return fail('Pick an end time, or tick "Still going".');
      if (endAt < at) return fail('The end is before the start.');
    }
    if (chosen.timed && draft.ongoing && at > Date.now()) return fail("Something still going can't start in the future.");
    // A measurement is the one entry that needs a number.
    if (chosen.id === 'weight') {
      if (!draft.detail.grams) return fail('Enter the weight.');
      if (!weightInRange(draft.detail.grams)) return fail('That weight looks off. Check the number, and the units in Settings.');
    }
    if (chosen.id === 'momweight') {
      if (!draft.detail.grams) return fail('Enter the weight.');
      if (!momWeightInRange(draft.detail.grams)) return fail('That weight looks off. Check the number and the kg / lb switch.');
    }
    if (chosen.id === 'mood' && !draft.detail.mood) return fail('Pick how you’re feeling.');
    if (chosen.id === 'temp') {
      if (!draft.detail.tempC) return fail('Enter the temperature.');
      if (!tempInRange(draft.detail.tempC)) return fail('That temperature looks off. Check the number and the °C / °F switch.');
    }
    if (chosen.id === 'med' && !draft.detail.med) return fail('Name the medicine, or pick a recent one.');
    if (chosen.id === 'height') {
      if (!draft.detail.cm) return fail('Enter the height.');
      if (!heightInRange(draft.detail.cm)) return fail('That height looks off. Check the number, and the units in Settings.');
    }

    const detail = detailFor(chosen, draft.detail);
    if (existing) {
      const prev = getEvent(existing.id) ?? existing;
      updateEvent(existing.id, { at, endAt, detail });
      toast(`${chosen.emoji} ${chosen.label} updated`, { actions: [{ label: 'Undo', run: () => revertTo(prev), primary: true }] });
    } else {
      const ev = createEvent(chosen.type, at, detail, Date.now());
      if (endAt !== undefined) ev.endAt = endAt;
      addEvent(ev);
      requestPersistence();
      companionReact(chosen.id, ev.endAt === undefined && chosen.timed ? 'start' : 'log', ev);
      toast(`${chosen.emoji} ${chosen.label} added`, {
        actions: [{ label: 'Undo', run: () => deleteEvent(ev.id), primary: true }],
      });
    }
    dialog.close();
  };

  if (!dialog.open) dialog.showModal();
  // Don't pop the keyboard open on phones: focus the dialog, not the first field.
  dialog.querySelector<HTMLElement>('.sheet-head h2')?.setAttribute('tabindex', '-1');
  dialog.querySelector<HTMLElement>('.sheet-head h2')?.focus();
}
