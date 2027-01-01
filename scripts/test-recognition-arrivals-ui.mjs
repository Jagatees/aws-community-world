// Run against Vite dev. Only browser responses use fixtures, keeping the
// checked-in profiles and badges intact even in months with no additions.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const base = new URL(process.env.COMMUNITY_TEST_URL || 'http://127.0.0.1:5173');
const fixtures = [
  { id: 'mapped', name: 'Mapped Arrival', location: 'Singapore', lat: 1.35, lng: 103.8, isNew: true },
  { id: 'unmapped', name: 'Unmapped Arrival', lat: 0, lng: 0, isNew: true },
  { id: 'existing', name: 'Existing Member', location: 'France', lat: 46.6, lng: 2.2, isNew: false },
];
const categories = [
  ['kiro-ambassadors', 'Kiro Ambassadors'],
  ['golden-jackets', 'Golden Jackets'],
  ['aws-ambassadors', 'AWS Ambassadors'],
];
const button = (parent, name) => parent.getByRole('button', { name, exact: true });
const badge = '[data-new-member-badge="true"]';
const browser = await chromium.launch({ args: ['--disable-webgl'] });
try {
  for (const mobile of [false, true]) {
    const page = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce',
    });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== base.origin) return route.abort();
      if (categories.some(([category]) => url.pathname === `/src/data/${category}.json`)) {
        return route.fulfill({ contentType: 'application/javascript', body: `export default ${JSON.stringify(fixtures)};` });
      }
      return route.continue();
    });

    for (const [category, label] of categories) {
      await page.goto(new URL(`/?tab=${category}&view=flat`, base).href);
      await page.getByText(/2 mapped \/ 3 profiles/).waitFor();
      if (mobile) {
        await button(page, 'More').click();
        await page.getByRole('button', { name: /Show new arrivals \(2\)/ }).click();
      } else {
        const toggle = button(page, `Show new ${label}`);
        assert.equal(await toggle.innerText(), 'New 2');
        await toggle.click();
      }
      const panel = page.getByRole('region', { name: `New ${label}`, exact: true });
      await panel.getByText(`${label} · 2 found`).waitFor();
      assert.equal(new URL(page.url()).searchParams.get('new'), '1');
      assert.equal(await panel.locator('article').count(), 2);
      assert.equal(await panel.locator('.new-arrivals-locate').count(), 1);
      await button(panel, 'Locate Mapped Arrival on the globe').waitFor();
      await page.getByText(/1 mapped \/ 2 profiles/).waitFor();
      await page.locator(`svg[aria-label="Flat world map"] ${badge}`).first().waitFor();
      await button(panel, 'Open Unmapped Arrival').click();
      await page.getByRole('dialog', { name: 'Unmapped Arrival' }).locator(badge).waitFor();
      await page.keyboard.press('Escape');

      await page.goto(new URL(`/?tab=${category}&view=list&new=1`, base).href);
      await page.getByText('2 entries', { exact: true }).waitFor();
      assert.equal(await page.locator(`article ${badge}`).count(), 2);
      assert.equal(await page.locator('article').filter({ hasText: 'Existing Member' }).count(), 0);
      await page.locator('article').filter({ hasText: 'Unmapped Arrival' }).getByText('Country not confirmed').waitFor();
      if (mobile) {
        await button(page, 'More').click();
        await page.getByRole('button', { name: /Show everyone/ }).click();
      } else {
        await button(page, `Show all ${label}`).click();
      }
      await page.getByText('3 entries', { exact: true }).waitFor();
      assert.equal(new URL(page.url()).searchParams.has('new'), false);
      assert.equal(await page.locator(`article ${badge}`).count(), 2);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      console.log(`PASS ${label} arrivals, map and directory (${mobile ? 'mobile' : 'desktop'})`);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
