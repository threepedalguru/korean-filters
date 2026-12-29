// Keep only the origin and path of PostHog proxies discovered in this document.
const proxies = new Set<string>();
const projectKey = /^phc_[\w-]+$/;
const configPath = /\/array\/phc_[\w-]+\/config(?:\.js)?\/?$/;
const collectionPath = /\/(?:e|s|capture|batch|i\/v\d+\/(?:e|logs|metrics)|flags|decide)\/?$/;

function isPostHogKey(value: unknown) {
  return typeof value === 'string' && projectKey.test(value);
}

function learnProxy(host: unknown) {
  if (typeof host !== 'string') return;
  const url = URL.parse(host, document.baseURI);
  if (url) proxies.add(url.origin + url.pathname.replace(/\/$/, ''));
}

function metaPixel(params: URLSearchParams) {
  return /^\d+$/.test(params.get('id') ?? '') && !!params.get('ev') && !!params.get('dl') && params.has('rl');
}

function trackingUrl(input: unknown) {
  const raw = input instanceof URL ? input.href : input;
  if (typeof raw !== 'string' || /^(?:data|blob):/i.test(raw)) return false;
  if (!/facebook\.(?:com|net)|posthog\.com|phc_|[?&]ev=/i.test(raw) && !proxies.size) return false;
  const url = URL.parse(raw, document.baseURI);
  return !!url && (metaUrl(url) || postHogUrl(url));
}

function metaUrl(url: URL) {
  const { hostname, pathname } = url;
  if (hostname === 'connect.facebook.net' && /\/(?:fbevents\.js$|signals\/config\/)/.test(pathname)) return true;
  if (/(^|\.)facebook\.com$/.test(hostname) && /^\/tr\/?$/.test(pathname)) return true;
  return url.search.includes('ev=') && metaPixel(url.searchParams);
}

function postHogUrl(url: URL) {
  const { hostname, pathname } = url;
  const config = configPath.exec(pathname);
  if (config) {
    proxies.add(url.origin + pathname.slice(0, config.index));
    return true;
  }
  const endpoint = collectionPath.exec(pathname);
  const posthog = /^(?:(?:us|eu)(?:-assets)?\.i|app|eu)\.posthog\.com$/.test(hostname);
  if (posthog && /^\/static\/(?:array|recorder|surveys|exception-autocapture)(?:\.|\/)/.test(pathname)) return true;
  if (!endpoint) return false;
  if (posthog || proxies.has(url.origin + pathname.slice(0, endpoint.index))) return true;
  return isPostHogKey(url.searchParams.get('token'));
}

function trackingEvent(value: unknown) {
  if (!value || typeof value !== 'object') return false;
  const event = value as Record<string, unknown>;
  if (typeof event.event_name === 'string') {
    return 'event_id' in event && 'website_context' in event && 'event_meta_info' in event;
  }
  if (typeof event.event !== 'string' || !event.properties || typeof event.properties !== 'object') return false;
  const props = event.properties as Record<string, unknown>;
  return isPostHogKey(props.token) && 'distinct_id' in props;
}

function trackingBody(body: unknown) {
  if (body instanceof URLSearchParams) return metaPixel(body);
  if (typeof body !== 'string') return false;
  if (body.includes('ev=') && body.includes('dl=') && metaPixel(new URLSearchParams(body))) return true;
  if (!body.includes('"event_meta_info"') && !body.includes('phc_')) return false;
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    return false;
  }
  const batch = Array.isArray(data) ? data : data?.batch;
  return Array.isArray(batch) ? batch.length > 0 && batch.every(trackingEvent) : trackingEvent(data);
}

export { isPostHogKey, learnProxy, trackingBody, trackingUrl };
