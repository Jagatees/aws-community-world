// Run against Vite dev or preview. External images and services are deliberately offline.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium, firefox, webkit } from 'playwright';
import { builderLocationKey, clusterMembersByCoordinates, hasMappedLocation } from '../src/utils/mapCoordinates.js';
import { getRepresentedMemberCount as count } from '../src/utils/memberCounts.js';
import { LOAD_TIMEOUT_MS } from '../src/utils/loadErrors.js';

const base = new URL(process.env.COMMUNITY_TEST_URL || 'http://127.0.0.1:5173');
const engine = { chromium, firefox, webkit }[process.env.BROWSER || 'chromium'];
const data = async name => JSON.parse(await readFile(new URL(`../src/data/${name}.json`, import.meta.url), 'utf8'));
const hero = (await data('heroes')).find(member => hasMappedLocation(member) && member.location.includes('Singapore'));
const search = encodeURIComponent(hero.name);
const map = 'svg[aria-label="Flat world map"]';
const label = '.minimal-marker-label[data-interactive="true"]';
const earthMarker = '[data-globe-marker="location"]:not([inert])';
const button = (page, name) => page.getByRole('button', { name, exact: true });
const url = query => new URL(`/?${query}`, base).href;
const component = name => new RegExp(`/(?:src/components|assets)/${name}(?:-[^/]+)?\\.jsx?(?:\\?|$)`);
const browser = await engine.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH });
const failures = [];

async function check(name, run, options = {}) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 850 }, reducedMotion: 'reduce', ...options });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (/passive event listener|maximum update depth|too many active webgl contexts|blocked aria-hidden|detached.*canvas|cannot read properties|THREE\.Clock:.*deprecated/i.test(message.text())) {
      errors.push(message.text().slice(0, 250));
    }
  });
  await page.routeWebSocket('**', socket => socket.onMessage(() => {}));
  await page.route('**/*', route => new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort());
  try {
    await run(page);
    assert.deepEqual(errors, []);
    console.log('PASS', name);
  } catch (error) {
    console.error('FAIL', name, error.message.slice(0, 800), errors.slice(0, 3));
    failures.push(error);
  } finally {
    await page.close();
  }
}

async function noWebGL(page) {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type.includes('webgl') ? null : getContext.call(this, type, ...args);
    };
  });
}

async function openAndCloseProfile(page, activate) {
  await activate();
  const dialog = page.getByRole('dialog', { name: hero.name, exact: true });
  await dialog.waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
}

async function loseContext(canvasLocator) {
  const lost = await canvasLocator.evaluate(canvas => {
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    const extension = gl?.getExtension('WEBGL_lose_context');
    extension?.loseContext();
    return Boolean(extension);
  });
  assert.ok(lost, 'the test requires a real WebGL context');
}

async function loseAndRecover(page, selector) {
  await loseContext(page.locator('canvas').first());
  const backup = page.locator(map);
  await backup.waitFor();
  await openAndCloseProfile(page, () => button(backup, hero.name).press('Enter'));
  await button(page, 'Retry globe').click();
  await page.locator(selector).first().waitFor();
  assert.equal(await backup.count(), 0);
}

// Removing a canvas alone can leave a live WebGL context behind until GC.
// Hold a reference across navigation to verify the renderer releases it.
async function leaveGlobeForDirectory(page) {
  const context = await page.locator('canvas').first().evaluateHandle(
    canvas => canvas.getContext('webgl2') || canvas.getContext('webgl')
  );
  try {
    assert.ok(await context.evaluate(gl => Boolean(gl && !gl.isContextLost())));
    await button(page, 'Directory').click();
    await page.locator('article').first().waitFor();
    await page.waitForFunction(gl => gl.isContextLost(), context);
  } finally {
    await context.dispose();
  }
}

async function checkHome(page) {
  const textureRequests = [];
  page.on('request', request => {
    if (/\/textures\/earth-(blue-marble|night)\./.test(request.url())) textureRequests.push(request.url());
  });
  const day = page.waitForResponse('**/textures/earth-blue-marble.avif');
  const night = page.waitForResponse('**/textures/earth-night.avif');
  await page.goto(base.href);
  const home = page.locator('[data-home-section="community"]');
  const enter = button(home, 'Enter the Globe');
  await enter.waitFor();
  await page.keyboard.press('Tab');
  assert.ok(await home.evaluate(el => el.contains(document.activeElement)), 'focus escaped behind the introduction');
  const canvas = home.locator('canvas');
  await canvas.waitFor();
  for (const response of await Promise.all([day, night])) assert.ok(response.ok());
  assert.equal(textureRequests.length, 2, 'home must reuse preloaded textures');
  for (const [width, height] of [[667, 375], [320, 568], [390, 844]]) {
    await page.setViewportSize({ width, height });
    await enter.tap({ trial: true });
    const rect = await canvas.boundingBox();
    assert.ok(rect.width > 0 && rect.height > 0);
  }
  await loseContext(canvas);
  await home.locator('.mobile-home-globe--fallback').waitFor();
  await enter.tap();
  await page.locator(label).first().waitFor();
}

async function checkDesktopHome(page) {
  await page.goto(base.href);
  const globe = page.locator('.mobile-home-globe--ready');
  await globe.locator('canvas').waitFor();
  await globe.locator('.mobile-home__person-marker:visible').first().waitFor();
  await button(page, 'Community preview. Switch to Events').click();
  await globe.locator('canvas').waitFor();
  assert.equal(await globe.locator('.mobile-home__person-marker').count(), 0);
  await page.route('**/textures/earth-blue-marble.avif', route => route.abort());
  await page.reload();
  await page.locator('.mobile-home-globe--fallback').waitFor();
  await button(page, 'Explore the Community Globe').click({ trial: true });
}

async function checkDownloads(page) {
  await noWebGL(page);
  const block = route => route.abort();
  const scene = component('FlatMapScene');
  await page.route(scene, block);
  await page.goto(url(`view=flat&q=${search}`));
  await page.getByText('Could not load the map.').waitFor();
  await page.unroute(scene, block);
  await button(page, 'Reload page').click();
  const marker = button(page.locator(map), hero.name);
  await marker.waitFor();
  const profile = component('ProfileCard');
  await page.route(profile, block);
  await marker.press('Enter');
  await page.getByText('Could not load profile details.').waitFor();
  await page.keyboard.press('Escape');
  await page.getByText('Could not load profile details.').waitFor({ state: 'detached' });
  await page.unroute(profile, block);
  await page.reload();
  await openAndCloseProfile(page, () => marker.press('Enter'));
  const summary = /\/(src\/data|assets)\/community-builders-clusters(?:-[^/]+)?\.(json|js)(?:\?|$)/;
  let blocked = 0;
  await page.route(summary, route => { blocked++; return route.abort(); });
  await page.goto(url('view=flat&tab=community-builders'));
  await page.locator(`${map} [data-map-cluster="area"]`).first().waitFor();
  assert.ok(blocked, 'Builder summary was not intercepted');
  assert.equal(await page.getByText('Could not load community data.').count(), 0);
}

async function checkPanelDownloads(page) {
  await noWebGL(page);
  const block = route => route.abort();
  for (const [name, query, action] of [
    ['Country3DControl', 'view=flat&tab=cloud-clubs', 'Reload for 3D countries'],
    ['ListScene', `view=list&q=${search}`, 'Back to globe'],
    ['CommunityDaysScene', 'view=flat&tab=community-days', 'Back to globe'],
    ['NewArrivalsPanel', 'view=flat&new=1', 'Close'],
    ['KiroAvatarOverlay', 'view=flat&tab=kiro-ambassadors', null],
    ['NewsPanel', 'view=flat&tab=news', 'Close'],
  ]) {
    const chunk = component(name);
    await page.route(chunk, block);
    await Promise.all([
      page.waitForEvent('requestfailed', { predicate: request => chunk.test(request.url()) }),
      page.goto(url(query), { waitUntil: 'domcontentloaded' }),
    ]);
    await page.unroute(chunk, block);
    if (action === 'Reload for 3D countries') {
      await button(page, action).waitFor();
    } else if (action) {
      await button(page.getByRole('alert'), action).click();
    }
    await page.locator(map).waitFor();
    if (name === 'ListScene') await button(page.locator(map), hero.name).waitFor();
    if (name === 'NewArrivalsPanel') await button(page, 'Show new arrivals list').waitFor();
    if (name === 'NewsPanel') await button(page, 'Open news panel').waitFor();
    assert.equal(await page.getByRole('alert').count(), 0, name);
  }
}

async function checkDelayedDownloads(page) {
  await noWebGL(page);
  await page.clock.install();
  const scene = component('FlatMapScene');
  const people = /\/(src\/data|assets)\/heroes(?:-[^/]+)?\.(json|js)(?:\?|$)/;
  const profile = component('ProfileCard');
  const pending = new Map();
  for (const pattern of [scene, people, profile]) {
    await page.route(pattern, route => { pending.set(pattern, route); });
  }
  await Promise.all([
    page.waitForRequest(scene), page.waitForRequest(people),
    page.goto(url(`view=flat&q=${search}`), { waitUntil: 'domcontentloaded' }),
  ]);
  await page.getByText('Loading globe...').waitFor();
  await page.clock.fastForward(LOAD_TIMEOUT_MS + 100);
  await page.getByText(/Loading this view is taking longer/).waitFor();
  await page.getByText(/Community data is taking longer/).waitFor();
  await pending.get(scene).continue();
  await page.locator(map).waitFor();
  await pending.get(people).continue();
  const marker = button(page.locator(map), hero.name);
  await marker.waitFor();
  assert.equal(await page.getByRole('alert').count(), 0);
  await Promise.all([page.waitForRequest(profile), marker.press('Enter')]);
  await page.clock.fastForward(LOAD_TIMEOUT_MS + 100);
  await page.getByText(/Loading profile details is taking longer/).waitFor();
  await page.keyboard.press('Escape');
  await pending.get(profile).continue();
  await page.waitForLoadState('networkidle');
  assert.equal(await page.getByRole('dialog').count(), 0, 'late profile reopened after dismissal');
  await openAndCloseProfile(page, () => marker.press('Enter'));
}

async function checkNewsPins(page) {
  await noWebGL(page);
  // A single story makes pin activation deterministic between feed updates.
  const story = {
    id: 'map-test', title: 'Community news from Singapore', authorName: hero.name,
    location: hero.location, lat: hero.lat, lng: hero.lng, tags: [], url: 'https://example.com/story',
    likesCount: 1, commentsCount: 0,
  };
  const feed = /\/(?:src\/data|assets)\/news(?:-[^/]+)?\.json(?:\?|$)/;
  await page.route(feed, route => route.fulfill({ json: { latest: [story], trending: [] } }));
  const panel = page.locator('#news-panel');
  const card = button(panel, story.title);
  const pin = button(page.locator(map), story.title);
  const toggle = button(page, 'Open news panel');
  for (const [width, height] of [[390, 844], [667, 375], [820, 817], [1366, 850]]) {
    await page.setViewportSize({ width, height });
    await page.goto(url('tab=news&view=flat'));
    await button(panel, 'Close news panel').tap({ trial: true });
    await card.tap();
    await pin.waitFor();
    assert.equal(await panel.locator('article button').getAttribute('aria-pressed'), 'true');
    if (width >= 1024) {
      assert.equal(await panel.evaluate(el => Boolean(el.closest('[inert]'))), false);
      await button(panel, 'Close news panel').press('Escape');
    } else {
      await page.waitForFunction(() => document.activeElement?.hasAttribute('data-map-surface'));
    }
    await toggle.waitFor();
    assert.equal(await panel.evaluate(el => Boolean(el.closest('[inert]'))), true);
    await pin.tap();
    await button(panel, 'Close news panel').waitFor();
    assert.equal(await panel.evaluate(el => Boolean(el.closest('[inert]'))), false);
    await button(panel, 'Close news panel').press('Escape');
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Open news panel');
  }
}

async function checkExperimentRecovery(page) {
  await page.goto(url('view=experimental'));
  const picker = page.getByRole('navigation', { name: 'Choose an experiment' });
  await picker.getByRole('button', { name: /Global Infra/ }).click();
  await page.getByRole('tab', { name: 'Asia Pacific' }).click();
  const event = page.locator('.global-infra__region-list button').first();
  await event.click();
  const name = await event.innerText();
  await loseContext(page.locator('.global-infra canvas'));
  await page.locator('.global-infra__visual').locator(map).waitFor();
  await button(page, 'Retry globe').tap();
  await page.locator('.global-infra canvas').waitFor();
  assert.equal(await page.locator('.global-infra__region-list [aria-pressed=true]').innerText(), name);
  await picker.getByRole('button', { name: /Event Reveal/ }).click();
  await button(page, 'Start event tour').click();
  await page.getByText('STOP 02 / 04', { exact: true }).waitFor();
  await loseContext(page.locator('.event-reveal canvas'));
  await button(page, 'Retry globe').tap();
  await page.locator('.event-reveal canvas').waitFor();
  await page.waitForTimeout(250);
  assert.match(await page.locator('.event-reveal__journey').innerText(), /STOP 0[234]|TOUR COMPLETE/);
  await button(page, 'Replay event tour').waitFor({ timeout: 18000 });
  await button(page, 'Replay event tour').click();
  await page.getByText('STOP 01 / 04', { exact: true }).waitFor();
  await picker.getByRole('button', { name: /Hero Orbit/ }).click();
  await page.locator('.experimental-globe__portrait:not([inert])').first().waitFor();
}

async function checkEarth(page) {
  await page.addInitScript(() => {
    window.earthDraws = 0;
    const gl = WebGL2RenderingContext.prototype;
    const draw = gl.drawElements;
    gl.drawElements = function (...args) {
      if (this.canvas.isConnected) window.earthDraws++;
      return draw.apply(this, args);
    };
  });
  await page.goto(url(`view=orbit&q=${search}`));
  const marker = page.locator(earthMarker);
  await marker.waitFor();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(450);
  const idle = await page.evaluate(() => window.earthDraws);
  assert.ok(idle > 0, 'Earth should have rendered');
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => window.earthDraws), idle, 'reduced-motion Earth should stop drawing');
  for (let i = 0; i < 14; i++) await button(page, 'Zoom in').click();
  await page.waitForFunction(before => window.earthDraws > before, idle);
  await page.waitForTimeout(300);
  assert.equal(await marker.count(), 1, 'zoom must never pass through the marker shell');
  assert.equal(await marker.locator('img').count(), 0, 'a failed portrait should leave a badge');
  await openAndCloseProfile(page, () => marker.click());
  for (let i = 0; i < 14; i++) await button(page, 'Zoom out').click();
  await openAndCloseProfile(page, () => marker.press('Enter'));
  await loseAndRecover(page, earthMarker);
  await leaveGlobeForDirectory(page);
}

async function checkStalledTexture(page) {
  await page.clock.install();
  const texture = '**/textures/earth-blue-marble.avif';
  const pending = [];
  await page.route(texture, route => { pending.push(route); });
  await page.goto(url(`view=orbit&q=${search}`), { waitUntil: 'domcontentloaded' });
  await page.locator(earthMarker).waitFor();
  assert.ok(pending.length);
  await page.clock.fastForward(LOAD_TIMEOUT_MS + 100);
  await page.locator(map).waitFor();
  await page.unroute(texture);
  for (const request of pending) await request.abort();
  await button(page, 'Retry globe').click();
  await page.locator(earthMarker).waitFor();
  await page.waitForLoadState('networkidle');
  await page.clock.fastForward(LOAD_TIMEOUT_MS + 100);
  assert.equal(await page.locator(map).count(), 0, 'a completed load must cancel its timer');
}

async function checkOverlappingPins(page) {
  const groups = (await data('cloud-clubs')).filter(group => group.location.endsWith('Sri Lanka'));
  for (const view of ['orbit', 'flat']) {
    if (view === 'flat') await noWebGL(page);
    await page.goto(url(`tab=cloud-clubs&country=Sri%20Lanka&view=${view}`));
    const surface = page.locator('[data-map-surface]');
    const area = view === 'flat' ? '[data-map-cluster="area"]' : '[data-globe-marker="area"]:not([inert])';
    await surface.locator(area).first().press('Enter');
    assert.ok(await surface.evaluate(el => el === document.activeElement), 'expanding a marker should keep keyboard focus on the map');
    for (let i = 0; i < 11; i++) await page.keyboard.press('=');
    const selector = view === 'flat' ? '[data-marker-interactive]:not([data-map-cluster])' : earthMarker;
    await surface.locator(selector).first().waitFor();
    await page.waitForTimeout(500);
    // Use the center of a real pin whose hit target is covered by another pin.
    const covered = await surface.evaluate((surface, { selector, names }) => {
      const bounds = surface.getBoundingClientRect();
      for (const pin of surface.querySelectorAll(selector)) {
        // A multi-group pin intentionally opens a list even from the keyboard.
        const label = pin.getAttribute('aria-label');
        if (!names.some(name => label?.startsWith(name))) continue;
        const rect = pin.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        if (x < bounds.left || y < bounds.top || x > bounds.right || y > bounds.bottom) continue;
        const top = document.elementFromPoint(x, y)?.closest(selector);
        if (top && top !== pin) return { x, y, label };
      }
    }, { selector, names: groups.map(group => group.name) });
    assert.ok(covered, 'the dense country fixture should include overlapping pins');
    const group = groups.find(group => covered.label.startsWith(group.name));
    assert.ok(group, covered.label);
    await page.mouse.click(covered.x, covered.y);
    const dialog = page.getByRole('dialog', { name: 'Cluster members' });
    await dialog.getByText(group.name, { exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });
    // Keyboard activation targets just the chosen pin, even in the stack.
    await button(surface, covered.label).press('Enter');
    await page.getByRole('dialog', { name: group.name, exact: true }).waitFor();
  }
}

async function checkMarkerFocus(page) {
  for (const view of ['orbit', 'flat']) {
    if (view === 'flat') await noWebGL(page);
    await page.goto(url(`tab=cloud-clubs&country=India&view=${view}`));
    const surface = page.locator('[data-map-surface]');
    const selector = view === 'flat' ? '[data-marker-interactive]' : '[data-globe-marker]:not([inert])';
    await surface.locator(selector).first().waitFor();
    for (let i = 0; i < 10; i++) await surface.press('=');
    // Both renderers retain a margin of pins just outside the visible area.
    await page.waitForFunction(selector => {
      const pins = [...document.querySelectorAll(selector)];
      return pins.some(pin => pin.tabIndex === -1) && pins.some(pin => pin.tabIndex === 0);
    }, selector);
    for (const key of ['ArrowRight', 'ArrowUp']) {
      await surface.press(key);
      await page.waitForTimeout(350);
      const hidden = await surface.evaluate((surface, selector) => {
        const box = (surface.querySelector('svg[aria-label="Flat world map"]') ?? surface).getBoundingClientRect();
        return [...surface.querySelectorAll(selector)].filter(pin => {
          if (pin.tabIndex < 0) return false;
          const rect = pin.getBoundingClientRect();
          return rect.left > box.right || rect.right < box.left || rect.top > box.bottom || rect.bottom < box.top;
        }).map(pin => pin.getAttribute('aria-label'));
      }, selector);
      assert.deepEqual(hidden, [], 'the tab order must skip offscreen pins');
    }
  }
}

async function checkMinimal(page) {
  await page.addInitScript(() => {
    window.draws = 0;
    for (const context of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
      if (!context) continue;
      const draw = context.prototype.drawArrays;
      context.prototype.drawArrays = function (...args) {
        if (this.canvas.isConnected) window.draws++;
        return draw.apply(this, args);
      };
    }
    const add = window.addEventListener;
    const remove = window.removeEventListener;
    window.resizeListeners = new Set();
    window.addEventListener = function (name, callback, ...args) {
      if (name === 'resize') window.resizeListeners.add(callback);
      return add.call(this, name, callback, ...args);
    };
    window.removeEventListener = function (name, callback, ...args) {
      if (name === 'resize') window.resizeListeners.delete(callback);
      return remove.call(this, name, callback, ...args);
    };
  });
  await page.goto(url(`view=sleek&q=${search}`));
  const marker = page.locator(label);
  await marker.waitFor();
  await page.waitForTimeout(500);
  const earthAssets = await page.evaluate(() => performance.getEntriesByType('resource')
    .filter(entry => entry.name.includes('/textures/earth-')).map(entry => entry.name));
  assert.deepEqual(earthAssets, [], 'Minimal must not download Earth textures');
  const buffers = await page.locator('canvas').evaluateAll(nodes => nodes.map(canvas => [canvas.width, canvas.height]));
  assert.equal(buffers.length, 2);
  assert.deepEqual(buffers[0], buffers[1], 'WebGL and marker buffers must agree at fractional pixel ratios');
  const initial = await page.evaluate(() => ({ draws: window.draws, listeners: window.resizeListeners.size }));
  const rect = await page.locator('canvas').first().boundingBox();
  const center = [rect.x + rect.width / 2, rect.y + rect.height / 2];
  await page.mouse.move(...center);
  await page.mouse.wheel(0, -260);
  await page.waitForFunction(before => window.draws > before, initial.draws);
  await page.waitForTimeout(150);
  const idle = await page.evaluate(() => window.draws);
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(() => window.draws), idle, 'reduced motion must settle after the final frame');
  await openAndCloseProfile(page, () => page.mouse.click(...center));
  await openAndCloseProfile(page, () => marker.press('Enter'));
  for (let i = 0; i < 4; i++) {
    await leaveGlobeForDirectory(page);
    await button(page, 'Minimal').click();
    await marker.waitFor();
  }
  assert.equal(await page.evaluate(() => window.resizeListeners.size), initial.listeners, 'listener count grew after remounting');
  await loseAndRecover(page, label);
}

async function checkBuilders(page) {
  const summaries = await data('community-builders-clusters');
  const location = clusterMembersByCoordinates(summaries)
    .filter(point => new Set(point.members.map(member => member.country)).size > 1)
    .sort((a, b) => count(b.members) - count(a.members))[0];
  const keys = new Set(location.members.map(builderLocationKey));
  const people = (await data('community-builders')).filter(member => hasMappedLocation(member) && keys.has(builderLocationKey(member)));
  await page.addInitScript(({ lat, lng }) => {
    Object.defineProperty(navigator, 'geolocation', { value: {
      getCurrentPosition: success => success({ coords: { latitude: lat, longitude: lng } }),
    } });
  }, { lat: location.lat, lng: location.lng });
  await page.goto(url('tab=community-builders&view=orbit'));
  await page.locator('[data-globe-marker="area"]').first().waitFor();
  await button(page, 'Near me').click();
  for (let i = 0; i < 9; i++) await button(page, 'Zoom in').click();
  await page.locator(`${earthMarker}[data-member-count="${people.length}"]`).click();
  const dialog = page.getByRole('dialog', { name: 'Cluster members' });
  await dialog.getByText(`${people.length.toLocaleString()} members in this selection`, { exact: true }).waitFor();
  await dialog.getByRole('searchbox').fill(people.at(-1).name);
  await dialog.getByText(people.at(-1).name, { exact: true }).first().waitFor();
  assert.equal(new URL(page.url()).searchParams.has('country'), false);
}

async function checkNavigation(page) {
  const countJapan = (await data('user-groups')).filter(group => hasMappedLocation(group)
    && group.location?.endsWith('Japan')).length;
  for (const [view, name, selector] of [['orbit', 'Earth globe', earthMarker], ['sleek', 'Minimal globe', label]]) {
    await page.goto(url(`view=${view}&q=${search}`));
    const surface = page.getByRole('group', { name, exact: true });
    const marker = page.locator(selector).first();
    await marker.waitFor();
    await page.waitForTimeout(450);
    const x = (await marker.boundingBox()).x;
    await surface.press('ArrowRight');
    await page.waitForFunction(({ selector, x }) => {
      const pin = document.querySelector(selector);
      return pin && pin.getBoundingClientRect().x < x - 8;
    }, { selector, x });
    await surface.press('Home');
    await page.waitForFunction(({ selector, x }) => {
      const pin = document.querySelector(selector);
      return pin && Math.abs(pin.getBoundingClientRect().x - x) < 3;
    }, { selector, x });
    for (let i = 0; i < 12; i++) await surface.press('=');
    await page.getByRole('searchbox').fill('');
    if (view === 'orbit') await page.locator('[data-globe-marker="area"]').first().waitFor();
    for (let i = 0; i < 12; i++) await surface.press('=');
    await page.getByRole('tab', { name: 'User Groups', exact: true }).click();
    if (view === 'orbit') await page.locator('[data-globe-marker="area"]').first().waitFor();
    await page.getByRole('searchbox').fill('Japan');
    if (view === 'orbit') {
      await page.waitForFunction(expected => {
        const markers = [...document.querySelectorAll('[data-globe-marker]:not([inert])')];
        return markers.length > 0 && markers.length < 12
          && markers.reduce((n, el) => n + Number(el.dataset.memberCount), 0) === expected;
      }, countJapan);
    } else {
      await page.locator(`${label}[aria-label*="Japan"]`).first().waitFor();
    }
  }
}

async function checkFallback(page) {
  await noWebGL(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'geolocation', { value: {
      getCurrentPosition: (success, fail) => { window.locationRequest = { success, fail }; },
    } });
  });
  await page.goto(url('view=orbit'));
  const backup = page.locator(map);
  await backup.waitFor();
  assert.equal(await page.locator('canvas').count(), 0);
  await button(page, 'Near me').click();
  await page.getByRole('searchbox').fill(hero.name);
  await button(backup, hero.name).waitFor();
  await page.evaluate(() => window.locationRequest.success({ coords: { latitude: -70, longitude: -90 } }));
  await openAndCloseProfile(page, () => button(backup, hero.name).click());
  await button(page, 'Near me').click();
  await page.evaluate(() => window.locationRequest.fail({ message: 'Location permission denied' }));
  await page.getByText('Location permission denied', { exact: true }).waitFor();
  await button(page, 'Dismiss location error').click();
  await button(page, 'Zoom in').click();
  await button(page, 'Directory').click();
  await page.locator('article').first().waitFor();
  await button(page, 'Earth').click();
  await page.getByText('Zoom 2.2x', { exact: true }).waitFor();
  const surface = page.getByRole('group', { name: 'Map controls', exact: true });
  await surface.press('=');
  await page.getByText('Zoom 3.0x', { exact: true }).waitFor();
  await surface.press('ArrowLeft');
  await surface.press('Home');
  await page.getByText('Zoom 2.2x', { exact: true }).waitFor();
  await page.getByRole('searchbox').fill('');
  await page.getByText('Zoom 1.0x', { exact: true }).waitFor();
  await page.reload();
  await backup.waitFor();
  assert.equal(new URL(page.url()).searchParams.get('view'), 'orbit');
}

async function checkGestures(page) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: points.map(([x, y], id) => ({ id, x, y, radiusX: 2, radiusY: 2 })),
  });
  const pinch = async (x, y) => {
    await touch('touchStart', [x - 32, y], [x + 32, y]);
    await touch('touchMove', [x - 80, y], [x + 80, y]);
    await touch('touchEnd');
    await page.waitForTimeout(200);
    assert.equal(await page.getByRole('dialog').count(), 0, 'a pinch must not activate a marker');
  };
  await page.goto(url(`view=sleek&q=${search}`));
  const marker = page.locator(label);
  await marker.waitFor();
  await page.waitForTimeout(500);
  const canvas = page.locator('canvas').first();
  const rect = await canvas.boundingBox();
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  const before = await canvas.screenshot();
  await pinch(x, y + 60);
  assert.ok(!before.equals(await canvas.screenshot()), 'the globe must redraw after a pinch');
  const target = await marker.boundingBox();
  await touch('touchStart', [target.x + target.width / 2, target.y + target.height / 2]);
  await touch('touchMove', [target.x + target.width / 2 + 20, target.y]);
  await touch('touchCancel');
  await page.waitForTimeout(150);
  assert.equal(await page.getByRole('dialog').count(), 0);
  await openAndCloseProfile(page, () => marker.tap());
  await page.setViewportSize({ width: 844, height: 390 });
  await openAndCloseProfile(page, () => marker.tap());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url('view=flat'));
  const svg = page.locator(map);
  await svg.waitFor();
  await page.waitForTimeout(500);
  const box = await svg.boundingBox();
  await pinch(box.x + box.width / 2, box.y + box.height / 2);
  await page.getByText('Zoom 2.5x', { exact: true }).waitFor();
  await button(page, 'Reset').tap();
  await page.getByText('Zoom 1.0x', { exact: true }).waitFor();
  await cdp.detach();
}

async function checkExperiments(page) {
  await noWebGL(page);
  await page.goto(url('view=experimental'));
  const picker = page.getByRole('navigation', { name: 'Choose an experiment' });
  await picker.getByRole('button', { name: /Global Infra/ }).click();
  await page.getByRole('tab', { name: 'North America', exact: true }).press('ArrowRight');
  await page.getByRole('tab', { name: 'South America', selected: true }).waitFor();
  await page.locator('.global-infra__region-list button').first().click();
  await page.locator('.global-infra__visual').locator(map).waitFor();
  await picker.getByRole('button', { name: /Event Reveal/ }).click();
  await button(page, 'Start event tour').click();
  await page.locator('.event-reveal').locator(map).waitFor();
  await picker.getByRole('button', { name: /Hero Orbit/ }).click();
  await page.locator('.experimental-globe__portrait:not([inert])').first().waitFor();
  assert.equal(await page.locator('canvas').count(), 0);
}

async function checkCommunityDays(page) {
  const event = (await data('community-days')).find(item => hasMappedLocation(item) && !item.profileUrl);
  assert.ok(event);
  // The globe library debounces using Date.now(), so the clock must advance.
  await page.clock.install({ time: new Date('2099-01-01T00:00:00Z') });
  await page.goto(url(`tab=community-days&view=orbit&q=${encodeURIComponent(event.name)}`));
  const marker = page.locator(earthMarker);
  await marker.waitFor();
  await marker.focus();
  const countdown = marker.locator('.community-day-countdown');
  await page.waitForTimeout(1100);
  assert.match(await countdown.textContent(), /Ended/);
  assert.equal(await countdown.getAttribute('data-countdown-at'), null);
  await marker.press('Enter');
  await page.getByRole('dialog', { name: event.name, exact: true }).waitFor();
}

try {
  if (engine !== webkit) {
    await check('Earth zoom limits, portraits, context loss and retry', checkEarth);
    await check('Minimal rendering, hit testing, idle frames and remounts', checkMinimal, { deviceScaleFactor: 1.25 });
    await check('Builder summaries sharing a coordinate open exactly their own people', checkBuilders);
    await check('keyboard movement, recentering and country search after extreme zoom', checkNavigation);
    await check('failed Earth texture uses the backup and can be retried', async page => {
      const texture = '**/textures/earth-blue-marble.avif';
      await page.route(texture, route => route.abort());
      await page.goto(url(`view=orbit&q=${search}`));
      await page.locator(map).waitFor();
      await page.unroute(texture);
      await button(page, 'Retry globe').click();
      await page.locator(earthMarker).waitFor();
    });
  }
  await check('offline map, stale and rejected geolocation, view changes and reload', checkFallback);
  if (engine === chromium) {
    await check('stalled Earth texture, late error and successful retry', checkStalledTexture);
    await check('offscreen Earth and backup map markers stay out of the tab order', checkMarkerFocus);
    await check('covered pins remain reachable by pointer and keyboard', checkOverlappingPins);
    await check('interrupted map, profile and Builder summary downloads', checkDownloads);
    await check('failed panels and views keep the globe accessible', checkPanelDownloads);
    await check('stalled view, data and profile downloads recover when they resume', checkDelayedDownloads);
    await check('news stories reveal their pins and the map reopens the feed', checkNewsPins, { hasTouch: true });
    await check('desktop home labels, event preview and failed Earth texture', checkDesktopHome);
    await check('home focus, landscape entry and lost graphics context', checkHome,
      { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });
    await check('experiment recovery preserves the event selection and tour progress', checkExperimentRecovery,
      { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await check('touch pinch, canceled drag, label activation and landscape resize', checkGestures,
      { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });
    await check('Community Day search, ended countdown and missing website', checkCommunityDays);
  }
  await check('experimental globes remain navigable without WebGL', checkExperiments, { viewport: { width: 844, height: 390 } });
} finally {
  await browser.close();
}
if (failures.length) throw new AggregateError(failures, `${failures.length} globe checks failed`);
