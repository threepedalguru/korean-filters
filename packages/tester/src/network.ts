import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Engine, Request, RequestType } from '@adguard/tsurlfilter';
import { StaticNetFilteringEngine } from '@gorhill/ubo-core';
import type { Product, Sample } from './cases.ts';

const requestTypes = {
  script: RequestType.Script,
  image: RequestType.Image,
  stylesheet: RequestType.Stylesheet,
  xmlhttprequest: RequestType.XmlHttpRequest,
  subdocument: RequestType.SubDocument,
  font: RequestType.Font,
  media: RequestType.Media,
  ping: RequestType.Ping,
  other: RequestType.Other,
} satisfies Record<Sample['type'], RequestType>;

// uBO supports one engine per process. useLists replaces its entire ruleset.
const ubo = await StaticNetFilteringEngine.create();
let activeList: number = 0;

async function loadUbo(raw: string) {
  const list = ++activeList;
  await ubo.useLists([{ raw }]);
  return (page: string, { url, type }: Sample) => {
    if (list !== activeList) throw new Error('The uBO list has been replaced');
    return ubo.matchRequest({
      originURL: page,
      url,
      type: type === 'subdocument' ? 'sub_frame' : type,
    });
  };
}

// Replaces the active list. uBO checks exceptions only against blocked requests.
export async function matchUboRule(rule: string, page: string, sample: Sample): Promise<string | undefined> {
  const exception = rule.startsWith('@@');
  const match = await loadUbo(exception ? `*$${sample.type}\n${rule}` : rule);
  return match(page, sample) === (exception ? 2 : 1) ? ubo.toLogData()?.raw : undefined;
}

export async function createMatchers(dist: string, cosmeticProduct: Product = 'adguard') {
  const content = readFileSync(join(dist, 'adguard.txt'), 'utf8');
  const raw = readFileSync(join(dist, 'ubo.txt'), 'utf8');
  const adguard = Engine.createSync({ filters: [{ id: 1, content }] });
  const cosmetic =
    cosmeticProduct === 'adguard'
      ? adguard
      : Engine.createSync({
          filters: [
            {
              id: 1,
              content: cosmeticProduct === 'ubo' ? raw : readFileSync(join(dist, 'wblock.txt'), 'utf8'),
            },
          ],
        });
  const matchUbo = await loadUbo(raw);

  function matchAdguard(page: string, { url, type }: Sample) {
    const request = new Request(url, page, requestTypes[type]);
    return adguard.matchRequest(request, adguard.matchFrame(page)).getBasicResult();
  }

  return {
    adguard(page: string, sample: Sample) {
      return matchAdguard(page, sample)?.isAllowlist() === false;
    },
    ubo(page: string, sample: Sample) {
      return matchUbo(page, sample) === 1;
    },
    explain(product: 'adguard' | 'ubo', page: string, sample: Sample): { blocked: boolean; rule?: string } {
      if (product === 'ubo') {
        const result = matchUbo(page, sample);
        if (result === 0) return { blocked: false };
        const rule = ubo.toLogData()?.raw;
        return rule ? { blocked: result === 1, rule } : { blocked: result === 1 };
      }
      const match = matchAdguard(page, sample);
      if (!match) return { blocked: false };
      const blocked = !match.isAllowlist();
      const id = match.getFilterListId();
      const index = match.getIndex();
      const rule =
        adguard.retrieveOriginalRuleText(id, index) ?? adguard.retrieveRuleText(id, index) ?? match.getText();
      return rule ? { blocked, rule } : { blocked };
    },
    css(page: string) {
      const document = new Request(page, null, RequestType.Document);
      const options = cosmetic.matchRequest(document).getCosmeticOption();
      const { elementHiding, CSS } = cosmetic.getCosmeticResult(document, options);
      const styles: string[] = [];
      for (const rules of [elementHiding.generic, elementHiding.specific]) {
        for (const rule of rules) styles.push(`${rule.getContent()} { display: none !important; }`);
      }
      for (const rules of [CSS.generic, CSS.specific]) {
        for (const rule of rules) styles.push(rule.getContent());
      }
      return styles.join('\n');
    },
  };
}
