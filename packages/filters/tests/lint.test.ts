import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { lintFilters } from '../src/lint.ts';

function fixture(t: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'filters-'));
  t.after(() => rmSync(root, { recursive: true }));
  mkdirSync(join(root, 'global'));
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(root, 'global', `${name}.txt`), text);
  }
  return root;
}

test('invalid CSS reports the original line', async t => {
  const root = fixture(t, { cosmetic: '! comment\r\n\r\nexample.test##.#bar' });
  await assert.rejects(lintFilters(root), /cosmetic\.txt:3:.*CSS/i);
});

test('repeated network modifiers are invalid', async t => {
  const root = fixture(t, { network: '||ads.test^$script,script' });
  await assert.rejects(lintFilters(root), /network\.txt:1:.*modifier/i);
});

test('duplicates across shared and product files identify both sources', async t => {
  const root = fixture(t, { network: '||ads.test^', ubo: '\n  ||ads.test^  ' });
  await assert.rejects(lintFilters(root), /ubo\.txt:2:.*duplicate.*network\.txt:1/);
});

test('comment-only lists and identical rules in separate products are valid', async t => {
  const root = fixture(t, { cosmetic: '! note\n! note', adguard: '##.ad', ubo: '##.ad' });
  await lintFilters(root);
});
