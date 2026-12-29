import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import project from '../../../package.json' with { type: 'json' };
import { buildFilters } from '../../filters/src/build.ts';
import { buildUserscript } from '../../userscript/src/build.ts';
import { inspectPages } from '../src/browser.ts';

async function collect<T>(pages: AsyncIterable<T>): Promise<T[]> {
  const results: T[] = [];
  for await (const page of pages) results.push(page);
  return results;
}

test('registered pages isolate product filters and screenshots and continue after a failed page', async t => {
  const root = mkdtempSync(join(tmpdir(), 'pages-'));
  t.after(() => rmSync(root, { recursive: true }));
  const host = '127.0.0.1';
  const site = join(root, 'sites', host);
  const dist = join(root, 'dist');
  mkdirSync(site, { recursive: true });
  const server = createServer((req, res) => {
    if (req.url === '/ads.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript' });
      res.end('document.querySelector("aside").hidden = false;');
    } else if (req.url === '/' || req.url === '/detail' || req.url === '/search?q=private') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`<!doctype html><main>Content</main><div class="ad-banner">Banner</div>
        <aside hidden>Sponsored</aside><script src="/ads.js"></script>`);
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
  const base = `http://${host}:${address.port}`;
  const file = join(site, 'test.json');
  const ads = ['.ad-banner', 'aside'];
  writeFileSync(
    file,
    JSON.stringify([
      { page: `${base}/`, visible: ads },
      { page: `${base}/detail`, products: ['ubo'], hide: ads, visible: ['main'] },
      { page: `${base}/search?q=private`, products: ['adguard', 'ubo'], visible: ['main'] },
    ]),
  );
  writeFileSync(join(site, 'ubo.txt'), `/ads.js$script,domain=${host}\n${host}##.ad-banner\n`);
  buildFilters(root, dist);
  await buildUserscript(join(root, 'sites'), join(dist, `${project.name}.user.js`));

  const results = await collect(inspectPages(root, host, true));
  const dirs = new Set<string>();
  for (const result of results) {
    if ('screenshots' in result && result.screenshots) dirs.add(result.screenshots);
  }
  t.after(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true });
  });
  assert.deepEqual(
    results.map(result => [result.case, result.product, 'error' in result ? result.error : result.changedPixels > 0]),
    [
      [`sites/${host}/test.json[0]`, 'adguard', false],
      [`sites/${host}/test.json[1]`, 'ubo', true],
      [`sites/${host}/test.json[2]`, 'adguard', false],
      [`sites/${host}/test.json[2]`, 'ubo', true],
    ],
  );
  assert.equal(dirs.size, 4);
  for (const dir of dirs) assert.deepEqual(readdirSync(dir).sort(), ['after.png', 'before.png', 'diff.png']);
  assert.doesNotMatch(JSON.stringify(results), /private/);

  writeFileSync(
    file,
    JSON.stringify([
      { page: `${base}/missing?q=private`, visible: ['main'] },
      { page: `${base}/network`, allow: [{ url: `${base}/ads.js`, type: 'script' }] },
      { page: `${base}/detail`, products: ['ubo'], hide: ads },
    ]),
  );
  const checks = await collect(inspectPages(root));
  assert.deepEqual(
    checks.map(result => [result.case, 'error' in result ? result.error : result.product]),
    [
      [`sites/${host}/test.json[0]`, 'Page load failed before filtering'],
      [`sites/${host}/test.json[2]`, 'ubo'],
    ],
  );
});
