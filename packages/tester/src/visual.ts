import { realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

export function compareScreenshots(before: Buffer, after: Buffer, outputDir?: string): number {
  const first = PNG.sync.read(before);
  const second = PNG.sync.read(after);
  if (first.width !== second.width || first.height !== second.height) {
    throw new Error('Screenshot dimensions must match');
  }

  let changed = 0;
  for (let i = 0; i < first.data.length; i += 4) {
    const different = first.data.readUInt32BE(i) !== second.data.readUInt32BE(i);
    if (different) changed++;
    if (outputDir !== undefined) first.data.writeUInt32BE(different ? 0xff0000ff : 0, i);
  }

  if (outputDir !== undefined) {
    const dir = realpathSync(outputDir);
    const repo = realpathSync(fileURLToPath(new URL('../../../', import.meta.url)));
    if (!dir.startsWith(realpathSync(tmpdir()) + sep) || dir === repo || dir.startsWith(repo + sep)) {
      throw new Error('Screenshots require a temporary directory outside the repository');
    }
    const options = { flag: 'wx', mode: 0o600 };
    writeFileSync(join(dir, 'before.png'), before, options);
    writeFileSync(join(dir, 'after.png'), after, options);
    writeFileSync(join(dir, 'diff.png'), PNG.sync.write(first), options);
  }
  return changed;
}
