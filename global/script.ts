// Ad-Shield root block: remove the loader before it runs, restore the site CSS
// that the loader would have injected, and clear its detection state.
// Runs on every site; exits without touching pages that have no Ad-Shield loader.

import { PROFILE_TABLES } from './adshield-tables.ts';

const AD_HOST =
  /(?:^|\.)(?:css-load\.(?:com|cc)|html-load\.(?:com|cc)|content-loader\.(?:com|cc)|img-load\.(?:com|cc)|07c225f3\.online)$/i;
const LOADER_SRC = /(?:loader\.min\.js|\/sdk\.js|themeBundle|\/app_bundle\/|\/preloadChunks\/|\/script\/)/i;
const AD_HINT = /css-load|html-load|content-loader|error-report|adshield/i;
const ATTR_NAMES = [
  'src',
  'data',
  'data-sdk',
  'data-resource',
  'wp-data',
  'query',
  'data-query',
  'charset',
  'pubkey',
  'loader',
  'data-src',
  'data-cmp-src',
  'attributes',
  'as-async',
  'id',
  'onload',
];
const CSS_LOAD = 'https://css-load.com';
const CACHE_PREFIX = 'korean-filters:adshield:';
const CACHE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const REFRESH_AGE = 24 * 60 * 60 * 1000;
const STYLE_ID = 'korean-filters-adshield-css';
const WALL_TEXT =
  /광고를 허용|애드블록.*실패|allow ads on this site|publicités? sur ce site|autoriser les publicités|problem loading|could not be loaded|failed to load website|please allow|please click ok/i;
const HIDDEN_ATTR = 'data-korean-filters-restored';
const KEPT_ATTR = 'data-korean-filters-kept';
const PROBE_HASH = '#kf-adshield-probe';
const AD_SLOT_TOKEN =
  /(?:^|[-_])(?:ad|ads|adv|advert|advertisement|advertising|adslot|adunit|adwrap|adwrapper|adbanner|adcontainer|adbox|adarea|adblock|adrow|adcol|adspace|adsense|adsbygoogle|googleads|dfp|gpt|adthrive|containerads|coreads|snigel_ad|gam_slot_element|advads|admania|admz|adma|pmd-ad|pm-ad|ow-archive-ad|tbeepslot|banner)(?:[-_]|$)/i;

type Attrs = Record<string, string>;
type CssCache = { css: string; at: number };
type CapturedCss = { urls: string[]; css: string[] };

let loaderAttrs: Attrs | null = null;
let handled = false;
let restoreRequested = false;
let wallPatched = false;
let blockNextReload = false;
let cachedSession = false;
let cssBuffer = '';
let cacheTimer: number | undefined;
const restoredLoaders = new Set<string>();
const capturedPubkeys = new Set<string>();
let observer: MutationObserver | null = null;
function absolute(src: string): string {
  try {
    return new URL(src, location.href).href;
  } catch {
    return '';
  }
}

function hostOf(src: string): string {
  try {
    return new URL(src, location.href).hostname;
  } catch {
    return '';
  }
}

function isLoader(element: Element): element is HTMLScriptElement {
  if (!(element instanceof HTMLScriptElement)) return false;
  const src = element.getAttribute('src') || element.getAttribute('data-cmp-src') || '';
  const sdk = element.getAttribute('data-sdk') || '';
  if (element.hasAttribute('data-resource') || element.hasAttribute('wp-data')) return true;
  if (/^(?:l|pk|wp-ls)\//.test(sdk)) return true;
  if (sdk && AD_HOST.test(hostOf(src))) return true;
  if (sdk && /^\d+\.\d+/.test(sdk) && element.hasAttribute('data')) return true;
  if (src) {
    if (AD_HOST.test(hostOf(src)) && LOADER_SRC.test(src)) return true;
    const hint = `${element.getAttribute('onerror') ?? ''}${element.getAttribute('onload') ?? ''}`;
    if (element.hasAttribute('data') && AD_HINT.test(hint)) return true;
  }
  return false;
}

function isProfileLoader(attrs: Attrs): boolean {
  if ('data' in attrs || 'data-resource' in attrs || 'wp-data' in attrs) return true;
  return 'loader' in attrs && 'pubkey' in attrs;
}

function isLightLoader(attrs: Attrs): boolean {
  const src = attrs.src || attrs['data-cmp-src'] || '';
  const sdk = attrs['data-sdk'] || '';
  return /^(?:l|wp-ls)\//.test(sdk) || /\/sdk\.js(?:[?#]|$)/.test(src) || /\/lib\.js(?:[?#]|$)/.test(src);
}

function captureAttrs(element: HTMLScriptElement): Attrs {
  const attrs: Attrs = {};
  for (const name of ATTR_NAMES) {
    const value = element.getAttribute(name);
    if (value !== null) attrs[name] = value;
  }
  return attrs;
}

function removeRecoveryFrames(root: ParentNode = document) {
  for (const frame of root.querySelectorAll('iframe[src*="error-report.com"]')) frame.remove();
}

type NavigateEventLike = {
  destination: { url: string };
  navigationType?: string;
  preventDefault(): void;
};
type NavigationLike = {
  addEventListener(type: string, listener: (event: NavigateEventLike) => void): void;
};

function blockAdShieldNavigation() {
  const navigation = (window as unknown as { navigation?: NavigationLike }).navigation;
  if (!navigation) return;
  navigation.addEventListener('navigate', event => {
    if (/error-report\.com/i.test(event.destination.url)) {
      event.preventDefault();
      return;
    }
    if (blockNextReload && event.navigationType === 'reload') {
      blockNextReload = false;
      event.preventDefault();
    }
  });
}

function suppressWall() {
  if (wallPatched) return;
  wallPatched = true;
  const nativeConfirm = window.confirm;
  window.confirm = function (message?: string) {
    if (typeof message === 'string' && WALL_TEXT.test(message)) {
      blockNextReload = true;
      return false;
    }
    return nativeConfirm.call(this, message);
  };
  const nativeAlert = window.alert;
  window.alert = function (message?: unknown) {
    if (typeof message === 'string' && /ad-?shield|adblock|광고/i.test(message)) return;
    nativeAlert.call(this, message);
  };
  const nativeReload = Location.prototype.reload;
  try {
    Object.defineProperty(Location.prototype, 'reload', {
      configurable: true,
      value(this: Location) {
        if (blockNextReload) {
          blockNextReload = false;
          return;
        }
        nativeReload.call(this);
      },
    });
  } catch {
    // Non-configurable reload: the page still reloads if Ad-Shield requests it.
  }
}

let cleanupTimer: number | undefined;
let adCleanupTimer: number | undefined;
let storagePatched = false;
let innerHTMLPatched = false;
let guardPageClearUntil = 0;

function guardPageClear() {
  guardPageClearUntil = Date.now() + 10000;
  if (innerHTMLPatched) return;
  innerHTMLPatched = true;
  const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
  if (!descriptor?.get || !descriptor.set) return;
  Object.defineProperty(Element.prototype, 'innerHTML', {
    configurable: true,
    get: descriptor.get,
    set(this: Element, value: string) {
      const target = this === document.head || this === document.body;
      if (target && value === '' && Date.now() < guardPageClearUntil && document.querySelector('script[data-sdk]')) {
        return;
      }
      descriptor.set!.call(this, value);
    },
  });
}

function patchStorage() {
  if (storagePatched) return;
  storagePatched = true;
  const nativeSetItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (key: string, value: string) {
    if (typeof key === 'string' && key.includes('_fa_')) return;
    nativeSetItem.call(this, key, value);
  };
}

function scheduleCleanup() {
  clearInterval(cleanupTimer);
  let remaining = 10;
  cleanupTimer = window.setInterval(() => {
    clearDetectionState();
    if (--remaining <= 0) clearInterval(cleanupTimer);
  }, 1000);
}

function isAdSlot(element: Element): boolean {
  if (
    element.hasAttribute('data-ad') ||
    element.hasAttribute('data-ad-unit') ||
    element.hasAttribute('data-oad-unit')
  ) {
    return true;
  }
  const value = `${typeof element.className === 'string' ? element.className : ''} ${element.id}`.toLowerCase();
  if (!value.trim() || /\b(?:btn|button|title|nav|menu|form|field|input|video-banner)\b/.test(value)) return false;
  return value.split(/\s+/).some(token => AD_SLOT_TOKEN.test(token));
}

function cleanupEmptyAdSlots() {
  for (const element of document.querySelectorAll('div,section,aside,ins,article')) {
    if (!isAdSlot(element)) continue;
    const rect = element.getBoundingClientRect();
    if (rect.width < 50 || rect.height < 40) continue;
    const style = getComputedStyle(element);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    if ((element as HTMLElement).innerText.trim().length > 20) continue;
    if (element.querySelector('img,video,iframe,canvas')) continue;
    element.remove();
  }
}

function scheduleAdCleanup() {
  if (adCleanupTimer !== undefined) return;
  adCleanupTimer = window.setTimeout(() => {
    adCleanupTimer = undefined;
    cleanupEmptyAdSlots();
  }, 250);
}

function clearDetectionState() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.includes('_fa_')) localStorage.removeItem(key);
    }
  } catch {
    // Storage may be unavailable in sandboxed/private contexts.
  }
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith('as_')) sessionStorage.removeItem(key);
    }
  } catch {
    // Same as above.
  }
}

function cacheKey(): string {
  return `${CACHE_PREFIX}${location.hostname}`;
}

function readCache(): CssCache | null {
  try {
    const raw = localStorage.getItem(cacheKey());
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<CssCache>;
    if (typeof value.css !== 'string' || typeof value.at !== 'number' || !value.css) return null;
    if (Date.now() - value.at > CACHE_MAX_AGE) return null;
    return { css: value.css, at: value.at };
  } catch {
    return null;
  }
}

function writeCache(css: string) {
  try {
    localStorage.setItem(cacheKey(), JSON.stringify({ css, at: Date.now() } satisfies CssCache));
  } catch {
    // Quota exceeded: the stylesheet still applies for this page load.
  }
}

function scheduleCacheWrite() {
  clearTimeout(cacheTimer);
  cacheTimer = window.setTimeout(() => {
    cacheTimer = undefined;
    writeCache(cssBuffer);
  }, 500);
}

function ensureStyle(css: string) {
  if (!css) return;
  const attach = (node: HTMLElement) => {
    const parent = document.head ?? document.documentElement;
    if (!parent) return false;
    parent.appendChild(node);
    return true;
  };
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = css;
    if (!attach(style)) {
      const waiting = new MutationObserver(() => {
        if (attach(style!)) waiting.disconnect();
      });
      waiting.observe(document, { childList: true, subtree: true });
    }
  } else if (style.textContent !== css) {
    style.textContent = css;
  }
}

function restoreLoader(attrs: Attrs | null = loaderAttrs) {
  if (!attrs) {
    restoreRequested = true;
    return;
  }
  const key = JSON.stringify(attrs);
  if (restoredLoaders.has(key)) return;
  restoredLoaders.add(key);
  suppressWall();
  const script = document.createElement('script');
  for (const [name, value] of Object.entries(attrs)) script.setAttribute(name, value);
  script.setAttribute(HIDDEN_ATTR, '1');
  (document.head ?? document.documentElement)?.appendChild(script);
}

function injectLink(url: string, attrs: Attrs) {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = url;
  link.setAttribute('data-korean-filters-adshield', '1');
  link.addEventListener('error', () => restoreLoader(attrs), { once: true });
  (document.head ?? document.documentElement)?.appendChild(link);
}

function fixHost(url: string): string {
  if (!/[?&]host=(?:&|$)/.test(url)) return url;
  return url.replace(/([?&]host=)(?=&|$)/, `$1${encodeURIComponent(location.host)}`);
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

const loaderSourceCache = new Map<string, Promise<string>>();

async function fetchLoaderSource(attrs: Attrs): Promise<string> {
  const candidates: string[] = [];
  const src = absolute(attrs.src || attrs['data-cmp-src'] || '');
  if (src) {
    candidates.push(src);
    try {
      const url = new URL(src);
      const path = `${url.pathname}${url.search}`;
      if (url.hostname === 'html-load.com' || url.hostname === 'css-load.com') {
        candidates.push(`https://fb.html-load.com${path}`);
      }
      if (url.hostname !== 'css-load.com') candidates.push(`https://css-load.com${path}`);
    } catch {
      // Ignore malformed src and use the default loader.
    }
  }
  candidates.push('https://fb.html-load.com/loader.min.js', `${CSS_LOAD}/loader.min.js`);
  const key = candidates.join('\n');
  let pending = loaderSourceCache.get(key);
  if (!pending) {
    pending = (async () => {
      for (const url of new Set(candidates)) {
        try {
          const response = await fetch(url, { credentials: 'include' });
          if (!response.ok) continue;
          const text = await response.text();
          if (text.length > 1000) return text;
        } catch {
          // Try the next CDN.
        }
      }
      return '';
    })();
    loaderSourceCache.set(key, pending);
  }
  return pending;
}

function decodeProfile(data: string): string | null {
  const table = PROFILE_TABLES[data.slice(0, 4)];
  if (!table) return null;
  const body = data.slice(4);
  let state = 0;
  let out = '';
  const substitute = (input: string, output: string, ch: string) => {
    const index = output.indexOf(ch);
    return index >= 0 ? input[index] : ch;
  };
  for (const ch of body) {
    if (state === 0 && ch === String.fromCharCode(table.reserved1)) {
      state = 1;
      continue;
    }
    if (state === 0 && ch === String.fromCharCode(table.reserved2)) {
      state = 2;
      continue;
    }
    if (state !== 0) {
      const current = state;
      state = 0;
      if (current === 1) {
        out += table.reserved1Output.includes(ch)
          ? substitute(table.reserved1Input, table.reserved1Output, ch)
          : `${substitute(table.input, table.output, ch)}${ch}`;
      } else if (current === 2) {
        out += table.reserved2Output.includes(ch)
          ? substitute(table.reserved2Input, table.reserved2Output, ch)
          : `${substitute(table.input, table.output, ch)}${ch}`;
      } else {
        return null;
      }
      continue;
    }
    out += substitute(table.input, table.output, ch);
  }
  return out;
}

function extractToken(source: string): string {
  const literals = [...source.matchAll(/"([A-Za-z0-9_.-]{2,})"/g)].map(match => match[1]);
  for (let i = 0; i < literals.length; i++) {
    if (!literals[i].startsWith('eyJ0eXAiOiJKV1Qi')) continue;
    let token = '';
    for (let j = i; j < Math.min(literals.length, i + 14); j++) {
      token += literals[j];
      if (/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)) return token;
    }
  }
  return '';
}

function appendQuery(url: string, query: string): string {
  if (!query) return url;
  const clean = query.startsWith('?') ? query.slice(1) : query;
  return url.includes('?') ? `${url}&${clean}` : `${url}?${clean}`;
}

function extractCssLinks(doc: Document, token = '', query = ''): string[] {
  const urls: string[] = [];
  for (const link of doc.querySelectorAll('link[href]')) {
    const raw = link.getAttribute('href');
    if (!raw || raw === 'about:blank') continue;
    let href =
      raw.startsWith('resources://') || raw.startsWith('resources-v2://') ? raw : new URL(raw, location.href).href;
    href = fixHost(href);
    if (href.startsWith('resources://')) {
      href = `${CSS_LOAD}/resources/${href.slice('resources://'.length)}${token ? `?token=${encodeURIComponent(token)}` : ''}`;
    } else if (href.startsWith('resources-v2://')) {
      href = `${CSS_LOAD}/resources/v2/${href.slice('resources-v2://'.length)}?host=${encodeURIComponent(location.host)}${token ? `&token=${encodeURIComponent(token)}` : ''}`;
    }
    if (/^https?:\/\//i.test(href)) urls.push(appendQuery(href, query));
  }
  return [...new Set(urls)];
}

function extractInlineStyles(doc: Document): string[] {
  const css: string[] = [];
  for (const style of doc.querySelectorAll('style')) {
    const text = style.textContent?.trim();
    if (text) css.push(text);
  }
  return css;
}

// content-loader loaders need the real page URL to inject CSS; run them in a
// hidden same-origin iframe that skips this script.
async function captureCssFromSameOriginProbe(): Promise<CapturedCss | null> {
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;width:1px;height:1px;left:-9999px;top:-9999px;opacity:0';
  iframe.setAttribute('data-korean-filters-adshield', 'probe');
  const probeUrl = `${location.href.split('#')[0]}${PROBE_HASH}`;
  const loaded = new Promise<void>(resolve => {
    iframe.addEventListener('load', () => resolve(), { once: true });
    setTimeout(resolve, 8000);
  });
  iframe.src = probeUrl;
  (document.body ?? document.documentElement)?.appendChild(iframe);

  try {
    await loaded;
    await sleep(1500);
    const doc = iframe.contentDocument;
    if (!doc?.body) return null;
    for (let attempt = 0; attempt < 50; attempt++) {
      const urls = extractCssLinks(doc);
      const css = extractInlineStyles(doc);
      if (urls.length || css.length) return { urls, css };
      await sleep(100);
    }
    return null;
  } finally {
    iframe.remove();
  }
}

async function captureCssFromLoader(attrs: Attrs): Promise<CapturedCss | null> {
  const tagsValue = attrs['wp-data'] ?? attrs['data-resource'];
  if (tagsValue) {
    try {
      const doc = new DOMParser().parseFromString(atob(tagsValue), 'text/html');
      return { urls: extractCssLinks(doc), css: extractInlineStyles(doc) };
    } catch {
      return null;
    }
  }
  if (attrs.data) {
    const decoded = decodeProfile(attrs.data);
    if (decoded) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(decoded);
      } catch {
        parsed = null;
      }
      if (Array.isArray(parsed)) {
        const needsToken = decoded.includes('resources://') || decoded.includes('resources-v2://');
        let token = '';
        if (needsToken) {
          const source = await fetchLoaderSource(attrs);
          token = extractToken(source);
        }
        if (!needsToken || token) {
          const query = attrs.query || attrs['data-query'] || '';
          const urls: string[] = [];
          const css: string[] = [];
          for (const item of parsed) {
            if (!item || typeof item !== 'object') continue;
            if ('tags' in item && typeof item.tags === 'string') {
              const doc = new DOMParser().parseFromString(item.tags, 'text/html');
              urls.push(...extractCssLinks(doc, token, query));
              css.push(...extractInlineStyles(doc));
            }
            if ('stylesheet' in item && typeof item.stylesheet === 'string') css.push(item.stylesheet);
          }
          return { urls: [...new Set(urls)], css };
        }
      }
    }
  }
  const probed = await captureCssFromSameOriginProbe();
  if (probed) return probed;
  const source = await fetchLoaderSource(attrs);
  if (!source) return null;

  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;width:1px;height:1px;left:-9999px;top:-9999px;opacity:0';
  iframe.setAttribute('data-korean-filters-adshield', 'probe');
  iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin');
  const htmlBlob = URL.createObjectURL(
    new Blob(['<!doctype html><html><head></head><body></body></html>'], { type: 'text/html' }),
  );
  const scriptBlob = URL.createObjectURL(new Blob([source], { type: 'application/javascript' }));
  const loaded = new Promise<void>(resolve => {
    iframe.addEventListener('load', () => resolve(), { once: true });
    setTimeout(resolve, 1500);
  });
  iframe.src = htmlBlob;
  (document.body ?? document.documentElement)?.appendChild(iframe);

  try {
    await loaded;
    const doc = iframe.contentDocument;
    if (!doc?.body) return null;
    const script = doc.createElement('script');
    const copy: Attrs = { ...attrs, src: scriptBlob };
    delete copy.onerror;
    delete copy.onload;
    for (const [name, value] of Object.entries(copy)) script.setAttribute(name, value);
    doc.body.appendChild(script);

    for (let attempt = 0; attempt < 60; attempt++) {
      await sleep(50);
      if (doc.querySelector('link,style')) {
        return { urls: extractCssLinks(doc), css: extractInlineStyles(doc) };
      }
    }
    return null;
  } finally {
    iframe.remove();
    URL.revokeObjectURL(htmlBlob);
    URL.revokeObjectURL(scriptBlob);
  }
}

async function captureAndApplyCss(attrs: Attrs) {
  const captured = await captureCssFromLoader(attrs);
  if (!captured) {
    restoreLoader(attrs);
    return;
  }
  const parts = [...captured.css];
  for (const url of captured.urls) {
    try {
      const response = await fetch(url, { credentials: 'include' });
      if (!response.ok) throw new Error(String(response.status));
      parts.push(await response.text());
    } catch {
      injectLink(url, attrs);
    }
  }
  if (!parts.length) return;
  cssBuffer += `${cssBuffer ? '\n' : ''}${parts.join('\n')}`;
  ensureStyle(cssBuffer);
  scheduleCacheWrite();
}

function handleFirstLoader(attrs: Attrs) {
  suppressWall();
  patchStorage();
  clearDetectionState();
  removeRecoveryFrames();
  scheduleCleanup();
  scheduleAdCleanup();
  const cached = readCache();
  if (cached) {
    ensureStyle(cached.css);
    if (Date.now() - cached.at < REFRESH_AGE) cachedSession = true;
  }
  setTimeout(clearDetectionState, 2000);
  setTimeout(removeRecoveryFrames, 2000);
  if (restoreRequested) restoreLoader(attrs);
}

function handleLoader(attrs: Attrs) {
  if (!isProfileLoader(attrs)) return;
  if (cachedSession) return;
  if (attrs.pubkey && !attrs.data && !attrs['wp-data'] && !attrs['data-resource']) {
    if (capturedPubkeys.has(attrs.pubkey)) return;
    capturedPubkeys.add(attrs.pubkey);
  }
  void captureAndApplyCss(attrs).catch(() => restoreLoader(attrs));
}

function onLoader(element: HTMLScriptElement) {
  if (element.hasAttribute(HIDDEN_ATTR) || element.hasAttribute(KEPT_ATTR)) return;
  const attrs = captureAttrs(element);
  const keep = Boolean(isLightLoader(attrs));
  if (keep) {
    element.setAttribute(KEPT_ATTR, '1');
    guardPageClear();
  } else element.remove();
  element.removeAttribute('onerror');
  if (!handled) {
    handled = true;
    loaderAttrs = attrs;
    handleFirstLoader(attrs);
  }
  handleLoader(attrs);
}

function scan(root: ParentNode = document) {
  for (const script of root.querySelectorAll('script')) {
    if (isLoader(script)) onLoader(script);
  }
  for (const frame of root.querySelectorAll('iframe[src*="error-report.com"]')) frame.remove();
}

if (location.hash === PROBE_HASH) {
  suppressWall();
  patchStorage();
  guardPageClear();
  blockAdShieldNavigation();
} else if (window.top !== window.self) {
  suppressWall();
  patchStorage();
  guardPageClear();
  blockAdShieldNavigation();
} else {
  suppressWall();
  patchStorage();
  guardPageClear();
  blockAdShieldNavigation();
  if (document.documentElement || document.head || document.body) scan();
  observer = new MutationObserver(records => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (!(node instanceof Element)) continue;
        if (node instanceof HTMLScriptElement && isLoader(node)) onLoader(node);
        else if (node instanceof HTMLIFrameElement && /error-report\.com/i.test(node.src)) node.remove();
        else scan(node);
        if (handled) scheduleAdCleanup();
      }
    }
  });
  observer.observe(document, { childList: true, subtree: true });
  window.addEventListener('load', () => {
    scan();
    if (handled) {
      scheduleAdCleanup();
      setTimeout(clearDetectionState, 3000);
      setTimeout(removeRecoveryFrames, 3000);
    }
    setTimeout(() => {
      if (!handled) observer?.disconnect();
    }, 10000);
  });
}
