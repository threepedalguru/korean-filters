import { isPostHogKey, learnProxy } from './analytics-matcher.ts';

// The snippets assign their globals first, then populate the queue and methods.
function intercept(target: object, key: string, wrap: (value: unknown) => unknown) {
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  if (descriptor && (!descriptor.configurable || !descriptor.writable)) return;
  if (!descriptor && (key in target || !Object.isExtensible(target))) return;
  let current = wrap(descriptor?.value);
  Object.defineProperty(target, key, {
    configurable: true,
    enumerable: descriptor?.enumerable ?? false,
    get: () => current,
    set: value => {
      current = wrap(value);
    },
  });
}

function interceptMethod(target: object, key: string, handler: ProxyHandler<CallableFunction>) {
  intercept(target, key, value => (typeof value === 'function' ? new Proxy(value, handler) : value));
}

function installMetaHooks() {
  const blockedCommands = ['init', 'track', 'trackCustom', 'trackSingle', 'trackSingleCustom'];
  for (const key of ['fbq', '_fbq']) {
    interceptMethod(window, key, {
      apply(target, receiver, args) {
        if (blockedCommands.includes(args[0])) return;
        return Reflect.apply(target, receiver, args);
      },
    });
  }
}

function installPostHogHooks() {
  const privacy = {
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    disable_session_recording: true,
    opt_out_capturing_by_default: true,
    before_send: () => null,
  };

  intercept(window, 'posthog', sdk => {
    if (!sdk || typeof sdk !== 'object' || !(Array.isArray(sdk) || 'init' in sdk)) return sdk;
    interceptMethod(sdk, 'init', {
      apply(target, receiver, args) {
        if (isPostHogKey(args[0])) {
          learnProxy(args[1]?.api_host);
          args[1] = { ...args[1], ...privacy };
        }
        return Reflect.apply(target, receiver, args);
      },
    });
    return sdk;
  });

  // Bundled posthog-js may expose only the remote-config loader, not window.posthog.
  intercept(window, '__PosthogExtensions__', extensions => {
    if (!extensions || typeof extensions !== 'object') return extensions;
    interceptMethod(extensions, 'loadExternalDependency', {
      apply(target, receiver, args) {
        const config = args[0]?.config;
        if (args[1] === 'remote-config' && isPostHogKey(config?.token)) {
          learnProxy(config.api_host);
          if (Object.isExtensible(config)) Object.assign(config, privacy);
        }
        return Reflect.apply(target, receiver, args);
      },
    });
    return extensions;
  });
}

export { installMetaHooks, installPostHogHooks };
