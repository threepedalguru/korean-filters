import { basename, dirname } from 'node:path';
import { siteHosts } from '../../../scripts/site-hosts.ts';

export function expandScopes(file: string, text: string): string {
  if (!text.includes('{{hosts}}')) return text;
  if (basename(dirname(dirname(file))) !== 'sites') throw new Error(`${file}: {{hosts}} requires a site folder`);
  const hosts = siteHosts(dirname(file));
  const cosmetic = hosts.join(',');
  const network = hosts.join('|');
  return text.replace(/^.*\{\{hosts\}\}.*$/gm, line => {
    if (line.trimStart().startsWith('!')) return line;
    const expanded = line
      .replace(/^(\s*)\{\{hosts\}\}(?=#)/, `$1${cosmetic}`)
      .replace(/([$,](?:domain|from)=)\{\{hosts\}\}(?=,|\s*$)/, `$1${network}`);
    if (expanded.includes('{{hosts}}')) throw new Error(`${file}: invalid {{hosts}} scope`);
    return expanded;
  });
}
