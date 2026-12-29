import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import project from '../../../package.json' with { type: 'json' };
import { buildFilters } from '../../filters/src/build.ts';
import { buildUserscript } from '../../userscript/src/build.ts';
import { inspectSite } from '../src/browser.ts';
import { loadCases } from '../src/cases.ts';

test('Chromium checks filters alone even when a userscript can hide the same ad', async t => {
  const root = mkdtempSync(join(tmpdir(), 'browser-'));
  t.after(() => rmSync(root, { recursive: true }));
  const host = '127.0.0.1';
  const site = join(root, 'sites', host);
  const dist = join(root, 'dist');
  mkdirSync(site, { recursive: true });

  let adRequests = 0;
  let contentRequests = 0;
  const server = createServer((req, res) => {
    if (req.url === '/ads.js') {
      adRequests++;
      res.writeHead(200, { 'Content-Type': 'text/javascript' });
      // Exercise a real post-load insertion beyond Chromium's initial quiet period.
      res.end('setTimeout(() => { document.querySelector(".sponsor").hidden = false; }, 650);');
    } else if (req.url === '/content.js') {
      contentRequests++;
      res.writeHead(200, { 'Content-Type': 'text/javascript' });
      res.end('document.querySelector("main").hidden = false;');
    } else if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`<!doctype html>
        <style>div { width: 64px; height: 64px; background: black }</style>
        <main hidden>Article</main>
        <div class="ad-banner"></div>
        <div class="overlay"></div>
        <div class="sponsor" hidden></div>
        <script src="/content.js"></script>
        <script src="/ads.js"></script>`);
    } else {
      res.writeHead(404).end();
    }
  });
  server.listen(0, host);
  await once(server, 'listening');
  t.after(() => {
    server.close();
  });

  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const page = `http://${host}:${address.port}/`;
  writeFileSync(
    join(site, 'test.json'),
    JSON.stringify({
      page,
      block: [{ url: `${page}ads.js`, type: 'script' }],
      allow: [{ url: `${page}content.js`, type: 'script' }],
      hide: ['.ad-banner', '.overlay', '.sponsor'],
      visible: ['main'],
    }),
  );
  const [fixture] = loadCases(root);
  const rules = `/ads.js$script,domain=${host}\n${host}##.ad-banner\n`;
  writeFileSync(join(site, 'common.txt'), rules);
  writeFileSync(
    join(site, 'script.ts'),
    `
    document.addEventListener('DOMContentLoaded', () => document.querySelector('.overlay')?.remove());
  `,
  );
  buildFilters(root, dist);
  await buildUserscript(join(root, 'sites'), join(dist, `${project.name}.user.js`));

  const standalone = await inspectSite(
    { ...fixture, hide: ['.ad-banner', '.sponsor'], visible: ['main', '.overlay'] },
    dist,
  );
  assert.equal(standalone.changedPixels, 2 * 64 * 64);
  const result = await inspectSite(fixture, dist, { userscript: true });
  assert.ok(result.candidates.includes(`${host}##.ad-banner`));
  assert.equal(result.changedPixels, 3 * 64 * 64);
  assert.equal(adRequests, 2);
  assert.equal(contentRequests, 4);

  await assert.rejects(inspectSite({ ...fixture, hide: ['.missing'] }, dist), /hide\[0\].*before/);
  writeFileSync(join(site, 'common.txt'), `${host}##.ad-banner\n`);
  writeFileSync(join(site, 'ubo.txt'), `/ads.js$script,domain=${host}\n`);
  buildFilters(root, dist);
  await assert.rejects(inspectSite(fixture, dist, { userscript: true }), /hide\[2\].*after/);
  await inspectSite({ ...fixture, products: ['ubo'] }, dist, { userscript: true });
  await assert.rejects(inspectSite({ ...fixture, products: ['ubo'] }, dist, { product: 'adguard' }), /not registered/);
  rmSync(join(site, 'ubo.txt'));
  writeFileSync(join(site, 'common.txt'), `${rules}${host}##main\n`);
  buildFilters(root, dist);
  await assert.rejects(inspectSite(fixture, dist, { userscript: true }), /visible\[0\].*after/);
});
