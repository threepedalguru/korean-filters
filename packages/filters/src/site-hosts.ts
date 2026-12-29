import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { getDomain } from 'tldts';

export function siteDomain(hostname: string): string {
  return getDomain(hostname) ?? hostname;
}

function validHost(host: string): boolean {
  return host.length <= 253 && host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
}

export function siteHosts(directory: string): string[] {
  const host = basename(directory);
  if (!validHost(host) || siteDomain(host) !== host) throw new Error(`Invalid site hostname: ${host}`);
  const file = join(directory, 'hosts.json');
  if (!existsSync(file)) return [host];
  const pattern: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (Array.isArray(pattern)) {
    if (
      !pattern.length ||
      !pattern.every(name => typeof name === 'string' && validHost(name) && siteDomain(name) === host)
    ) {
      throw new Error(`${file}: expected hostnames under ${host}`);
    }
    return pattern;
  }
  const range = '{00..99}';
  if (typeof pattern !== 'string' || !pattern.includes(range)) throw new Error(`${file}: expected ${range}`);
  const hosts = Array.from({ length: 100 }, (_, i) => pattern.replace(range, String(i).padStart(2, '0')));
  if (!hosts.includes(host)) throw new Error(`${file}: pattern must include ${host}`);
  return hosts;
}
