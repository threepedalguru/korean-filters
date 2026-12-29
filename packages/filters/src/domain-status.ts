import { resolve4 } from 'node:dns/promises';
import { domainToASCII } from 'node:url';
import { parse } from 'tldts';

type Status = 'unregistered' | 'active' | 'uncertain';
type Service = [string[], string[]];

const bootstrap = 'https://data.iana.org/rdap/dns.json';

export function createDomainClassifier(resolve: (host: string) => Promise<string[]>, request: typeof fetch) {
  let services: Promise<Service[]> | undefined;

  function get(url: string, accept: string) {
    return request(url, {
      headers: { accept },
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
  }

  async function loadServices() {
    const response = await get(bootstrap, 'application/json');
    if (!response.ok) throw new Error('RDAP bootstrap unavailable');
    const data = (await response.json()) as { services: Service[] };
    return data.services;
  }

  return async function classifyDomain(host: string): Promise<Status> {
    host = host.toLowerCase();
    if (
      host.length > 253 ||
      !host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ||
      domainToASCII(host) !== host
    )
      return 'uncertain';
    const { domain, isIcann, isSpecialUse } = parse(host, { allowPrivateDomains: true, detectSpecialUse: true });
    if (!domain || !isIcann || isSpecialUse) return 'uncertain';

    // resolve4 uses DNS directly: ENOTFOUND means NXDOMAIN, unlike lookup's system errors.
    for (const name of host === domain ? [host] : [host, domain]) {
      try {
        return (await resolve(name)).length ? 'active' : 'uncertain';
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code !== 'ENOTFOUND') return 'uncertain';
      }
    }

    try {
      const tld = domain.slice(domain.lastIndexOf('.') + 1);
      const registry = (await (services ??= loadServices())).find(
        ([suffixes]) => Array.isArray(suffixes) && suffixes.includes(tld),
      );
      const base = registry?.[1].find(url => url.startsWith('https://'));
      if (!base) return 'uncertain';
      const url = new URL(base);
      if (url.username || url.password || url.search || url.hash) return 'uncertain';
      url.pathname = `${url.pathname.replace(/\/$/, '')}/domain/${domain}`;
      const response = await get(url.href, 'application/rdap+json');
      if (response.status === 200) return 'active';
      if (
        response.status !== 404 ||
        response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/rdap+json'
      ) {
        return 'uncertain';
      }
      const body = (await response.json()) as {
        errorCode?: number;
        rdapConformance?: string[];
        objectClassName?: string;
      };
      return body.errorCode === 404 &&
        !body.objectClassName &&
        Array.isArray(body.rdapConformance) &&
        body.rdapConformance.includes('rdap_level_0')
        ? 'unregistered'
        : 'uncertain';
    } catch {
      return 'uncertain';
    }
  };
}

export const classifyDomain = createDomainClassifier(resolve4, fetch);
