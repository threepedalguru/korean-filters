import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type * as AGLint from '@adguard/aglint';
import { RuleParser } from '@adguard/agtree/parser';
import { filterFiles } from './build.ts';
import { checkCompatibility } from './compatibility.ts';
import { expandScopes } from './scope.ts';

// AGLint 3.0.3's Node entry re-exports a missing findNextConfig. Load the core directly.
const core = new URL('./linter/index.js', import.meta.resolve('@adguard/aglint'));
const { Linter }: Pick<typeof AGLint, 'Linter'> = await import(core.href);

export async function lintFilters(root: string) {
  const files = new Map<string, string[]>();
  for (const target of ['adguard', 'wblock', 'ubo'] as const) {
    const seen = new Map<string, string>();
    const linter = new Linter(true, {
      syntax: [target === 'ubo' ? 'UblockOrigin' : target === 'adguard' ? 'AdGuard' : 'Common'],
      rules: {
        'no-invalid-css-syntax': 'error',
        'no-invalid-css-declaration': 'error',
        'invalid-modifiers': 'error',
        'duplicated-modifiers': 'error',
      },
    });
    for (const file of filterFiles(root, target)) {
      let lines = files.get(file);
      if (!lines) {
        lines = expandScopes(file, await readFile(file, 'utf8')).split(/\r\n?|\n/);
        files.set(file, lines);
      }
      for (const [index, raw] of lines.entries()) {
        const line = raw.trim();
        if (!line) continue;
        const location = `${file}:${index + 1}`;
        try {
          if (RuleParser.parse(line).category === 'Comment') continue;
          checkCompatibility(line, target);
          const first = seen.get(line);
          if (first) throw new Error(`duplicate rule, first defined at ${first}`);
          seen.set(line, location);
          const report = linter.lint(line);
          if (report.errorCount || report.fatalErrorCount) {
            throw new Error(report.problems.map(problem => problem.message).join('; '));
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          throw new Error(`${location}: ${target}: ${message}`, { cause: error });
        }
      }
    }
  }
}

if (import.meta.main) await lintFilters(resolve(import.meta.dirname, '../../..'));
