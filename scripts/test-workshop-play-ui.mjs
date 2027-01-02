import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { CHALLENGES, inLearningOrder, PASSPORT_KEY, practiceRun } from '../src/utils/workshopPlay.js';

const catalog = JSON.parse(await readFile('src/data/workshops.json', 'utf8'));
const bedrock = catalog.services.find(item => item.name === 'Amazon Bedrock');
const stock = catalog.workshops.filter(item => item.serviceIds.includes(bedrock.id)).sort(inLearningOrder);
const base = process.env.COMMUNITY_TEST_URL || 'http://127.0.0.1:5175';
const world = base + '/?view=workshops&mode=world';
const dir = 'tmp/workshops/play-qa';
await mkdir(dir, { recursive: true });
const errors = [];
const button = (root, name) => root.getByRole('button', { name, exact: true });
const dialog = (root, name) => root.getByRole('dialog', { name, exact: true });
const saved = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), PASSPORT_KEY);
const qa = async (page, name) => {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const overflows = await page.evaluate(() => [...document.querySelectorAll('.workshops-page,.world-quest,.quest-header,.quest-content,.world-panel,.cabinet-browser,.cabinet-browser article,.workshop-library,.workshops-inner')]
    .filter(el => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
    .map(el => [el.className, el.scrollWidth, el.clientWidth]));
  assert.deepEqual(overflows, [], 'No horizontal overflow on ' + name);
  await page.screenshot({ path: dir + '/' + name + '.png' });
};

async function visit(browser, width, height, { fallback = false, motion = 'reduce' } = {}) {
  const mobile = width < 500;
  const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, reducedMotion: motion });
  const page = await context.newPage();
  page.setDefaultTimeout(16000);
  page.on('pageerror', error => errors.push(error.stack));
  page.on('console', msg => {
    if (/THREE\.(?:WebGLProgram|BufferGeometry)|WebGL: INVALID|Maximum update depth|Unknown event handler/.test(msg.text())) errors.push(msg.text());
  });
  if (fallback) await page.addInitScript(key => {
    for (const method of ['getItem', 'setItem']) {
      const original = Storage.prototype[method];
      Storage.prototype[method] = function (name, ...args) {
        if (name === key) throw new DOMException('Storage blocked', 'SecurityError');
        return original.call(this, name, ...args);
      };
    }
  }, PASSPORT_KEY);
  await page.goto(world);
  await page.locator(fallback ? '.world-unavailable' : '[data-player]').waitFor();
  return page;
}

// Hit the rendered meshes via the actual canvas. No synthetic calls to scene internals.
async function pick(page, x, y, expected, touch = false) {
  const rect = await page.locator('.world-canvas canvas').boundingBox();
  const point = [rect.x + x * rect.width, rect.y + y * rect.height];
  if (touch) return page.touchscreen.tap(...point);
  await page.mouse.move(...point);
  const tip = page.locator('.world-hover-tip');
  await tip.waitFor();
  assert.equal(await tip.textContent(), expected);
  await page.mouse.click(...point);
}

async function solve(page, quest, prefix, { retry = false, touch = false } = {}) {
  const panel = dialog(page, 'Cloud quests');
  await button(panel, quest.title).click();
  await qa(page, prefix + '-' + quest.id);
  for (const [i, step] of quest.steps.entries()) {
    const choice = id => panel.locator('[data-answer="' + id + '"]');
    if (retry) {
      const wrong = step.choices.find(id => id !== step.answer);
      await choice(wrong).click();
      assert.ok((await panel.getByRole('status').innerText()).includes(step.hints[step.choices.indexOf(wrong)]));
      assert.equal(await panel.locator('[data-connected="true"]').count(), i);
      assert.equal(await panel.locator('.quest-next').count(), 0);
    }
    if (touch) await choice(step.answer).tap();
    else await choice(step.answer).press('Enter');
    assert.ok((await panel.getByRole('status').innerText()).includes(step.why));
    assert.equal(await panel.locator('[data-connected="true"]').count(), i + 1);
    const next = panel.locator('.quest-next');
    await next.waitFor();
    assert.ok(await next.evaluate(el => el === document.activeElement));
    await next.press('Enter');
  }
  await panel.locator('.quest-trial').waitFor();
  for (let i = 0; i <= 3; i++) {
    if (i) await panel.locator('.quest-trial button').click();
    assert.equal(await panel.locator('.quest-trial h3').textContent(), practiceRun(quest.id, i).title);
  }
  await qa(page, prefix + '-' + quest.id + '-result');
}

async function desktop(browser) {
  const page = await visit(browser, 1440, 960);
  await qa(page, 'desktop-entrance');
  await pick(page, .67, .6, 'Play a quest');
  const quest = dialog(page, 'Cloud quests');
  await quest.waitFor();
  await page.waitForFunction(() => document.querySelector('.app-header').inert);
  await quest.locator('h2').focus();
  await page.keyboard.press('Shift+Tab');
  assert.ok(await quest.evaluate(el => el.contains(document.activeElement) && !document.activeElement.closest('.quest-options')),
    'Shift+Tab from the heading steps back toward the model controls');
  await button(quest, 'Photo booth').focus();
  await page.keyboard.press('Shift+Tab');
  assert.ok(await quest.locator('.quest-options button').last().evaluate(el => el === document.activeElement));
  await page.keyboard.press('Tab');
  assert.ok(await button(quest, 'Photo booth').evaluate(el => el === document.activeElement));
  await button(quest, 'Rotate model right').click();
  await button(quest, 'Rotate model left').click();
  for (const entry of CHALLENGES) await solve(page, entry, 'desktop', { retry: true });
  assert.deepEqual((await saved(page)).stamps.slice().sort(), CHALLENGES.map(item => item.id).sort());
  await quest.locator('.sky-reward').click();
  const show = dialog(page, 'Carnival sky show');
  await show.waitFor();
  await qa(page, 'desktop-show');
  await button(show, 'Heart').click();
  await show.locator('canvas').click({ position: { x: 330, y: 280 } });
  await page.keyboard.press('Escape');
  await quest.waitFor();
  const related = quest.locator('.quest-related button').first();
  await related.click();
  const preview = dialog(page, 'Workshop details');
  await preview.waitFor();
  assert.equal(await page.getByRole('dialog').count(), 1);
  await button(preview, 'Back to quest').click();
  await related.waitFor();
  assert.ok(await related.evaluate(el => el === document.activeElement));
  await page.keyboard.press('Escape');
  await page.locator('[data-player]').waitFor();
  assert.ok(await page.locator('.world-canvas canvas').evaluate(el => el === document.activeElement));
  assert.ok(await page.locator('.app-header').evaluate(el => !el.inert));
  const before = await page.locator('[data-player]').evaluate(n => [n.getAttribute('cx'), n.getAttribute('cy')]);
  await button(page, 'Switch to light theme').click();
  assert.deepEqual(await page.locator('[data-player]').evaluate(n => [n.getAttribute('cx'), n.getAttribute('cy')]), before);
  await button(page, 'Switch to dark theme').click();
  await pick(page, .87, .43, 'Enter Amazon Bedrock');
  await button(page, 'Exit shop').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('service'), bedrock.id);
  await qa(page, 'desktop-arcade');
  await pick(page, .21, .51, stock[0].title);
  await preview.waitFor();
  assert.equal(await preview.locator('h2').innerText(), stock[0].title);
  assert.equal(await preview.getByRole('link', { name: 'Start workshop' }).getAttribute('href'), stock[0].url);
  await page.keyboard.press('Escape');
  await button(page, 'Workshops').click();
  const directory = page.getByRole('region', { name: 'World directory' });
  const ids = root => root.locator('[data-workshop-item]').evaluateAll(nodes => nodes.map(n => n.dataset.workshopItem));
  assert.deepEqual(await ids(directory), stock.map(w => w.id));
  await button(directory, 'Level 100–200').click();
  assert.deepEqual(await ids(directory), stock.filter(w => ['100', '200'].includes(w.level)).map(w => w.id));
  await button(directory, 'Up to 1 hour').click();
  assert.deepEqual(await ids(directory), stock.filter(w => ['100', '200'].includes(w.level) && w.durationHours > 0 && w.durationHours <= 1).map(w => w.id));
  await directory.getByRole('textbox').fill('zzzz unavailable lab zzzz');
  assert.deepEqual(await ids(directory), []);
  await button(directory, 'Clear filters').click();
  assert.equal((await ids(directory)).length, stock.length);
  await button(directory, 'Sandbox').click();
  await qa(page, 'desktop-filtered');
  const labs = stock.filter(w => w.sandboxAvailable);
  assert.deepEqual(await ids(directory), labs.map(w => w.id));
  await directory.locator('[data-workshop-item]').first().click();
  await preview.locator('summary').click();
  assert.match(await preview.locator('.workshop-access').innerText(), /8-hour/);
  assert.equal(await preview.getByRole('link', { name: 'AWS Builder Center' }).getAttribute('href'), catalog.sourceUrl);
  // Keep the host clipboard untouched while exercising both browser outcomes.
  let copied = '';
  await page.exposeFunction('captureTitle', value => { copied = value; });
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
    configurable: true, value: { writeText: window.captureTitle },
  }));
  await button(preview, 'Copy workshop title').click();
  await preview.getByText('Title copied', { exact: true }).waitFor();
  assert.equal(copied, labs[0].title);
  await button(preview, 'Save').click();
  await button(preview, 'Mark complete').click();
  await button(preview, 'Add to cleanup list').click();
  await qa(page, 'desktop-setup');
  await page.context().route(labs[0].url, route => route.fulfill({ contentType: 'text/html', body: '<p>Workshop link intercepted</p>' }));
  const opening = page.waitForEvent('popup');
  await preview.getByRole('link', { name: 'Open workshop in a new tab' }).click();
  const popup = await opening;
  assert.equal(popup.url(), labs[0].url);
  await popup.close();
  await page.keyboard.press('Escape');
  assert.deepEqual(await ids(directory), labs.map(w => w.id));
  await button(page, 'Close panel').click();
  await page.reload();
  await button(page, 'Exit shop').waitFor();
  const activity = await saved(page);
  for (const key of ['saved', 'recent', 'completed', 'cleanup']) assert.deepEqual(activity[key], [labs[0].id]);
  assert.equal(activity.stamps.length, 3);
  await button(page, 'My workshops').click();
  await qa(page, 'desktop-library');
  const library = page.getByRole('region', { name: 'My workshops' });
  await button(library, 'Remove from cleanup list').click();
  await library.getByRole('button', { name: /^Saved / }).click();
  await library.locator('.library-entry > button').first().click();
  await preview.waitFor();
  await page.goBack();
  await page.locator('[data-player]').waitFor();
  assert.equal(await page.getByRole('dialog').count(), 0, 'Back dismisses stale previews');
  await button(page, 'Find a workshop').click();
  const global = page.getByRole('region', { name: 'Workshop finder' });
  await button(global, 'Sandbox').click();
  assert.equal((await ids(global)).length, catalog.workshops.filter(w => w.sandboxAvailable).length);
  await global.getByRole('combobox', { name: 'Language' }).selectOption('ja');
  assert.equal((await ids(global)).length, catalog.workshops.filter(w => w.sandboxAvailable && w.languages.includes('ja')).length);
  await button(page, 'Card view').click();
  await button(page, 'My workshops').click();
  await library.waitFor();
  assert.equal(await library.locator('.library-entry > a').getAttribute('href'), labs[0].url);
  assert.deepEqual((await saved(page)).cleanup, []);
  await qa(page, 'desktop-library-cards');
  // Changes made in a second tab should appear here without a page reload.
  const other = await page.context().newPage();
  await other.goto(base + '/?view=workshops&browse=library');
  await button(other.locator('.library-entry'), 'Saved').click();
  await library.locator('.library-empty').waitFor();
  await other.close();
  await page.context().close();
}

async function phone(browser) {
  const page = await visit(browser, 390, 844);
  await qa(page, 'phone-entrance');
  await pick(page, .695, .575, null, true);
  await dialog(page, 'Cloud quests').waitFor();
  await solve(page, CHALLENGES[0], 'phone', { retry: true, touch: true });
  await page.setViewportSize({ width: 320, height: 568 });
  await qa(page, 'narrow-result');
  await button(page, 'Ticket booth').tap();
  await qa(page, 'narrow-quest');
  await page.setViewportSize({ width: 844, height: 390 });
  await qa(page, 'landscape-quest');
  await page.setViewportSize({ width: 390, height: 844 });
  await button(page, 'Close quests').tap();
  await page.locator('[data-player]').waitFor();
  await pick(page, .9, .45, null, true);
  await button(page, 'Exit shop').waitFor();
  await qa(page, 'phone-arcade');
  await pick(page, .17, .49, null, true);
  const preview = dialog(page, 'Workshop details');
  await preview.waitFor();
  assert.equal(await preview.locator('h2').innerText(), stock[0].title);
  await preview.locator('summary').tap();
  await button(preview, 'Add to cleanup list').tap();
  await qa(page, 'phone-setup');
  await button(page, 'Close computer').tap();
  await button(page, 'Exit shop').tap();
  await button(page, 'My workshops').tap();
  await qa(page, 'phone-library');
  await button(page, 'Card view').tap();
  await page.setViewportSize({ width: 320, height: 568 });
  await button(page, 'My workshops').tap();
  await qa(page, 'narrow-library-cards');
  await button(page, 'With sandbox').tap();
  await page.locator('.workshop-result summary').first().tap();
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }));
  const firstLab = page.locator('.workshop-result').first();
  await button(firstLab, 'Copy workshop title').tap();
  const manual = firstLab.getByRole('textbox', { name: 'Workshop title to copy' });
  const title = await firstLab.locator('h3 a').innerText();
  assert.equal(await manual.inputValue(), title);
  await manual.tap();
  assert.deepEqual(await manual.evaluate(input => [input.selectionStart, input.selectionEnd]), [0, title.length]);
  await qa(page, 'narrow-sandbox');
  await page.context().close();
}

async function resilience(browser) {
  const page = await visit(browser, 960, 720, { motion: 'no-preference' });
  await button(page, 'Call Kiro').click();
  const guide = page.getByRole('region', { name: 'Kiro service guide' });
  await guide.getByRole('checkbox', { name: 'Open shops only' }).check();
  assert.equal(await guide.locator('[data-guide-service]').filter({ hasText: 'Closed' }).count(), 0);
  const open = new Set(catalog.workshops.flatMap(item => item.serviceIds));
  assert.ok((await guide.getByRole('status').innerText()).startsWith(open.size + ' shops'));
  await button(guide, 'Find a starter lab').click();
  const finder = page.getByRole('region', { name: 'Workshop finder' });
  assert.equal(await finder.locator('[data-workshop-item]').count(), catalog.workshops.filter(item => ['100', '200'].includes(item.level)).length);
  await button(page, 'Close panel').click();
  await page.evaluate(({ key, ids }) => localStorage.setItem(key, JSON.stringify({ stamps: ids })), { key: PASSPORT_KEY, ids: CHALLENGES.map(x => x.id) });
  await page.reload();
  await button(page, 'Play quests').click();
  await button(page, 'Launch sky show').click();
  await page.locator('.world-canvas canvas').evaluate(el => el.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  const fallback = page.locator('.quest-show.is-flat');
  await fallback.waitFor();
  assert.match(await fallback.evaluate(el => getComputedStyle(el).backgroundImage), /workshop-world\.jpg/);
  await button(fallback, 'Star').click();
  await button(page, 'Back to quests').click();
  await button(page, 'Close quests').click();
  await button(page, 'Open directory').waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Play quests');
  await page.context().close();
}

async function blocked(browser) {
  const page = await visit(browser, 390, 844, { fallback: true });
  await button(page, 'Play quests').click();
  await solve(page, CHALLENGES[0], 'fallback', { retry: true });
  assert.match(await page.locator('.quest-won').textContent(), /Session only/);
  await button(page, 'Close quests').click();
  await button(page, 'Open directory').click();
  const closed = catalog.services.find(item => !catalog.workshops.some(workshop => workshop.serviceIds.includes(item.id)));
  await page.getByRole('textbox', { name: 'Find a service shop' }).fill(closed.name);
  await page.locator('[data-shop="' + closed.id + '"]').click();
  const alternatives = page.locator('.workshop-world-detail .world-directory-items button');
  assert.equal(await alternatives.count(), 3);
  await alternatives.first().click();
  await page.locator('[data-workshop-item]').first().click();
  const preview = dialog(page, 'Workshop details');
  await button(preview, 'Save').click();
  await button(preview, 'Keep exploring the shop').click();
  await button(page, 'My workshops').click();
  assert.match(await page.locator('.library-note').first().innerText(), /Storage is unavailable/);
  assert.equal(await page.locator('.library-entry').count(), 1);
  await page.context().close();
}

const browser = await chromium.launch();
try {
  await desktop(browser);
  await phone(browser);
  await resilience(browser);
} finally { await browser.close(); }
const fallback = await chromium.launch({ args: ['--disable-webgl'] });
try { await blocked(fallback); } finally { await fallback.close(); }
assert.deepEqual(errors, []);
console.log('Play checks passed for mesh picking, three builds, retries, practice, rewards, recommendations, filters, progress, history, touch, narrow layouts and blocked WebGL/storage.');
