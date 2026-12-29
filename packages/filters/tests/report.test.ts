import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildFilters, type Changes } from '../src/build.ts';
import { report } from '../src/report.ts';

test('report compares each product to the last build, including deleted files and old coordinates', t => {
  const root = mkdtempSync(join(tmpdir(), 'filters-report-'));
  t.after(() => rmSync(root, { recursive: true }));
  const dist = join(root, 'dist');
  const global = join(root, 'global');
  mkdirSync(global);
  const network = join(global, 'network.txt');
  const ubo = join(global, 'ubo.txt');
  const scoped = '||cdn.test/path?token=private$domain=old.test';
  const unscoped = '||ads.test^';
  const rebuild = (): Changes => {
    buildFilters(root, dist);
    return JSON.parse(readFileSync(join(dist, 'changes.json'), 'utf8'));
  };

  writeFileSync(network, `${scoped}\n${unscoped}`);
  writeFileSync(ubo, 'extra.test##.banner');
  const first = rebuild();
  assert.deepEqual(
    first.ubo.added.map(s => s.rule),
    [scoped, unscoped, 'extra.test##.banner'],
  );
  assert.deepEqual(first.ubo.removed, []);
  assert.deepEqual(first.adguard.sites, ['*', 'old.test']);

  writeFileSync(network, `! Version: changed\n${unscoped}\n\n  ${scoped}  `);
  const unchanged = rebuild();
  for (const change of Object.values(unchanged)) {
    assert.deepEqual(change, { added: [], removed: [], sites: [] });
  }

  rmSync(ubo);
  const replacement = '||cdn.test/path?token=other$domain=new.test';
  writeFileSync(network, `${unscoped}\n${replacement}`);
  const changed = rebuild();
  assert.deepEqual(changed.wblock, changed.adguard);
  assert.deepEqual(changed.adguard.sites, ['new.test', 'old.test']);
  assert.deepEqual(changed.ubo.sites, ['extra.test', 'new.test', 'old.test']);
  assert.deepEqual(
    changed.ubo.added.map(s => s.rule),
    [replacement],
  );
  assert.deepEqual(
    changed.ubo.removed.map(s => [s.rule, s.line]),
    [
      [scoped, 4],
      ['extra.test##.banner', 1],
    ],
  );
  const text = report(dist);
  assert.match(text, /ubo: 추가 1, 삭제 2/);
  assert.match(text, /\+ global\/network\.txt:2 Network \| new\.test/);
  assert.match(text, /- global\/network\.txt:4 Network \| old\.test/);
  assert.match(text, /- global\/ubo\.txt:1 Cosmetic \| extra\.test/);
  assert.doesNotMatch(text, /cdn\.test|token|private|other/);
});
