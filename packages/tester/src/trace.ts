import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { RuleMap, RuleSource } from '../../filters/src/build.ts';
import { httpUrl, products, sample, type Product, type Sample } from './cases.ts';
import { createMatchers, matchUboRule } from './network.ts';
import { explainWblock } from './wblock.ts';

export function readRuleMap(dist: string): RuleMap {
  return JSON.parse(readFileSync(join(dist, 'rule-map.json'), 'utf8'));
}

export function locations(sources: RuleSource[]): string {
  return sources.map(({ file, line }) => `${file}:${line}`).join(', ');
}

export async function networkSources(
  sources: RuleSource[],
  product: 'adguard' | 'ubo',
  page: string,
  request: Sample,
  rule?: string,
) {
  if (!rule) return [];
  const exact = sources.filter(source => source.category === 'Network' && source.rule === rule);
  if (product !== 'ubo' || exact.length) return exact;

  // uBO rewrites options and can split a rule by request type. Replay candidates
  // only after all full-list checks: each replay replaces the process-wide list.
  const matches: RuleSource[] = [];
  for (const source of sources) {
    if (source.category !== 'Network' || source.rule.startsWith('@@') !== rule.startsWith('@@')) continue;
    if ((await matchUboRule(source.rule, page, request)) === rule) matches.push(source);
  }
  return matches;
}

export async function traceRequest(
  dist: string,
  product: Product,
  page: string,
  request: Sample,
): Promise<{ blocked: boolean; sources: RuleSource[] }> {
  const sources = readRuleMap(dist)[product];
  if (product === 'wblock') return explainWblock(dist, page, request, sources);
  const { blocked, rule } = (await createMatchers(dist)).explain(product, page, request);
  return { blocked, sources: await networkSources(sources, product, page, request, rule) };
}

const usage =
  'Usage: pnpm trace <page-url> <request-url> <type> [adguard|ubo|wblock] | pnpm trace --rule <filter> [adguard|ubo|wblock]';

export async function trace(dist: string, args: string[]): Promise<string[]> {
  const byRule = args[0] === '--rule';
  const count = byRule ? 2 : 3;
  const target = args[count];
  const selected = target === undefined ? products : products.filter(product => product === target);
  if (args.length < count || args.length > count + 1 || !selected.length || !args[1]?.trim()) throw new Error(usage);

  if (byRule) {
    const map = readRuleMap(dist);
    const rule = args[1].trim();
    return selected.map(product => {
      const sources = map[product].filter(source => source.rule === rule);
      return `${product}: ${locations(sources) || 'not found'}`;
    });
  }

  const page = httpUrl(args[0], 'page').href;
  const request = sample({ url: args[1], type: args[2] }, 'request');
  const lines = [];
  for (const product of selected) {
    const { blocked, sources } = await traceRequest(dist, product, page, request);
    const verdict = blocked ? 'block' : sources.length ? 'allow (exception)' : 'allow';
    lines.push(`${product}: ${verdict} — ${locations(sources) || 'no rule identified'}`);
  }
  return lines;
}

if (import.meta.main) {
  try {
    const lines = await trace(resolve(import.meta.dirname, '../../../dist'), process.argv.slice(2));
    console.log(lines.join('\n'));
  } catch (error) {
    console.error(
      error instanceof Error && error.message === usage
        ? usage
        : 'Trace failed. Check the URLs, request type, built filters and wbe installation.',
    );
    process.exitCode = 1;
  }
}
