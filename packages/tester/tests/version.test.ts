import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildFilters } from '../../filters/src/build.ts';
import { buildUserscript } from '../../userscript/src/build.ts';

test('all distribution headers advance together and reproduce a specified release', async t => {
  const root = mkdtempSync(join(tmpdir(), 'versions-'));
  const previous = process.env.SOURCE_DATE_EPOCH;
  t.after(() => {
    rmSync(root, { recursive: true });
    if (previous === undefined) delete process.env.SOURCE_DATE_EPOCH;
    else process.env.SOURCE_DATE_EPOCH = previous;
  });
  const sites = join(root, 'sites');
  const dist = join(root, 'dist');
  mkdirSync(sites);
  async function headers(epoch: number) {
    process.env.SOURCE_DATE_EPOCH = String(epoch);
    buildFilters(root, dist);
    await buildUserscript(sites, join(dist, 'test.user.js'));
    return ['adguard.txt', 'ubo.txt', 'wblock.txt', 'test.user.js'].map(name => {
      const text = readFileSync(join(dist, name), 'utf8');
      return /^(?:! Version:|\/\/ @version)\s+([\d.]+)$/m.exec(text)?.[1];
    });
  }
  const release = await headers(1700000000);
  assert.ok(release[0]?.endsWith('.1700000000'));
  assert.ok(release.every(value => value === release[0]));
  assert.ok((await headers(1700000001)).every(value => value?.endsWith('.1700000001')));
  assert.deepEqual(await headers(1700000000), release);
});
