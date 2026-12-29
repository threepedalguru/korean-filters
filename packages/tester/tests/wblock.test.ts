import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { SiteCase } from '../src/cases.ts';
import { checkWblock, createWblockMatcher, explainWblock } from '../src/wblock.ts';
import { checkNativeRequests } from '../src/wblock-native.ts';

function fixture(t: TestContext, rules: string[]) {
  const dist = mkdtempSync(join(tmpdir(), 'wblock-dist-'));
  t.after(() => rmSync(dist, { recursive: true }));
  writeFileSync(join(dist, 'wblock.txt'), rules.join('\n'));
  return dist;
}

const news: SiteCase = {
  page: 'https://www.news.test/article',
  block: [],
  allow: [],
  hide: [],
  visible: [],
  wblockHide: [],
};

test('wbe native checks page scopes, exceptions and later important blocks in compiled order', t => {
  const dist = fixture(t, [
    '||ads.test^$script,domain=news.test|blog.test',
    '@@||ads.test/player$script,domain=news.test',
    '||ads.test/player/ad$script,important',
    '||ads.test^$image,domain=~news.test',
    '||top.test^$document',
    'news.test##.native',
  ]);
  const script = { url: 'https://cdn.ads.test/banner.js', type: 'script' } as const;
  const player = { ...script, url: 'https://ads.test/PLAYER.js' };
  const image = { ...script, type: 'image' } as const;
  checkWblock(dist, [
    {
      ...news,
      block: [script, { ...script, url: 'https://ads.test/player/ad.js' }],
      allow: [
        image,
        player,
        { ...script, url: 'https://notads.test/' },
        { url: 'https://top.test/', type: 'subdocument' },
      ],
    },
    { ...news, page: 'https://blog.test/', block: [player, image] },
    { ...news, page: 'https://notnews.test/', block: [image], allow: [script] },
  ]);
});

test('wbe native maps request types, match-case and party conditions', t => {
  const dist = fixture(t, [
    '||cdn.test/css$stylesheet',
    '||cdn.test/api$xmlhttprequest',
    '||cdn.test/frame$subdocument',
    '||cdn.test/font$font',
    '||cdn.test/media$media',
    '||cdn.test/misc$other',
    '||cdn.test/ad$image,third-party',
    '||news.test/ad$image,~third-party',
    '/AdBanner/$match-case,script',
  ]);
  checkWblock(dist, [
    {
      ...news,
      block: [
        { url: 'https://cdn.test/css', type: 'stylesheet' },
        { url: 'https://cdn.test/api', type: 'xmlhttprequest' },
        { url: 'https://cdn.test/frame', type: 'subdocument' },
        { url: 'https://cdn.test/font', type: 'font' },
        { url: 'https://cdn.test/media', type: 'media' },
        { url: 'https://cdn.test/misc', type: 'other' },
        { url: 'https://cdn.test/ad', type: 'image' },
        { url: 'https://www.news.test/ad', type: 'image' },
        { url: 'https://cdn.test/AdBanner', type: 'script' },
      ],
      allow: [
        { url: 'https://cdn.test/adbanner', type: 'script' },
        { url: 'https://cdn.test/api', type: 'other' },
        { url: 'https://cdn.test/frame', type: 'image' },
      ],
    },
    {
      ...news,
      page: 'https://cdn.test/',
      allow: [
        { url: 'https://www.news.test/ad', type: 'image' },
        { url: 'https://cdn.test/ad', type: 'image' },
      ],
    },
  ]);
});

test('wbe native reports missed blocks and false positives without exposing URLs', t => {
  const dist = fixture(t, ['||ads.test^$script']);
  const sample = { url: 'https://ads.test/?token=query-sentinel', type: 'script' } as const;
  assert.throws(() => checkWblock(dist, [{ ...news, block: [sample, { ...sample, type: 'image' }] }]), {
    message: 'sites/www.news.test/test.json: block[1] wbe native image expected block, got allow',
  });
  assert.throws(() => checkWblock(dist, [{ ...news, allow: [sample] }]), {
    message: 'sites/www.news.test/test.json: allow[0] wbe native script expected allow, got block',
  });
});

test('wBlock skips other products for native checks and runtime lookups', t => {
  const dist = fixture(t, ['||ads.test^$script']);
  const sample = { url: 'https://ads.test/banner.js', type: 'script' } as const;
  checkWblock(dist, [
    { ...news, products: ['adguard'], allow: [sample] },
    { ...news, products: ['ubo'], wblockHide: ['.missing'] },
    { ...news, products: ['ubo', 'wblock'], block: [sample] },
  ]);
  assert.throws(
    () => checkWblock(dist, [{ ...news, products: ['wblock'], caseIndex: 2, wblockHide: ['.missing'] }]),
    /sites\/www\.news\.test\/test\.json\[2\]: wblockHide\[0\]/,
  );
});

test('wBlock traces the winning native rule, including scoped exceptions and important blocks', t => {
  const sources = [
    '||ads.test^$script,domain=news.test|blog.test',
    '@@||ads.test/player$script,domain=news.test',
    '||ads.test/player/ad$script,important',
    '@@||ads.test/player$script,domain=sports.test',
  ].map((rule, index) => ({
    file: 'global/wblock.txt',
    line: 3 + index * 2,
    rule,
    category: 'Network' as const,
    sites: ['*'],
  }));
  const dist = fixture(
    t,
    sources.map(source => source.rule),
  );
  const player = { url: 'https://ads.test/player.js?token=query-sentinel', type: 'script' } as const;
  const ad = { ...player, url: 'https://ads.test/player/ad.js' };
  const match = createWblockMatcher(dist);
  assert.equal(match(news.page, player), false);
  assert.equal(match(news.page, ad), true);
  assert.deepEqual(explainWblock(dist, news.page, player, sources), { blocked: false, sources: [sources[1]] });
  assert.deepEqual(explainWblock(dist, news.page, ad, sources), { blocked: true, sources: [sources[2]] });
  assert.deepEqual(explainWblock(dist, 'https://blog.test/', player, sources), {
    blocked: true,
    sources: [sources[0]],
  });
  assert.deepEqual(explainWblock(dist, 'https://other.test/', player, sources), { blocked: false, sources: [] });
  assert.deepEqual(explainWblock(dist, news.page, ad, sources.slice(0, 2)), { blocked: true, sources: [] });

  writeFileSync(join(dist, 'rule-map.json'), JSON.stringify({ wblock: sources }));
  assert.throws(() => checkWblock(dist, [{ ...news, caseIndex: 1, block: [player] }]), {
    message:
      'sites/www.news.test/test.json[1]: block[0] wbe native script expected block, got allow (global/wblock.txt:5)',
  });
  assert.throws(() => checkWblock(dist, [{ ...news, caseIndex: 0, allow: [ad] }]), {
    message:
      'sites/www.news.test/test.json[0]: allow[0] wbe native script expected allow, got block (global/wblock.txt:7)',
  });
});

test('wBlock attributes merged blocks only to the matching page domain', t => {
  const sources = ['news.test', 'sports.test'].map((domain, index) => ({
    file: 'global/wblock.txt',
    line: index + 1,
    rule: `||ads.test^$script,domain=${domain}`,
    category: 'Network' as const,
    sites: ['*'],
  }));
  const dist = fixture(
    t,
    sources.map(source => source.rule),
  );
  const sample = { url: 'https://ads.test/banner.js', type: 'script' } as const;
  assert.deepEqual(explainWblock(dist, news.page, sample, sources), { blocked: true, sources: [sources[0]] });
  assert.deepEqual(explainWblock(dist, 'https://sports.test/', sample, sources), {
    blocked: true,
    sources: [sources[1]],
  });
});

test('generic wbe exceptions cover raw requests and child frames only within their page scope', t => {
  const dist = fixture(t, ['||cdn.test^', '@@||cdn.test/public/$domain=news.test']);
  const url = 'https://cdn.test/public/file';
  const requests: SiteCase['allow'] = [
    { url, type: 'xmlhttprequest' },
    { url, type: 'subdocument' },
  ];
  checkWblock(dist, [
    { ...news, allow: requests },
    { ...news, page: 'https://other.test/', block: requests },
  ]);
});

test('native domain wildcards include the apex and subdomains, not suffix lookalikes', () => {
  const request = { type: 'image', url: 'https://cdn.test/banner' } as const;
  checkNativeRequests(
    [
      { action: { type: 'block' }, trigger: { 'url-filter': '.*', 'if-domain': ['*news.test'] } },
      {
        action: { type: 'ignore-previous-rules' },
        trigger: { 'url-filter': '.*', 'unless-domain': ['www.news.test', 'news.test', 'notnews.test'] },
      },
    ],
    [
      { ...news, block: [request] },
      { ...news, page: 'https://news.test/', block: [request] },
      { ...news, page: 'https://sub.news.test/', allow: [request] },
      { ...news, page: 'https://notnews.test/', allow: [request] },
    ],
  );
});

test('native evaluation rejects unknown conditions, actions and invalid filters even for allow cases', () => {
  const cases: SiteCase[] = [{ ...news, allow: [{ url: 'https://cdn.test/', type: 'script' }] }];
  const action = { type: 'block' };
  for (const rule of [
    { action, trigger: { 'url-filter': '.*', unknown: ['unknown'] } },
    { action, trigger: { 'url-filter': '.*', 'resource-type': ['unknown'] } },
    { action, trigger: { 'url-filter': '[secret' } },
    { action: { type: 'unknown' }, trigger: { 'url-filter': '.*' } },
  ]) {
    assert.throws(() => checkNativeRequests([rule], cases), {
      message: 'wbe native rule[0]: unsupported or invalid network rule',
    });
  }
});

test('wbe checks each runtime payload separately from native Safari hides', t => {
  const dist = fixture(t, [
    '||ads.example.com^$script',
    'example.org##.native',
    // Overlapping domain scopes force this generic hide into the runtime engine.
    '##.promo',
    '~sub.example.com##.promo',
    'example.com##.promo',
  ]);
  const excluded: SiteCase = {
    page: 'https://sub.example.com/?token=query-sentinel',
    block: [],
    allow: [],
    hide: [],
    visible: [],
    wblockHide: [],
  };
  const included: SiteCase = { ...excluded, page: 'https://example.org/', wblockHide: ['.promo'] };
  checkWblock(dist, [excluded, included]);
  assert.throws(
    () => checkWblock(dist, [included, { ...excluded, wblockHide: ['.promo'] }]),
    (error: unknown) => {
      assert(error instanceof Error);
      assert(typeof error.stack === 'string');
      assert.match(error.message, /sub\.example\.com\/test\.json: wblockHide\[0\]/);
      assert.doesNotMatch(error.stack, /https:|query-sentinel|\.promo/);
      return true;
    },
  );
  assert.throws(
    () => checkWblock(dist, [{ ...included, wblockHide: ['.native'] }]),
    /example\.org\/test\.json: wblockHide\[0\]/,
  );
});

test('wbe rejects dropped rules even without site cases', t => {
  const dist = fixture(t, ['example.com##+js(trusted-set-cookie, ad, 1)']);
  assert.throws(() => checkWblock(dist, []), /dropped rules: .*untrusted trusted-\* scriptlet/);
});

test('a missing wbe executable fails even without site cases', t => {
  const dist = fixture(t, ['||ads.example.com^']);
  const previous = process.env.WBE;
  t.after(() => {
    if (previous === undefined) delete process.env.WBE;
    else process.env.WBE = previous;
  });
  process.env.WBE = join(dist, 'missing-wbe');
  assert.throws(() => checkWblock(dist, []), { code: 'ENOENT' });
});
