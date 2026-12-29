import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 1363, height: 936 } });
  await page.goto('http://127.0.0.1:8000/public/index.html');
  const corridor = page.getByText('corridor_3', { exact: true });
  await corridor.waitFor();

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
    assert.ok(map.width > 0 && map.x + map.width <= panel.x, 'Map overlaps sidebar');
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
  const size = Math.min(map.width, map.height) / 40;
  const clickCell = (x, y) => page.mouse.click(map.x + (x + 0.5) * size, map.y + (y + 0.5) * size);
  const moving = page.locator('#selection-list .del[title="Delete section"]');
  await clickCell(3, 3);
  await page.keyboard.press('Escape');
  await clickCell(4, 4);
  assert.ok(await moving.isVisible());
  await clickCell(12, 12);
  assert.equal(await moving.count(), 0);
  await clickCell(4, 4);
  assert.equal(await moving.count(), 0);
  await clickCell(12, 12);
  assert.ok(await moving.isVisible());
  await page.keyboard.press('Escape');
  await clickCell(12, 12);
  await moving.click();
  await clickCell(12, 12);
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
} finally {
  await browser.close();
}
