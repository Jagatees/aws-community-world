import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import events from '../src/data/builder-events.json' with { type: 'json' };
import kiroEvents from '../src/data/kiro-events.json' with { type: 'json' };

const base = process.env.COMMUNITY_TEST_URL || 'http://127.0.0.1:5175';
// Pick a busy day from the actual feed. Monthly updates remove past events.
const dayKey = value => new Date(new Date(value).getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
const monthLabel = month => new Date(`${month}-01T00:00Z`).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const sample = events.find(event => event.city && event.country && event.profileUrl && event.endsAt
  && dayKey(event.startsAt) === dayKey(event.endsAt)
  && events.filter(other => event.city === other.city && event.country === other.country).length === 1
  && events.some(other => other.name !== event.name && dayKey(other.startsAt) === dayKey(event.startsAt)));
assert.ok(sample, 'need two events on the same day, one in a city with a single event');
const day = dayKey(sample.startsAt);
const companion = events.find(event => event.name !== sample.name && dayKey(event.startsAt) === day);
const month = day.slice(0, 7);
const next = new Date(`${month}-01T00:00Z`);
next.setUTCMonth(next.getUTCMonth() + 1);
const nextMonth = next.toISOString().slice(0, 7);
const last = Math.max(...events.map(event => Date.parse(event.endsAt || event.startsAt)).filter(Number.isFinite));
const emptyMonth = dayKey(last + 62 * 86_400_000).slice(0, 7);
const online = events.find(event => event.eventFormat === 'Online');
assert.ok(online);
const onlineMonth = dayKey(online.startsAt).slice(0, 7);
const multiDay = kiroEvents.find(event => event.calendarAllDay && event.endsAt
  && event.startsAt.slice(0, 7) === event.endsAt.slice(0, 7)
  && event.startsAt.slice(0, 10) !== event.endsAt.slice(0, 10));
assert.ok(multiDay, 'need a multi-day, all-day Kiro event');

const browser = await chromium.launch({ headless: true });
const errors = [];
await mkdir('tmp/calendar-qa', { recursive: true });
try {
  for (const mobile of [false, true]) {
    const page = await browser.newPage({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 1000 }, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce', timezoneId: 'Asia/Singapore' });
    page.on('pageerror', error => errors.push(error.message));
    await page.clock.setFixedTime(new Date(sample.startsAt));
    await page.goto(`${base}/?tab=builder-events&view=list&eventStatus=all`);
    await page.getByRole('button', { name: 'View calendar', exact: true }).click();
    const calendar = page.getByRole('region', { name: 'Builder Center Events calendar', exact: true });
    await calendar.getByRole('heading', { name: monthLabel(month), exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('view'), 'calendar');
    assert.equal(new URL(page.url()).searchParams.get('eventStatus'), 'all');
    await calendar.getByText(/Times in Asia\/Singapore/).waitFor();
    const dateButton = calendar.locator(`[data-date="${day}"] .event-calendar-date`);
    assert.equal(await dateButton.getAttribute('aria-current'), 'date');
    await dateButton.click();
    const agenda = calendar.getByRole('complementary', { name: 'Selected day events' });
    await agenda.getByRole('button', { name: companion.name, exact: true }).waitFor();
    await agenda.getByRole('button', { name: sample.name, exact: true }).click();
    const details = page.getByRole('dialog', { name: sample.name, exact: true });
    await details.getByRole('link', { name: 'View event', exact: true }).waitFor();
    await details.getByRole('button', { name: 'Close', exact: true }).click();
    await calendar.getByRole('button', { name: 'Next month', exact: true }).click();
    await calendar.getByRole('heading', { name: monthLabel(nextMonth), exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('month'), nextMonth);
    await page.reload();
    await calendar.getByRole('heading', { name: monthLabel(nextMonth), exact: true }).waitFor();
    await calendar.getByRole('button', { name: 'Previous month', exact: true }).click();
    await calendar.getByRole('heading', { name: monthLabel(month), exact: true }).waitFor();
    await calendar.getByLabel('Jump to month', { exact: true }).fill(emptyMonth);
    await calendar.getByText('No events this month match your filters. Choose another month or adjust the filters.', { exact: true }).waitFor();
    await calendar.getByRole('button', { name: 'Today', exact: true }).click();
    await calendar.getByRole('heading', { name: monthLabel(month), exact: true }).waitFor();
    await calendar.evaluate(element => { element.scrollTop = 0; });
    await page.screenshot({ path: `tmp/calendar-qa/${mobile ? 'mobile' : 'desktop'}.png` });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (mobile) {
      await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('group', { name: 'Globe view', exact: true }).getByRole('button', { name: 'Directory', exact: true }).click();
    } else {
      await page.getByRole('group', { name: 'Globe design switcher' }).getByRole('button', { name: 'Directory', exact: true }).click();
    }
    await page.getByText(`${events.length} entries`, { exact: true }).waitFor();
    const location = new URLSearchParams({ country: sample.country, city: sample.city });
    await page.goto(`${base}/?tab=builder-events&view=calendar&${location}&month=${month}&eventStatus=all`);
    await calendar.getByText('1 event this month · Times in Asia/Singapore', { exact: true }).waitFor();
    assert.equal(await calendar.locator('.event-calendar-chip').count(), 1);
    await page.goto(`${base}/?tab=builder-events&view=calendar&format=Online&month=${onlineMonth}&eventStatus=all&theme=light`);
    await calendar.getByRole('heading', { name: monthLabel(onlineMonth), exact: true }).waitFor();
    await page.locator('.event-calendar-chip.is-online').first().waitFor({ state: 'attached' });
    assert.equal(await page.locator('.event-calendar-chip:not(.is-online)').count(), 0);
    await page.screenshot({ path: `tmp/calendar-qa/${mobile ? 'mobile' : 'desktop'}-light.png` });
    await page.goto(`${base}/?tab=builder-events&view=calendar&eventStatus=today&month=${month}`);
    await calendar.getByRole('heading', { name: monthLabel(month), exact: true }).waitFor();
    const todayFilter = page.getByRole('group', { name: 'Event status', exact: true }).getByRole('button', { name: /^Today / });
    assert.equal(await todayFilter.getAttribute('aria-pressed'), 'true');
    await dateButton.click();
    await agenda.getByRole('button', { name: sample.name, exact: true }).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('eventStatus'), 'today');
    await page.reload();
    await calendar.getByRole('heading', { name: monthLabel(month), exact: true }).waitFor();
    assert.equal(await todayFilter.getAttribute('aria-pressed'), 'true');
    await page.goto(`${base}/?tab=kiro-events&view=calendar&month=${multiDay.startsAt.slice(0, 7)}&q=${encodeURIComponent(multiDay.name)}&eventStatus=all`);
    const kiro = page.getByRole('region', { name: 'Kiro Events calendar' });
    await kiro.getByText('1 event this month · Times in Asia/Singapore', { exact: true }).waitFor();
    const cursor = new Date(multiDay.startsAt);
    for (; cursor <= new Date(multiDay.endsAt); cursor.setUTCDate(cursor.getUTCDate() + 1)) {
      assert.equal(await kiro.locator(`[data-date="${cursor.toISOString().slice(0, 10)}"] .event-calendar-chip`).count(), 1);
    }
    assert.equal(await kiro.locator(`[data-date="${cursor.toISOString().slice(0, 10)}"] .event-calendar-chip`).count(), 0);
    await page.goto(`${base}/?tab=community-days&view=calendar&month=2026-08&eventStatus=all&country=Philippines`);
    const community = page.getByRole('region', { name: 'Community Days calendar' });
    await community.getByText('1 event this month · Times in Asia/Singapore', { exact: true }).waitFor();
    for (const day of ['2026-08-22', '2026-08-23']) assert.equal(await community.locator(`[data-date="${day}"] .event-calendar-chip`).count(), 1);
    if (mobile) {
      await page.setViewportSize({ width: 320, height: 568 });
      await page.screenshot({ path: 'tmp/calendar-qa/mobile-320.png' });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.goto(`${base}/?tab=heroes&view=calendar`);
    await page.locator('[role="tab"]').filter({ hasText: /^Heroes$/ }).waitFor({ state: 'attached' });
    await page.waitForURL(url => url.searchParams.get('view') !== 'calendar');
    assert.notEqual(new URL(page.url()).searchParams.get('view'), 'calendar');
    await page.close();
    console.log(`${mobile ? 'Mobile' : 'Desktop'} calendar navigation, filters, details, URL persistence, multi-day events, empty states, and layout passed.`);
  }
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
