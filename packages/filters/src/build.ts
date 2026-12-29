import { existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import type { AnyRule } from '@adguard/agtree';
import { RuleParser } from '@adguard/agtree/parser';
import project from '../../../package.json' with { type: 'json' };
import { buildVersion } from '../../../scripts/version.ts';
import { expandScopes } from './scope.ts';

const targets = { adguard: 'AdGuard', wblock: 'wBlock', ubo: 'uBlock Origin' };
type Target = keyof typeof targets;

export type RuleSource = {
  file: string;
  line: number;
  rule: string;
  category: 'Network' | 'Cosmetic';
  sites: string[];
};
export type RuleMap = Record<Target, RuleSource[]>;
export type Changes = Record<Target, { added: RuleSource[]; removed: RuleSource[]; sites: string[] }>;
type RuleFile = { text: string; sources: RuleSource[] };

export function filterFiles(root: string, target: Target): string[] {
  const files = [
    ...globSync('global/network.txt', { cwd: root }),
    ...globSync('global/cosmetic.txt', { cwd: root }),
    ...globSync('sites/*/common.txt', { cwd: root }).sort(),
    ...globSync(`global/${target}.txt`, { cwd: root }),
    ...globSync(`sites/*/${target}.txt`, { cwd: root }).sort(),
  ];
  return files.map(file => resolve(root, file));
}

export function filterKinds(file: string) {
  const kinds = new Set<string>();
  for (const line of expandScopes(file, readFileSync(file, 'utf8')).split(/\r\n?|\n/)) {
    if (line.trim()) kinds.add(RuleParser.parse(line).category);
    if (kinds.has('Network') && kinds.has('Cosmetic')) break;
  }
  return kinds;
}

function pageSites(parsed: AnyRule): string[] {
  const sites = new Set<string>();
  if (parsed.category === 'Cosmetic') {
    for (const domain of parsed.domains.children) {
      if (!domain.exception) sites.add(domain.value.toLowerCase());
    }
  } else if (parsed.type === 'NetworkRule') {
    for (const modifier of parsed.modifiers?.children ?? []) {
      if (!/^(domain|from)$/i.test(modifier.name.value) || !modifier.value) continue;
      for (const host of modifier.value.value.split('|')) {
        if (!host.startsWith('~')) sites.add(host.toLowerCase());
      }
    }
  }
  // Exclusions alone do not limit a rule to a particular page host.
  return sites.size ? [...sites].sort() : ['*'];
}

function readRules(root: string, path: string): RuleFile {
  const file = relative(root, path).split(sep).join('/');
  const sources: RuleSource[] = [];
  const rules: string[] = [];
  const lines = expandScopes(path, readFileSync(path, 'utf8')).split(/\r\n?|\n/);
  for (const [index, line] of lines.entries()) {
    const rule = line.trim();
    if (!rule) continue;
    try {
      const parsed = RuleParser.parse(rule);
      const { category } = parsed;
      if (category === 'Network' || category === 'Cosmetic') {
        sources.push({ file, line: index + 1, rule, category, sites: pageSites(parsed) });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`${path}:${index + 1}: ${message}`, { cause: error });
    }
    rules.push(line);
  }
  return { text: rules.join('\n'), sources };
}

function difference(current: RuleSource[], previous: RuleSource[]) {
  const before = new Set(previous.map(source => source.rule));
  const after = new Set(current.map(source => source.rule));
  const added = current.filter(source => !before.has(source.rule));
  const removed = previous.filter(source => !after.has(source.rule));
  const sites = new Set<string>();
  for (const group of [added, removed]) {
    for (const source of group) {
      for (const host of source.sites) sites.add(host);
    }
  }
  return { added, removed, sites: [...sites].sort() };
}

export function buildFilters(root: string, dist: string) {
  const version = buildVersion();
  const mapPath = resolve(dist, 'rule-map.json');
  const previous: RuleMap | undefined = existsSync(mapPath) ? JSON.parse(readFileSync(mapPath, 'utf8')) : undefined;
  const map = {} as RuleMap;
  const changes = {} as Changes;
  const rules = new Map<string, RuleFile>();
  const lists = (Object.keys(targets) as Target[]).map(id => {
    const sources: RuleSource[] = [];
    const text = ['[Adblock Plus 2.0]', `! Title: ${project.name} — ${targets[id]}`, `! Version: ${version}`];
    for (const file of filterFiles(root, id)) {
      let content = rules.get(file);
      if (content === undefined) {
        content = readRules(root, file);
        rules.set(file, content);
      }
      if (content.text) text.push(content.text);
      for (const source of content.sources) sources.push(source);
    }
    map[id] = sources;
    changes[id] = difference(sources, previous?.[id] ?? []);
    return [id, text.join('\n')] as const;
  });

  mkdirSync(dist, { recursive: true });
  for (const [id, text] of lists) {
    writeFileSync(resolve(dist, `${id}.txt`), `${text}\n`);
  }
  writeFileSync(resolve(dist, 'changes.json'), `${JSON.stringify(changes, null, 2)}\n`);
  writeFileSync(mapPath, `${JSON.stringify(map, null, 2)}\n`);
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname, '../../..');
  buildFilters(root, resolve(root, 'dist'));
}
