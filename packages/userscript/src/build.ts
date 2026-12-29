import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import project from '../../../package.json' with { type: 'json' };
import { siteHosts } from '../../filters/src/site-hosts.ts';
import { buildVersion } from '../../../scripts/version.ts';

const updateUrl = `https://raw.githubusercontent.com/threepedalguru/korean-filters/dist/${project.name}.user.js`;

export async function buildUserscript(sites: string, outfile: string) {
  const matches: string[] = [];
  const entry: string[] = [];
  if (existsSync(resolve(sites, '..', 'global', 'script.ts'))) {
    matches.push('// @match        *://*/*');
    entry.push('require("../global/script.ts");');
  }
  for (const site of readdirSync(sites, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'))) {
    if (!site.isDirectory()) continue;
    const host = site.name;
    const files = readdirSync(resolve(sites, host), { withFileTypes: true });
    if (!files.some(file => file.name === 'script.ts' && file.isFile())) continue;
    const hosts = siteHosts(resolve(sites, host));
    for (const name of hosts) matches.push(`// @match        *://${name}/*`);
    const condition =
      hosts.length === 1
        ? `location.hostname === "${hosts[0]}"`
        : `${JSON.stringify(hosts)}.includes(location.hostname)`;
    entry.push(`if (${condition}) require("./${host}/script.ts");`);
  }

  const banner = `// ==UserScript==
// @name         ${project.name}
// @namespace    ${project.name}
// @version      ${buildVersion()}
// @updateURL    ${updateUrl}
// @downloadURL  ${updateUrl}
${matches.length ? matches.join('\n') : '// @exclude      *'}
// @run-at       document-start
// @grant        none
// ==/UserScript==`;

  await build({
    stdin: { contents: entry.join('\n'), resolveDir: resolve(sites) },
    outfile,
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'es2022',
    banner: { js: banner },
  });
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname, '../../..');
  await buildUserscript(resolve(root, 'sites'), resolve(root, 'dist', `${project.name}.user.js`));
}
