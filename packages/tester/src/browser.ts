import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import project from '../../../package.json' with { type: 'json' };
import { candidates } from './candidates.ts';
import { caseLabel, httpUrl, loadCases, type Product, type Sample, type SiteCase } from './cases.ts';
import { createMatchers } from './network.ts';
import { compareScreenshots } from './visual.ts';
import { createWblockMatcher } from './wblock.ts';

function requestType(type: string): Sample['type'] {
  switch (type) {
    case 'fetch':
    case 'xhr':
      return 'xmlhttprequest';
    case 'document':
      return 'subdocument';
    case 'script':
    case 'image':
    case 'stylesheet':
    case 'font':
    case 'media':
    case 'ping':
      return type;
    default:
      return 'other';
  }
}

class InspectionError extends Error {}

export async function inspectSite(
  site: SiteCase,
  dist: string,
  { outputDir, product, userscript = false }: { outputDir?: string; product?: Product; userscript?: boolean } = {},
) {
  const url = httpUrl(site.page, 'page');
  if (!product && site.products && site.products.length > 1) {
    throw new InspectionError('Select a product for this browser case');
  }
  const selected = product ?? site.products?.[0] ?? 'adguard';
  if (site.products && !site.products.includes(selected)) {
    throw new InspectionError('Product not registered for this browser case');
  }
  const matchers = await createMatchers(dist, selected);
  const blocked = selected === 'wblock' ? createWblockMatcher(dist) : matchers[selected];
  const browser = await chromium.launch({ headless: true });
  const requests: Sample[] = [];
  const preserved: number[] = [];
  let suggestions: string[] = [];
  let baselineDelay = 0;

  async function capture(phase: 'before' | 'after') {
    const filtered = phase === 'after';
    // browser.newPage creates a fresh context and closes it with the page.
    const page = await browser.newPage({
      serviceWorkers: 'block',
      viewport: { width: 1280, height: 720 },
      reducedMotion: 'reduce',
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    });
    if (filtered && userscript) await page.addInitScript({ path: join(dist, `${project.name}.user.js`) });
    await page.route('**/*', route => {
      const request = route.request();
      const target = new URL(request.url());
      if (!['http:', 'https:'].includes(target.protocol)) return route.abort();
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) return route.continue();
      const type = requestType(request.resourceType());
      if (!filtered) {
        requests.push({ url: target.origin + target.pathname, type });
      } else if (blocked(page.url(), { url: target.href, type })) {
        return route.abort('blockedbyclient');
      }
      return route.continue();
    });

    const response = await page.goto(url.href);
    if (!response?.ok()) throw new InspectionError(`Page load failed ${phase} filtering`);
    httpUrl(page.url(), 'destination');
    if (filtered) {
      const css = matchers.css(page.url());
      if (css)
        await page.evaluate(content => {
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(content);
          document.adoptedStyleSheets.push(sheet);
        }, css);
    }
    const started = Date.now();
    await Promise.all(
      (['hide', 'visible'] as const).flatMap(kind =>
        site[kind].map(async (selector, i) => {
          const hidden = filtered && kind === 'hide';
          try {
            await page
              .locator(selector)
              .filter({ visible: true })
              .first()
              .waitFor({
                state: hidden ? 'hidden' : 'visible',
                timeout: 3000,
              });
          } catch (error) {
            if (!(error instanceof Error) || error.name !== 'TimeoutError') throw error;
            throw new InspectionError(`${kind}[${i}]: expected ${hidden ? 'hidden' : 'visible'} ${phase} filtering`);
          }
        }),
      ),
    );
    // A filtered page with no ad yet must not finish earlier than the baseline ad appeared.
    const elapsed = Date.now() - started;
    if (!filtered) baselineDelay = elapsed;
    await page.evaluate(
      minimum => {
        const { promise, resolve } = Promise.withResolvers<void>();
        let idle: number;
        const finish = () => {
          observer.disconnect();
          clearTimeout(idle);
          clearTimeout(deadline);
          resolve();
        };
        const observer = new MutationObserver(() => {
          clearTimeout(idle);
          idle = window.setTimeout(finish, 500);
        });
        const deadline = window.setTimeout(finish, minimum + 3000);
        window.setTimeout(() => {
          observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
          idle = window.setTimeout(finish, 500);
        }, minimum);
        return promise;
      },
      Math.max(0, baselineDelay - elapsed),
    );
    const image = await page.screenshot({ animations: 'disabled' });
    for (const [i, selector] of site.hide.entries()) {
      const visible = await page.locator(selector).filter({ visible: true }).count();
      if (filtered ? visible > 0 : visible === 0) {
        throw new InspectionError(`hide[${i}]: expected ${filtered ? 'hidden' : 'visible'} ${phase} filtering`);
      }
    }
    for (const [i, selector] of site.visible.entries()) {
      const matches = page.locator(selector);
      const count = await matches.count();
      if (count < (preserved[i] ?? 1) || (await matches.filter({ visible: false }).count())) {
        throw new InspectionError(`visible[${i}]: expected all matches visible ${phase} filtering`);
      }
      preserved[i] = count;
    }
    if (!filtered) suggestions = await candidates(page, requests);
    await page.close();
    return image;
  }

  try {
    const before = await capture('before');
    const after = await capture('after');
    return { candidates: suggestions, changedPixels: compareScreenshots(before, after, outputDir) };
  } catch (error) {
    // Playwright errors can include complete URLs, selectors and page content.
    if (error instanceof InspectionError) throw error;
    throw new InspectionError('Browser inspection failed');
  } finally {
    await browser.close();
  }
}

export async function* inspectPages(
  root: string,
  target?: string,
  { screenshots, userscript }: { screenshots?: boolean; userscript?: boolean } = {},
) {
  const dist = join(root, 'dist');
  const sites = loadCases(root).filter(site =>
    target === undefined ? site.hide.length || site.visible.length : new URL(site.page).hostname === target,
  );
  const registered = sites.length > 0;
  if (!registered && target !== undefined) {
    sites.push({
      page: httpUrl(target, 'target').href,
      block: [],
      allow: [],
      hide: [],
      visible: [],
      wblockHide: [],
    });
  }
  for (const site of sites) {
    for (const product of site.products ?? (['adguard'] as const)) {
      const label = registered ? { case: caseLabel(site), product } : undefined;
      let dir: string | undefined;
      try {
        if (screenshots) dir = mkdtempSync(join(tmpdir(), `${project.name}-`));
        const result = await inspectSite(site, dist, { outputDir: dir, product, userscript });
        yield { ...label, ...result, screenshots: dir };
      } catch (error) {
        if (dir) rmSync(dir, { recursive: true, force: true });
        yield { ...label, error: error instanceof InspectionError ? error.message : 'Inspection failed' };
      }
    }
  }
}

async function main([command, ...args]: string[]) {
  const check = command === 'check';
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { screenshots: { type: 'boolean' }, userscript: { type: 'boolean' } },
  });
  if (check ? positionals.length || values.screenshots : command !== 'inspect' || positionals.length !== 1) {
    throw new InspectionError(
      'Usage: pnpm browser [--userscript] | pnpm inspect <HTTP(S) URL or registered host> [--screenshots] [--userscript]',
    );
  }
  const root = resolve(import.meta.dirname, '../../..');
  const results = [];
  let checked = 0;
  for await (const result of inspectPages(root, positionals[0], values)) {
    checked++;
    if ('error' in result) {
      console.error([result.case, result.product, result.error].filter(Boolean).join(' '));
      process.exitCode = 1;
    } else if (!check) {
      results.push(result);
    }
  }
  if (check) console.log(`Checked ${checked} browser cases.`);
  else if (results.length) console.log(JSON.stringify(checked === 1 ? results[0] : results, null, 2));
}

if (import.meta.main) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(
      error instanceof InspectionError
        ? error.message
        : 'Check the target, compiled filters and Chromium installation.',
    );
    process.exitCode = 1;
  }
}
