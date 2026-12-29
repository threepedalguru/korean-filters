import { filterGeminiFetch } from '../sites/google.com/gemini.ts';
import { trackingBody, trackingUrl } from './analytics-matcher.ts';
import { installMetaHooks, installPostHogHooks } from './analytics-sdk.ts';

function installRequestHooks() {
  const nativeFetch = location.hostname === 'gemini.google.com' ? filterGeminiFetch(window.fetch) : window.fetch;
  window.fetch = function (input, init) {
    if (trackingUrl(input instanceof Request ? input.url : input) || trackingBody(init?.body)) {
      return Promise.reject(new TypeError('Failed to fetch'));
    }
    return nativeFetch.call(this, input, init);
  };

  const beacon = Navigator.prototype.sendBeacon;
  if (beacon) {
    Navigator.prototype.sendBeacon = function (url, data) {
      if (trackingUrl(url) || trackingBody(data)) return false;
      return beacon.call(this, url, data);
    };
  }

  const blocked = new WeakSet<XMLHttpRequest>();
  const xhr = XMLHttpRequest.prototype;
  xhr.open = new Proxy(xhr.open, {
    apply(open, request, args) {
      if (trackingUrl(args[1])) blocked.add(request);
      else blocked.delete(request);
      return Reflect.apply(open, request, args);
    },
  });
  const send = xhr.send;
  xhr.send = function (body) {
    if (!blocked.has(this) && !trackingBody(body)) return send.call(this, body);
    // abort() before native send() does not notify callers waiting for completion.
    this.abort();
    this.dispatchEvent(new ProgressEvent('abort'));
    this.dispatchEvent(new ProgressEvent('loadend'));
  };
}

// Mutation observers run too late to stop a pixel or a dynamically inserted SDK.
function installSourceHooks() {
  for (const prototype of [HTMLScriptElement.prototype, HTMLImageElement.prototype]) {
    const src = Object.getOwnPropertyDescriptor(prototype, 'src');
    if (!src?.configurable || !src.set) continue;
    const set = src.set;
    Object.defineProperty(prototype, 'src', {
      ...src,
      set(value) {
        if (!trackingUrl(value)) set.call(this, value);
      },
    });
  }

  const setAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    if (
      (this instanceof HTMLScriptElement || this instanceof HTMLImageElement) &&
      name.toLowerCase() === 'src' &&
      trackingUrl(value)
    ) {
      return;
    }
    setAttribute.call(this, name, value);
  };
}

installMetaHooks();
installPostHogHooks();
installRequestHooks();
installSourceHooks();
