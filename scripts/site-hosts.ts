import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

export function siteHosts(directory: string): string[] {
  const host = basename(directory);
  if (host.length > 253 || !host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) {
    throw new Error(`Invalid site hostname: ${host}`);
  }
  const file = join(directory, 'hosts.json');
  if (!existsSync(file)) return [host];
  const pattern: unknown = JSON.parse(readFileSync(file, 'utf8'));
  const range = '{00..99}';
  if (typeof pattern !== 'string' || !pattern.includes(range)) throw new Error(`${file}: expected ${range}`);
  const hosts = Array.from({ length: 100 }, (_, i) => pattern.replace(range, String(i).padStart(2, '0')));
  if (!hosts.includes(host)) throw new Error(`${file}: pattern must include ${host}`);
  return hosts;
}
