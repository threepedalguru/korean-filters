import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { buildFilters } from '../../filters/src/build.ts';
import { products } from '../src/cases.ts';
import { trace, traceRequest } from '../src/trace.ts';

const page = 'https://news.test/story?page=page-sentinel';
const ad = 'https://ads.test/banner.js?ref=request-sentinel';
const player = 'https://ads.test/player.js';

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'trace-'));
  t.after(() => rmSync(root, { recursive: true }));
  const site = join(root, 'sites/news.test');
  mkdirSync(site, { recursive: true });
  writeFileSync(
    join(site, 'common.txt'),
    [
      '! scoped rules',
      '',
      '||ads.test^$script,domain={{hosts}}',
      '@@||ads.test/player.js$script,domain={{hosts}}',
      '{{hosts}}##.banner',
    ].join('\n'),
  );
  writeFileSync(join(site, 'ubo.txt'), '||ads.test^$image\n||ads.test^$domain={{hosts}},xmlhttprequest\n');
  const dist = join(root, 'dist');
  buildFilters(root, dist);
  return dist;
}

test('request tracing identifies the blocking rule, exception or no match without disclosing URLs', async t => {
  const dist = fixture(t);
  assert.deepEqual(
    await trace(dist, [page, ad, 'script']),
    products.map(product => `${product}: block — sites/news.test/common.txt:3`),
  );
  assert.deepEqual(
    await trace(dist, [page, player, 'script']),
    products.map(product => `${product}: allow (exception) — sites/news.test/common.txt:4`),
  );
  assert.deepEqual(await trace(dist, [page, ad, 'image', 'adguard']), ['adguard: allow — no rule identified']);
  const result = await traceRequest(dist, 'ubo', page, { url: ad, type: 'xmlhttprequest' });
  assert.equal(result.blocked, true);
  assert.deepEqual(
    result.sources.map(source => [source.file, source.line]),
    [['sites/news.test/ubo.txt', 2]],
  );
});

test('exact rule lookup uses expanded network and cosmetic text and respects the product', async t => {
  const dist = fixture(t);
  assert.deepEqual(
    await trace(dist, ['--rule', 'news.test##.banner']),
    products.map(product => `${product}: sites/news.test/common.txt:5`),
  );
  assert.deepEqual(await trace(dist, ['--rule', '||ads.test^$script,domain=news.test', 'ubo']), [
    'ubo: sites/news.test/common.txt:3',
  ]);
  assert.deepEqual(await trace(dist, ['--rule', '||ads.test^$image', 'adguard']), ['adguard: not found']);
  assert.deepEqual(await trace(dist, ['--rule', '##.banner', 'ubo']), ['ubo: not found']);
});

test('trace rejects sensitive URLs, unsupported types and products before accessing filters', async () => {
  await assert.rejects(trace('', [page, 'https://ads.test/?token=sentinel', 'image']), /remove secret URL parameters/);
  await assert.rejects(trace('', [page, ad, 'fetch']), /unsupported request type/);
  await assert.rejects(trace('', [page, ad, 'script', 'unknown']), /Usage/);
});
