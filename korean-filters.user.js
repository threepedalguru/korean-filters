// ==UserScript==
// @name         korean-filters
// @namespace    korean-filters
// @version      0.1.0.1798575629
// @updateURL    https://raw.githubusercontent.com/threepedalguru/korean-filters/dist/korean-filters.user.js
// @downloadURL  https://raw.githubusercontent.com/threepedalguru/korean-filters/dist/korean-filters.user.js
// @match        *://*/*
// @match        *://www.dogdrip.net/*
// @run-at       document-start
// @grant        none
// ==/UserScript==
(() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __esm = (fn, res, err) => function __init() {
    if (err) throw err[0];
    try {
      return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
    } catch (e) {
      throw err = [e], e;
    }
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // ../../sites/google.com/gemini.ts
  function impressionOnly(body) {
    let data;
    try {
      data = JSON.parse(body);
    } catch {
      return false;
    }
    const request = data?.variables?.request;
    if (!request || Object.keys(data.variables).length !== 1) return false;
    const events = request.engagements;
    if (Array.isArray(events)) {
      return Object.keys(request).length === 1 && events.length > 0 && events.every((event) => event?.engagementType === "ENGAGEMENT_IMPRESSION");
    }
    return request.bardFeedback === "BARD_FEEDBACK_UNSPECIFIED" && request.miroTelemetry?.signalType === "IMPRESSIONS" && Object.keys(request).every((key) => ["bardFeedback", "miroTelemetry", "requestIdentifiers"].includes(key));
  }
  function filterGeminiFetch(fetch2) {
    return async function(input, init) {
      const request = input instanceof Request ? input : void 0;
      if ((init?.method ?? request?.method)?.toUpperCase() !== "POST") return fetch2.call(this, input, init);
      const url = URL.parse(request ? request.url : String(input), document.baseURI);
      if (url?.origin !== location.origin || url.pathname !== endpoint) return fetch2.call(this, input, init);
      let body = init?.body;
      if (body == null && request?.body && !request.bodyUsed && !request.body.locked) {
        body = await request.clone().text();
      }
      if (body instanceof Blob) body = await body.text();
      if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) body = new TextDecoder().decode(body);
      if (typeof body === "string" && impressionOnly(body)) throw new TypeError("Failed to fetch");
      return fetch2.call(this, input, init);
    };
  }
  var endpoint;
  var init_gemini = __esm({
    "../../sites/google.com/gemini.ts"() {
      endpoint = "/_/BardChatUi/graphql/schemas/GEMINI_WEB_GRAPHQL/executeQuery";
    }
  });

  // ../../global/analytics-matcher.ts
  function isPostHogKey(value) {
    return typeof value === "string" && projectKey.test(value);
  }
  function learnProxy(host) {
    if (typeof host !== "string") return;
    const url = URL.parse(host, document.baseURI);
    if (url) proxies.add(url.origin + url.pathname.replace(/\/$/, ""));
  }
  function metaPixel(params) {
    return /^\d+$/.test(params.get("id") ?? "") && !!params.get("ev") && !!params.get("dl") && params.has("rl");
  }
  function trackingUrl(input) {
    const raw = input instanceof URL ? input.href : input;
    if (typeof raw !== "string" || /^(?:data|blob):/i.test(raw)) return false;
    if (!/facebook\.(?:com|net)|posthog\.com|phc_|[?&]ev=/i.test(raw) && !proxies.size) return false;
    const url = URL.parse(raw, document.baseURI);
    return !!url && (metaUrl(url) || postHogUrl(url));
  }
  function metaUrl(url) {
    const { hostname, pathname } = url;
    if (hostname === "connect.facebook.net" && /\/(?:fbevents\.js$|signals\/config\/)/.test(pathname)) return true;
    if (/(^|\.)facebook\.com$/.test(hostname) && /^\/tr\/?$/.test(pathname)) return true;
    return url.search.includes("ev=") && metaPixel(url.searchParams);
  }
  function postHogUrl(url) {
    const { hostname, pathname } = url;
    const config = configPath.exec(pathname);
    if (config) {
      proxies.add(url.origin + pathname.slice(0, config.index));
      return true;
    }
    const endpoint2 = collectionPath.exec(pathname);
    const posthog = /^(?:(?:us|eu)(?:-assets)?\.i|app|eu)\.posthog\.com$/.test(hostname);
    if (posthog && /^\/static\/(?:array|recorder|surveys|exception-autocapture)(?:\.|\/)/.test(pathname)) return true;
    if (!endpoint2) return false;
    if (posthog || proxies.has(url.origin + pathname.slice(0, endpoint2.index))) return true;
    return isPostHogKey(url.searchParams.get("token"));
  }
  function trackingEvent(value) {
    if (!value || typeof value !== "object") return false;
    const event = value;
    if (typeof event.event_name === "string") {
      return "event_id" in event && "website_context" in event && "event_meta_info" in event;
    }
    if (typeof event.event !== "string" || !event.properties || typeof event.properties !== "object") return false;
    const props = event.properties;
    return isPostHogKey(props.token) && "distinct_id" in props;
  }
  function trackingBody(body) {
    if (body instanceof URLSearchParams) return metaPixel(body);
    if (typeof body !== "string") return false;
    if (body.includes("ev=") && body.includes("dl=") && metaPixel(new URLSearchParams(body))) return true;
    if (!body.includes('"event_meta_info"') && !body.includes("phc_")) return false;
    let data;
    try {
      data = JSON.parse(body);
    } catch {
      return false;
    }
    const batch = Array.isArray(data) ? data : data?.batch;
    return Array.isArray(batch) ? batch.length > 0 && batch.every(trackingEvent) : trackingEvent(data);
  }
  var proxies, projectKey, configPath, collectionPath;
  var init_analytics_matcher = __esm({
    "../../global/analytics-matcher.ts"() {
      proxies = /* @__PURE__ */ new Set();
      projectKey = /^phc_[\w-]+$/;
      configPath = /\/array\/phc_[\w-]+\/config(?:\.js)?\/?$/;
      collectionPath = /\/(?:e|s|capture|batch|i\/v\d+\/(?:e|logs|metrics)|flags|decide)\/?$/;
    }
  });

  // ../../global/analytics-sdk.ts
  function intercept(target, key, wrap) {
    const descriptor = Object.getOwnPropertyDescriptor(target, key);
    if (descriptor && (!descriptor.configurable || !descriptor.writable)) return;
    if (!descriptor && (key in target || !Object.isExtensible(target))) return;
    let current = wrap(descriptor?.value);
    Object.defineProperty(target, key, {
      configurable: true,
      enumerable: descriptor?.enumerable ?? false,
      get: () => current,
      set: (value) => {
        current = wrap(value);
      }
    });
  }
  function interceptMethod(target, key, handler) {
    intercept(target, key, (value) => typeof value === "function" ? new Proxy(value, handler) : value);
  }
  function installMetaHooks() {
    const blockedCommands = ["init", "track", "trackCustom", "trackSingle", "trackSingleCustom"];
    for (const key of ["fbq", "_fbq"]) {
      interceptMethod(window, key, {
        apply(target, receiver, args) {
          if (blockedCommands.includes(args[0])) return;
          return Reflect.apply(target, receiver, args);
        }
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
      before_send: () => null
    };
    intercept(window, "posthog", (sdk) => {
      if (!sdk || typeof sdk !== "object" || !(Array.isArray(sdk) || "init" in sdk)) return sdk;
      interceptMethod(sdk, "init", {
        apply(target, receiver, args) {
          if (isPostHogKey(args[0])) {
            learnProxy(args[1]?.api_host);
            args[1] = { ...args[1], ...privacy };
          }
          return Reflect.apply(target, receiver, args);
        }
      });
      return sdk;
    });
    intercept(window, "__PosthogExtensions__", (extensions) => {
      if (!extensions || typeof extensions !== "object") return extensions;
      interceptMethod(extensions, "loadExternalDependency", {
        apply(target, receiver, args) {
          const config = args[0]?.config;
          if (args[1] === "remote-config" && isPostHogKey(config?.token)) {
            learnProxy(config.api_host);
            if (Object.isExtensible(config)) Object.assign(config, privacy);
          }
          return Reflect.apply(target, receiver, args);
        }
      });
      return extensions;
    });
  }
  var init_analytics_sdk = __esm({
    "../../global/analytics-sdk.ts"() {
      init_analytics_matcher();
    }
  });

  // ../../global/analytics.ts
  function installRequestHooks() {
    const nativeFetch = location.hostname === "gemini.google.com" ? filterGeminiFetch(window.fetch) : window.fetch;
    window.fetch = function(input, init) {
      if (trackingUrl(input instanceof Request ? input.url : input) || trackingBody(init?.body)) {
        return Promise.reject(new TypeError("Failed to fetch"));
      }
      return nativeFetch.call(this, input, init);
    };
    const beacon = Navigator.prototype.sendBeacon;
    if (beacon) {
      Navigator.prototype.sendBeacon = function(url, data) {
        if (trackingUrl(url) || trackingBody(data)) return false;
        return beacon.call(this, url, data);
      };
    }
    const blocked = /* @__PURE__ */ new WeakSet();
    const xhr = XMLHttpRequest.prototype;
    xhr.open = new Proxy(xhr.open, {
      apply(open, request, args) {
        if (trackingUrl(args[1])) blocked.add(request);
        else blocked.delete(request);
        return Reflect.apply(open, request, args);
      }
    });
    const send = xhr.send;
    xhr.send = function(body) {
      if (!blocked.has(this) && !trackingBody(body)) return send.call(this, body);
      this.abort();
      this.dispatchEvent(new ProgressEvent("abort"));
      this.dispatchEvent(new ProgressEvent("loadend"));
    };
  }
  function installSourceHooks() {
    for (const prototype of [HTMLScriptElement.prototype, HTMLImageElement.prototype]) {
      const src = Object.getOwnPropertyDescriptor(prototype, "src");
      if (!src?.configurable || !src.set) continue;
      const set = src.set;
      Object.defineProperty(prototype, "src", {
        ...src,
        set(value) {
          if (!trackingUrl(value)) set.call(this, value);
        }
      });
    }
    const setAttribute = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function(name, value) {
      if ((this instanceof HTMLScriptElement || this instanceof HTMLImageElement) && name.toLowerCase() === "src" && trackingUrl(value)) {
        return;
      }
      setAttribute.call(this, name, value);
    };
  }
  var init_analytics = __esm({
    "../../global/analytics.ts"() {
      init_gemini();
      init_analytics_matcher();
      init_analytics_sdk();
      installMetaHooks();
      installPostHogHooks();
      installRequestHooks();
      installSourceHooks();
    }
  });

  // ../../global/adshield-tables.ts
  var PROFILE_TABLES;
  var init_adshield_tables = __esm({
    "../../global/adshield-tables.ts"() {
      PROFILE_TABLES = {
        ybfq: {
          id: "ybfq",
          input: ";feQX\\.Nx<y}2\nU9bISL/6i!Yu#Ah|C^Z",
          output: "1kohmv4rl08362aip7fjs5ctbqygzwxne",
          reserved1: 117,
          reserved1Input: "4WB]3>	o=nMvcKaw_rVR7zlqm)Fp`:TgO'",
          reserved1Output: "x50w4oe7cjzq8kr6i9aft2p1ngulm3hybv",
          reserved2: 57,
          reserved2Input: '?-08tP(JH1EG{%[j&s" D5k',
          reserved2Output: "3bpkimfvxe716nzoyrw0q52"
        },
        nxzn: {
          id: "nxzn",
          input: "JKj%IVz[<EH&=FmicuM.:	S-xPoZs7\nkA",
          output: "o9qzaxtp406wke7ib2g38fymvj5lch1nr",
          reserved1: 117,
          reserved1Input: "w1Gp>0yB`5Yt\\e42]^C3OUXgb n}a'Tfq{",
          reserved1Output: "qgpk375ntl8jw9rmx2i0hc1zuv4oby6sef",
          reserved2: 115,
          reserved2Input: 'N(9|!/_RDv6Q)"8?L#hWlr;',
          reserved2Output: "ivmslr48ace3zokgxt10b6p"
        },
        kfpv: {
          id: "kfpv",
          input: "ra;MH7zfAoQ	xTUh?n=!NJK9<v`5{#m[3",
          output: "895t7q1c2vemfuksl60hyzjnwo34bxpgi",
          reserved1: 97,
          reserved1Input: "y}XW]O&Gl/Ct)sYB8-bF4R\nD'pSE0\\u.ZP",
          reserved1Output: "oilr87t6g1qbz5ef4hvpycujmx3nws02k9",
          reserved2: 114,
          reserved2Input: '^w V_1qk6:j("g>i%e|L2cI',
          reserved2Output: "6nv8cjgzbqs1k49wlx753ae"
        },
        fmjx: {
          id: "fmjx",
          input: "XEQ5%<J_h#.0f?veK:{	Cutj`BP8NGUb)",
          output: "fu6qr8pikwcnx1astm479bvg2ezlo03hy",
          reserved1: 106,
          reserved1Input: "sxp2W9 -3OnS&7H=rV4D;T[aw!]MAI/}Ll",
          reserved1Output: "4bov28syq7xaceg65fm09rt3lihnkuzjp1",
          reserved2: 53,
          reserved2Input: `y\\6Zg1qm^kzc'|(YioR">F
`,
          reserved2Output: "cq9834khws2tragj7flnymu"
        },
        zmpc: {
          id: "zmpc",
          input: ".Ip>szJ8EwahYM/v;yKc=f\n([_T q3nOS",
          output: "5nv1iegza269ju8soky04h3p7rltcxmbq",
          reserved1: 119,
          reserved1Input: 'QCABV"]#0jb&Wo6t:UuiHg1rPD4%)RlNk-',
          reserved1Output: "le4971m5irpukxjv3sq2o8y60gnbzthwfa",
          reserved2: 102,
          reserved2Input: "G752e`LXx'Zm}9<	{?F",
          reserved2Output: "plbi21cxfmo36tn50uq"
        },
        fwbh: {
          id: "fwbh",
          input: `x5A8hE9=
QG1"CuJ'oV(I)>lbW4D#e L6`,
          output: "wr275yogsj4kv03izcnx1uaqb8pflm6th",
          reserved1: 57,
          reserved1Input: "3%t	{2rckfyXR]?NK&/Fgw;TSMmn-7_iU.",
          reserved1Output: "y93rfts7lxq8vkgjen5m0i6wzhap1ucb2o",
          reserved2: 101,
          reserved2Input: "}qB<z`PZ[YH:0sjvaOp",
          reserved2Output: "6m7kwe3qaohu5g4bz8i"
        },
        qbuw: {
          id: "qbuw",
          input: "i;Uj'[<w\"DT0lZLgS8f#hxsMV}ty:E-)`",
          output: "3c51goq40pzal9r6xuvtkey2swnj7mihb",
          reserved1: 102,
          reserved1Input: "k96YK(v/&ICmGB	5bza?HcP_1W qRoA.=\n",
          reserved1Output: "mteqh0ys62p1fxj589ro4aunzlig3c7wbk",
          reserved2: 56,
          reserved2Input: "{eF%OXrQ2>np3JN]47u",
          reserved2Output: "9jmanwyqx0s54zuto6h"
        },
        nloc: {
          id: "nloc",
          input: "x<[ykY%1-sK9_C0Raj#8OLl]/HwhqFU	3",
          output: "0ozupkrx6qjwnygl34m7i9th1f8v2bec5",
          reserved1: 97,
          reserved1Input: '&m2GT5IrP" .B(o=:igbJpWnz7tcvNZ`>\n',
          reserved1Output: "74hfvbtcj2eroa0ul56yw3inqxkgp9m1zs",
          reserved2: 115,
          reserved2Input: "uV6})Q'?D{SeAMX4;Ef",
          reserved2Output: "91ysxe8luorn6vpciwq"
        },
        kynb: {
          id: "kynb",
          input: '0Nm}ubC9L6k{7("nx>s=Ko]IBw/ySgf%W',
          output: "a274bcljtv0omw6z9g5p13us8ekhxirfq",
          reserved1: 121,
          reserved1Input: "e?`3AU<2Z[;	iJEFV'|Pa8T5j-.v :q#H)",
          reserved1Output: "eow5rfluq8x4zgj70p13ci6mh2s9tnkabv",
          reserved2: 110,
          reserved2Input: "&XD_QOhMrltpR1c4zG\nY",
          reserved2Output: "c7863qbsmwy54otnhiv1"
        },
        uyyk: {
          id: "uyyk",
          input: "Tx<W|XvcubCz-ekU/ oiM	&:%Ig>2h{s[",
          output: "mjb0feu6lzx7kqhgop4at831c92ywir5n",
          reserved1: 118,
          reserved1Input: "5f;Vt\"qDLB91'm\n}?R6S(Z#A`Jr0HQlKP)",
          reserved1Output: "qp5r842ycvxjowbaz7uhts9gk6i0emn13f",
          reserved2: 115,
          reserved2Input: "NGnE8a_y.FjYO=4w3]p7",
          reserved2Output: "kn1eho6fjbr40pxc9i2q"
        },
        rypa: {
          id: "rypa",
          input: "B8 /Y9o]VHC_p3yt\nhTONi5q6IG-r=2g%",
          output: "ul2ow01j9zq58mfk4cv37absyigteh6xn",
          reserved1: 112,
          reserved1Input: `nEeJKa.:P{A;x0UL"4'XFm|}wfvzQ#7ZS(`,
          reserved1Output: "m8961qwzghu27xeoapn3k5ilvrfjc4syt0",
          reserved2: 114,
          reserved2Input: "&j<RDs[W>bukM`c?1)	l",
          reserved2Output: "6akyhor80m37slfw1vxp"
        },
        ehor: {
          id: "ehor",
          input: "\"q4\nJ3fkZhj&lt`wH50T='g|(EP[B-QYD",
          output: "7uil5a3gxbrptvjeymo4c09wqzs682nf1",
          reserved1: 107,
          reserved1Input: "<GcpOI/	zAX%6?9o r.bmFRie>Ks_)v;Vu",
          reserved1Output: "ypwzx2usm8og5q74tanlb6ri3vcehj9kf1",
          reserved2: 104,
          reserved2Input: "7y:x218]U#NC}nWaMS{L",
          reserved2Output: "bja3zkfvqltgu5sw678n"
        },
        fkad: {
          id: "fkad",
          input: "7z>g}{/W#`c[ZT&sI<2-haKXYn\no)xSFA",
          output: "niue8tmyacj3l91q65fxbwzrv7po2gk40",
          reserved1: 115,
          reserved1Input: "1EHb.|u?p(qfPity'r6O%	w=]9BJRD;:8k",
          reserved1Output: "phm21v9cw4b73yglnfxotazsuj8qrk650i",
          reserved2: 104,
          reserved2Input: 'Qj^ NCUv54le"VMm_30GL',
          reserved2Output: "bixqrhwn9zjm54o12fe0s"
        },
        svmm: {
          id: "svmm",
          input: "maG;FT.e2cYzV:%i})g4bp-KUZy<wL\n_?",
          output: "1nwsr7vk8fh0l3ut92jigqx6z45cpbmyo",
          reserved1: 97,
          reserved1Input: 'krBJtD(Qlv^>#[h{X19o&SEAM/n"O= 05P',
          reserved1Output: "36qz0mv9tne7kwra5i1ujx28oyfspcglh4",
          reserved2: 101,
          reserved2Input: "|`	'Rqj6CNWH]I8sx7u3f",
          reserved2Output: "wegyjpzux38q2a9vmifot"
        },
        cokq: {
          id: "cokq",
          input: `(r%96jVK7{kP	gDhOcFs'1;M"IuQZ/yqA`,
          output: "izxsomqh3p8bvga49w7fy2tluc6e5n01r",
          reserved1: 106,
          reserved1Input: "^zG[wm\nC`=8Bv><&]0:T L#px3Xli-n).4",
          reserved1Output: "p91tzx4ibshwf3qyen506ugo2mkv8lrjc7",
          reserved2: 107,
          reserved2Input: "EYf?RN2a}WbU5eH_|StJo",
          reserved2Output: "sm8fkhrwa94y0eupj2nq1"
        },
        znbg: {
          id: "znbg",
          input: "(	EHC_;s/.WgNfVl z9MYhQ}Tj:JFUS)#",
          output: "o5hkm78up2yxwvzsj0at1bglr6ei43ncq",
          reserved1: 102,
          reserved1Input: `KZi{^4<m"5'c%
XLurypqA8[eIw-DR|kbB`,
          reserved1Output: "ou7ercvw9l01yghnfip685bzxqtak3sjm4",
          reserved2: 57,
          reserved2Input: "=6a0G>POo37nv?x&1`]2t",
          reserved2Output: "crxmjf7yhgt6o3p8l09iv"
        },
        dggn: {
          id: "dggn",
          input: `_l< VzqDF:2g61w{im("7LAZa/^j%\\'K?`,
          output: "x29hb8pwvsilcmq065t437rnyuo1jfzke",
          reserved1: 103,
          reserved1Input: "`H;4SyMB.\nfuxnv#RrP3EJQ&9Y[O0c	CUo",
          reserved1Output: "x8b3ln1k9mceis4u0whjoyrzv5qgtapf27",
          reserved2: 97,
          reserved2Input: "NXGt5=}]bIkh)8T>p-|eWs",
          reserved2Output: "qxn6iup3ot8gz7flcw09by"
        },
        ithc: {
          id: "ithc",
          input: "B c1	3FY%<f_b2lu^8ZNCz#G'vWM7r&Q=",
          output: "s3zbo9ahgf7lk5y0cumrpqnwx6i4jevt2",
          reserved1: 56,
          reserved1Input: 'k`(59wj)"{g>s\\o6TiAx\nLP?qapt0]-Iye',
          reserved1Output: "k523tlpzeqvs0yjh81ogua6wnbr7c9mf4i",
          reserved2: 49,
          reserved2Input: "hn[RXm|DOH/:.EVKJ;4}SU",
          reserved2Output: "m0ryiqt8362p1faulj4zgh"
        },
        irrr: {
          id: "irrr",
          input: "W0|7_z}{roYkhXL^%('/>NtQGguZSA4vU",
          output: "v9apyik6230j5ml7n8buqrf1zgscewxt4",
          reserved1: 111,
          reserved1Input: '\\yjMF-f"R[	Hwxns)pIC1=258E96PK:JO\n',
          reserved1Output: "7gtkrpc45nwh6i8jfv93bsylaqezmu2o10",
          reserved2: 104,
          reserved2Input: "milb`#3Baq];DTV?e.< &c",
          reserved2Output: "0t8kbf26uz9smh714pcexy"
        },
        vkds: {
          id: "vkds",
          input: `nSyNDG'Mj/o<U l"QEkmiX2H{ZYJh4%=_`,
          output: "vbrl4s7u9f8nz5jpqi0mwte6cyhag13ox",
          reserved1: 107,
          reserved1Input: "TspzK\\VvL39):PRa8x;.ug(`t?w]6COfF1",
          reserved1Output: "usjl4fhwbpr3iyz5xg86m9evcn7ok0a21t",
          reserved2: 50,
          reserved2Input: "[	e&5B^W>0#\nrbqI7}-A|c",
          reserved2Output: "uy8oa2s6g4j301t9bip7rc"
        }
      };
    }
  });

  // ../../global/script.ts
  var script_exports = {};
  function absolute(src) {
    try {
      return new URL(src, location.href).href;
    } catch {
      return "";
    }
  }
  function hostOf(src) {
    try {
      return new URL(src, location.href).hostname;
    } catch {
      return "";
    }
  }
  function isLoader(element) {
    if (!(element instanceof HTMLScriptElement)) return false;
    const src = element.getAttribute("src") || element.getAttribute("data-cmp-src") || "";
    const sdk = element.getAttribute("data-sdk") || "";
    if (element.hasAttribute("data-resource") || element.hasAttribute("wp-data")) return true;
    if (/^(?:l|pk|wp-ls)\//.test(sdk)) return true;
    if (sdk && AD_HOST.test(hostOf(src))) return true;
    if (sdk && /^\d+\.\d+/.test(sdk) && element.hasAttribute("data")) return true;
    if (src) {
      if (AD_HOST.test(hostOf(src)) && LOADER_SRC.test(src)) return true;
      const hint = `${element.getAttribute("onerror") ?? ""}${element.getAttribute("onload") ?? ""}`;
      if (element.hasAttribute("data") && AD_HINT.test(hint)) return true;
    }
    return false;
  }
  function isProfileLoader(attrs) {
    if ("data" in attrs || "data-resource" in attrs || "wp-data" in attrs) return true;
    return "loader" in attrs && "pubkey" in attrs;
  }
  function isLightLoader(attrs) {
    const src = attrs.src || attrs["data-cmp-src"] || "";
    const sdk = attrs["data-sdk"] || "";
    return /^(?:l|wp-ls)\//.test(sdk) || /\/sdk\.js(?:[?#]|$)/.test(src) || /\/lib\.js(?:[?#]|$)/.test(src);
  }
  function captureAttrs(element) {
    const attrs = {};
    for (const name of ATTR_NAMES) {
      const value = element.getAttribute(name);
      if (value !== null) attrs[name] = value;
    }
    return attrs;
  }
  function removeRecoveryFrames(root = document) {
    for (const frame of root.querySelectorAll('iframe[src*="error-report.com"]')) frame.remove();
  }
  function blockAdShieldNavigation() {
    const navigation = window.navigation;
    if (!navigation) return;
    navigation.addEventListener("navigate", (event) => {
      if (/error-report\.com/i.test(event.destination.url)) {
        event.preventDefault();
        return;
      }
      if (blockNextReload && event.navigationType === "reload") {
        blockNextReload = false;
        event.preventDefault();
      }
    });
  }
  function suppressWall() {
    if (wallPatched) return;
    wallPatched = true;
    const nativeConfirm = window.confirm;
    window.confirm = function(message) {
      if (typeof message === "string" && WALL_TEXT.test(message)) {
        blockNextReload = true;
        return false;
      }
      return nativeConfirm.call(this, message);
    };
    const nativeAlert = window.alert;
    window.alert = function(message) {
      if (typeof message === "string" && /ad-?shield|adblock|광고/i.test(message)) return;
      nativeAlert.call(this, message);
    };
    const nativeReload = Location.prototype.reload;
    try {
      Object.defineProperty(Location.prototype, "reload", {
        configurable: true,
        value() {
          if (blockNextReload) {
            blockNextReload = false;
            return;
          }
          nativeReload.call(this);
        }
      });
    } catch {
    }
  }
  function guardPageClear() {
    guardPageClearUntil = Date.now() + 1e4;
    if (innerHTMLPatched) return;
    innerHTMLPatched = true;
    const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
    if (!descriptor?.get || !descriptor.set) return;
    Object.defineProperty(Element.prototype, "innerHTML", {
      configurable: true,
      get: descriptor.get,
      set(value) {
        const target = this === document.head || this === document.body;
        if (target && value === "" && Date.now() < guardPageClearUntil && document.querySelector("script[data-sdk]")) {
          return;
        }
        descriptor.set.call(this, value);
      }
    });
  }
  function patchStorage() {
    if (storagePatched) return;
    storagePatched = true;
    const nativeSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (typeof key === "string" && key.includes("_fa_")) return;
      nativeSetItem.call(this, key, value);
    };
  }
  function scheduleCleanup() {
    clearInterval(cleanupTimer);
    let remaining = 10;
    cleanupTimer = window.setInterval(() => {
      clearDetectionState();
      if (--remaining <= 0) clearInterval(cleanupTimer);
    }, 1e3);
  }
  function isAdSlot(element) {
    if (element.hasAttribute("data-ad") || element.hasAttribute("data-ad-unit") || element.hasAttribute("data-oad-unit")) {
      return true;
    }
    const value = `${typeof element.className === "string" ? element.className : ""} ${element.id}`.toLowerCase();
    if (!value.trim() || /\b(?:btn|button|title|nav|menu|form|field|input|video-banner)\b/.test(value)) return false;
    return value.split(/\s+/).some((token) => AD_SLOT_TOKEN.test(token));
  }
  function cleanupEmptyAdSlots() {
    for (const element of document.querySelectorAll("div,section,aside,ins,article")) {
      if (!isAdSlot(element)) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width < 50 || rect.height < 40) continue;
      const style2 = getComputedStyle(element);
      if (style2.display === "none" || style2.visibility === "hidden") continue;
      if (element.innerText.trim().length > 20) continue;
      if (element.querySelector("img,video,iframe,canvas")) continue;
      element.remove();
    }
  }
  function scheduleAdCleanup() {
    if (adCleanupTimer !== void 0) return;
    adCleanupTimer = window.setTimeout(() => {
      adCleanupTimer = void 0;
      cleanupEmptyAdSlots();
    }, 250);
  }
  function clearDetectionState() {
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.includes("_fa_")) localStorage.removeItem(key);
      }
    } catch {
    }
    try {
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith("as_")) sessionStorage.removeItem(key);
      }
    } catch {
    }
  }
  function cacheKey() {
    return `${CACHE_PREFIX}${location.hostname}`;
  }
  function readCache() {
    try {
      const raw = localStorage.getItem(cacheKey());
      if (!raw) return null;
      const value = JSON.parse(raw);
      if (typeof value.css !== "string" || typeof value.at !== "number" || !value.css) return null;
      if (Date.now() - value.at > CACHE_MAX_AGE) return null;
      return { css: value.css, at: value.at };
    } catch {
      return null;
    }
  }
  function writeCache(css) {
    try {
      localStorage.setItem(cacheKey(), JSON.stringify({ css, at: Date.now() }));
    } catch {
    }
  }
  function scheduleCacheWrite() {
    clearTimeout(cacheTimer);
    cacheTimer = window.setTimeout(() => {
      cacheTimer = void 0;
      writeCache(cssBuffer);
    }, 500);
  }
  function ensureStyle(css) {
    if (!css) return;
    const attach = (node) => {
      const parent = document.head ?? document.documentElement;
      if (!parent) return false;
      parent.appendChild(node);
      return true;
    };
    let style2 = document.getElementById(STYLE_ID);
    if (!style2) {
      style2 = document.createElement("style");
      style2.id = STYLE_ID;
      style2.textContent = css;
      if (!attach(style2)) {
        const waiting = new MutationObserver(() => {
          if (attach(style2)) waiting.disconnect();
        });
        waiting.observe(document, { childList: true, subtree: true });
      }
    } else if (style2.textContent !== css) {
      style2.textContent = css;
    }
  }
  function restoreLoader(attrs = loaderAttrs) {
    if (!attrs) {
      restoreRequested = true;
      return;
    }
    const key = JSON.stringify(attrs);
    if (restoredLoaders.has(key)) return;
    restoredLoaders.add(key);
    suppressWall();
    const script = document.createElement("script");
    for (const [name, value] of Object.entries(attrs)) script.setAttribute(name, value);
    script.setAttribute(HIDDEN_ATTR, "1");
    (document.head ?? document.documentElement)?.appendChild(script);
  }
  function injectLink(url, attrs) {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = url;
    link.setAttribute("data-korean-filters-adshield", "1");
    link.addEventListener("error", () => restoreLoader(attrs), { once: true });
    (document.head ?? document.documentElement)?.appendChild(link);
  }
  function fixHost(url) {
    if (!/[?&]host=(?:&|$)/.test(url)) return url;
    return url.replace(/([?&]host=)(?=&|$)/, `$1${encodeURIComponent(location.host)}`);
  }
  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
  async function fetchLoaderSource(attrs) {
    const candidates = [];
    const src = absolute(attrs.src || attrs["data-cmp-src"] || "");
    if (src) {
      candidates.push(src);
      try {
        const url = new URL(src);
        const path = `${url.pathname}${url.search}`;
        if (url.hostname === "html-load.com" || url.hostname === "css-load.com") {
          candidates.push(`https://fb.html-load.com${path}`);
        }
        if (url.hostname !== "css-load.com") candidates.push(`https://css-load.com${path}`);
      } catch {
      }
    }
    candidates.push("https://fb.html-load.com/loader.min.js", `${CSS_LOAD}/loader.min.js`);
    const key = candidates.join("\n");
    let pending = loaderSourceCache.get(key);
    if (!pending) {
      pending = (async () => {
        for (const url of new Set(candidates)) {
          try {
            const response = await fetch(url, { credentials: "include" });
            if (!response.ok) continue;
            const text = await response.text();
            if (text.length > 1e3) return text;
          } catch {
          }
        }
        return "";
      })();
      loaderSourceCache.set(key, pending);
    }
    return pending;
  }
  function decodeProfile(data) {
    const table = PROFILE_TABLES[data.slice(0, 4)];
    if (!table) return null;
    const body = data.slice(4);
    let state = 0;
    let out = "";
    const substitute = (input, output, ch) => {
      const index = output.indexOf(ch);
      return index >= 0 ? input[index] : ch;
    };
    for (const ch of body) {
      if (state === 0 && ch === String.fromCharCode(table.reserved1)) {
        state = 1;
        continue;
      }
      if (state === 0 && ch === String.fromCharCode(table.reserved2)) {
        state = 2;
        continue;
      }
      if (state !== 0) {
        const current = state;
        state = 0;
        if (current === 1) {
          out += table.reserved1Output.includes(ch) ? substitute(table.reserved1Input, table.reserved1Output, ch) : `${substitute(table.input, table.output, ch)}${ch}`;
        } else if (current === 2) {
          out += table.reserved2Output.includes(ch) ? substitute(table.reserved2Input, table.reserved2Output, ch) : `${substitute(table.input, table.output, ch)}${ch}`;
        } else {
          return null;
        }
        continue;
      }
      out += substitute(table.input, table.output, ch);
    }
    return out;
  }
  function extractToken(source) {
    const literals = [...source.matchAll(/"([A-Za-z0-9_.-]{2,})"/g)].map((match) => match[1]);
    for (let i = 0; i < literals.length; i++) {
      if (!literals[i].startsWith("eyJ0eXAiOiJKV1Qi")) continue;
      let token = "";
      for (let j = i; j < Math.min(literals.length, i + 14); j++) {
        token += literals[j];
        if (/^eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/.test(token)) return token;
      }
    }
    return "";
  }
  function appendQuery(url, query) {
    if (!query) return url;
    const clean = query.startsWith("?") ? query.slice(1) : query;
    return url.includes("?") ? `${url}&${clean}` : `${url}?${clean}`;
  }
  function extractCssLinks(doc, token = "", query = "") {
    const urls = [];
    for (const link of doc.querySelectorAll("link[href]")) {
      const raw = link.getAttribute("href");
      if (!raw || raw === "about:blank") continue;
      let href = raw.startsWith("resources://") || raw.startsWith("resources-v2://") ? raw : new URL(raw, location.href).href;
      href = fixHost(href);
      if (href.startsWith("resources://")) {
        href = `${CSS_LOAD}/resources/${href.slice("resources://".length)}${token ? `?token=${encodeURIComponent(token)}` : ""}`;
      } else if (href.startsWith("resources-v2://")) {
        href = `${CSS_LOAD}/resources/v2/${href.slice("resources-v2://".length)}?host=${encodeURIComponent(location.host)}${token ? `&token=${encodeURIComponent(token)}` : ""}`;
      }
      if (/^https?:\/\//i.test(href)) urls.push(appendQuery(href, query));
    }
    return [...new Set(urls)];
  }
  function extractInlineStyles(doc) {
    const css = [];
    for (const style2 of doc.querySelectorAll("style")) {
      const text = style2.textContent?.trim();
      if (text) css.push(text);
    }
    return css;
  }
  async function captureCssFromSameOriginProbe() {
    const iframe = document.createElement("iframe");
    iframe.style.cssText = "position:fixed;width:1px;height:1px;left:-9999px;top:-9999px;opacity:0";
    iframe.setAttribute("data-korean-filters-adshield", "probe");
    const probeUrl = `${location.href.split("#")[0]}${PROBE_HASH}`;
    const loaded = new Promise((resolve) => {
      iframe.addEventListener("load", () => resolve(), { once: true });
      setTimeout(resolve, 8e3);
    });
    iframe.src = probeUrl;
    (document.body ?? document.documentElement)?.appendChild(iframe);
    try {
      await loaded;
      await sleep(1500);
      const doc = iframe.contentDocument;
      if (!doc?.body) return null;
      for (let attempt = 0; attempt < 50; attempt++) {
        const urls = extractCssLinks(doc);
        const css = extractInlineStyles(doc);
        if (urls.length || css.length) return { urls, css };
        await sleep(100);
      }
      return null;
    } finally {
      iframe.remove();
    }
  }
  async function captureCssFromLoader(attrs) {
    const tagsValue = attrs["wp-data"] ?? attrs["data-resource"];
    if (tagsValue) {
      try {
        const doc = new DOMParser().parseFromString(atob(tagsValue), "text/html");
        return { urls: extractCssLinks(doc), css: extractInlineStyles(doc) };
      } catch {
        return null;
      }
    }
    if (attrs.data) {
      const decoded = decodeProfile(attrs.data);
      if (decoded) {
        let parsed;
        try {
          parsed = JSON.parse(decoded);
        } catch {
          parsed = null;
        }
        if (Array.isArray(parsed)) {
          const needsToken = decoded.includes("resources://") || decoded.includes("resources-v2://");
          let token = "";
          if (needsToken) {
            const source2 = await fetchLoaderSource(attrs);
            token = extractToken(source2);
          }
          if (!needsToken || token) {
            const query = attrs.query || attrs["data-query"] || "";
            const urls = [];
            const css = [];
            for (const item of parsed) {
              if (!item || typeof item !== "object") continue;
              if ("tags" in item && typeof item.tags === "string") {
                const doc = new DOMParser().parseFromString(item.tags, "text/html");
                urls.push(...extractCssLinks(doc, token, query));
                css.push(...extractInlineStyles(doc));
              }
              if ("stylesheet" in item && typeof item.stylesheet === "string") css.push(item.stylesheet);
            }
            return { urls: [...new Set(urls)], css };
          }
        }
      }
    }
    const probed = await captureCssFromSameOriginProbe();
    if (probed) return probed;
    const source = await fetchLoaderSource(attrs);
    if (!source) return null;
    const iframe = document.createElement("iframe");
    iframe.style.cssText = "position:fixed;width:1px;height:1px;left:-9999px;top:-9999px;opacity:0";
    iframe.setAttribute("data-korean-filters-adshield", "probe");
    iframe.setAttribute("sandbox", "allow-scripts allow-same-origin");
    const htmlBlob = URL.createObjectURL(
      new Blob(["<!doctype html><html><head></head><body></body></html>"], { type: "text/html" })
    );
    const scriptBlob = URL.createObjectURL(new Blob([source], { type: "application/javascript" }));
    const loaded = new Promise((resolve) => {
      iframe.addEventListener("load", () => resolve(), { once: true });
      setTimeout(resolve, 1500);
    });
    iframe.src = htmlBlob;
    (document.body ?? document.documentElement)?.appendChild(iframe);
    try {
      await loaded;
      const doc = iframe.contentDocument;
      if (!doc?.body) return null;
      const script = doc.createElement("script");
      const copy = { ...attrs, src: scriptBlob };
      delete copy.onerror;
      delete copy.onload;
      for (const [name, value] of Object.entries(copy)) script.setAttribute(name, value);
      doc.body.appendChild(script);
      for (let attempt = 0; attempt < 60; attempt++) {
        await sleep(50);
        if (doc.querySelector("link,style")) {
          return { urls: extractCssLinks(doc), css: extractInlineStyles(doc) };
        }
      }
      return null;
    } finally {
      iframe.remove();
      URL.revokeObjectURL(htmlBlob);
      URL.revokeObjectURL(scriptBlob);
    }
  }
  async function captureAndApplyCss(attrs) {
    const captured = await captureCssFromLoader(attrs);
    if (!captured) {
      restoreLoader(attrs);
      return;
    }
    const parts = [...captured.css];
    for (const url of captured.urls) {
      try {
        const response = await fetch(url, { credentials: "include" });
        if (!response.ok) throw new Error(String(response.status));
        parts.push(await response.text());
      } catch {
        injectLink(url, attrs);
      }
    }
    if (!parts.length) return;
    cssBuffer += `${cssBuffer ? "\n" : ""}${parts.join("\n")}`;
    ensureStyle(cssBuffer);
    scheduleCacheWrite();
  }
  function handleFirstLoader(attrs) {
    suppressWall();
    patchStorage();
    clearDetectionState();
    removeRecoveryFrames();
    scheduleCleanup();
    scheduleAdCleanup();
    const cached = readCache();
    if (cached) {
      ensureStyle(cached.css);
      if (Date.now() - cached.at < REFRESH_AGE) cachedSession = true;
    }
    setTimeout(clearDetectionState, 2e3);
    setTimeout(removeRecoveryFrames, 2e3);
    if (restoreRequested) restoreLoader(attrs);
  }
  function handleLoader(attrs) {
    if (!isProfileLoader(attrs)) return;
    if (cachedSession) return;
    if (attrs.pubkey && !attrs.data && !attrs["wp-data"] && !attrs["data-resource"]) {
      if (capturedPubkeys.has(attrs.pubkey)) return;
      capturedPubkeys.add(attrs.pubkey);
    }
    void captureAndApplyCss(attrs).catch(() => restoreLoader(attrs));
  }
  function onLoader(element) {
    if (element.hasAttribute(HIDDEN_ATTR) || element.hasAttribute(KEPT_ATTR)) return;
    const attrs = captureAttrs(element);
    const keep = Boolean(isLightLoader(attrs));
    if (keep) {
      element.setAttribute(KEPT_ATTR, "1");
      guardPageClear();
    } else element.remove();
    element.removeAttribute("onerror");
    if (!handled) {
      handled = true;
      loaderAttrs = attrs;
      handleFirstLoader(attrs);
    }
    handleLoader(attrs);
  }
  function scan(root = document) {
    for (const script of root.querySelectorAll("script")) {
      if (isLoader(script)) onLoader(script);
    }
    for (const frame of root.querySelectorAll('iframe[src*="error-report.com"]')) frame.remove();
  }
  var AD_HOST, LOADER_SRC, AD_HINT, ATTR_NAMES, CSS_LOAD, CACHE_PREFIX, CACHE_MAX_AGE, REFRESH_AGE, STYLE_ID, WALL_TEXT, HIDDEN_ATTR, KEPT_ATTR, PROBE_HASH, AD_SLOT_TOKEN, loaderAttrs, handled, restoreRequested, wallPatched, blockNextReload, cachedSession, cssBuffer, cacheTimer, restoredLoaders, capturedPubkeys, observer, cleanupTimer, adCleanupTimer, storagePatched, innerHTMLPatched, guardPageClearUntil, loaderSourceCache;
  var init_script = __esm({
    "../../global/script.ts"() {
      init_analytics();
      init_adshield_tables();
      AD_HOST = /(?:^|\.)(?:css-load\.(?:com|cc)|html-load\.(?:com|cc)|content-loader\.(?:com|cc)|img-load\.(?:com|cc)|07c225f3\.online)$/i;
      LOADER_SRC = /(?:loader\.min\.js|\/sdk\.js|themeBundle|\/app_bundle\/|\/preloadChunks\/|\/script\/)/i;
      AD_HINT = /css-load|html-load|content-loader|error-report|adshield/i;
      ATTR_NAMES = [
        "src",
        "data",
        "data-sdk",
        "data-resource",
        "wp-data",
        "query",
        "data-query",
        "charset",
        "pubkey",
        "loader",
        "data-src",
        "data-cmp-src",
        "attributes",
        "as-async",
        "id",
        "onload"
      ];
      CSS_LOAD = "https://css-load.com";
      CACHE_PREFIX = "korean-filters:adshield:";
      CACHE_MAX_AGE = 7 * 24 * 60 * 60 * 1e3;
      REFRESH_AGE = 24 * 60 * 60 * 1e3;
      STYLE_ID = "korean-filters-adshield-css";
      WALL_TEXT = /광고를 허용|애드블록.*실패|allow ads on this site|publicités? sur ce site|autoriser les publicités|problem loading|could not be loaded|failed to load website|please allow|please click ok/i;
      HIDDEN_ATTR = "data-korean-filters-restored";
      KEPT_ATTR = "data-korean-filters-kept";
      PROBE_HASH = "#kf-adshield-probe";
      AD_SLOT_TOKEN = /(?:^|[-_])(?:ad|ads|adv|advert|advertisement|advertising|adslot|adunit|adwrap|adwrapper|adbanner|adcontainer|adbox|adarea|adblock|adrow|adcol|adspace|adsense|adsbygoogle|googleads|dfp|gpt|adthrive|containerads|coreads|snigel_ad|gam_slot_element|advads|admania|admz|adma|pmd-ad|pm-ad|ow-archive-ad|tbeepslot|banner)(?:[-_]|$)/i;
      loaderAttrs = null;
      handled = false;
      restoreRequested = false;
      wallPatched = false;
      blockNextReload = false;
      cachedSession = false;
      cssBuffer = "";
      restoredLoaders = /* @__PURE__ */ new Set();
      capturedPubkeys = /* @__PURE__ */ new Set();
      observer = null;
      storagePatched = false;
      innerHTMLPatched = false;
      guardPageClearUntil = 0;
      loaderSourceCache = /* @__PURE__ */ new Map();
      if (location.hash === PROBE_HASH) {
        suppressWall();
        patchStorage();
        guardPageClear();
        blockAdShieldNavigation();
      } else if (window.top !== window.self) {
        suppressWall();
        patchStorage();
        guardPageClear();
        blockAdShieldNavigation();
      } else {
        suppressWall();
        patchStorage();
        guardPageClear();
        blockAdShieldNavigation();
        if (document.documentElement || document.head || document.body) scan();
        observer = new MutationObserver((records) => {
          for (const record of records) {
            for (const node of record.addedNodes) {
              if (!(node instanceof Element)) continue;
              if (node instanceof HTMLScriptElement && isLoader(node)) onLoader(node);
              else if (node instanceof HTMLIFrameElement && /error-report\.com/i.test(node.src)) node.remove();
              else scan(node);
              if (handled) scheduleAdCleanup();
            }
          }
        });
        observer.observe(document, { childList: true, subtree: true });
        window.addEventListener("load", () => {
          scan();
          if (handled) {
            scheduleAdCleanup();
            setTimeout(clearDetectionState, 3e3);
            setTimeout(removeRecoveryFrames, 3e3);
          }
          setTimeout(() => {
            if (!handled) observer?.disconnect();
          }, 1e4);
        });
      }
    }
  });

  // ../../sites/dogdrip.net/script.ts
  var script_exports2 = {};
  function removeAdSlots() {
    for (const element of document.querySelectorAll(SELECTOR)) element.remove();
  }
  var SELECTOR, style;
  var init_script2 = __esm({
    "../../sites/dogdrip.net/script.ts"() {
      SELECTOR = ".ddnad, .clayerbox-left, .clayerbox-left-ad, .clayerbox-right-ad";
      style = document.createElement("style");
      style.textContent = `${SELECTOR}{display:none!important}`;
      (document.head ?? document.documentElement)?.appendChild(style);
      removeAdSlots();
      new MutationObserver(removeAdSlots).observe(document, { childList: true, subtree: true });
    }
  });

  // <stdin>
  init_script();
  if (location.hostname === "www.dogdrip.net") init_script2();
})();
