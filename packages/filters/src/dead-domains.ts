import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'tldts';
import { filterFiles } from './build.ts';
import { classifyDomain } from './domain-status.ts';
import { expandScopes } from './scope.ts';

const cli = fileURLToPath(import.meta.resolve('@adguard/dead-domains-linter/src/cli.js'));

function lint(cwd: string, ...args: string[]) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  if (result.error) throw result.error;
  // The CLI warns and exits successfully even when a lookup failed.
  if (result.status !== 0 || result.stderr.includes('Failed to process line')) {
    const phase = args.includes('--export') ? 'export' : 'import';
    throw new Error(`DeadDomainsLinter ${phase} failed (${result.signal ?? result.status})`);
  }
}

function exportDomains(cwd: string) {
  lint(cwd, '--input', '*.txt', '--export', 'domains');
  return readFileSync(join(cwd, 'domains'), 'utf8');
}

function propose(cwd: string, sources: Map<string, string>, domains: string[]) {
  // Import matching rules individually: the linter regenerates whole files, including line breaks.
  const changes = new Map<string, string[]>();
  const rules = new Map<string, { lines: string[]; index: number }>();
  for (const [file, text] of sources) {
    const lines = text.split(/(\r\n?|\n)/);
    for (let index = 0; index < lines.length; index += 2) {
      const line = lines[index];
      // A single unregistered alias must never remove a whole site's shared rule.
      if (line.includes('{{hosts}}')) continue;
      if (!domains.some(domain => line.includes(domain))) continue;
      const path = join(cwd, `${rules.size}.rule`);
      writeFileSync(path, line);
      rules.set(path, { lines, index });
      changes.set(file, lines);
    }
  }

  if (!rules.size) return;
  writeFileSync(join(cwd, 'confirmed'), domains.join('\n'));
  lint(cwd, '--input', '*.rule', '--import', 'confirmed', '--auto');
  for (const [path, { lines, index }] of rules) {
    const rule = readFileSync(path, 'utf8').replace(/\r?\n$/, '');
    lines[index] = rule;
    if (!rule && index + 1 < lines.length) lines[index + 1] = '';
  }
  for (const [file, lines] of changes) {
    const text = lines.join('');
    if (text !== sources.get(file)) writeFileSync(file, text);
  }
}

export async function checkDeadDomains(
  root: string,
  { propose: apply = false, report = process.env.DEAD_REPORT, scan = exportDomains, classify = classifyDomain } = {},
) {
  const cwd = mkdtempSync(join(tmpdir(), 'dead-domains-'));
  try {
    const sources = new Map<string, string>();
    const base = realpathSync(root);
    for (const target of ['adguard', 'wblock', 'ubo'] as const) {
      for (const file of filterFiles(base, target)) {
        if (sources.has(file)) continue;
        if (realpathSync(file) !== file) throw new Error(`Unexpected filter symlink: ${file}`);
        const text = readFileSync(file, 'utf8');
        writeFileSync(join(cwd, `${sources.size}.txt`), expandScopes(file, text));
        sources.set(file, text);
      }
    }
    if (report && existsSync(report) && sources.has(realpathSync(report))) {
      throw new Error('DEAD_REPORT must not overwrite a filter source');
    }

    const confirmed: string[] = [];
    for (const host of new Set(scan(cwd).split(/\r?\n/))) {
      if (host.length > 253 || !host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)))
        continue;
      const parsed = parse(host);
      if (!parsed.isIcann || !parsed.domain || parsed.hostname !== host.toLowerCase()) continue;
      const status = await classify(parsed.hostname);
      console.log(`${host}: ${status}`);
      if (status === 'unregistered') confirmed.push(host);
    }

    // An empty --import file would switch the CLI back to online detection.
    if (apply && confirmed.length) propose(cwd, sources, confirmed);
    const hosts = [...new Set(confirmed.map(host => host.toLowerCase()))].sort();
    if (report) writeFileSync(report, hosts.length ? `${hosts.join('\n')}\n` : '');
    console.log(`Unregistered domains: ${hosts.length}`);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== '--propose')) throw new Error('Usage: pnpm dead:check [--propose]');
  await checkDeadDomains(resolve(import.meta.dirname, '../../..'), { propose: args.includes('--propose') });
}
