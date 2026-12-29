import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Changes } from './build.ts';

function siteList(sites: string[]) {
  if (!sites.length) return '없음';
  return sites
    .map(site => {
      if (site === '*') return '* (전체)';
      return /^[a-z0-9*.-]+$/i.test(site) ? site : '[패턴]';
    })
    .join(', ');
}

export function report(dist: string): string {
  const changes: Changes = JSON.parse(readFileSync(resolve(dist, 'changes.json'), 'utf8'));
  const lines: string[] = [];
  for (const product of ['adguard', 'ubo', 'wblock'] as const) {
    const { added, removed, sites } = changes[product];
    lines.push(`${product}: 추가 ${added.length}, 삭제 ${removed.length} | 영향 사이트: ${siteList(sites)}`);
    for (const [sign, sources] of [
      ['+', added],
      ['-', removed],
    ] as const) {
      for (const source of sources) {
        const file = /^(global|sites\/[a-z0-9.-]+)\/[a-z]+\.txt$/i.test(source.file) ? source.file : '[파일]';
        lines.push(`  ${sign} ${file}:${source.line} ${source.category} | ${siteList(source.sites)}`);
      }
    }
  }
  return lines.join('\n');
}

if (import.meta.main) {
  try {
    console.log(report(resolve(import.meta.dirname, '../../../dist')));
  } catch {
    console.error('dist/changes.json을 읽을 수 없습니다. pnpm build를 먼저 실행하세요.');
    process.exitCode = 1;
  }
}
