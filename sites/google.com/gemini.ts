const endpoint = '/_/BardChatUi/graphql/schemas/GEMINI_WEB_GRAPHQL/executeQuery';

function impressionOnly(body: string) {
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    return false;
  }
  const request = data?.variables?.request;
  if (!request || Object.keys(data.variables).length !== 1) return false;

  // A batch can also contain clicks. Never discard the whole batch in that case.
  const events = request.engagements;
  if (Array.isArray(events)) {
    return (
      Object.keys(request).length === 1 &&
      events.length > 0 &&
      events.every(event => event?.engagementType === 'ENGAGEMENT_IMPRESSION')
    );
  }
  // writeFeedback carries both passive impressions and explicit user feedback.
  return (
    request.bardFeedback === 'BARD_FEEDBACK_UNSPECIFIED' &&
    request.miroTelemetry?.signalType === 'IMPRESSIONS' &&
    Object.keys(request).every(key => ['bardFeedback', 'miroTelemetry', 'requestIdentifiers'].includes(key))
  );
}

export function filterGeminiFetch(fetch: typeof window.fetch): typeof window.fetch {
  return async function (this: Window, input, init) {
    const request = input instanceof Request ? input : undefined;
    if ((init?.method ?? request?.method)?.toUpperCase() !== 'POST') return fetch.call(this, input, init);
    const url = URL.parse(request ? request.url : String(input), document.baseURI);
    if (url?.origin !== location.origin || url.pathname !== endpoint) return fetch.call(this, input, init);
    let body = init?.body;
    if (body == null && request?.body && !request.bodyUsed && !request.body.locked) {
      body = await request.clone().text();
    }
    if (body instanceof Blob) body = await body.text();
    if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) body = new TextDecoder().decode(body);
    if (typeof body === 'string' && impressionOnly(body)) throw new TypeError('Failed to fetch');
    return fetch.call(this, input, init);
  };
}
