import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { checkDeadDomains } from '../src/dead-domains.ts';

function fixture(t: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'filters-'));
  t.after(() => rmSync(root, { recursive: true }));
  for (const [name, text] of Object.entries(files)) {
    const file = join(root, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  return { root, report: join(root, 'report'), read: (name: string) => readFileSync(join(root, name), 'utf8') };
}

test('read-only scan stages only public inputs and reports validated unregistered names', async t => {
  const network = '||gone.com^\n||slow.com^\n';
  const ubo = 'active.com##.banner';
  const { root, report, read } = fixture(t, {
    'global/network.txt': network,
    'sites/site.com/ubo.txt': ubo,
    'sites/site.com/case.txt': 'private',
    'global/local.txt': 'private',
    'dist/ubo.txt': 'generated',
  });
  const statuses: Partial<Record<string, 'unregistered' | 'uncertain' | 'active'>> = {
    'gone.com': 'unregistered',
    'slow.com': 'uncertain',
    'active.com': 'active',
  };
  let stage: string | undefined;
  await checkDeadDomains(root, {
    report,
    scan(cwd) {
      stage = cwd;
      assert.deepEqual(
        readdirSync(cwd)
          .map(name => readFileSync(join(cwd, name), 'utf8'))
          .sort(),
        [network, ubo].sort(),
      );
      return 'gone.com\r\nslow.com\r\nactive.com\ngone.com\nhttps://bad.com\nfoo bar.com\n한글.com\n127.0.0.1';
    },
    async classify(host) {
      const status = statuses[host];
      assert.ok(status, host);
      return status;
    },
  });
  assert.ok(stage);
  assert.equal(existsSync(stage), false);
  assert.equal(read('report'), 'gone.com\n');
  assert.equal(read('global/network.txt'), network);
  assert.equal(read('sites/site.com/ubo.txt'), ubo);
});

test('real offline import removes only confirmed rules and narrows mixed rules', async t => {
  const retained = '! gone.com\r\n\r\n||slow.com^  \r\n||notgone.com^';
  const { root, report, read } = fixture(t, {
    'global/network.txt': `||gone.com^\r\n${retained}`,
    'sites/site.com/common.txt': 'gone.com,active.com##.banner\n',
    'sites/site.com/case.txt': '||gone.com^',
  });
  await checkDeadDomains(root, {
    report,
    propose: true,
    scan: () => 'gone.com\nslow.com',
    classify: async host => (host === 'gone.com' ? 'unregistered' : 'uncertain'),
  });
  assert.equal(read('global/network.txt'), retained);
  assert.equal(read('sites/site.com/common.txt'), 'active.com##.banner\n');
  assert.equal(read('sites/site.com/case.txt'), '||gone.com^');
  assert.equal(read('report'), 'gone.com\n');
});

test('a missing numbered host is reported without deleting its family rule', async t => {
  const file = 'sites/news45.com/common.txt';
  const rule = '{{hosts}}##.banner';
  const { root, report, read } = fixture(t, {
    [file]: rule,
    'sites/news45.com/hosts.json': '"news{00..99}.com"',
  });
  await checkDeadDomains(root, {
    report,
    propose: true,
    scan(cwd) {
      assert.match(readFileSync(join(cwd, '0.txt'), 'utf8'), /^news00\.com,.*news99\.com##\.banner$/);
      return 'news45.com';
    },
    classify: async () => 'unregistered',
  });
  assert.equal(read('report'), 'news45.com\n');
  assert.equal(read(file), rule);
});

test('uncertain domains produce no edits and clear an old report', async t => {
  const { root, report, read } = fixture(t, { 'global/network.txt': '||slow.com^', report: 'old.com\n' });
  await checkDeadDomains(root, {
    report,
    propose: true,
    scan: () => 'slow.com',
    classify: async () => 'uncertain',
  });
  assert.equal(read('global/network.txt'), '||slow.com^');
  assert.equal(read('report'), '');
});

test('real export handles empty and comment-only inputs offline', async t => {
  const { root, report, read } = fixture(t, { 'global/network.txt': '', 'global/cosmetic.txt': '! gone.com\n' });
  await checkDeadDomains(root, { report, propose: true, classify: assert.fail });
  assert.equal(read('report'), '');
  assert.equal(read('global/cosmetic.txt'), '! gone.com\n');
});
