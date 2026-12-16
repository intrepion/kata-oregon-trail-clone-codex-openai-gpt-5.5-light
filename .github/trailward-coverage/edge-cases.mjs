import assert from 'node:assert/strict';
import { expect } from '@playwright/test';

async function fixture(browser, origin, collect, run) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  try {
    await run(page);
    assert.deepEqual(errors, []);
    await collect(page);
  } finally {
    await context.close();
  }
}

export async function edgeCases(browser, origin, collect) {
  await fixture(browser, origin, collect, async page => {
    await page.addInitScript(() => {
      // Model a browser that denies persistence and does not expose 2D canvas.
      for (const name of ['getItem', 'setItem', 'removeItem']) {
        Storage.prototype[name] = () => { throw new DOMException('Storage blocked', 'SecurityError'); };
      }
      HTMLCanvasElement.prototype.getContext = () => null;
    });
    await page.goto(origin + '/dev.html');
    await expect(page.getByRole('button', { name:'Resume Journey' })).toHaveCount(0);
    await page.getByLabel('Leader').fill(' ');
    // Older/custom forms may omit a traveler field.
    await page.getByLabel('Fourth traveler').evaluate(input => input.removeAttribute('name'));
    await page.getByLabel('Profession').selectOption('trader');
    await page.getByRole('button', { name:'Start Journey' }).click();
    await expect(page.locator('.travelers strong').first()).toHaveText('Ben');
    await expect(page.locator('.travelers strong').last()).toHaveText('Traveler 4');
    await expect(page.locator('.travelers strong').nth(2)).toHaveText('Traveler 3');
    await page.getByRole('button', { name:'Hunt' }).click();
    await expect(page.getByText(/spoiled before it could be packed/)).toBeVisible();
    await page.getByRole('button', { name:/Travel to/ }).click();
    await page.getByRole('button', { name:'Hire ferry' }).click();
    for (let leg = 0; leg < 4; leg++) await page.getByRole('button', { name:/Travel to/ }).click();
    await expect(page.getByRole('heading', { name:'Arrival' })).toBeVisible();
    await page.getByRole('button', { name:'Trail Ledger' }).click();
    await expect(page.locator('.ledger-list li')).toHaveCount(1);
    await page.getByRole('button', { name:'Back to Trail' }).click();
    await page.getByRole('button', { name:'New Journey' }).click();
    await expect(page.getByRole('heading', { name:'Prepare the wagon' })).toBeVisible();
    await expect(page.getByRole('button', { name:'Resume Journey' })).toHaveCount(0);
  });

  await fixture(browser, origin, collect, async page => {
    await page.goto(origin + '/dev.html');
    await page.getByRole('button', { name:'Start Journey' }).click();
    await page.evaluate(async () => {
      const { route } = await import('/src/journey.ts');
      const state = JSON.parse(localStorage.getItem('trailward.journey'));
      Object.assign(state, {
        landmarkIndex: route.length - 1,
        miles: route.at(-1).milesFromStart,
        crossingResolved: true,
      });
      state.travelers = state.travelers.map((traveler, index) =>
        index === 0 ? { ...traveler, conditions:['trail fever'] } : { ...traveler, health:0, alive:false });
      localStorage.setItem('trailward.journey', JSON.stringify(state));
      localStorage.setItem('trailward.ledger', '{truncated');
    });
    await page.reload();
    await page.getByRole('button', { name:'Resume Journey' }).click();
    await expect(page.locator('.travelers .lost')).toHaveCount(3);
    await expect(page.locator('.travelers li').first()).toContainText('trail fever');
    await page.getByRole('button', { name:'Finish Journey' }).click();
    await expect(page.getByText(/1 traveler reached/)).toBeVisible();
    await page.getByRole('button', { name:'Trail Ledger' }).click();
    const entry = page.locator('.ledger-list li');
    await expect(entry).toHaveCount(1);
    await expect(entry.locator('em')).toContainText(/ · 1 survivor$/);
    await expect(entry.locator('small')).toContainText('Ben was lost on the trail.');
  });

  await fixture(browser, origin, collect, async page => {
    await page.goto(origin + '/dev.html');
    await page.getByRole('button', { name:'Start Journey' }).click();
    await page.evaluate(async () => {
      const m = await import('/src/journey.ts');
      const initial = JSON.parse(localStorage.getItem('trailward.journey'));
      const ending = m.travelToNextLandmark({ ...initial, landmarkIndex:m.route.length-1 });
      localStorage.setItem('trailward.journey', JSON.stringify(ending));
      localStorage.setItem('trailward.lastEnding', `${ending.ending.title}:${ending.trailDay}:${ending.score}`);
      localStorage.removeItem('trailward.ledger');
    });
    await page.reload();
    // The save was removed in another tab between render and click.
    const prior = await page.evaluate(() => {
      const old = localStorage.getItem('trailward.journey');
      localStorage.removeItem('trailward.journey');
      return old;
    });
    await page.getByRole('button', { name:'Resume Journey' }).click();
    await expect(page.getByRole('heading', { name:'Prepare the wagon' })).toBeVisible();
    await page.evaluate(saved => localStorage.setItem('trailward.journey', saved), prior);
    await page.getByRole('button', { name:'Resume Journey' }).click();
    await page.getByRole('button', { name:'Trail Ledger' }).click();
    await expect(page.getByText('No endings have been recorded yet.')).toBeVisible();
  });
}
