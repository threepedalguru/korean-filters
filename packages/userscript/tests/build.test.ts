import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { buildUserscript } from '../src/build.ts';

test('empty scripts exclude all pages; each site runs only on its own host', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'userscript-'));
  t.after(() => rmSync(dir, { recursive: true }));
  const outfile = join(dir, 'test.user.js');
  mkdirSync(join(dir, 'rules.test', 'nested'), { recursive: true });
  writeFileSync(join(dir, 'rules.test', 'common.txt'), '! filters only');
  writeFileSync(join(dir, 'rules.test', 'nested', 'script.ts'), 'invalid syntax');
  writeFileSync(join(dir, 'ignored.test.ts'), 'invalid syntax');
  await buildUserscript(dir, outfile);
  assert.match(readFileSync(outfile, 'utf8'), /@exclude\s+\*/);

  const hosts = ['one.test', 'two.test'];
  for (const host of hosts) {
    const site = join(dir, host);
    mkdirSync(site);
    writeFileSync(join(site, 'helper.ts'), `export const host: string = '${host}';`);
    writeFileSync(join(site, 'script.ts'), `import { host } from './helper.ts'; record(host);`);
    writeFileSync(join(site, 'unused.ts'), 'invalid syntax');
  }
  await buildUserscript(dir, outfile);
  const script = readFileSync(outfile, 'utf8');
  assert.ok(script.startsWith('// ==UserScript=='));
  const metadata = script.slice(0, script.indexOf('// ==/UserScript=='));
  const url = 'https://raw.githubusercontent.com/threepedalguru/korean-filters/dist/korean-filters.user.js';
  assert.equal(/^\/\/ @updateURL\s+(\S+)$/m.exec(metadata)?.[1], url);
  assert.equal(/^\/\/ @downloadURL\s+(\S+)$/m.exec(metadata)?.[1], url);
  assert.deepEqual(
    [...script.matchAll(/@match\s+(\S+)/g)].map(m => m[1]),
    ['*://one.test/*', '*://two.test/*'],
  );
  for (const hostname of [...hosts, 'sub.one.test']) {
    const calls: string[] = [];
    runInNewContext(script, { location: { hostname }, record: (host: string) => calls.push(host) });
    assert.deepEqual(calls, hosts.includes(hostname) ? [hostname] : []);
  }
});

test('global script matches every page and runs before site scripts', async t => {
  const root = mkdtempSync(join(tmpdir(), 'userscript-global-'));
  t.after(() => rmSync(root, { recursive: true }));
  const sites = join(root, 'sites');
  mkdirSync(join(sites, 'one.test'), { recursive: true });
  mkdirSync(join(root, 'global'));
  writeFileSync(join(root, 'global', 'script.ts'), 'record("global");');
  writeFileSync(join(sites, 'one.test', 'script.ts'), 'record("site");');
  writeFileSync(join(sites, 'one.test', 'hosts.json'), '["www.one.test"]');
  const outfile = join(root, 'test.user.js');
  await buildUserscript(sites, outfile);
  const script = readFileSync(outfile, 'utf8');
  assert.deepEqual(
    [...script.matchAll(/@match\s+(\S+)/g)].map(m => m[1]),
    ['*://*/*', '*://www.one.test/*'],
  );
  const calls: string[] = [];
  runInNewContext(script, { location: { hostname: 'one.test' }, record: (host: string) => calls.push(host) });
  assert.deepEqual(calls, ['global']);
  calls.length = 0;
  runInNewContext(script, { location: { hostname: 'www.one.test' }, record: (host: string) => calls.push(host) });
  assert.deepEqual(calls, ['global', 'site']);
});

test('malformed hostnames cannot generate match patterns', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'userscript-'));
  t.after(() => rmSync(dir, { recursive: true }));
  mkdirSync(join(dir, '-bad.test'));
  writeFileSync(join(dir, '-bad.test', 'script.ts'), 'record("bad");');
  await assert.rejects(buildUserscript(dir, join(dir, 'test.user.js')), /Invalid site hostname: -bad\.test/);
});
