import { isDeepStrictEqual } from 'node:util';
import { caseLabel, type Sample, type SiteCase } from './cases.ts';

const resourceTypes = {
  script: 'script',
  image: 'image',
  stylesheet: 'style-sheet',
  xmlhttprequest: 'fetch',
  subdocument: 'document',
  font: 'font',
  media: 'media',
  ping: 'ping',
  other: 'other',
} satisfies Record<Sample['type'], string>;
const resources = new Set([...Object.values(resourceTypes), 'raw', 'websocket']);

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

// Evaluate wbe's network subset, not Safari itself. SiteCase describes requests
// from the top page, including child-frame navigations but no top navigations.
function compile(rule: unknown, index: number) {
  const invalid = () => new Error(`wbe native rule[${index}]: unsupported or invalid network rule`);
  if (!object(rule) || !object(rule.action) || !object(rule.trigger)) throw invalid();
  const { type } = rule.action;
  if (type === 'css-display-none') return;
  if (type !== 'block' && type !== 'ignore-previous-rules') throw invalid();
  const trigger = rule.trigger;
  function pattern(source: unknown, sensitive = false) {
    if (typeof source !== 'string' || !source) throw invalid();
    try {
      return new RegExp(source, sensitive ? '' : 'i');
    } catch {
      throw invalid(); // RegExp errors can disclose filter text.
    }
  }
  const { 'url-filter-is-case-sensitive': sensitive = false } = trigger;
  if (typeof sensitive !== 'boolean') throw invalid();
  const filter = pattern(trigger['url-filter'], sensitive);
  const conditions: ((page: URL, url: URL, resource: string) => boolean)[] = [];
  for (const [key, values] of Object.entries(trigger)) {
    if (key === 'url-filter' || key === 'url-filter-is-case-sensitive') continue;
    if (!Array.isArray(values) || !values.length || !values.every(v => typeof v === 'string' && v)) throw invalid();
    switch (key) {
      case 'resource-type':
        if (!values.every(v => resources.has(v))) throw invalid();
        conditions.push(
          (_, __, resource) =>
            values.includes(resource) || (values.includes('raw') && (resource === 'fetch' || resource === 'other')),
        );
        break;
      case 'load-context':
        if (!values.every(v => v === 'top-frame' || v === 'child-frame')) throw invalid();
        conditions.push((_, __, resource) => values.includes(resource === 'document' ? 'child-frame' : 'top-frame'));
        break;
      case 'load-type':
        if (!values.every(v => v === 'first-party' || v === 'third-party')) throw invalid();
        conditions.push((page, url) => values.includes(page.origin === url.origin ? 'first-party' : 'third-party'));
        break;
      case 'if-top-url':
      case 'unless-top-url': {
        const filters = values.map(value => pattern(value));
        conditions.push(page => filters.some(re => re.test(page.href)) === (key === 'if-top-url'));
        break;
      }
      case 'if-domain':
      case 'unless-domain':
        conditions.push(
          ({ hostname }) =>
            values.some(domain =>
              domain.startsWith('*')
                ? hostname === domain.slice(1) || hostname.endsWith(`.${domain.slice(1)}`)
                : hostname === domain,
            ) ===
            (key === 'if-domain'),
        );
        break;
      default:
        throw invalid();
    }
  }
  return {
    native: rule,
    block: type === 'block',
    matches: (page: URL, url: URL, resource: string) =>
      filter.test(url.href) && conditions.every(test => test(page, url, resource)),
  };
}

function requestURL(sample: Sample) {
  const url = new URL(sample.url);
  url.hash = '';
  return url;
}

export function nativeContributes(winner: unknown, candidate: unknown, page: URL, sample: Sample): boolean {
  if (!object(winner) || !object(candidate) || !isDeepStrictEqual(winner.action, candidate.action)) return false;
  const merged = winner.trigger;
  const trigger = candidate.trigger;
  if (!object(merged) || !object(trigger) || trigger['url-filter'] !== merged['url-filter']) return false;
  if (Object.keys(trigger).length !== Object.keys(merged).length) return false;
  for (const [key, value] of Object.entries(trigger)) {
    const target = merged[key];
    // wbe can union positive alternatives; exclusions must remain identical.
    if (Array.isArray(value) && !key.startsWith('unless-')) {
      if (!Array.isArray(target) || !value.every(item => target.includes(item))) return false;
    } else if (!isDeepStrictEqual(value, target)) return false;
  }
  return compile(candidate, 0)?.matches(page, requestURL(sample), resourceTypes[sample.type]) ?? false;
}

export function createNativeMatcher(native: unknown[]) {
  // Last matching block or ignore-previous-rules wins, even after an exception.
  const rules = native
    .map(compile)
    .filter(rule => rule !== undefined)
    .reverse();
  return (page: URL, sample: Sample) => {
    const url = requestURL(sample);
    const resource = resourceTypes[sample.type];
    return rules.find(rule => rule.matches(page, url, resource));
  };
}

export function checkNativeRequests(
  native: unknown[],
  cases: SiteCase[],
  locate?: (winner: unknown, page: URL, sample: Sample) => string,
) {
  if (!cases.some(site => site.block.length || site.allow.length)) return;
  const match = createNativeMatcher(native);
  for (const site of cases) {
    const page = new URL(site.page);
    for (const expected of ['block', 'allow'] as const) {
      for (const [index, sample] of site[expected].entries()) {
        const winner = match(page, sample);
        const blocked = winner?.block ?? false;
        if (blocked !== (expected === 'block')) {
          const source = winner && locate?.(winner.native, page, sample);
          throw new Error(
            `${caseLabel(site)}: ${expected}[${index}] wbe native ${sample.type} expected ${expected}, got ${blocked ? 'block' : 'allow'}${source ? ` (${source})` : ''}`,
          );
        }
      }
    }
  }
}
