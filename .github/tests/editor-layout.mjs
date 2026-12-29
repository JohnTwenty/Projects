import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 1363, height: 936 } });
  await page.goto('http://127.0.0.1:8000/public/index.html');
  const corridor = page.getByText('corridor_3', { exact: true });
  await corridor.waitFor();

  const boardPixels = 45 * 64;
  for (const [width, height] of [[1363, 936], [1024, 600], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(() => {
      const canvas = document.querySelector('#viewport');
      return canvas.width === canvas.clientWidth && canvas.height === canvas.clientHeight;
    });
    // Check before clicking, since automation can scroll a clipped panel into view.
    const panel = await page.locator('#side-panel').boundingBox();
    const map = await page.locator('#viewport').boundingBox();
    assert.ok(panel.width > 0 && panel.x + panel.width <= width, 'Sidebar outside viewport');
    const pane = await page.locator('#viewport-wrap').boundingBox();
    assert.ok(pane.width > 0 && pane.x + pane.width <= panel.x, 'Map overlaps sidebar');
    assert.equal(map.width, boardPixels);
    assert.equal(map.height, boardPixels);
    assert.ok(await page.locator('#viewport-wrap').evaluate(el =>
      getComputedStyle(el).overflow === 'auto' &&
      el.scrollWidth > el.clientWidth && el.scrollHeight > el.clientHeight
    ));
    assert.deepEqual(await page.locator('#overlay').boundingBox(), map);
    const labels = page.locator('#token-palette button div');
    assert.ok(await labels.count() > 0);
    assert.ok(await labels.evaluateAll(nodes => nodes.every(label => {
      const button = label.parentElement.getBoundingClientRect();
      const box = label.getBoundingClientRect();
      return box.bottom <= button.bottom - 2 && box.top >= button.top;
    })), 'Token labels must fit inside their buttons');
  }

  await corridor.click();
  assert.equal(await page.locator('#segment-palette .selected').innerText(), 'corridor_3');
  const map = await page.locator('#viewport').boundingBox();
  const size = 64;
  const clickCell = (x, y) => page.mouse.click(map.x + (x + 0.5) * size, map.y + (y + 0.5) * size);
  const moving = page.locator('#selection-list .del[title="Delete section"]');
  await clickCell(3, 3);
  await page.keyboard.press('Escape');
  await clickCell(4, 4);
  assert.ok(await moving.isVisible());
  await clickCell(10, 9);
  assert.equal(await moving.count(), 0);
  await clickCell(4, 4);
  assert.equal(await moving.count(), 0);
  await clickCell(10, 9);
  assert.ok(await moving.isVisible());
  await page.keyboard.press('Escape');
  await clickCell(10, 9);
  await moving.click();
  await clickCell(10, 9);
  assert.equal(await moving.count(), 0);

  // A rotated two-cell corridor occupies three columns and two rows.
  await page.getByText('corridor_2', { exact: true }).click();
  await page.keyboard.press('r');
  await clickCell(5, 5);
  await page.keyboard.press('Escape');
  await clickCell(6, 7);
  assert.equal(await moving.count(), 0);
  await clickCell(6, 6);
  assert.ok(await moving.isVisible());
  assert.match(await page.locator('#selection-list').innerText(), /corridor_2/);
  await page.keyboard.press('Escape');

  // Choose one counter without disturbing the other counter or its section.
  const selection = page.locator('#selection-list');
  const held = selection.locator('[title="Delete counter"]');
  for (const name of ['marine', 'door']) {
    await page.locator('#token-palette').getByRole('button', { name, exact: true }).click();
    await clickCell(6, 6);
    await page.keyboard.press('Escape');
  }
  await clickCell(6, 6);
  assert.equal(await selection.locator('li').count(), 3);
  await selection.getByRole('button', { name: 'marine', exact: true }).click();
  assert.ok(await held.isVisible());
  await page.keyboard.press('r');
  await clickCell(9, 7);
  assert.equal(await held.count(), 0);
  await clickCell(6, 6);
  assert.match(await selection.innerText(), /door/);
  await page.keyboard.press('Escape');
  await page.keyboard.down('Shift');
  await clickCell(6, 6);
  await page.keyboard.up('Shift');
  await selection.getByRole('button', { name: 'corridor_2' }).click();
  assert.ok(await moving.isVisible());
  await page.keyboard.press('Escape');
  await clickCell(9, 7);
  assert.ok(await held.isVisible());
  await held.click();
  await clickCell(9, 7);
  assert.equal(await selection.locator('li').count(), 0);

  // Scroll both axes with a marine in hand. The sprite should follow a stationary pointer.
  await page.setViewportSize({ width: 1024, height: 600 });
  await page.getByRole('button', { name: 'marine', exact: true }).click();
  const pane = page.locator('#viewport-wrap');
  const panelBefore = await page.locator('#side-panel').boundingBox();
  await page.mouse.move(map.x + 160, map.y + 160);
  await pane.evaluate(el => el.scrollTo(20 * 64, 25 * 64));
  await page.waitForFunction(() => {
    const ctx = document.querySelector('#overlay').getContext('2d');
    return ctx.getImageData(22 * 64, 27 * 64, 64, 64).data.some(v => v > 0);
  });
  assert.deepEqual(await page.locator('#side-panel').boundingBox(), panelBefore);
  const scrolled = await page.locator('#viewport').boundingBox();
  assert.deepEqual(await page.locator('#overlay').boundingBox(), scrolled);
  assert.equal(scrolled.x, map.x - 20 * 64);
  assert.equal(scrolled.y, map.y - 25 * 64);
  await page.mouse.click(map.x + 160, map.y + 160);
  await page.keyboard.press('Escape');
  await page.mouse.click(map.x + 160, map.y + 160);
  assert.match(await page.locator('#selection-list').innerText(), /marine/);
  // Load the original 40x40 mission and exercise the new bottom-right square.
  await page.getByRole('button', { name: 'Load', exact: true }).click();
  await page.getByText('Suicide-Mission', { exact: true }).click();
  await page.locator('.modal-overlay').waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'marine', exact: true }).click();
  await pane.evaluate(el => el.scrollTo(el.scrollWidth, el.scrollHeight));
  assert.ok(await pane.evaluate((el, pixels) => el.scrollTop + el.clientHeight === pixels &&
    el.scrollLeft + el.clientWidth === pixels, boardPixels));
  const end = await page.locator('#viewport').boundingBox();
  await page.mouse.click(end.x + boardPixels - 32, end.y + boardPixels - 32);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  const saved = await readFile(await (await download).path(), 'utf8');
  assert.match(saved, /^board: 45$/m);
  assert.ok(saved.includes('corridor_5 pos=(0,10) rot=90'));
  assert.ok(saved.includes('marine pos=(44,44)'));

  await page.goto('http://127.0.0.1:8000/public/game.html');
  await page.getByRole('button', { name: 'OK', exact: true }).click();
  await page.waitForFunction(pixels => {
    const canvas = document.querySelector('#viewport');
    return canvas.width === pixels && canvas.clientWidth === pixels && canvas.clientHeight === pixels;
  }, boardPixels);
} finally {
  await browser.close();
}
