import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import { chromium } from 'playwright';
import { buildUserscript } from '../../userscript/src/build.ts';

async function analyticsPage(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'analytics-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const path = join(dir, 'test.user.js');
  await buildUserscript(resolve(import.meta.dirname, '../../../sites'), path);
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addInitScript({ path });
  const requests: string[] = [];
  await page.route('**/*', async route => {
    const request = route.request();
    if (request.isNavigationRequest()) {
      await route.fulfill({ contentType: 'text/html', body: '<!doctype html><main>Shop</main>' });
      return;
    }
    requests.push(new URL(request.url()).pathname);
    await route.fulfill({ contentType: 'text/plain', body: 'ok' });
  });
  return { page, requests };
}

test('userscript blocks Meta and PostHog before transmission without filtering storefront requests', async t => {
  const { page, requests } = await analyticsPage(t);
  await page.goto('https://shop.test/');

  const calls = await page.evaluate(() => {
    const commands: string[] = [];
    const sdk = Object.assign(window, {
      fbq: (command: string) => commands.push(command),
      _fbq: (command: string) => commands.push(command),
      posthog: Object.assign([], { init: (_key: string, options: Record<string, unknown>) => options }),
    });
    sdk.fbq('init');
    sdk.fbq('track');
    sdk._fbq('trackSingleCustom');
    sdk.fbq('consent');
    const settings = { api_host: '/proxy', autocapture: true };
    const options = sdk.posthog.init('phc_example', settings);
    const other = sdk.posthog.init('shop', settings);
    return [
      commands,
      options.autocapture,
      options.capture_pageview,
      options.disable_session_recording,
      other === settings,
    ];
  });
  assert.deepEqual(calls, [['consent'], false, false, true, true]);

  const bundled = await page.evaluate(() => {
    const config = { api_host: '/private-prefix', token: 'phc_sample', before_send: () => 'queued' };
    const { __PosthogExtensions__ } = Object.assign(window, {
      __PosthogExtensions__: {
        loadExternalDependency: (instance: { config: typeof config }, name: string) => [
          name,
          instance.config.before_send(),
        ],
      },
    });
    return [
      __PosthogExtensions__.loadExternalDependency({ config }, 'remote-config'),
      navigator.sendBeacon('/private-prefix/e/', new Blob(['compressed'])),
    ];
  });
  assert.deepEqual(bundled, [['remote-config', null], false]);

  const results = await page.evaluate(async () => {
    const meta = { event_name: 'PageView', event_id: 'sample', website_context: {}, event_meta_info: {} };
    const ph = { event: '$autocapture', properties: { token: 'phc_example', distinct_id: 'sample' } };
    const pixel = new Image();
    pixel.src = '/pixel?id=42&ev=PageView&dl=shop&rl=';
    const script = document.createElement('script');
    script.setAttribute('src', '/renamed/array/phc_example/config.js?version=1');
    document.head.append(script);
    const fb = document.createElement('script');
    fb.src = 'https://connect.facebook.net/ko_KR/fbevents.js';
    document.head.append(fb);
    const beacon = navigator.sendBeacon('/renamed/i/v0/e/?compression=gzip-js', new Blob(['compressed']));
    const xhr = new XMLHttpRequest();
    const cancelled: string[] = [];
    xhr.onabort = () => cancelled.push('abort');
    xhr.onloadend = () => cancelled.push('loadend');
    xhr.open('POST', '/random');
    xhr.send(JSON.stringify(meta));
    xhr.open('POST', '/proxy/s/');
    xhr.send(new Uint8Array([1, 2]));
    const { promise, resolve, reject } = Promise.withResolvers<string>();
    xhr.open('POST', '/orders');
    xhr.onload = () => resolve(xhr.responseText);
    xhr.onloadend = () => reject(new Error('Order failed'));
    xhr.send(JSON.stringify({ event_name: 'purchase', event_id: 'sample', website_context: {} }));
    const order = await promise;
    const outgoing = await Promise.allSettled([
      fetch('/forward', { method: 'POST', body: JSON.stringify(meta) }),
      fetch('/another', { method: 'POST', body: JSON.stringify([ph]) }),
      fetch(new Request('https://eu.i.posthog.com/e/')),
      fetch('/proxy/e/?compression=gzip-js', { method: 'POST', body: new Uint8Array([1]) }),
      fetch('/graphql', { method: 'POST', body: JSON.stringify({ event: 'track', properties: { token: 'phc_x' } }) }),
      fetch('/proxy/checkout'),
      fetch('/other/e/'),
      fetch('/events', { method: 'POST', body: JSON.stringify([ph, { event: 'order' }]) }),
    ]);
    return {
      pixel: pixel.hasAttribute('src'),
      sdk: script.hasAttribute('src') || fb.hasAttribute('src'),
      beacon,
      cancelled,
      order,
      statuses: outgoing.map(r => r.status),
    };
  });
  assert.deepEqual(results, {
    pixel: false,
    sdk: false,
    beacon: false,
    cancelled: ['abort', 'loadend', 'abort', 'loadend'],
    order: 'ok',
    statuses: ['rejected', 'rejected', 'rejected', 'rejected', 'fulfilled', 'fulfilled', 'fulfilled', 'fulfilled'],
  });
  assert.deepEqual(requests.sort(), ['/events', '/graphql', '/orders', '/other/e/', '/proxy/checkout']);
});

test('Gemini blocks only passive impressions, preserving feedback and shared GraphQL requests', async t => {
  const { page, requests } = await analyticsPage(t);
  const endpoint = '/_/BardChatUi/graphql/schemas/GEMINI_WEB_GRAPHQL/executeQuery';
  const impression = { engagementType: 'ENGAGEMENT_IMPRESSION' };
  const campaign = { engagements: [impression] };
  const feedback = { bardFeedback: 'BARD_FEEDBACK_UNSPECIFIED', miroTelemetry: { signalType: 'IMPRESSIONS' } };
  const body = (request: object) => JSON.stringify({ variables: { request } });
  await page.goto('https://gemini.google.com/app');
  const blocked = await page.evaluate(
    async ({ endpoint, campaign, feedback }) => {
      const url = new URL(endpoint, location.origin);
      const method = 'POST';
      const results = await Promise.allSettled([
        fetch(endpoint, { method, body: campaign }),
        fetch(url, { method, body: feedback }),
        fetch(new Request(url, { method, body: feedback })),
        fetch(endpoint, { method, body: new TextEncoder().encode(campaign) }),
        fetch(endpoint, { method, body: new Blob([feedback]) }),
      ]);
      return results.map(result => result.status);
    },
    { endpoint, campaign: body(campaign), feedback: body(feedback) },
  );
  assert.deepEqual(blocked, Array(5).fill('rejected'));
  assert.deepEqual(requests, []);

  const allowed = [
    body({ ...feedback, bardFeedback: 'THUMBS_UP' }),
    body({ ...feedback, miroTelemetry: { signalType: 'CLICK' } }),
    body({ engagements: [impression, { engagementType: 'ENGAGEMENT_CLICK' }] }),
    body({ engagements: [] }),
    body({ prompt: 'ENGAGEMENT_IMPRESSION' }),
    '{',
  ];
  const sent: string[] = [];
  page.on('request', request => sent.push(request.postData() ?? ''));
  await page.evaluate(
    async ({ endpoint, allowed, campaign }) => {
      const url = new URL(endpoint, location.origin);
      for (const body of allowed) await fetch(new Request(url, { method: 'POST', body }));
      await fetch(endpoint, { method: 'PUT', body: campaign });
      await fetch('/other', { method: 'POST', body: campaign });
      await fetch(endpoint);
    },
    { endpoint, allowed, campaign: body(campaign) },
  );
  assert.deepEqual(sent, [...allowed, body(campaign), body(campaign), '']);

  await page.goto('https://other.google.com/app');
  await page.evaluate(({ endpoint, body }) => fetch(endpoint, { method: 'POST', body }), {
    endpoint,
    body: body(campaign),
  });
  assert.equal(sent.at(-1), body(campaign));
});
