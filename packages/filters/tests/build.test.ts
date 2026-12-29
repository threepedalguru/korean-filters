import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { buildFilters, filterFiles, type RuleMap } from '../src/build.ts';

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'filters-'));
  t.after(() => rmSync(root, { recursive: true }));
  return { root, dist: join(root, 'dist') };
}

test('each list includes common rules and only its own product rules', t => {
  const { root, dist } = fixture(t);
  const targets = {
    adguard: 'example.test#%#//scriptlet("abort-on-property-read", "ad")',
    wblock: 'example.test##.banner',
    ubo: 'example.test##+js(aopr, ad)',
  };
  mkdirSync(join(root, 'global'));
  writeFileSync(join(root, 'global/network.txt'), '||ads.test^\r\n@@||ok.test^');
  writeFileSync(join(root, 'global/cosmetic.txt'), '##.sponsor');
  for (const host of ['z.test', 'a.test']) {
    mkdirSync(join(root, 'sites', host), { recursive: true });
    writeFileSync(join(root, 'sites', host, 'common.txt'), `${host}##.promo`);
  }
  writeFileSync(join(root, 'sites/a.test/notes.txt'), 'ignored');
  for (const [id, rule] of Object.entries(targets)) {
    writeFileSync(join(root, 'global', `${id}.txt`), `||${id}.test^`);
    writeFileSync(join(root, 'sites/a.test', `${id}.txt`), rule);
  }
  assert.deepEqual(
    filterFiles(root, 'ubo'),
    [
      'global/network.txt',
      'global/cosmetic.txt',
      'sites/a.test/common.txt',
      'sites/z.test/common.txt',
      'global/ubo.txt',
      'sites/a.test/ubo.txt',
    ].map(file => join(root, file)),
  );
  buildFilters(root, dist);
  for (const [id, rule] of Object.entries(targets)) {
    const text = readFileSync(join(dist, `${id}.txt`), 'utf8');
    const rules = text.split('\n').filter(line => line && !line.startsWith('!') && !line.startsWith('['));
    assert.deepEqual(rules, [
      '||ads.test^',
      '@@||ok.test^',
      '##.sponsor',
      'a.test##.promo',
      'z.test##.promo',
      `||${id}.test^`,
      rule,
    ]);
  }
});

test('invalid site rules report their file and original line number', t => {
  const { root, dist } = fixture(t);
  const site = join(root, 'sites/a.test');
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, 'ubo.txt'), '! comment\n\nexample.test##');
  assert.throws(() => buildFilters(root, dist), /ubo\.txt:3:/);
});

test('empty inputs produce header-only lists', t => {
  const { root, dist } = fixture(t);
  buildFilters(root, dist);
  for (const id of ['adguard', 'wblock', 'ubo']) {
    const text = readFileSync(join(dist, `${id}.txt`), 'utf8');
    assert.match(text, /^\[Adblock Plus 2\.0\]\n! Title: .+\n! Version: .+\n$/);
  }
});

test('rule maps preserve source coordinates and track expanded page scopes, not request hosts', t => {
  const { root, dist } = fixture(t);
  const site = join(root, 'sites/news00.test');
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, 'hosts.json'), '"news{00..99}.test"');
  writeFileSync(
    join(site, 'common.txt'),
    ['! comment', '', '  {{hosts}}##.ad  ', '! next', '||cdn.test^$image,domain={{hosts}}'].join('\r\n'),
  );
  writeFileSync(
    join(site, 'ubo.txt'),
    [
      '@@||cdn.test^$from=a.test|~sub.a.test|b.test',
      'a.test,~sub.a.test#@#.ad',
      '||cdn.test^$domain=~excluded.test',
      '##.global',
    ].join('\n'),
  );
  buildFilters(root, dist);
  const map: RuleMap = JSON.parse(readFileSync(join(dist, 'rule-map.json'), 'utf8'));
  const sites = Array.from({ length: 100 }, (_, i) => `news${String(i).padStart(2, '0')}.test`);
  const file = 'sites/news00.test/common.txt';
  assert.deepEqual(map.adguard, [
    { file, line: 3, rule: `${sites.join(',')}##.ad`, category: 'Cosmetic', sites },
    { file, line: 5, rule: `||cdn.test^$image,domain=${sites.join('|')}`, category: 'Network', sites },
  ]);
  assert.deepEqual(map.wblock, map.adguard);
  assert.deepEqual(
    map.ubo.map(source => source.sites),
    [sites, sites, ['a.test', 'b.test'], ['a.test'], ['*'], ['*']],
  );
});
