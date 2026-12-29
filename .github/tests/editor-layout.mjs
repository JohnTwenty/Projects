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
  }

  await corridor.click();
  assert.equal(await page.locator('#segment-palette .selected').innerText(), 'corridor_3');
} finally {
  await browser.close();
}
