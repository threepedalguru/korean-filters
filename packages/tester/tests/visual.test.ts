import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { PNG } from 'pngjs';
import { compareScreenshots } from '../src/visual.ts';

function screenshot(width: number, pixels: number[]) {
  const image = new PNG({ width, height: pixels.length / width });
  pixels.forEach((rgba, i) => image.data.writeUInt32BE(rgba, i * 4));
  return PNG.sync.write(image);
}

const pixels = [0x112233ff, 0x445566ff, 0x778899ff];
const before = screenshot(3, pixels);
const after = screenshot(3, [0x112233fe, pixels[1], 0x78899aff]);

test('counts alpha-only and multi-channel changes once per pixel', () => {
  assert.equal(compareScreenshots(before, before), 0);
  assert.equal(compareScreenshots(before, after), 2);
  assert.throws(() => compareScreenshots(before, screenshot(1, pixels)), /dimensions/);
});

test('opt-in saves original PNGs and marks only changed pixels in the diff', t => {
  const dir = mkdtempSync(join(tmpdir(), 'visual-'));
  t.after(() => rmSync(dir, { recursive: true }));
  assert.equal(compareScreenshots(before, after, dir), 2);
  assert.deepEqual(readdirSync(dir).sort(), ['after.png', 'before.png', 'diff.png']);
  assert.deepEqual(readFileSync(join(dir, 'before.png')), before);
  assert.deepEqual(readFileSync(join(dir, 'after.png')), after);
  const diff = PNG.sync.read(readFileSync(join(dir, 'diff.png')));
  assert.deepEqual([diff.width, diff.height], [3, 1]);
  assert.deepEqual([...diff.data], [255, 0, 0, 255, 0, 0, 0, 0, 255, 0, 0, 255]);
});
