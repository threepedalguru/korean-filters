import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { Product, Sample } from '../src/cases.ts';
import { createMatchers, matchUboRule } from '../src/network.ts';

const page = 'https://news.test/article';
const other = 'https://other.test/';

function fixture(t: TestContext, adguard: string, ubo: string, product?: Product, wblock?: string) {
  const dist = mkdtempSync(join(tmpdir(), 'matchers-'));
  t.after(() => rmSync(dist, { recursive: true }));
  writeFileSync(join(dist, 'adguard.txt'), adguard);
  writeFileSync(join(dist, 'ubo.txt'), ubo);
  if (wblock !== undefined) writeFileSync(join(dist, 'wblock.txt'), wblock);
  return createMatchers(dist, product);
}

test('both engines apply request type, page domain and network exceptions', async t => {
  const rules = [
    '||ads.test^$script,domain=news.test',
    '@@||ads.test/player.js$script,domain=news.test',
    '||frames.test^$subdocument',
  ].join('\n');
  const engines = await fixture(t, rules, rules);
  for (const name of ['adguard', 'ubo'] as const) {
    const match = engines[name];
    const ad: Sample = { url: 'https://ads.test/banner.js', type: 'script' };
    assert.equal(match(page, ad), true, name);
    assert.equal(match(page, { ...ad, type: 'image' }), false, name);
    assert.equal(match(other, ad), false, name);
    assert.equal(match(page, { ...ad, url: 'https://ads.test/player.js' }), false, name);
    assert.equal(match(page, { url: 'https://frames.test/', type: 'subdocument' }), true, name);
  }
});

test('explanations distinguish blocking rules, exceptions and unmatched requests', async t => {
  const block = '||ads.test^$script';
  const allow = '@@||ads.test/player.js$script';
  const rules = `${block}\n${allow}`;
  const { explain } = await fixture(t, rules, rules);
  for (const name of ['adguard', 'ubo'] as const) {
    const ad: Sample = { url: 'https://ads.test/banner.js', type: 'script' };
    const player: Sample = { url: 'https://ads.test/player.js', type: 'script' };
    assert.deepEqual(explain(name, page, ad), { blocked: true, rule: block });
    assert.deepEqual(explain(name, page, player), { blocked: false, rule: allow });
    assert.deepEqual(explain(name, page, { ...ad, type: 'image' }), { blocked: false });
  }
});

test('isolated uBO attribution never reports the synthetic block for an unmatched exception', async () => {
  const ad: Sample = { url: 'https://ads.test/banner.js', type: 'script' };
  const rule = '@@||ads.test^$script';
  assert.equal(await matchUboRule(rule, page, ad), rule);
  assert.equal(await matchUboRule(rule, page, { ...ad, type: 'image' }), undefined);
});

test('each product uses its own file and reloading replaces uBO rules', async t => {
  const sample: Sample = { url: 'https://ads.test/', type: 'image' };
  const first = await fixture(t, '||other.test^', '||ads.test^');
  assert.equal(first.adguard(page, sample), false);
  assert.equal(first.ubo(page, sample), true);
  const second = await fixture(t, '||ads.test^', '||other.test^');
  assert.equal(second.adguard(page, sample), true);
  assert.equal(second.ubo(page, sample), false);
  assert.equal(second.ubo(page, { url: other, type: 'image' }), true);
  assert.throws(() => first.ubo(page, sample), /replaced/);
  assert.throws(() => first.explain('ubo', page, sample), /replaced/);
});

test('AdGuard emits only applicable native styles and honors cosmetic exceptions', async t => {
  const { css } = await fixture(
    t,
    [
      '##.generic',
      'news.test#@#.generic',
      'news.test##.banner',
      'news.test#$#.overlay { visibility: hidden !important; }',
      'news.test#?#.extended:contains(sponsor)',
      '@@||plain.test^$elemhide',
    ].join('\n'),
    '! no network rules',
  );
  const styles = css(page);
  assert.match(styles, /\.banner\s*\{\s*display:\s*none\s*!important/);
  assert.match(styles, /\.overlay\s*\{\s*visibility:\s*hidden/);
  assert.doesNotMatch(styles, /generic|extended/);
  assert.match(css(other), /\.generic/);
  assert.doesNotMatch(css(other), /banner|overlay/);
  assert.equal(css('https://plain.test/'), '');
});

test('native styles come from only the selected product list', async t => {
  for (const product of ['adguard', 'ubo', 'wblock'] as const) {
    const { css } = await fixture(t, 'news.test##.adguard', 'news.test##.ubo', product, 'news.test##.wblock');
    assert.equal(css(page), `.${product} { display: none !important; }`);
    assert.equal(css(other), '');
  }
});
