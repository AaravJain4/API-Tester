/**
 * Netlify Function relay for SIGNAL.
 *
 * Cloudflare Workers cannot disable TLS verification: `fetch` has no
 * `rejectUnauthorized`, so an origin with an invalid or incomplete certificate
 * always answers 525/526. A Netlify Function is plain Node, so it can accept
 * that certificate with `rejectUnauthorized: false` — which is what makes
 * "Ignore SSL certificate errors" work on the deployed site without a second
 * hosting provider.
 *
 * It speaks the same protocol as the Worker and the standalone Node relay:
 *
 *   POST/GET /proxy
 *   x-proxy-url: the target URL
 *   x-proxy-ignore-tls: 1 to skip certificate validation
 *   x-follow-redirects: false to surface redirects
 *
 * Use it as a same-origin relay by setting `VITE_PROXY_URL=/proxy`, or after
 * the Worker in a comma-separated list so healthy hosts still stream through
 * Cloudflare:
 *
 *   VITE_PROXY_URL=https://<worker>/proxy,/proxy
 */
import http from "node:http";
import https from "node:https";
import { Readable } from "node:stream";

// Streaming functions allow 60s; leave room for the response to flush.
const TIMEOUT_MS = Number.parseInt(process.env.PROXY_TIMEOUT_MS || "45000", 10);
const MAX_REDIRECTS = Number.parseInt(process.env.MAX_REDIRECTS || "5", 10);

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host",
]);

const CONTROL_HEADERS = new Set([
  "x-proxy-url",
  "x-proxy-direct",
  "x-follow-redirects",
  "x-proxy-ignore-tls",
]);

const TLS_ERROR_CODES = new Set([
  "CERT_HAS_EXPIRED",
  "CERT_NOT_YET_VALID",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_GET_ISSUER_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
]);

const TLS_ERROR_PATTERN = /certificate|tls|ssl|handshake|self[-\s]?signed|unable to verify|cert_/i;

// Parity with the Worker's SSRF guard: a public relay must not be able to reach
// loopback, private ranges, or link-local metadata endpoints.
const BLOCKED_HOST = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|::1|\[::1\]|172\.(1[6-9]|2\d|3[01])\.)/i;
const BLOCKED_SUFFIX = /\.(local|internal|localhost)$/i;

const DEFAULT_ORIGINS = ["https://apitesterpro.netlify.app"];

const allowedOrigins = new Set(
  (process.env.ALLOWED_ORIGINS || DEFAULT_ORIGINS.join(","))
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
);

const isTruthy = (value) => /^(1|true|yes|on)$/i.test(String(value || "").trim());

const corsHeaders = (origin) => ({
  "access-control-allow-origin": origin,
  "access-control-expose-headers": "*",
  vary: "Origin, Access-Control-Request-Headers",
});

const isBlockedHost = (hostname) =>
  BLOCKED_HOST.test(hostname) || BLOCKED_SUFFIX.test(hostname);

const sendJson = (status, payload, extraHeaders = {}) =>
  new Response(JSON.stringify(payload, null, 2), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
  });

const buildUpstreamHeaders = (request, body) => {
  const headers = {};

  request.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower) || CONTROL_HEADERS.has(lower) || lower === "content-length") {
      return;
    }
    headers[key] = value;
  });

  if (body && body.length > 0) {
    headers["content-length"] = String(body.length);
  } else {
    delete headers["content-type"];
  }

  return headers;
};

const buildResponseHeaders = (upstreamHeaders, cors) => {
  const headers = new Headers(cors);

  for (const [key, value] of Object.entries(upstreamHeaders)) {
    if (value === undefined) continue;
    const lower = key.toLowerCase();

    // `content-length` is dropped because the body is re-streamed; `set-cookie`
    // is handled separately so multiple values are not collapsed.
    if (
      HOP_BY_HOP.has(lower) ||
      lower.startsWith("access-control-") ||
      lower === "content-length" ||
      lower === "set-cookie"
    ) {
      continue;
    }

    if (Array.isArray(value)) {
      value.forEach((item) => headers.append(key, item));
    } else {
      headers.set(key, value);
    }
  }

  const cookies = upstreamHeaders["set-cookie"];
  if (cookies) {
    (Array.isArray(cookies) ? cookies : [cookies]).forEach((cookie) =>
      headers.append("set-cookie", cookie)
    );
  }

  return headers;
};

function forward({ target, method, headers, body, followRedirects, ignoreTls, depth = 0 }) {
  return new Promise((resolve, reject) => {
    const url = new URL(target);
    const transport = url.protocol === "https:" ? https : http;
    const options = {
      hostname: url.hostname,
      port: url.port || (url.protocol === "https:" ? 443 : 80),
      path: `${url.pathname}${url.search}`,
      method,
      headers,
    };

    if (url.protocol === "https:") {
      // The whole point of this relay: accept a certificate Node would reject.
      options.rejectUnauthorized = !ignoreTls;
    }

    const request = transport.request(options, (response) => {
      const location = response.headers.location;
      const isRedirect = [301, 302, 303, 307, 308].includes(response.statusCode);

      if (followRedirects && isRedirect && location && depth < MAX_REDIRECTS) {
        response.resume();

        const nextUrl = new URL(location, url);
        const switchToGet =
          [301, 302, 303].includes(response.statusCode) && method !== "GET" && method !== "HEAD";
        const nextMethod = switchToGet ? "GET" : method;
        const nextHeaders = { ...headers };

        if (switchToGet) {
          delete nextHeaders["content-type"];
          delete nextHeaders["content-length"];
        }

        resolve(
          forward({
            target: nextUrl.toString(),
            method: nextMethod,
            headers: nextHeaders,
            body: switchToGet ? null : body,
            followRedirects,
            ignoreTls,
            depth: depth + 1,
          })
        );
        return;
      }

      resolve({ status: response.statusCode || 502, headers: response.headers, stream: response });
    });

    request.setTimeout(TIMEOUT_MS, () => {
      request.destroy(Object.assign(new Error("Upstream request timed out"), { code: "ETIMEDOUT" }));
    });
    request.on("error", reject);

    if (body && body.length > 0) request.write(body);
    request.end();
  });
}

export default async function relay(request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host") || "";
  const selfOrigin = host ? `https://${host}` : "";

  // Same-origin calls (the normal case) carry either no Origin or our own.
  const allowOrigin =
    !origin || origin === selfOrigin || allowedOrigins.has(origin) ? origin || selfOrigin : null;

  if (origin && !allowOrigin) {
    return sendJson(403, { success: false, error: "Origin is not allowed", details: origin });
  }

  const cors = allowOrigin ? corsHeaders(allowOrigin) : {};

  if (request.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        ...cors,
        "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD",
        "access-control-allow-headers":
          request.headers.get("access-control-request-headers") ||
          "Content-Type, Authorization, X-Requested-With",
        "access-control-allow-private-network": "true",
        "access-control-max-age": "86400",
      },
    });
  }

  const target = request.headers.get("x-proxy-url");
  if (!target) {
    return sendJson(400, { success: false, error: "Missing x-proxy-url header" }, cors);
  }

  let targetUrl;
  try {
    targetUrl = new URL(String(target));
  } catch {
    return sendJson(400, { success: false, error: "Invalid target URL" }, cors);
  }

  if (!["http:", "https:"].includes(targetUrl.protocol)) {
    return sendJson(
      400,
      { success: false, error: "Only http and https targets are supported" },
      cors
    );
  }

  if (isBlockedHost(targetUrl.hostname)) {
    return sendJson(
      403,
      { success: false, error: "Target host is not allowed", details: targetUrl.hostname },
      cors
    );
  }

  const method = request.method || "GET";
  const hasBody = !["GET", "HEAD"].includes(method);
  const body = hasBody ? Buffer.from(await request.arrayBuffer()) : null;
  const ignoreTls = isTruthy(request.headers.get("x-proxy-ignore-tls"));
  const followRedirects = !/^false$/i.test(String(request.headers.get("x-follow-redirects") || ""));

  try {
    const upstream = await forward({
      target: targetUrl.toString(),
      method,
      headers: buildUpstreamHeaders(request, body),
      body: body && body.length > 0 ? body : null,
      followRedirects,
      ignoreTls,
    });

    const headers = buildResponseHeaders(upstream.headers, cors);
    const bodyless = [204, 205, 304].includes(upstream.status) || method === "HEAD";

    return new Response(bodyless ? null : Readable.toWeb(upstream.stream), {
      status: upstream.status,
      headers,
    });
  } catch (error) {
    const message = error?.message || String(error);
    const isTlsError = TLS_ERROR_CODES.has(error?.code) || TLS_ERROR_PATTERN.test(message);

    return sendJson(
      502,
      {
        success: false,
        error: isTlsError ? "TLS certificate validation failed" : "Network request failed",
        details: message,
      },
      {
        ...cors,
        "x-proxy-error": "true",
        ...(isTlsError ? { "x-proxy-tls-error": "true" } : {}),
      }
    );
  }
}

// Served at /proxy on the deployed site, so the frontend can use a same-origin
// relay path with no CORS preflight at all.
export const config = {
  path: "/proxy",
};
