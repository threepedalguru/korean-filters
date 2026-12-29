import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { caseLabel, loadCases, type Sample } from '../src/cases.ts';

const page = 'https://example.test/news';
const script: Sample = { url: 'http://cdn.test/app.js?v=2', type: 'script' };

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'tester-'));
  t.after(() => rmSync(root, { recursive: true }));
  const site = join(root, 'sites/example.test');
  mkdirSync(site, { recursive: true });
  return { root, file: join(site, 'test.json') };
}

test('sites without cases are skipped; network and browser cases work independently', t => {
  const { root, file } = fixture(t);
  assert.deepEqual(loadCases(root), []);
  writeFileSync(file, JSON.stringify({ page, allow: [script] }));
  assert.deepEqual(loadCases(root), [{ page, block: [], allow: [script], hide: [], visible: [], wblockHide: [] }]);
  assert.equal(caseLabel(loadCases(root)[0]), 'sites/example.test/test.json');
  writeFileSync(file, JSON.stringify({ page, visible: ['main'] }));
  assert.deepEqual(loadCases(root), [{ page, block: [], allow: [], hide: [], visible: ['main'], wblockHide: [] }]);
});

test('page hosts share one registered domain folder, including multi-label suffixes', t => {
  const { root } = fixture(t);
  for (const domain of ['naver.com', 'mk.co.kr']) {
    const site = join(root, 'sites', domain);
    mkdirSync(site);
    const rows = [domain, `news.${domain}`].map(host => ({ page: `https://${host}/`, visible: ['main'] }));
    writeFileSync(join(site, 'test.json'), JSON.stringify(rows));
  }
  assert.deepEqual(
    loadCases(root).map(site => [site.page, caseLabel(site)]),
    [
      ['https://mk.co.kr/', 'sites/mk.co.kr/test.json[0]'],
      ['https://news.mk.co.kr/', 'sites/mk.co.kr/test.json[1]'],
      ['https://naver.com/', 'sites/naver.com/test.json[0]'],
      ['https://news.naver.com/', 'sites/naver.com/test.json[1]'],
    ],
  );
  const subdomain = join(root, 'sites/news.naver.com');
  mkdirSync(subdomain);
  writeFileSync(join(subdomain, 'test.json'), JSON.stringify({ page: 'https://news.naver.com/', visible: ['main'] }));
  assert.throws(() => loadCases(root), /page hostname/);
});

test('preserves three pages in order, including separate products on the same URL', t => {
  const { root, file } = fixture(t);
  const rows = [
    { page, products: ['adguard', 'ubo'], block: [script] },
    { page: 'https://m.news.example.test/article', hide: ['aside'] },
    { page: `${page}/video`, products: ['wblock'], wblockHide: ['.ad'] },
    { page, products: ['wblock'], allow: [script] },
  ];
  writeFileSync(file, JSON.stringify(rows));
  const cases = loadCases(root);
  assert.deepEqual(
    cases,
    rows.map((row, caseIndex) => ({
      caseIndex,
      block: [],
      allow: [],
      hide: [],
      visible: [],
      wblockHide: [],
      ...row,
    })),
  );
  assert.deepEqual(
    cases.map(caseLabel),
    rows.map((_, index) => `sites/example.test/test.json[${index}]`),
  );
});

test('invalid registrations report the array index without disclosing URLs', t => {
  const { root, file } = fixture(t);
  const valid = { page, visible: ['main'] };
  for (const [row, error] of [
    [null, /expected an object/],
    [[valid], /expected an object/],
    [{ page }, /at least one assertion/],
    [{ ...valid, page: 'https://other.test/private?q=hidden' }, /hostname/],
    [{ ...valid, block: [{ ...script, url: 'https://cdn.test/private?token=hidden' }] }, /block\[0\]\.url/],
    [{ ...valid, products: 'ubo' }, /products: expected an array/],
    [{ ...valid, products: [] }, /products.*nonempty/],
    [{ ...valid, products: ['ubo', 'ubo'] }, /products.*unique/],
    [{ ...valid, products: ['ubo', 'https://other.test/private?q=hidden'] }, /products\[1\]/],
    [{ ...valid, products: ['adguard'], wblockHide: ['aside'] }, /wblockHide.*wblock/],
  ] as const) {
    writeFileSync(file, JSON.stringify([valid, row]));
    assert.throws(
      () => loadCases(root),
      (cause: unknown) => {
        assert(cause instanceof Error);
        assert.match(cause.message, /test\.json\[1\]:/);
        assert.match(cause.message, error);
        assert.doesNotMatch(cause.message, /https:|private|hidden/);
        return true;
      },
    );
  }
});

test('rejects incomplete, malformed or misdirected assertions at their source', t => {
  const { root, file } = fixture(t);
  writeFileSync(file, '{');
  assert.throws(() => loadCases(root), /test\.json: invalid JSON/);
  for (const [data, error] of [
    [[], /nonempty array/],
    [{ page, allow: [], hide: [] }, /at least one assertion/],
    [{ page, blocks: [script] }, /unknown field blocks/],
    [{ page: 'https://notexample.test', hide: ['aside'] }, /hostname/],
    [{ page: 'javascript:void(0)', hide: ['aside'] }, /page: expected an HTTP/],
    [{ page: 'https://user:pass@example.test/', visible: ['main'] }, /credentials/],
    [{ page, block: [{ ...script, url: 'https://cdn.test/?access_token=test' }] }, /block\[0\]\.url: remove secret/],
    [{ page, block: [{ ...script, url: '/ads.js' }] }, /block\[0\]\.url: expected an HTTP/],
    [{ page, allow: [{ ...script, type: 'video' }] }, /allow\[0\]\.type/],
    [{ page, allow: [{ ...script, typo: true }] }, /allow\[0\]: unknown field/],
    [{ page, hide: null, allow: [script] }, /hide: expected an array/],
    [{ page, visible: [' '] }, /visible\[0\]/],
    [{ page, wblockHide: [false] }, /wblockHide\[0\]/],
  ] as const) {
    writeFileSync(file, JSON.stringify(data));
    assert.throws(() => loadCases(root), error);
  }
});
