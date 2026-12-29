import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { buildFilters } from '../../filters/src/build.ts';
import { lintFilters } from '../../filters/src/lint.ts';
import { buildUserscript } from '../../userscript/src/build.ts';
import { createMatchers } from '../src/network.ts';
import { checkWblock } from '../src/wblock.ts';

test('two-digit hosts share page filters and userscripts without matching lookalikes', async t => {
  const root = mkdtempSync(join(tmpdir(), 'site-hosts-'));
  t.after(() => rmSync(root, { recursive: true }));
  const site = join(root, 'sites/news45.test');
  const dist = join(root, 'dist');
  mkdirSync(site, { recursive: true });
  writeFileSync(join(site, 'hosts.json'), '"news{00..99}.test"');
  writeFileSync(join(site, 'common.txt'), '{{hosts}}##.sponsor\n||cdn.test/ads/$image,domain={{hosts}}');
  writeFileSync(join(site, 'script.ts'), 'record();');
  await lintFilters(root);
  buildFilters(root, dist);
  const outfile = join(dist, 'test.user.js');
  await buildUserscript(join(root, 'sites'), outfile);
  const script = readFileSync(outfile, 'utf8');
  const engines = await createMatchers(dist);
  const members = Array.from({ length: 100 }, (_, i) => `news${String(i).padStart(2, '0')}.test`);
  assert.deepEqual(
    [...script.matchAll(/@match\s+(\S+)/g)].map(m => m[1]),
    members.map(host => `*://${host}/*`),
  );
  const lookalikes = ['news4.test', 'news045.test', 'newsx5.test', 'news45.test.org', 'notnews45.test', 'news45.net'];
  const hosts = [...members, ...lookalikes];
  const ad = { type: 'image', url: 'https://cdn.test/ads/banner.png' } as const;
  const content = { type: 'image', url: 'https://cdn.test/story.png' } as const;
  checkWblock(
    dist,
    hosts.map(host => ({
      page: `https://${host}/`,
      hide: [],
      visible: [],
      wblockHide: [],
      block: members.includes(host) ? [ad] : [],
      allow: members.includes(host) ? [content] : [ad, content],
    })),
  );
  for (const hostname of hosts) {
    const page = `https://${hostname}/`;
    const member = members.includes(hostname);
    for (const match of [engines.adguard, engines.ubo]) {
      assert.equal(match(page, ad), member, hostname);
      assert.equal(match(page, content), false, hostname);
    }
    assert.equal(engines.css(page).includes('.sponsor'), member, hostname);
    let calls = 0;
    runInNewContext(script, { location: { hostname }, record: () => calls++ });
    assert.equal(calls, member ? 1 : 0, hostname);
  }
});
