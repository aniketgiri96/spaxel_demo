import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

type EngineHandle = { seek(f: number): void; lastFrame: number; loadScenario(id: string, autoplay?: boolean): void; view: { frameId: number } };

async function enter(page: Page, errors: string[]) {
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.getByTestId('intro')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Space, made addressable.' })).toBeVisible();
  await page.getByTestId('cta').click();
  // The tools are hidden by default: switch to the full tool view.
  await page.getByTestId('open-advanced').click();
  await expect(page.getByTestId('toolbar')).toBeVisible();
  // These checks exercise the scripted approach scenario (the demo opens on the shared-space scenario).
  await page.evaluate(() => (window as unknown as { __spaxel: { engine: EngineHandle } }).__spaxel.engine.loadScenario('approach'));
  // The inspector is closed by default in the minimal layout; open it for the checks below.
  await page.getByTestId('open-sheet').click();
}

/** Software-rendered CI is slow, so long runs are completed through the engine's deterministic seek. */
async function completeScenario(page: Page) {
  await page.evaluate(() => {
    const e = (window as unknown as { __spaxel: { engine: EngineHandle } }).__spaxel.engine;
    e.seek(e.lastFrame);
  });
}

test.describe('SPAXEL investor demo', () => {
  test('intro leads into the live environment without console errors', async ({ page }) => {
    const errors: string[] = [];
    await enter(page, errors);
    await expect(page.getByTestId('inspector')).toBeVisible();
    await expect(page.getByTestId('hud-distance')).toHaveText(/^1[345]\d\d\.\d$/);
    await expect(page.getByTestId('hud-state')).toHaveText('Separated');
    await expect(page.getByTestId('insp-spaxelId')).toHaveText(/^L[012]:-?\d+:-?\d+:-?\d+$/);
    expect(errors).toEqual([]);
  });

  test('play records live frames, then the approach reaches a contact candidate', async ({ page }) => {
    const errors: string[] = [];
    await enter(page, errors);
    await page.getByTestId('play').click();
    await expect(page.getByTestId('status')).toHaveText('LIVE · RECORDING');
    await expect.poll(async () => page.evaluate(() => (window as unknown as { __spaxel: { engine: EngineHandle } }).__spaxel.engine.view.frameId)).toBeGreaterThan(3);
    await completeScenario(page);
    for (const t of ['MOVEMENT_START', 'INTERACTION_REGION', 'NEAR_ROBOT', 'CRITICAL_PROXIMITY', 'CONTACT_CANDIDATE', 'RETRACTION']) {
      await expect(page.getByTestId(`marker-${t}`)).toHaveCount(1);
    }
    await page.getByTestId('marker-NEAR_ROBOT').click();
    await expect(page.getByTestId('hud-distance')).toHaveText('20.0');
    await expect(page.getByTestId('hud-state')).toHaveText('Near robot');
    await expect(page.getByTestId('status')).toContainText('REPLAY');
    await page.getByTestId('marker-CONTACT_CANDIDATE').click();
    await expect(page.getByTestId('hud-distance')).toHaveText('0.0');
    await expect(page.getByTestId('hud-state')).toHaveText('Geometric contact candidate');
    await expect(page.getByTestId('insp-level')).toHaveText('2');
    await expect(page.getByTestId('insp-resolution')).toHaveText('2 mm');
    await expect(page.getByTestId('insp-timestamp')).toHaveText('00:08.200');
    expect(errors).toEqual([]);
  });

  test('inspector values come from state and follow selection', async ({ page }) => {
    const errors: string[] = [];
    await enter(page, errors);
    await completeScenario(page);
    await page.getByTestId('marker-CRITICAL_PROXIMITY').click();
    await expect(page.getByTestId('insp-distance')).toHaveText('10.0 mm');
    for (const id of ['i', 'j', 'k']) await expect(page.getByTestId(`insp-${id}`)).toHaveText(/^-?\d+$/);
    for (const id of ['x', 'y', 'z']) await expect(page.getByTestId(`insp-${id}`)).toHaveText(/^-?\d+\.\d mm$/);
    await page.getByRole('button', { name: 'Robot forearm' }).click();
    await expect(page.getByTestId('inspector-heading')).toHaveText('ROBOT LINK');
    await expect(page.getByTestId('insp-entityId')).toHaveText('robot.forearm.l');
    expect(errors).toEqual([]);
  });

  test('resolution modes change the spatial representation', async ({ page }) => {
    const errors: string[] = [];
    await enter(page, errors);
    await completeScenario(page);
    await page.getByTestId('marker-CRITICAL_PROXIMITY').click();
    await page.getByTestId('res-coarse').click();
    await expect(page.getByTestId('hud-counts')).toHaveText(/^\d+ · 0 · 0 · 0 · 0 · 0$/);
    await page.getByTestId('res-fine').click();
    await expect(page.getByTestId('hud-counts')).toHaveText(/^\d+ · [1-9]\d* · [1-9]\d* · \d+ · \d+ · \d+$/);
    await expect(page.getByTestId('status')).toHaveText('RE-VOXELIZED');
    await page.getByTestId('res-adaptive').click();
    await expect(page.getByTestId('status')).not.toHaveText('RE-VOXELIZED');
    expect(errors).toEqual([]);
  });

  test('scrubbing the timeline reconstructs historical frames', async ({ page }) => {
    const errors: string[] = [];
    await enter(page, errors);
    await completeScenario(page);
    const box = await page.getByTestId('scrubber').boundingBox();
    if (!box) throw new Error('scrubber missing');
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height / 2);
    await expect(page.getByTestId('timecode')).toHaveText(/^00:06\.\d{3} \/ 00:13\.000$/);
    await expect(page.getByTestId('status')).toContainText('REPLAY');
    expect(errors).toEqual([]);
  });

  test('manual position controls move the fingertip and record a session', async ({ page }) => {
    const errors: string[] = [];
    await enter(page, errors);
    await page.getByTestId('open-controls').click();
    await expect(page.getByTestId('controls-panel')).toBeVisible();
    const before = await page.getByTestId('hud-fingertip').textContent();
    const x0 = Number(before?.split(',')[0]);
    await page.getByTestId('field-x').fill((x0 + 10).toFixed(2));
    await page.getByTestId('field-x').press('Enter');
    await expect.poll(async () => Number((await page.getByTestId('hud-fingertip').textContent())?.split(',')[0])).toBeGreaterThan(x0 + 5);
    await expect(page.locator('.tl-scenario')).toHaveText('Manual exploration');
    expect(errors).toEqual([]);
  });

  test('comparison mode and geometry conversion are functional', async ({ page }) => {
    const errors: string[] = [];
    await enter(page, errors);
    await page.getByTestId('compare').click();
    await expect(page.getByTestId('compare-labels')).toContainText('Continuous geometry');
    await expect(page.getByTestId('compare-labels')).toContainText('Spaxel representation');
    await page.getByTestId('compare').click();
    await page.getByTestId('convert').click();
    await expect(page.getByTestId('inspector-heading')).toHaveText('HAND');
    await expect(page.getByTestId('convert')).toBeDisabled();
    await expect(page.getByTestId('inspector-heading')).toHaveText('FINGERTIP', { timeout: 60_000 });
    expect(errors).toEqual([]);
  });
});
