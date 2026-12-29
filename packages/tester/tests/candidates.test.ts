import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { candidates } from '../src/candidates.ts';

test('suggestions retain only scoped, distinct ad markers from the DOM and requests', async t => {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: 'block' });
  await page.route('**/*', route =>
    route.fulfill({
      contentType: 'text/html',
      body: `
      <div id="ad-slot" class="ad-banner user-123" data-ad-client="private-client"></div>
      <div class="ad-banner"></div>
      <div id="ad-private" class="address header bad ad-slot-123" data-address="home">adsbygoogle</div>`,
    }),
  );
  await page.goto('http://127.0.0.1/profile/123?token=private#private');
  const rules = await candidates(page, [
    { url: 'https://user:password@ads.example.test/profile/123?token=private#private', type: 'image' },
    { url: 'https://ads.example.test/another', type: 'image' },
    { url: 'http://127.0.0.1:8080/ads.js?session=private', type: 'script' },
    { url: 'https://cdn.example.test/ads/private-id/pixel.gif', type: 'image' },
    { url: 'https://address.example.test/admin.js?redirect=/ads.js', type: 'script' },
    { url: 'https://example.test/ads-private.js', type: 'script' },
    { url: 'https://example.test/ads.js.private', type: 'script' },
    { url: 'https://example.test$/ads.js', type: 'script' },
    { url: 'ftp://ads.example.test/ads.js', type: 'script' },
  ]);
  assert.deepEqual(rules, [
    '127.0.0.1###ad-slot',
    '127.0.0.1##.ad-banner',
    '127.0.0.1##[data-ad-client]',
    '||127.0.0.1:8080/ads.js^$script,domain=127.0.0.1',
    '||ads.example.test^$image,domain=127.0.0.1',
    '||cdn.example.test/ads^$image,domain=127.0.0.1',
  ]);
});
