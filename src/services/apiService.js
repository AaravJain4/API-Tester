import { getStatusClass, normalizeProxyUrl } from '../utils/helpers';

const TEXTUAL_CONTENT_TYPES = [
  'application/json',
  'application/problem+json',
  'application/ld+json',
  'application/xml',
  'application/javascript',
  'application/x-www-form-urlencoded',
  'application/graphql',
  'application/yaml',
  'application/x-yaml',
  'text/',
  'image/svg+xml',
];

export const DEFAULT_PROXY_URL =
  import.meta.env?.VITE_PROXY_URL 
  // ||
  // (import.meta.env?.DEV ? 'http://127.0.0.1:8787/proxy' : '');

// Started automatically by the dev server. Unlike the Worker, this Node relay
// can accept an untrusted certificate, so it is tried first in development.
const LOCAL_RELAY_URL = import.meta.env?.VITE_PROXY_URL 

// HTTP header values must be Latin-1, so the target URL has to be serialized
// (percent-encoding non-ASCII characters) before it is placed in x-proxy-url.
const serializeTargetUrl = (value) => {
  try {
    return new URL(value).toString();
  } catch {
    try {
      return encodeURI(value);
    } catch {
      return value;
    }
  }
};

const resolveHeaders = (headers, authHeaders, replaceEnvVars) => {
  const resolved = {};

  Object.entries(authHeaders || {}).forEach(([key, value]) => {
    if (value) resolved[key] = replaceEnvVars(String(value));
  });

  (headers || [])
    .filter((header) => header.enabled && header.key.trim())
    .forEach((header) => {
      resolved[header.key.trim()] = replaceEnvVars(String(header.value ?? ''));
    });

  return resolved;
};

const buildBody = ({ method, body, bodyType, formParams, replaceEnvVars, headers }) => {
  const normalizedMethod = method.toUpperCase();

  if (normalizedMethod === 'GET' || normalizedMethod === 'HEAD') {
    return { body: undefined, contentType: null };
  }

  if (bodyType === 'form') {
    const enabledParams = (formParams || []).filter((param) => param.enabled && param.key);
    const hasFiles = enabledParams.some((param) => param.type === 'file' && param.file);

    if (hasFiles) {
      const formData = new FormData();
      enabledParams.forEach((param) => {
        if (param.type === 'file' && param.file) {
          formData.append(param.key, param.file, param.file.name);
        } else {
          formData.append(param.key, replaceEnvVars(String(param.value ?? '')));
        }
      });
      return { body: formData, contentType: null, isFormData: true };
    }

    const params = new URLSearchParams();
    enabledParams.forEach((param) => {
      params.append(param.key, replaceEnvVars(String(param.value ?? '')));
    });

    return {
      body: params.toString(),
      contentType: 'application/x-www-form-urlencoded',
    };
  }

  const resolvedBody = replaceEnvVars(String(body ?? ''));

  if (bodyType === 'json') {
    return {
      body: resolvedBody.trim() ? resolvedBody : undefined,
      contentType: 'application/json',
    };
  }

  return {
    body: resolvedBody.trim() ? resolvedBody : undefined,
    contentType: headers['content-type'] || headers['Content-Type'] ? null : 'text/plain',
  };
};

const applyContentType = (headers, contentType, isFormData) => {
  if (isFormData) {
    // The browser has to add its own multipart boundary.
    delete headers['content-type'];
    delete headers['Content-Type'];
    return;
  }

  if (!contentType) return;
  const hasContentType = Object.keys(headers).some((key) => key.toLowerCase() === 'content-type');
  if (!hasContentType) headers['Content-Type'] = contentType;
};

// Cloudflare emits 525/526 when its edge cannot complete a TLS handshake with
// the upstream origin. A Worker cannot disable certificate validation, but a
// browser talks to the target's edge certificate instead of its origin, so a
// direct retry can still succeed for Cloudflare-fronted APIs.
const isCloudflareTlsError = (response) =>
  [525, 526].includes(response.status) &&
  (response.headers.get('server') || '').toLowerCase().includes('cloudflare') &&
  (response.headers.get('content-type') || '').includes('text/html');

// A relay that cannot bypass TLS reports the failure either as Cloudflare's
// 525/526 or as its own error response carrying `x-proxy-tls-error`. Detecting
// it from headers alone keeps the body intact for the error message.
const isProxyTlsFailure = (response) =>
  isCloudflareTlsError(response) ||
  (response.headers.get('x-proxy-error') === 'true' &&
    response.headers.get('x-proxy-tls-error') === 'true');

const TLS_ERROR_PATTERN =
  /certificate|tls|ssl|handshake|self[-\s]?signed|unable to verify|cert_/i;

const readProxyError = async (response) => {
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    // Ignore a non-JSON error body.
  }

  const message = payload?.error || `Proxy request failed with status ${response.status}`;
  const details = payload?.details ? ` — ${payload.details}` : '';
  return `${message}${details}`;
};

const parseResponse = async (response) => {
  const contentType = response.headers.get('content-type') || '';
  const responseHeaders = {};
  response.headers.forEach((value, key) => {
    responseHeaders[key] = value;
  });

  if ([204, 205, 304].includes(response.status)) {
    return {
      body: '',
      size: 0,
      isBinary: false,
      binaryBlob: null,
      binaryFileName: null,
      headers: responseHeaders,
      contentType,
    };
  }

  if (isTextualContentType(contentType)) {
    const text = await response.text();
    return {
      body: tryParseJson(text, contentType),
      size: byteLength(text),
      isBinary: false,
      binaryBlob: null,
      binaryFileName: null,
      headers: responseHeaders,
      contentType,
    };
  }

  const blob = await response.blob();

  return {
    body: `[Binary response: ${contentType || 'application/octet-stream'}]`,
    size: blob.size,
    isBinary: true,
    binaryBlob: blob,
    binaryFileName: getFileNameFromDisposition(response.headers.get('content-disposition')),
    headers: responseHeaders,
    contentType,
  };
};

export const sendApiRequest = async ({
  method,
  url,
  headers = [],
  body = '',
  bodyType = 'json',
  formParams = [],
  authHeaders = {},
  replaceEnvVars = (value) => value,
  proxyUrl = DEFAULT_PROXY_URL,
  followRedirects = true,
  ignoreSslErrors = true,
}) => {
  const normalizedMethod = String(method || 'GET').toUpperCase();
  const resolvedHeaders = resolveHeaders(headers, authHeaders, replaceEnvVars);
  const bodyInfo = buildBody({
    method: normalizedMethod,
    body,
    bodyType,
    formParams,
    replaceEnvVars,
    headers: resolvedHeaders,
  });

  applyContentType(resolvedHeaders, bodyInfo.contentType, bodyInfo.isFormData);

  const directHeaders = new Headers(resolvedHeaders);
  if (bodyInfo.isFormData) directHeaders.delete('content-type');

  const proxyHeaders = new Headers(resolvedHeaders);
  proxyHeaders.set('x-proxy-url', serializeTargetUrl(url));
  proxyHeaders.set('x-proxy-direct', '1');
  proxyHeaders.set('x-follow-redirects', followRedirects ? 'true' : 'false');
  proxyHeaders.set('x-proxy-ignore-tls', ignoreSslErrors ? '1' : '0');
  if (bodyInfo.isFormData) proxyHeaders.delete('content-type');

  const directInit = {
    method: normalizedMethod,
    headers: directHeaders,
    body: bodyInfo.body,
    redirect: followRedirects ? 'follow' : 'manual',
    cache: 'no-store',
  };

  const startedAt = performance.now();
  const canRetry = !(bodyInfo.body instanceof ReadableStream);

  // In development the local Node relay (started by Vite) is tried first so
  // certificate bypass works even when the target blocks CORS. A deployed build
  // tries VITE_PROXY_URL first and only falls back to the local relay if that
  // endpoint is unreachable — normal traffic never touches localhost.
  //
  // VITE_PROXY_URL may be a comma-separated list. That lets a deployment keep
  // the Worker as the fast path and add the TLS-capable Node relay after it:
  // the Worker serves healthy certificates, and the relay takes over on 526.
  const relayUrls = [];
  const configuredRelays = String(proxyUrl || '')
    .split(',')
    .map((entry) => normalizeProxyUrl(entry))
    .filter(Boolean);

  if (import.meta.env?.DEV) relayUrls.push(LOCAL_RELAY_URL);
  configuredRelays.forEach((relayUrl) => {
    if (!relayUrls.includes(relayUrl)) relayUrls.push(relayUrl);
  });
  if (!relayUrls.includes(LOCAL_RELAY_URL)) relayUrls.push(LOCAL_RELAY_URL);

  let host = url;
  try {
    host = new URL(url).hostname;
  } catch {
    // Keep the raw URL in the message.
  }

  const directRequest = () => fetch(url, directInit);
  const directFailure = () =>
    `We couldn't reach ${host} from this browser. The API may be offline, blocking cross-origin requests, or using a certificate your browser does not trust.`;

  let response = null;
  let via = 'direct';
  let fallbackReason = null;
  let relayTlsStatus = null;

  for (const relayUrl of relayUrls) {
    let candidate;
    try {
      candidate = await fetch(relayUrl, {
        method: normalizedMethod,
        headers: proxyHeaders,
        body: bodyInfo.body,
        cache: 'no-store',
      });
    } catch {
      // Try the next relay, then the browser.
      continue;
    }

    if (isProxyTlsFailure(candidate)) {
      relayTlsStatus = candidate.status;

      // A relay without TLS bypass (the Cloudflare Worker) answers 525/526 or a
      // proxy TLS error. When bypass is enabled, keep looking for a relay that
      // can complete the handshake rather than settling for this failure.
      if (ignoreSslErrors && canRetry) {
        await candidate.body?.cancel();
        continue;
      }
    }

    response = candidate;
    via = 'proxy';
    break;
  }

  if (!response) {
    if (relayTlsStatus) {
      if (!ignoreSslErrors || !canRetry) {
        throw new Error(
          `${host} has an invalid TLS certificate. Turn on "Ignore SSL certificate errors" in Environment → Network to retry from the browser, or ask the API owner to fix the certificate.`
        );
      }

      try {
        response = await directRequest();
        fallbackReason = 'certificate check failed';
      } catch {
        throw new Error(
          `${host} has an invalid TLS certificate, and browser access failed too. The configured relay cannot bypass certificate checks — add a TLS-capable relay to VITE_PROXY_URL (/proxy on Netlify, or api-tester-proxy/node-relay.mjs) or ask the API owner to fix the certificate.`
        );
      }
    } else if (!canRetry) {
      throw new Error(directFailure());
    } else {
      try {
        response = await directRequest();
        fallbackReason = 'relay unreachable';
      } catch {
        throw new Error(directFailure());
      }
    }
  }

  const retryDirect = async (reason) => {
    const previous = response;
    response = await directRequest();
    try {
      await previous.body?.cancel();
    } catch {
      // The previous body may already be consumed.
    }
    via = 'direct';
    fallbackReason = reason;
  };

  // Cloudflare 525/526 means its edge could not validate the origin certificate.
  if (via === 'proxy' && isCloudflareTlsError(response)) {
    if (!ignoreSslErrors || !canRetry) {
      await response.body?.cancel();
      throw new Error(
        `${host} has an invalid TLS certificate. Turn on "Ignore SSL certificate errors" in Environment → Network to retry from the browser, or ask the API owner to fix the certificate.`
      );
    }

    try {
      await retryDirect('certificate check failed');
    } catch {
      await response.body?.cancel();
      throw new Error(
        `${host} has an invalid TLS certificate, and browser access failed too. Ask the API owner to fix the certificate, or check that ${host} allows cross-origin requests.`
      );
    }
  }

  if (isCloudflareTlsError(response)) {
    await response.body?.cancel();
    throw new Error(
      `${host} has an invalid TLS certificate (Cloudflare ${response.status}). Ask the API owner to fix the origin certificate, or route through a TLS-capable relay (/proxy on Netlify, or api-tester-proxy/node-relay.mjs).`
    );
  }

  if (response.headers.get('x-proxy-error') === 'true') {
    const message = await readProxyError(response);
    const isTlsFailure =
      response.headers.get('x-proxy-tls-error') === 'true' || TLS_ERROR_PATTERN.test(message);

    if (via === 'proxy' && ignoreSslErrors && canRetry && isTlsFailure) {
      try {
        await retryDirect('certificate check failed');
      } catch {
        throw new Error(
          `${host} has an invalid TLS certificate, and browser access failed too. ${message}`
        );
      }
    } else {
      throw new Error(message);
    }
  }

  const duration = Math.round(performance.now() - startedAt);

  const parsed = await parseResponse(response);

  return {
    status: response.status,
    statusText: response.statusText,
    statusClass: getStatusClass(response.status),
    headers: parsed.headers,
    contentType: parsed.contentType,
    body: parsed.body,
    duration,
    size: parsed.size,
    timestamp: new Date().toISOString(),
    isBinary: parsed.isBinary,
    binaryBlob: parsed.binaryBlob,
    binaryFileName: parsed.binaryFileName,
    via,
    fallbackReason,
    requestUrl: url,
    requestMethod: normalizedMethod,
  };
};

function isTextualContentType(contentType) {
  return TEXTUAL_CONTENT_TYPES.some((value) => contentType.includes(value));
}

function tryParseJson(text, contentType) {
  const shouldTryJson = contentType.includes('json') || /^[\s]*[[{]/.test(text);
  if (!shouldTryJson) return text;

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function byteLength(text) {
  try {
    return new TextEncoder().encode(text).length;
  } catch {
    return new Blob([text]).size;
  }
}

function getFileNameFromDisposition(contentDisposition) {
  if (!contentDisposition) return null;
  const match = contentDisposition.match(/filename\*?=(?:UTF-8''|")?([^";]+)/i);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1].replace(/"/g, '').trim());
  } catch {
    return match[1].replace(/"/g, '').trim();
  }
}

const describeValue = (value) => {
  if (typeof value === 'string') return JSON.stringify(value.length > 120 ? `${value.slice(0, 119)}…` : value);
  try {
    const json = JSON.stringify(value);
    if (!json) return String(value);
    return json.length > 120 ? `${json.slice(0, 119)}…` : json;
  } catch {
    return String(value);
  }
};

const isEqual = (left, right) => {
  if (Object.is(left, right)) return true;
  try {
    return JSON.stringify(left) === JSON.stringify(right);
  } catch {
    return false;
  }
};

const getPath = (target, path) =>
  String(path)
    .split('.')
    .reduce((value, key) => (value == null ? undefined : value[key]), target);

const createExpect = (results) => {
  const make = (actual, negated = false) => {
    const record = (passed, positiveMessage, negativeMessage) => {
      const finalPassed = negated ? !passed : passed;
      results.push({
        passed: finalPassed,
        message: negated ? negativeMessage : positiveMessage,
      });
    };

    return {
      toBe: (expected) =>
        record(
          Object.is(actual, expected),
          `Expected ${describeValue(actual)} to be ${describeValue(expected)}`,
          `Expected ${describeValue(actual)} not to be ${describeValue(expected)}`
        ),
      toEqual: (expected) =>
        record(
          isEqual(actual, expected),
          `Expected ${describeValue(actual)} to equal ${describeValue(expected)}`,
          `Expected ${describeValue(actual)} not to equal ${describeValue(expected)}`
        ),
      toContain: (expected) => {
        const haystack =
          typeof actual === 'string'
            ? actual
            : Array.isArray(actual)
              ? actual
              : JSON.stringify(actual);
        return record(
          String(haystack ?? '').includes(expected),
          `Expected value to contain ${describeValue(expected)}`,
          `Expected value not to contain ${describeValue(expected)}`
        );
      },
      toBeLessThan: (expected) =>
        record(
          actual < expected,
          `Expected ${describeValue(actual)} to be less than ${describeValue(expected)}`,
          `Expected ${describeValue(actual)} not to be less than ${describeValue(expected)}`
        ),
      toBeGreaterThan: (expected) =>
        record(
          actual > expected,
          `Expected ${describeValue(actual)} to be greater than ${describeValue(expected)}`,
          `Expected ${describeValue(actual)} not to be greater than ${describeValue(expected)}`
        ),
      toBeTruthy: () =>
        record(
          Boolean(actual),
          `Expected ${describeValue(actual)} to be truthy`,
          `Expected ${describeValue(actual)} to be falsy`
        ),
      toBeFalsy: () =>
        record(
          !actual,
          `Expected ${describeValue(actual)} to be falsy`,
          `Expected ${describeValue(actual)} to be truthy`
        ),
      toMatch: (pattern) =>
        record(
          pattern instanceof RegExp ? pattern.test(String(actual)) : String(actual).includes(String(pattern)),
          `Expected ${describeValue(actual)} to match ${pattern}`,
          `Expected ${describeValue(actual)} not to match ${pattern}`
        ),
      toHaveProperty: (path, expected) => {
        const value = getPath(actual, path);
        const hasValue = expected !== undefined;
        return record(
          value !== undefined && (!hasValue || isEqual(value, expected)),
          hasValue
            ? `Expected property ${path} to equal ${describeValue(expected)}`
            : `Expected object to have property ${path}`,
          hasValue
            ? `Expected property ${path} not to equal ${describeValue(expected)}`
            : `Expected object not to have property ${path}`
        );
      },
      get not() {
        return make(actual, !negated);
      },
    };
  };

  return make;
};

export const runTests = (response, testScript) => {
  if (!testScript || !testScript.trim()) return [];

  const results = [];
  const expect = createExpect(results);

  const safeResponse = {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
    body: response.body,
    duration: response.duration,
    size: response.size,
    contentType: response.contentType,
  };

  try {
    const testFunction = new Function('response', 'expect', testScript);
    testFunction(safeResponse, expect);
  } catch (error) {
    results.push({
      passed: false,
      message: `Test script error: ${error.message}`,
    });
  }

  return results;
};

export const runPreRequestScript = (script, context = {}) => {
  if (!script || !script.trim()) return;
  try {
    const names = Object.keys(context);
    const values = Object.values(context);
    const fn = new Function(...names, script);
    fn(...values);
  } catch (error) {
    throw new Error(`Pre-request script error: ${error.message}`);
  }
};
