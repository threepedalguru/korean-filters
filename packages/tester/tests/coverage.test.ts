import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { loadCases } from '../src/cases.ts';
import { checkCoverage } from '../src/coverage.ts';

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'coverage-'));
  t.after(() => rmSync(root, { recursive: true }));
  const site = join(root, 'sites/news.test');
  mkdirSync(site, { recursive: true });
  mkdirSync(join(root, 'global'));
  const check = () => checkCoverage(root, loadCases(root));
  const page = 'https://news.test/';
  const network = {
    block: [{ url: 'https://cdn.test/ads.js', type: 'script' }],
    allow: [{ url: 'https://cdn.test/story.js', type: 'script' }],
  };
  const screen = { hide: ['.ad'], visible: ['main'] };
  const register = (...rows: object[]) => {
    const cases = rows.map(row => ({ page, ...row }));
    writeFileSync(join(site, 'test.json'), JSON.stringify(cases.length === 1 ? cases[0] : cases));
  };
  return { root, site, page, check, network, screen, register };
}

test('coverage follows active sources, host and assertion kind, not the number of test files', t => {
  const { root, site, check, network, screen, register } = fixture(t);
  const rules = join(site, 'common.txt');
  writeFileSync(rules, '! no active rules\n');
  check();
  writeFileSync(join(root, 'global/network.txt'), '||cdn.test/ads.js');
  assert.throws(check, /global\/network.txt: .*block and allow/);
  register(network);
  check();
  writeFileSync(rules, 'news.test##.ad\n||cdn.test/ad2.js$domain=news.test');
  assert.throws(check, /news.test\/test.json requires hide and visible/);
  register({ ...screen, block: network.block });
  assert.throws(check, /common.txt: .*block and allow/);
  register({ ...network, ...screen });
  check();
  const other = join(root, 'sites/other.test');
  mkdirSync(other);
  writeFileSync(join(other, 'script.ts'), 'document.querySelector(".ad")?.remove();');
  assert.throws(check, /other.test\/script.ts: .*other.test\/test.json/);
  writeFileSync(join(other, 'test.json'), JSON.stringify({ page: 'https://other.test/', ...screen }));
  check();
});

test('subdomains share filter coverage, but screen checks must target a script host', t => {
  const { site, check, screen, register } = fixture(t);
  writeFileSync(join(site, 'common.txt'), 'www.news.test##.ad');
  writeFileSync(join(site, 'script.ts'), 'document.querySelector(".ad")?.remove();');
  writeFileSync(join(site, 'hosts.json'), '["www.news.test"]');
  register({ page: 'https://other.news.test/', ...screen });
  assert.throws(check, /script.ts: .*hide and visible/);
  register({ page: 'https://www.news.test/', ...screen });
  check();
});

test('common sources need all products, with each assertion pair on one page', t => {
  const { root, site, page, check, network, screen, register } = fixture(t);
  writeFileSync(join(root, 'global/network.txt'), '||cdn.test/ads.js');
  writeFileSync(join(site, 'common.txt'), 'news.test##.ad\n||cdn.test/ads.js$domain=news.test');
  const shared = { ...network, ...screen, products: ['adguard', 'ubo'] };
  const article = { page: `${page}article`, products: ['wblock'] };
  const video = { page: `${page}video`, products: ['wblock'] };
  register(
    shared,
    { ...article, block: network.block, hide: screen.hide },
    { ...video, allow: network.allow, visible: screen.visible },
  );
  assert.throws(check, /global\/network.txt: .*block and allow for wblock/);
  assert.throws(check, /common.txt: .*block and allow for wblock/);
  assert.throws(check, /common.txt: .*hide and visible for wblock/);
  register(shared, { ...article, ...network }, { ...video, ...screen });
  check();
});

test('product files reject other products and only wblock.txt accepts runtime hides', t => {
  const { root, site, check, network, screen, register } = fixture(t);
  writeFileSync(join(root, 'global/ubo.txt'), '||cdn.test/ads.js');
  writeFileSync(join(site, 'adguard.txt'), 'news.test##.ad');
  writeFileSync(join(site, 'wblock.txt'), 'news.test##.ad');
  const adguard = { products: ['adguard'], ...network };
  const ubo = { products: ['ubo'], ...screen };
  const runtime = { products: ['wblock'], wblockHide: ['.ad'], visible: ['main'] };
  register(adguard, ubo);
  assert.throws(check, /global\/ubo.txt: .*block and allow for ubo/);
  assert.throws(check, /adguard.txt: .*hide and visible for adguard/);
  assert.throws(check, /wblock.txt: .*wblockHide.*visible for wblock/);
  register({ ...adguard, ...screen }, { ...ubo, ...network }, runtime);
  check();
  writeFileSync(join(site, 'common.txt'), 'news.test##.ad');
  assert.throws(check, /common.txt: .*hide and visible for wblock/);
});

test('a userscript needs a paired screen check on any one registered page', t => {
  const { site, page, check, screen, register } = fixture(t);
  writeFileSync(join(site, 'script.ts'), 'document.querySelector(".ad")?.remove();');
  const article = { page: `${page}article`, wblockHide: ['.ad'], visible: ['main'] };
  register({ hide: screen.hide }, article);
  assert.throws(check, /script.ts: .*hide and visible/);
  register({ ...screen, products: ['ubo'] }, article);
  check();
});
