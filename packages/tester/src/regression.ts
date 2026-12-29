import { resolve } from 'node:path';
import { caseLabel, loadCases, products, type Sample } from './cases.ts';
import { checkCoverage } from './coverage.ts';
import { createMatchers } from './network.ts';
import { locations, networkSources, readRuleMap } from './trace.ts';
import { checkWblock } from './wblock.ts';

export async function regression(root: string) {
  const dist = resolve(root, 'dist');
  const cases = loadCases(root);
  checkCoverage(root, cases);
  const checks = { adguard: 0, ubo: 0, wblock: 0 };
  const pages = new Set<string>();
  const failures: { message: string; product: 'adguard' | 'ubo'; page: string; sample: Sample; rule?: string }[] = [];
  let matchers;
  let browserAssertions = 0;
  for (const site of cases) {
    pages.add(site.page);
    browserAssertions += (site.hide.length + site.visible.length) * (site.products?.length ?? 1);
    for (const product of site.products ?? products) {
      checks[product] += site.block.length + site.allow.length;
      if (product === 'wblock') continue;
      for (const expectation of ['block', 'allow'] as const) {
        for (const [index, sample] of site[expectation].entries()) {
          matchers ??= await createMatchers(dist);
          const { blocked, rule } = matchers.explain(product, site.page, sample);
          if (blocked === (expectation === 'block')) continue;
          const message = `${caseLabel(site)} ${expectation}[${index}]: ${product} ${sample.type} expected ${expectation}, got ${blocked ? 'block' : 'allow'}`;
          failures.push({ message, product, page: site.page, sample, rule });
        }
      }
    }
  }

  const errors = [];
  if (failures.length) {
    const map = readRuleMap(dist);
    for (const { message, product, page, sample, rule } of failures) {
      const sources = await networkSources(map[product], product, page, sample, rule);
      errors.push(`${message} — ${locations(sources) || 'no rule identified'}`);
    }
  }
  checkWblock(dist, cases);
  return { cases: cases.length, pages: pages.size, checks, browserAssertions, errors };
}

if (import.meta.main) {
  const { cases, pages, checks, browserAssertions, errors } = await regression(
    resolve(import.meta.dirname, '../../..'),
  );
  for (const error of errors) console.error(error);
  if (errors.length) process.exitCode = 1;
  console.log(
    `${cases} cases across ${pages} pages. Request checks: AdGuard ${checks.adguard}, uBO ${checks.ubo}, wBlock native ${checks.wblock}.`,
  );
  console.log(`Browser-only hide/visible assertions: ${browserAssertions} (run separately, not checked here).`);
}
