import assert from 'node:assert/strict';
import test from 'node:test';
import { checkCompatibility } from '../src/compatibility.ts';

test('scriptlets and their exceptions use the product dialect; wBlock accepts both', () => {
  for (const exception of ['', '@']) {
    const adguard = `example.test#${exception}%#//scriptlet("abort-on-property-read", "ad")`;
    const ubo = `example.test#${exception}#+js(aopr, ad)`;
    checkCompatibility(adguard, 'adguard');
    checkCompatibility(ubo, 'ubo');
    checkCompatibility(adguard, 'wblock');
    checkCompatibility(ubo, 'wblock');
    assert.throws(() => checkCompatibility(adguard, 'ubo'), /ubo.*AdGuard.*Scriptlet/);
    assert.throws(() => checkCompatibility(ubo, 'adguard'), /adguard.*UblockOrigin.*Scriptlet/);
  }
});

test('Safari cannot apply HTML filtering in either dialect', () => {
  const adguard = 'example.test$$script[tag-content="ad"]';
  const ubo = 'example.test##^script:has-text(ad)';
  checkCompatibility(adguard, 'adguard');
  checkCompatibility(ubo, 'ubo');
  for (const rule of [adguard, ubo]) {
    assert.throws(() => checkCompatibility(rule, 'wblock'), /wblock.*HTML filtering/);
  }
});

test('network modifiers are checked by name, including negated and exception rules', () => {
  const app = '@@||example.test^$script,app=chrome.exe';
  const strict = '||example.test^$image,~strict1p';
  checkCompatibility(app, 'adguard');
  checkCompatibility(strict, 'ubo');
  assert.throws(() => checkCompatibility(app, 'ubo'), /ubo.*\$app/);
  assert.throws(() => checkCompatibility(app, 'wblock'), /wblock.*\$app/);
  assert.throws(() => checkCompatibility(strict, 'adguard'), /adguard.*\$strict1p/);
});

test('comments, selectors and modifier values are not scanned for incompatible tokens', () => {
  for (const target of ['adguard', 'ubo', 'wblock'] as const) {
    checkCompatibility('  ! example.test##^script:has-text(ad)', target);
    checkCompatibility('! example.test##+js(aopr, ad)', target);
    checkCompatibility('##[data-label="$app"]', target);
    checkCompatibility('||example.test^$script,domain=app.test', target);
  }
});
