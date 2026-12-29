import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { buildFilters } from '../../filters/src/build.ts';
import { regression } from '../src/regression.ts';

const ad = { url: 'https://ads.test/banner?ref=request-sentinel', type: 'script' };
const shared = { url: 'https://shared.test/banner', type: 'script' };
const article = { url: 'https://news.test/article', type: 'script' };
const page = 'https://news.test/story?ref=page-sentinel';

function fixture(t: TestContext, cases: unknown[]) {
  const root = mkdtempSync(join(tmpdir(), 'regression-'));
  t.after(() => rmSync(root, { recursive: true }));
  const site = join(root, 'sites/news.test');
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, 'test.json'), JSON.stringify(cases));
  writeFileSync(join(site, 'adguard.txt'), '! product-specific\n||ads.test^$script\n');
  writeFileSync(join(site, 'common.txt'), '||shared.test^$script,domain={{hosts}}\n');
  buildFilters(root, join(root, 'dist'));
  return root;
}

test('three pages on a single host enforce only selected products, defaulting to all engines', async t => {
  const root = fixture(t, [
    { page, products: ['adguard'], block: [ad], allow: [article] },
    {
      page: 'https://news.test/video',
      products: ['ubo', 'wblock'],
      block: [shared],
      allow: [ad, article],
      hide: ['.banner'],
      visible: ['article'],
    },
    { page: 'https://news.test/', block: [shared], allow: [article] },
  ]);
  assert.deepEqual(await regression(root), {
    cases: 3,
    pages: 3,
    checks: { adguard: 4, ubo: 5, wblock: 5 },
    browserAssertions: 4,
    errors: [],
  });
});

test('repeated pages retain case indexes and report only the matched source, not request details', async t => {
  const root = fixture(t, [
    { page, products: ['wblock'], block: [shared], allow: [ad] },
    { page, products: ['adguard'], block: [shared], allow: [article, ad] },
    { page, products: ['ubo'], block: [ad], allow: [shared] },
  ]);
  const result = await regression(root);
  assert.equal(result.pages, 1);
  assert.deepEqual(result.errors, [
    'sites/news.test/test.json[1] allow[1]: adguard script expected allow, got block — sites/news.test/adguard.txt:2',
    'sites/news.test/test.json[2] block[0]: ubo script expected block, got allow — no rule identified',
    'sites/news.test/test.json[2] allow[0]: ubo script expected allow, got block — sites/news.test/common.txt:1',
  ]);
});
