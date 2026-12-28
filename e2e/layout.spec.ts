import { type Locator, type Page } from '@playwright/test';
import { card, ev, expect, MIN, open, test } from './helpers';

/** Every visible control inside `root`: no two overlap, none spill past the sheet, date fields get the full width. */
async function assertClean(root: Locator, label: string) {
  const problems = await root.evaluate((form) => {
    const out: string[] = [];
    const box = form.getBoundingClientRect();
    const els = [...form.querySelectorAll<HTMLElement>('input:not([type=radio]):not([hidden]), select, textarea, .seg label, .btn, .check, legend, .field-label')].filter(
      (el) => el.offsetParent !== null && el.getBoundingClientRect().width > 0,
    );
    const name = (el: HTMLElement) => `${el.tagName.toLowerCase()}${el.getAttribute('name') ? `[name=${el.getAttribute('name')}]` : ''} "${(el.textContent ?? '').trim().slice(0, 20)}"`;
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (r.left < box.left - 1 || r.right > box.right + 1) out.push(`${name(el)} spills out of the sheet`);
      if (el.matches('input[type=datetime-local]') && r.width < box.width * 0.7) out.push(`${name(el)} is only ${Math.round(r.width)}px wide`);
    }
    for (let i = 0; i < els.length; i++) {
      for (let j = i + 1; j < els.length; j++) {
        const a = els[i];
        const b = els[j];
        if (a.contains(b) || b.contains(a)) continue;
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (w > 1 && h > 1) out.push(`${name(a)} overlaps ${name(b)}`);
      }
    }
    return out;
  });
  expect(problems, label).toEqual([]);
}

const sheet = (page: Page) => page.locator('#sheet form');

test('entry sheet fields never overlap on iPhone, in every state', async ({ page }) => {
  await open(page, {
    events: [
      ev('pump', Date.now() - 20 * MIN, { endAt: Date.now() - 5 * MIN, detail: { side: 'L', amount: 90 } }),
      // Recent medicines, so the medicine sheet shows its one-tap buttons (one with a long name).
      ev('med', Date.now() - 90 * MIN, { detail: { med: 'Vitamin D', dose: 1, doseUnit: 'drops' } }),
      ev('med', Date.now() - 60 * MIN, { detail: { med: 'Infant paracetamol suspension 120 mg/5 ml', dose: 2.5, doseUnit: 'ml' } }),
      ev('snack', Date.now() - 60 * MIN, { detail: { snack: 'Greek yogurt with granola, honey and blueberries' } }),
      // A long vaccine name typed before, so the vaccine sheet shows it as a tick box.
      ev('vaccine', Date.now() - 2 * 24 * 60 * MIN, { detail: { vaccines: ['Meningococcal B (Bexsero) booster'] } }),
    ],
  });
  await page.getByRole('button', { name: '+ Add entry' }).click();
  const s = sheet(page);
  await assertClean(s, 'feed (breast)');
  await s.getByText('Bottle', { exact: true }).click();
  await assertClean(s, 'feed (bottle: amount + milk)');
  for (const kind of ['💧 Wet', '😴 Nap', '🌙 Night sleep', '🤸 Tummy time', '🫗 Pump', '😣 Fussy', '🫧 Spit-up', '🛁 Bath', '📚 Books', '🎵 Music', '🩺 Doctor', '💊 Medicine', '💉 Vaccines', '🌡️ Temperature', '⚖️ Weight', '📏 Height', '🌷 Parent mood', "👩 Mom's weight", "🍎 Mom's snacks"]) {
    await s.getByText(kind, { exact: true }).click();
    await assertClean(s, kind);
  }
  // Mood with the support note open: faces, feeling chips and the note all fit.
  await s.getByText('🌷 Parent mood', { exact: true }).click();
  await s.getByText('Need support?').click();
  await assertClean(s, 'mood (support open)');
  // Imperial weight: lb and oz side by side.
  await s.getByText('⚖️ Weight', { exact: true }).click();
  await s.getByText('lb · oz', { exact: true }).click();
  await assertClean(s, 'weight (lb + oz)');
  // Timed entry with an end time (Still going unticked): start and end fields both visible.
  await s.getByText('😴 Nap', { exact: true }).click();
  const still = s.getByLabel('Still going');
  if (await still.isChecked()) await still.uncheck();
  await expect(s.getByLabel('Ended')).toBeEnabled();
  await assertClean(s, 'nap with end time');
  await page.keyboard.press('Escape');

  // Editing an existing entry adds the Delete button.
  await page.locator('#entries .entry').first().click();
  await assertClean(sheet(page), 'edit pump');
  await expect(sheet(page).getByRole('button', { name: 'Delete' })).toBeVisible();
});

test('settings and a past-day sheet fit on iPhone', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Settings' }).click();
  await assertClean(page.locator('#settings form'), 'settings');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Previous day' }).click();
  await card(page, 'night').click();
  await assertClean(sheet(page), 'night sleep on a past day');
});

test('text fields are at least 16px, so iPhone Safari does not zoom in on focus', async ({ page }) => {
  await open(page);
  const sizes = async () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('input:not([type=radio]):not([type=checkbox]):not([type=file]):not([hidden]), textarea, select')]
        .filter((el) => el.offsetParent !== null)
        .map((el) => ({ field: el.id || el.getAttribute('name') || el.tagName, px: parseFloat(getComputedStyle(el).fontSize) })),
    );
  const small = (list: { field: string; px: number }[]) => list.filter((f) => f.px < 16);
  expect(small(await sizes()), 'main page').toEqual([]);
  await page.getByRole('button', { name: '+ Add entry' }).click();
  await page.locator('#sheet').getByText('Bottle', { exact: true }).click();
  expect(small(await sizes()), 'entry sheet').toEqual([]);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Settings' }).click();
  expect(small(await sizes()), 'settings').toEqual([]);
});

test('iPhone: tapping a text field does not zoom (maximum-scale=1 on iOS only; pinch still works there)', async ({ page }, info) => {
  test.skip(info.project.name !== 'iphone', 'iOS-only behavior');
  await open(page);
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute('content', /maximum-scale=1/);
  await expect(page.locator('meta[name="viewport"]')).not.toHaveAttribute('content', /user-scalable=no/);
  await page.getByLabel('📝 Day note').focus();
  expect(await page.evaluate(() => window.visualViewport?.scale ?? 1)).toBe(1);
});

test('Coins & rewards keeps its content off the sheet edges, and tiles never overlap', async ({ page }) => {
  await open(page, { events: Array.from({ length: 6 }, (_, i) => ev('feed', Date.now() - 2 * 24 * 60 * MIN - i * 60 * MIN)) });
  await page.locator('#companion .coin-chip').click();
  const dialog = page.locator('#rewards');
  await expect(dialog.getByRole('heading', { name: 'Coins & rewards' })).toBeVisible();
  const problems = await dialog.evaluate((d) => {
    const out: string[] = [];
    const box = d.getBoundingClientRect();
    const els = [...d.querySelectorAll<HTMLElement>('h2, h3, p, .coin-meter, .medals li, .unlock-tile')];
    for (const el of els) {
      const r = el.getBoundingClientRect();
      const text = `${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 20)}"`;
      if (r.left - box.left < 12 || box.right - r.right < 12) out.push(`${text} is within 12px of the sheet edge`);
    }
    const tiles = [...d.querySelectorAll<HTMLElement>('.unlock-tile')].map((t) => t.getBoundingClientRect());
    tiles.forEach((a, i) =>
      tiles.slice(i + 1).forEach((b) => {
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) out.push('unlock tiles overlap');
      }),
    );
    return out;
  });
  expect(problems).toEqual([]);
});
