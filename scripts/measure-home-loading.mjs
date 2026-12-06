import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const browser = await chromium.launch({headless:true});
try {
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  const errors=[];
  page.on('pageerror', error=>errors.push(error.message));
  await page.goto(process.env.COMMUNITY_TEST_URL || 'http://127.0.0.1:4173');
  await page.getByRole('button', {name:'Explore the Community Globe',exact:true}).waitFor();
  await page.waitForTimeout(4000);
  const metrics=await page.evaluate(()=>({
    jsBytes:performance.getEntriesByType('resource').filter(r=>r.name.endsWith('.js')).reduce((sum,r)=>sum+r.decodedBodySize,0),
    scripts:performance.getEntriesByType('resource').filter(r=>r.name.endsWith('.js')).map(r=>r.name.split('/').pop()),
    paints:performance.getEntriesByType('paint').map(p=>({name:p.name,ms:Math.round(p.startTime)})),
  }));
  console.log(JSON.stringify(metrics,null,2));
  assert.ok(metrics.jsBytes < 700_000, `Homepage JS exceeded budget: ${metrics.jsBytes}`);
  assert.ok(!metrics.scripts.some(name => /^(globe\.gl|builder-events|kiro-events)-/.test(name)), 'Homepage must not download the detailed globe or full event datasets');
  await page.getByRole('button', {name:'Explore the Community Globe',exact:true}).click();
  await page.getByRole('button', {name:'Directory',exact:true}).click();
  await page.getByRole('heading', {name:'AWS Heroes',exact:true}).waitFor();
  await page.locator('article').first().waitFor();
  assert.deepEqual(errors,[]);
  const slow = await browser.newPage();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await slow.route(/\/SplashScreen-[^/]+\.js$/, async route => { await gate; await route.continue(); });
  await slow.goto(process.env.COMMUNITY_TEST_URL || 'http://127.0.0.1:4173', { waitUntil: 'domcontentloaded' });
  try {
    await slow.getByRole('status').waitFor({state:'visible'});
    const bounds = await slow.getByRole('status').boundingBox();
    assert.equal(bounds.y, 0, 'Loading feedback must be visible above the shell');
  } finally { release(); }
  await slow.getByRole('button', {name:'Explore the Community Globe',exact:true}).waitFor();
  await slow.close();
} finally { await browser.close(); }
