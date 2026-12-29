import project from '../package.json' with { type: 'json' };

export function buildVersion() {
  const epoch = process.env.SOURCE_DATE_EPOCH ?? String(Math.floor(Date.now() / 1000));
  if (!/^(0|[1-9]\d*)$/.test(epoch)) throw new Error('SOURCE_DATE_EPOCH must be a non-negative integer');
  return `${project.version}.${epoch}`;
}
