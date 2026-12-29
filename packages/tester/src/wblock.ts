import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RuleMap, RuleSource } from '../../filters/src/build.ts';
import { caseLabel, type Sample, type SiteCase } from './cases.ts';
import { checkNativeRequests, createNativeMatcher, nativeContributes } from './wblock-native.ts';

function wbe(...args: string[]) {
  const result = spawnSync(process.env.WBE || 'wbe', args, { encoding: 'utf8' });
  if (result.error) {
    const { code } = result.error as NodeJS.ErrnoException;
    throw Object.assign(new Error(`wbe ${args[0]} failed: ${code}`), { code });
  }
  assert.equal(result.status, 0, `wbe ${args[0]} failed`);
  return result;
}

function parseOutput(text: string, source: string) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Invalid wbe JSON: ${source}`);
  }
}

function compile(file: string, runtime: string): unknown[] {
  const { stdout, stderr } = wbe('compile', '--runtime-out', runtime, file);
  const native = parseOutput(stdout, 'Safari rules');
  const { stats } = parseOutput(stderr, 'compile stats');
  assert(Array.isArray(native), 'wbe compile expected a Safari rule array');
  assert.equal(native.length, stats.native_rules, 'wbe native rule count mismatch');
  const reasons = Object.keys(stats.dropped);
  if (reasons.length) {
    // Only disclose fixed diagnostics; parser errors can quote rule text.
    const safeReasons = reasons.filter(reason => reason === 'untrusted trusted-* scriptlet');
    throw new Error(`wbe dropped rules: ${safeReasons.join(', ') || 'see local compile stats'}`);
  }
  return native;
}

function withCompiled<T>(dist: string, run: (native: unknown[], dir: string, runtime: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'wblock-'));
  try {
    const runtime = join(dir, 'runtime.txt');
    return run(compile(join(dist, 'wblock.txt'), runtime), dir, runtime);
  } finally {
    rmSync(dir, { recursive: true });
  }
}

export function createWblockMatcher(dist: string) {
  const match = withCompiled(dist, createNativeMatcher);
  return (page: string, sample: Sample) => match(new URL(page), sample)?.block ?? false;
}

// Only on trace or failure: compare wbe output, not another engine's interpretation.
function origins(dir: string, winner: unknown, sources: RuleSource[], page: URL, sample: Sample) {
  const file = join(dir, 'source.txt');
  const runtime = join(dir, 'source-runtime.txt');
  assert(winner && typeof winner === 'object' && 'action' in winner);
  const { action } = winner;
  assert(action && typeof action === 'object' && 'type' in action);
  const exception = action.type === 'ignore-previous-rules';
  // wbe omits exceptions without a block to override. Keep the list's blocks,
  // but isolate each exception so another one cannot supply the winning action.
  const context = exception
    ? sources
        .filter(source => source.category === 'Network' && !source.rule.startsWith('@@'))
        .map(source => `${source.rule}\n`)
        .join('')
    : '';
  return sources.filter(source => {
    if (source.category !== 'Network' || source.rule.startsWith('@@') !== exception) return false;
    writeFileSync(file, `${context}${source.rule}\n`);
    return compile(file, runtime).some(candidate => nativeContributes(winner, candidate, page, sample));
  });
}

export function explainWblock(dist: string, page: string, sample: Sample, sources: RuleSource[]) {
  return withCompiled(dist, (native, dir) => {
    const pageUrl = new URL(page);
    const winner = createNativeMatcher(native)(pageUrl, sample);
    return {
      blocked: winner?.block ?? false,
      sources: winner ? origins(dir, winner.native, sources, pageUrl, sample) : [],
    };
  });
}

export function checkWblock(dist: string, cases: SiteCase[]): void {
  const selected = cases.filter(site => !site.products || site.products.includes('wblock'));
  withCompiled(dist, (native, dir, runtime) => {
    checkNativeRequests(native, selected, (winner, page, sample) => {
      const file = join(dist, 'rule-map.json');
      if (!existsSync(file)) return '';
      const map: RuleMap = parseOutput(readFileSync(file, 'utf8'), 'rule-map.json');
      return origins(dir, winner, map.wblock, page, sample)
        .map(source => `${source.file}:${source.line}`)
        .join(', ');
    });
    const engine = join(dir, 'engine.bin');
    wbe('engine-build', '--out', engine, runtime);
    if (!selected.length) return;
    const output = wbe('lookup', engine, ...selected.map(site => site.page));
    const lines = output.stdout.trimEnd().split('\n');
    assert.equal(lines.length, selected.length, 'wbe lookup expected one payload per page');
    for (const [index, site] of selected.entries()) {
      const label = caseLabel(site);
      const { hide } = parseOutput(lines[index]!, label);
      assert(Array.isArray(hide), `wbe lookup missing hide array for ${label}`);
      for (const [position, selector] of site.wblockHide.entries()) {
        assert(hide.includes(selector), `${label}: wblockHide[${position}] missing from wbe runtime`);
      }
    }
  });
}
