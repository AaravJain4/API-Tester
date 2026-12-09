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
  import.meta.env?.VITE_PROXY_URL || 'http://127.0.0.1:8787/proxy';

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
  useProxy = true,
  followRedirects = true,
  fallbackToDirect = true,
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
  if (bodyInfo.isFormData) proxyHeaders.delete('content-type');

  const directInit = {
    method: normalizedMethod,
    headers: directHeaders,
    body: bodyInfo.body,
    redirect: followRedirects ? 'follow' : 'manual',
    cache: 'no-store',
  };

  const startedAt = performance.now();
  let response = null;
  let via = useProxy ? 'proxy' : 'direct';
  let fallbackReason = null;
  const origin = typeof window !== 'undefined' ? window.location.origin : 'your-app-origin';

  if (useProxy) {
    const targetProxy = normalizeProxyUrl(proxyUrl) || DEFAULT_PROXY_URL;

    try {
      response = await fetch(targetProxy, {
        method: normalizedMethod,
        headers: proxyHeaders,
        body: bodyInfo.body,
        cache: 'no-store',
      });
    } catch {
      if (!fallbackToDirect || bodyInfo.body instanceof ReadableStream) {
        throw new Error(
          `Could not reach the proxy at ${targetProxy}. Make sure ${origin} is listed in the worker's ALLOWED_ORIGINS, the endpoint starts with https:// and ends with /proxy, or turn off the proxy in Environment → Network.`
        );
      }

      fallbackReason = 'proxy unreachable';
      try {
        response = await fetch(url, directInit);
      } catch {
        throw new Error(
          `The proxy at ${targetProxy} failed — usually because ${origin} is missing from the worker's ALLOWED_ORIGINS — and the direct fallback also failed, which means the target API blocks browser CORS. Add ${origin} to ALLOWED_ORIGINS and redeploy, or turn off "Fallback to direct" in Environment → Network to see the proxy error directly.`
        );
      }
      via = 'direct';
    }
  } else {
    try {
      response = await fetch(url, directInit);
    } catch {
      throw new Error(
        'Direct request failed. The API may not allow browser (CORS) access, the URL may be unreachable, or the network is offline. Turn the proxy on in Environment → Network to bypass CORS.'
      );
    }
  }

  if (useProxy && via === 'proxy' && fallbackToDirect && isCloudflareTlsError(response)) {
    let host = url;
    try {
      host = new URL(url).hostname;
    } catch {
      // Keep the raw URL in the message.
    }

    const proxyTlsResponse = response;
    try {
      response = await fetch(url, directInit);
      await proxyTlsResponse.body?.cancel();
      via = 'direct';
      fallbackReason = 'proxy could not validate upstream TLS';
    } catch {
      await proxyTlsResponse.body?.cancel();
      throw new Error(
        `The proxy could not validate the TLS certificate of ${host} (Cloudflare 525/526), and the direct fallback also failed. The target's origin certificate is invalid, or ${host} does not allow browser CORS for ${origin}. Fix the certificate or use a different endpoint.`
      );
    }

    if (isCloudflareTlsError(response)) {
      await response.body?.cancel();
      throw new Error(
        `${host} returned a Cloudflare ${response.status} SSL error: its origin server has an invalid or expired certificate. Ask the API owner to fix the origin certificate, or use an endpoint with a valid certificate.`
      );
    }
  }

  const duration = Math.round(performance.now() - startedAt);

  if (response.headers.get('x-proxy-error') === 'true') {
    throw new Error(await readProxyError(response));
  }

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
