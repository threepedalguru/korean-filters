import { globSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { filterFiles, filterKinds } from '../../filters/src/build.ts';
import { siteDomain, siteHosts } from '../../filters/src/site-hosts.ts';
import { products, type Product, type SiteCase } from './cases.ts';

export function checkCoverage(root: string, cases: SiteCase[]) {
  const byDomain = Map.groupBy(cases, site => siteDomain(new URL(site.page).hostname));
  const files = new Map<string, Product[]>();
  for (const product of products) {
    for (const file of filterFiles(root, product)) {
      const targets = files.get(file);
      if (targets) targets.push(product);
      else files.set(file, [product]);
    }
  }
  const errors: string[] = [];
  for (const [file, targets] of files) {
    const path = relative(root, file);
    const global = dirname(path) === 'global';
    const samples = global ? cases : (byDomain.get(basename(dirname(file))) ?? []);
    const kinds = filterKinds(file);
    const expected = global ? 'sites/<domain>/test.json' : join(dirname(path), 'test.json');
    const wblock = basename(file) === 'wblock.txt';
    for (const product of targets) {
      let network = kinds.has('Network');
      let cosmetic = kinds.has('Cosmetic');
      for (const site of samples) {
        if (!network && !cosmetic) break;
        if (site.products && !site.products.includes(product)) continue;
        if (site.block.length && site.allow.length) network = false;
        if (site.visible.length && (site.hide.length || (wblock && site.wblockHide.length))) cosmetic = false;
      }
      if (network) {
        errors.push(`${path}: ${expected} requires block and allow for ${product}`);
      }
      if (cosmetic) {
        errors.push(
          `${path}: ${expected} requires ${wblock ? '(hide or wblockHide)' : 'hide'} and visible for ${product}`,
        );
      }
    }
  }
  for (const script of [
    ...globSync('sites/*/script.ts', { cwd: root }),
    ...globSync('global/script.ts', { cwd: root }),
  ]) {
    const hosts = script.startsWith('global/') ? undefined : siteHosts(join(root, dirname(script)));
    if (
      !cases.some(
        site => site.hide.length && site.visible.length && (!hosts || hosts.includes(new URL(site.page).hostname)),
      )
    ) {
      errors.push(`${script}: ${join(dirname(script), 'test.json')} requires hide and visible`);
    }
  }
  if (errors.length) throw new Error(errors.join('\n'));
}
