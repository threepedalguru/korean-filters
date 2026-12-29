import type { Page } from 'playwright';
import type { Sample } from './cases.ts';

const selectors = [
  ...[
    'ad',
    'ads',
    'advert',
    'advertisement',
    'adsbygoogle',
    'ad-banner',
    'banner-ad',
    'ad-slot',
    'ad-unit',
    'ad-box',
    'ad-container',
    'ad-wrapper',
    'ad_banner',
    'ad_slot',
  ].flatMap(name => [`#${name}`, `.${name}`]),
  '[data-ad-slot]',
  '[data-ad-client]',
  '[data-ad-unit]',
  '[data-ad-unit-path]',
];

const hostname = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const adHost =
  /^(?:(?:ads?|adserver|adservice)\.|(?:[a-z0-9-]+\.)*(?:doubleclick\.net|googlesyndication\.com|googleadservices\.com)$)/;
const adPath = /^\/(?:ads?|advertising|advertisement|adserver|ad-banner)(?:\.(?:js|gif|png|jpe?g|webp|html))?(?=\/|$)/i;

export async function candidates(page: Page, requests: Sample[]): Promise<string[]> {
  const site = URL.parse(page.url());
  if (!site || !/^https?:$/.test(site.protocol) || !hostname.test(site.hostname)) return [];

  // Only presence flags cross the page boundary, never attribute values or text.
  const present = await page.evaluate(list => list.map(selector => !!document.querySelector(selector)), selectors);
  const rules = new Set<string>();
  selectors.forEach((selector, index) => {
    if (present[index]) rules.add(`${site.hostname}##${selector}`);
  });

  for (const request of requests) {
    const url = URL.parse(request.url);
    if (!url || !/^https?:$/.test(url.protocol) || !hostname.test(url.hostname)) continue;
    const path = adPath.exec(url.pathname)?.[0];
    if (!path && (url.hostname === site.hostname || !adHost.test(url.hostname))) continue;
    rules.add(`||${url.host}${path ?? ''}^$${request.type},domain=${site.hostname}`);
  }
  return [...rules].sort();
}
