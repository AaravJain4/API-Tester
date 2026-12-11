#!/usr/bin/env node
/**
 * TLS-capable relay for SIGNAL.
 *
 * Cloudflare Workers cannot disable TLS verification (fetch and node:https both
 * reject `rejectUnauthorized`), so requests whose target certificate fails
 * validation can only be completed by a runtime that can. This small Node
 * server speaks the same protocol as the Worker relay and, when the client
 * sends `x-proxy-ignore-tls: 1`, accepts an otherwise untrusted certificate.
 *
 * It is started automatically by the dev server (see vite.config.js). It can
 * also be hosted (Render, Railway, Fly.io, a VPS, …) and used as the deployed
 * `VITE_PROXY_URL`: the Worker returns 526 for origins it cannot validate,
 * whereas this relay completes the request.
 *
 * Zero dependencies — deploy it with `node api-tester-proxy/node-relay.mjs`.
 */
import http from "node:http";
import https from "node:https";

// Hosting platforms inject PORT and expect the process to listen on every
// interface. Locally we stay on loopback so the relay is never network-exposed.
const PORT = Number.parseInt(process.env.RELAY_PORT || process.env.PORT || "8788", 10);
const HOST = process.env.RELAY_HOST || (process.env.PORT ? "0.0.0.0" : "127.0.0.1");
const ROUTE_PATH = process.env.PROXY_ROUTE_PATH || "/proxy";
const TIMEOUT_MS = Number.parseInt(process.env.PROXY_TIMEOUT_MS || "30000", 10);
const MAX_REDIRECTS = Number.parseInt(process.env.MAX_REDIRECTS || "5", 10);
const ANY_ORIGIN = /^true$/i.test(process.env.ALLOW_ANY_ORIGIN || "");

// Only the local dev origins can call this relay by default. It is a per-machine
// development tool, so a public origin must not be able to use a visitor's
// localhost relay.
const DEFAULT_ORIGINS = [
  "http://localhost:5173",
  "http://localhost:5174",
  "http://localhost:4173",
  "http://127.0.0.1:5173",
  "http://127.0.0.1:5174",
  "http://127.0.0.1:4173",
  "https://apitesterpro.netlify.app",
];

const ALLOWED_ORIGINS = new Set(
  (process.env.ALLOWED_ORIGINS || DEFAULT_ORIGINS.join(","))
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
);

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

const isTruthy = (value) => /^(1|true|yes|on)$/i.test(String(value || "").trim());

// Localhost targets are legitimate while developing against a local API, so the
// guard is opt-in. Enable it whenever the relay is hosted publicly (the Docker
// image does), so it cannot be used to reach internal services or metadata.
const BLOCK_PRIVATE_TARGETS = isTruthy(process.env.BLOCK_PRIVATE_TARGETS);
const PRIVATE_HOST =
  /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|::1|\[::1\]|172\.(1[6-9]|2\d|3[01])\.)/i;
const PRIVATE_SUFFIX = /\.(local|internal|localhost)$/i;

const corsHeaders = (origin) => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Expose-Headers": "*",
  Vary: "Origin, Access-Control-Request-Headers",
});

const readBody = (request) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks)));
    request.on("error", reject);
  });

const buildUpstreamHeaders = (incoming, body) => {
  const headers = {};

  for (const [key, value] of Object.entries(incoming)) {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower) || CONTROL_HEADERS.has(lower) || lower === "content-length") {
      continue;
    }
    headers[key] = value;
  }

  if (body && body.length > 0) {
    headers["Content-Length"] = String(body.length);
  } else {
    delete headers["content-type"];
    delete headers["Content-Type"];
  }

  return headers;
};

const buildResponseHeaders = (upstreamHeaders, origin) => {
  const headers = { ...corsHeaders(origin) };

  for (const [key, value] of Object.entries(upstreamHeaders)) {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower) || lower.startsWith("access-control-")) {
      continue;
    }
    headers[key] = value;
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
          delete nextHeaders["Content-Type"];
          delete nextHeaders["Content-Length"];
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

    if (body && body.length > 0) {
      request.write(body);
    }
    request.end();
  });
}

const sendJson = (response, status, payload, extraHeaders = {}) => {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    ...extraHeaders,
  });
  response.end(JSON.stringify(payload, null, 2));
};

const server = http.createServer(async (request, response) => {
  const { pathname } = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
  const origin = request.headers.origin;

  // Hosting platforms probe a health path; a plain 404 looks like a failed
  // deploy. `/` also answers so a browser visit confirms the relay is live.
  if (pathname === "/" || pathname === "/healthz" || pathname === "/health") {
    sendJson(
      response,
      200,
      { ok: true, service: "signal-relay", tlsBypass: true, route: ROUTE_PATH },
      corsHeaders(origin || "*")
    );
    return;
  }

  if (pathname !== ROUTE_PATH) {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not Found");
    return;
  }

  if (origin && !ANY_ORIGIN && !ALLOWED_ORIGINS.has(origin)) {
    sendJson(response, 403, { success: false, error: "Origin is not allowed", details: origin });
    return;
  }

  const cors = origin ? corsHeaders(origin) : {};

  if (request.method === "OPTIONS") {
    response.writeHead(204, {
      ...cors,
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD",
      "Access-Control-Allow-Headers":
        request.headers["access-control-request-headers"] ||
        "Content-Type, Authorization, X-Requested-With",
      "Access-Control-Allow-Private-Network": "true",
      "Access-Control-Max-Age": "86400",
    });
    response.end();
    return;
  }

  const target = request.headers["x-proxy-url"];
  if (!target) {
    sendJson(response, 400, { success: false, error: "Missing x-proxy-url header" }, cors);
    return;
  }

  let targetUrl;
  try {
    targetUrl = new URL(String(target));
  } catch {
    sendJson(response, 400, { success: false, error: "Invalid target URL" }, cors);
    return;
  }

  if (!["http:", "https:"].includes(targetUrl.protocol)) {
    sendJson(response, 400, { success: false, error: "Only http and https targets are supported" }, cors);
    return;
  }

  if (
    BLOCK_PRIVATE_TARGETS &&
    (PRIVATE_HOST.test(targetUrl.hostname) || PRIVATE_SUFFIX.test(targetUrl.hostname))
  ) {
    sendJson(
      response,
      403,
      { success: false, error: "Target host is not allowed", details: targetUrl.hostname },
      cors
    );
    return;
  }

  const ignoreTls = isTruthy(request.headers["x-proxy-ignore-tls"]);
  const followRedirects = !/^false$/i.test(String(request.headers["x-follow-redirects"] || ""));

  try {
    const body = await readBody(request);
    const upstream = await forward({
      target: targetUrl.toString(),
      method: request.method || "GET",
      headers: buildUpstreamHeaders(request.headers, body),
      body: body.length > 0 ? body : null,
      followRedirects,
      ignoreTls,
    });

    response.writeHead(upstream.status, buildResponseHeaders(upstream.headers, origin || "*"));
    upstream.stream.pipe(response);
    upstream.stream.on("error", () => response.destroy());
  } catch (error) {
    const message = error?.message || String(error);
    const isTlsError = TLS_ERROR_CODES.has(error?.code) || TLS_ERROR_PATTERN.test(message);
    const payload = {
      success: false,
      error: isTlsError ? "TLS certificate validation failed" : "Network request failed",
      details: message,
    };

    if (response.headersSent) {
      response.destroy();
      return;
    }

    sendJson(response, 502, payload, {
      ...cors,
      "x-proxy-error": "true",
      ...(isTlsError ? { "x-proxy-tls-error": "true" } : {}),
    });
  }
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.log(`Relay already running on port ${PORT}`);
    process.exit(0);
  }
  console.error(`Relay failed: ${error.message}`);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  const shown = HOST === "0.0.0.0" ? "0.0.0.0" : HOST;
  console.log(`TLS-capable relay listening on http://${shown}:${PORT}${ROUTE_PATH}`);
  console.log(`Health check: http://${shown}:${PORT}/healthz`);
  console.log(`Allowed origins: ${[...ALLOWED_ORIGINS].join(", ") || "(none)"}`);
});

const shutdown = () => {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
