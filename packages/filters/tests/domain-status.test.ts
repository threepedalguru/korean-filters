import assert from 'node:assert/strict';
import test from 'node:test';
import { createDomainClassifier } from '../src/domain-status.ts';

const bootstrap = 'https://data.iana.org/rdap/dns.json';
const services = [[['uk'], ['http://registry.test/', 'https://registry.test/rdap/']]];
const domain = 'retired-ads.co.uk';
const host = `cdn.${domain}`;
const notFound = { rdapConformance: ['rdap_level_0'], errorCode: 404 };
const dnsError = (code: string) => async () => {
  throw Object.assign(new Error(), { code });
};

function rdap(status: number, body: unknown, type = 'application/rdap+json; charset=UTF-8') {
  return Response.json(body, { status, headers: { 'content-type': type } });
}

function fixture({
  resolve = dnsError('ENOTFOUND'),
  registry = () => rdap(404, notFound),
  entries = services,
}: {
  resolve?: Parameters<typeof createDomainClassifier>[0];
  registry?: () => Response | Promise<Response>;
  entries?: typeof services;
} = {}) {
  const requests: { url: Parameters<typeof fetch>[0]; options: RequestInit | undefined }[] = [];
  const classify = createDomainClassifier(resolve, async (url, options) => {
    requests.push({ url, options });
    return url === bootstrap ? Response.json({ services: entries }) : registry();
  });
  return { classify, requests };
}

test('requires NXDOMAIN for both names and a registry RDAP error for the registrable domain', async () => {
  const names: string[] = [];
  const { classify, requests } = fixture({
    resolve: async name => {
      names.push(name);
      return dnsError('ENOTFOUND')();
    },
  });
  assert.equal(await classify(host), 'unregistered');
  assert.deepEqual(names, [host, domain]);
  assert.deepEqual(
    requests.map(r => r.url),
    [bootstrap, `https://registry.test/rdap/domain/${domain}`],
  );
  for (const { options } of requests) {
    assert.ok(options);
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
  }
});

test('positive, empty or transient DNS results stop registration checks', async () => {
  for (const [answer, expected] of [
    [async () => ['192.0.2.1'], 'active'],
    [async () => [], 'uncertain'],
    ...['ENODATA', 'ESERVFAIL', 'ETIMEOUT', 'EREFUSED'].map(code => [dnsError(code), 'uncertain'] as const),
  ] as const) {
    for (const name of [host, domain]) {
      const { classify, requests } = fixture({ resolve: q => (q === name ? answer() : dnsError('ENOTFOUND')()) });
      assert.equal(await classify(host), expected);
      assert.deepEqual(requests, []);
    }
  }
});

test('a registered domain survives NXDOMAIN; inconclusive HTTP responses never authorize removal', async () => {
  const registered = fixture({ registry: () => rdap(200, { objectClassName: 'domain', ldhName: domain }) });
  assert.equal(await registered.classify(domain), 'active');
  for (const registry of [
    () => new Response('proxy', { status: 404 }),
    () => rdap(404, notFound, 'application/json'),
    () => rdap(404, { errorCode: 404 }),
    () => rdap(404, { ...notFound, errorCode: 429 }),
    () => rdap(404, { ...notFound, objectClassName: 'domain' }),
    () => rdap(429, notFound),
    () => rdap(503, notFound),
    async () => {
      throw new DOMException('Timeout', 'TimeoutError');
    },
  ]) {
    assert.equal(await fixture({ registry }).classify(domain), 'uncertain');
  }
});

test('no matching credential-free HTTPS service means no registry request', async () => {
  for (const entries of [
    [],
    [[['com'], ['https://registry.test/']]],
    [[['uk'], ['http://registry.test/']]],
    [[['uk'], ['https://user:pass@registry.test/']]],
  ]) {
    const { classify, requests } = fixture({ entries });
    assert.equal(await classify(domain), 'uncertain');
    assert.deepEqual(
      requests.map(r => r.url),
      [bootstrap],
    );
  }
});

test('invalid, private and unknown names never leave the process', async () => {
  const names: string[] = [];
  const { classify, requests } = fixture({
    resolve: async name => {
      names.push(name);
      return [];
    },
  });
  for (const name of [
    'localhost',
    '127.0.0.1',
    'co.uk',
    'foo.github.io',
    'foo.onion',
    'a.unknownsuffix',
    '-ads.co.uk',
    'a..co.uk',
    'https://ads.co.uk',
    'user@ads.co.uk',
    '*.ads.co.uk',
  ]) {
    assert.equal(await classify(name), 'uncertain', name);
  }
  assert.deepEqual(names, []);
  assert.deepEqual(requests, []);
});
