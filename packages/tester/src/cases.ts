import { globSync, readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { siteDomain } from '../../filters/src/site-hosts.ts';

const requestTypes = [
  'script',
  'image',
  'stylesheet',
  'xmlhttprequest',
  'subdocument',
  'font',
  'media',
  'ping',
  'other',
] as const;

export type Product = 'adguard' | 'ubo' | 'wblock';
export const products: readonly Product[] = ['adguard', 'ubo', 'wblock'];
export type Sample = { url: string; type: (typeof requestTypes)[number] };
export type SiteCase = {
  page: string;
  products?: Product[];
  caseIndex?: number;
  block: Sample[];
  allow: Sample[];
  hide: string[];
  visible: string[];
  wblockHide: string[];
};

export function caseLabel(site: SiteCase): string {
  const file = `sites/${siteDomain(new URL(site.page).hostname)}/test.json`;
  return site.caseIndex === undefined ? file : `${file}[${site.caseIndex}]`;
}

function fields(value: unknown, path: string, keys: string[]): asserts value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${path}: expected an object`);
  }
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) {
      const name = /^[a-zA-Z]+$/.test(key) ? ` ${key}` : '';
      throw new Error(`${path}: unknown field${name}`);
    }
  }
}

export function httpUrl(value: unknown, path: string): URL {
  const url =
    typeof value === 'string' && /^https?:\/\/[^/]/i.test(value) && !/[\s\\]/.test(value) ? URL.parse(value) : null;
  if (!url || url.username || url.password) {
    throw new Error(`${path}: expected an HTTP(S) URL without credentials`);
  }
  for (const params of [url.searchParams, new URLSearchParams(url.hash.slice(1))]) {
    for (const key of params.keys()) {
      if (
        /^(?:password|passwd|secret|client_secret|(?:access_|refresh_|id_)?token|api[-_]?key|authorization|sessionid)$/i.test(
          key,
        )
      ) {
        throw new Error(`${path}: remove secret URL parameters`);
      }
    }
  }
  return url;
}

export function sample(value: unknown, path: string): Sample {
  fields(value, path, ['url', 'type']);
  const type = requestTypes.find(type => type === value.type);
  if (!type) throw new Error(`${path}.type: unsupported request type`);
  return { url: httpUrl(value.url, `${path}.url`).href, type };
}

function selector(value: unknown, path: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${path}: expected a nonempty selector`);
  return value;
}

function array<T>(value: unknown, path: string, parse: (item: unknown, path: string) => T): T[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error(`${path}: expected an array`);
  return value.map((item, index) => parse(item, `${path}[${index}]`));
}

function parseCase(data: unknown, file: string, caseIndex?: number): SiteCase {
  const path = caseIndex === undefined ? file : `${file}[${caseIndex}]`;
  fields(data, path, ['page', 'products', 'block', 'allow', 'hide', 'visible', 'wblockHide']);
  const page = httpUrl(data.page, `${path}: page`);
  const domain = basename(dirname(file));
  if (siteDomain(page.hostname) !== domain)
    throw new Error(`${path}: page hostname must have ${domain} as its registered domain`);
  const block = array(data.block, `${path}: block`, sample);
  const allow = array(data.allow, `${path}: allow`, sample);
  const hide = array(data.hide, `${path}: hide`, selector);
  const visible = array(data.visible, `${path}: visible`, selector);
  const wblockHide = array(data.wblockHide, `${path}: wblockHide`, selector);
  const site: SiteCase = { page: page.href, block, allow, hide, visible, wblockHide };
  if (caseIndex !== undefined) site.caseIndex = caseIndex;
  if (data.products !== undefined) {
    site.products = array(data.products, `${path}: products`, (value, location) => {
      const product = products.find(product => product === value);
      if (!product) throw new Error(`${location}: expected adguard, ubo or wblock`);
      return product;
    });
    if (!site.products.length || new Set(site.products).size !== site.products.length) {
      throw new Error(`${path}: products must be nonempty and unique`);
    }
    if (data.wblockHide !== undefined && !site.products.includes('wblock')) {
      throw new Error(`${path}: wblockHide requires wblock in products`);
    }
  }
  if (!block.length && !allow.length && !hide.length && !visible.length && !wblockHide.length) {
    throw new Error(`${path}: expected at least one assertion`);
  }
  return site;
}

export function loadCases(root: string): SiteCase[] {
  return globSync('sites/*/test.json', { cwd: root })
    .sort()
    .flatMap(file => {
      const text = readFileSync(resolve(root, file), 'utf8');
      let data: unknown;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(`${file}: invalid JSON`);
      }
      if (!Array.isArray(data)) return parseCase(data, file);
      if (!data.length) throw new Error(`${file}: expected a nonempty array of cases`);
      return data.map((item, index) => parseCase(item, file, index));
    });
}
