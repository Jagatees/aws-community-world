// Run after npm run build. Optional arguments: output directory, runs per view.
// Use the same browser, machine and build settings for both sides of a comparison.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { once } from 'node:events';

const root = resolve(process.argv[2] || 'dist');
const runs = Number(process.argv[3] || 3);
if (!Number.isInteger(runs) || runs < 1) throw Error('Specify a positive number of runs');
const types = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.avif': 'image/avif', '.png': 'image/png', '.woff2': 'font/woff2',
};

// Serve only built assets over loopback, with consistent compression.
const files = new Map();
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  const file = path === '/' ? 'index.html' : path.slice(1);
  const type = types[extname(file)];
  if (!type || !/^[\w./-]+$/.test(file) || file.includes('..') || file.startsWith('/')) {
    return response.writeHead(404).end();
  }
  const compressed = type.startsWith('text/') || type === 'image/svg+xml';
  if (!files.has(file)) {
    try {
      const bytes = readFileSync(resolve(root, file));
      files.set(file, compressed ? gzipSync(bytes) : bytes);
    } catch {
      return response.writeHead(404).end();
    }
  }
  const body = files.get(file);
  response.writeHead(200, {
    'Content-Type': type, 'Content-Length': body.length,
    ...(compressed && { 'Content-Encoding': 'gzip' }),
  }).end(body);
});

async function measure(browser, view) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 820 }, colorScheme: 'dark' });
  try {
    const session = await page.context().newCDPSession(page);
    await session.send('Network.enable');
    await session.send('Network.emulateNetworkConditions', {
      offline: false, latency: 80, downloadThroughput: 750000, uploadThroughput: 300000,
    });
    // Capture Three.js's actual texture consumer, not the preload request.
    await page.addInitScript(() => {
      const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
      Object.defineProperty(HTMLImageElement.prototype, 'src', {
        ...src,
        set(url) {
          if (String(url).includes('/textures/earth-blue-marble.')) {
            this.addEventListener('load', () => requestAnimationFrame(() => {
              requestAnimationFrame(() => { window.textureReady = true; });
            }), { once: true });
          }
          src.set.call(this, url);
        },
      });
    });
    const base = 'http://127.0.0.1:' + server.address().port;
    await page.goto(base + (view === 'home' ? '/' : '/?view=' + view), { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(minimal => minimal
      ? document.querySelector('.minimal-marker-label[data-interactive=true]')
      : window.textureReady, view === 'sleek', { timeout: 16000 });
    const readyMs = await page.evaluate(() => Math.round(performance.now()));
    await page.waitForTimeout(1300);
    const metrics = await page.evaluate(() => {
      const assets = performance.getEntriesByType('resource').filter(entry => entry.encodedBodySize);
      return {
        paintMs: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime),
        requests: assets.length,
        assetBytes: assets.reduce((total, entry) => total + entry.encodedBodySize, 0),
      };
    });
    return { readyMs, ...metrics };
  } finally {
    await page.close();
  }
}

const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu'] });
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const results = { home: [], orbit: [], sleek: [] };
  for (let i = 0; i < runs; i++) {
    for (const [view, samples] of Object.entries(results)) samples.push(await measure(browser, view));
  }
  console.log(JSON.stringify(results, null, 2));
} finally {
  server.close();
  await browser.close();
}
