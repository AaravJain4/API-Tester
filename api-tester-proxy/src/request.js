import { ProxyError } from "./errors.js";
import { filterRequestHeaders } from "./headers.js";
import { validateTargetUrl } from "./url.js";

const DIRECT_MODE_HEADER = "x-proxy-direct";

export async function parseProxyRequest(request, config) {
  if (isTruthy(request.headers.get(DIRECT_MODE_HEADER))) {
    return parseDirectRequest(request, config);
  }

  if (request.method === "POST") {
    const contentType = request.headers.get("content-type") || "";
    const contentLength = Number.parseInt(request.headers.get("content-length") || "0", 10);

    if (config.maxRequestBytes > 0 && Number.isFinite(contentLength) && contentLength > config.maxRequestBytes) {
      throw new ProxyError("Request body too large", 413, `Payload exceeds ${config.maxRequestBytes} bytes`);
    }

    if (contentType.includes("multipart/form-data")) {
      let formData;

      try {
        formData = await request.formData();
      } catch (error) {
        throw new ProxyError("Invalid multipart payload", 400, error.message);
      }

      // Legacy envelope format uses a `metadata` field. Anything else is a
      // normal direct upload from the frontend.
      const metadata = formData.get("metadata");
      if (typeof metadata === "string") {
        let payload;

        try {
          payload = JSON.parse(metadata);
        } catch (error) {
          throw new ProxyError("Invalid JSON payload", 400, error.message);
        }

        return normalizePayload(payload, formData);
      }

      return parseDirectRequest(request, config, {
        body: formData,
        hasBody: true,
        isFormData: true,
      });
    }

    if (contentType.includes("application/json")) {
      let text;

      try {
        text = await request.text();
      } catch (error) {
        throw new ProxyError("Invalid JSON payload", 400, error.message);
      }

      let payload;

      try {
        payload = JSON.parse(text);
      } catch (error) {
        throw new ProxyError("Invalid JSON payload", 400, error.message);
      }

      // Older clients send a JSON envelope containing `url`. A normal JSON
      // request body is forwarded as-is.
      if (payload && typeof payload === "object" && !Array.isArray(payload) && typeof payload.url === "string") {
        return normalizePayload(payload);
      }

      return parseDirectRequest(request, config, { body: text, hasBody: true });
    }
  }

  return parseDirectRequest(request, config);
}

function isTruthy(value) {
  if (value === null) return false;
  return ["1", "true", "yes", "on"].includes(String(value).toLowerCase());
}

function normalizePayload(payload, formData = null) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new ProxyError("Invalid JSON payload", 400, "Request payload must be an object");
  }

  const method = String(payload.method || "GET").toUpperCase();
  const allowedMethods = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"]);

  if (!allowedMethods.has(method)) {
    throw new ProxyError("Unsupported method", 400, `Method ${method} is not supported`);
  }

  const url = validateTargetUrl(payload.url);
  const headers = filterRequestHeaders(payload.headers || {});
  const followRedirects = payload.followRedirects !== false;

  return {
    url,
    method,
    headers,
    followRedirects,
    body: buildRequestBody(payload, formData, headers, method),
  };
}

function parseDirectRequest(request, config, overrides = {}) {
  const contentLength = Number.parseInt(request.headers.get("content-length") || "0", 10);
  if (config.maxRequestBytes > 0 && Number.isFinite(contentLength) && contentLength > config.maxRequestBytes) {
    throw new ProxyError("Request body too large", 413, `Payload exceeds ${config.maxRequestBytes} bytes`);
  }

  const rawUrl = request.headers.get("x-proxy-url") || new URL(request.url).searchParams.get("url");
  const url = validateTargetUrl(rawUrl);
  const headers = filterRequestHeaders(request.headers);

  if (overrides.isFormData) {
    // Let fetch generate a fresh multipart boundary.
    headers.delete("content-type");
  }

  const followRedirectsHeader = request.headers.get("x-follow-redirects");
  const followRedirects = followRedirectsHeader === null
    ? true
    : !["false", "0", "no"].includes(followRedirectsHeader.toLowerCase());

  const noBodyMethod = request.method === "GET" || request.method === "HEAD";

  return {
    url,
    method: request.method.toUpperCase(),
    headers,
    followRedirects,
    body: noBodyMethod
      ? undefined
      : overrides.hasBody
        ? overrides.body
        : request.body,
  };
}

function buildRequestBody(payload, formData, headers, method) {
  if (method === "GET" || method === "HEAD") {
    return undefined;
  }

  if (formData) {
    const bodyType = payload.bodyType || "multipart";

    if (bodyType === "multipart") {
      return buildMultipartBody(payload, formData, headers);
    }

    if (bodyType === "binary") {
      const binaryFile = formData.get("body");

      if (!(binaryFile instanceof File)) {
        throw new ProxyError("Invalid body", 400, "Multipart binary requests require a body file field");
      }

      if (!headers.has("content-type") && binaryFile.type) {
        headers.set("content-type", binaryFile.type);
      }

      return binaryFile.stream();
    }
  }

  if (!Object.hasOwn(payload, "body") || payload.body === null) {
    return undefined;
  }

  if (payload.bodyEncoding === "base64") {
    try {
      const bytes = Uint8Array.from(atob(payload.body), (char) => char.charCodeAt(0));
      return bytes;
    } catch {
      throw new ProxyError("Invalid body", 400, "body is not valid base64");
    }
  }

  if (typeof payload.body === "string") {
    return payload.body;
  }

  if (payload.body instanceof ArrayBuffer || ArrayBuffer.isView(payload.body)) {
    return payload.body;
  }

  if (typeof payload.body === "object") {
    if (!headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }

    return JSON.stringify(payload.body);
  }

  throw new ProxyError("Invalid body", 400, "Unsupported request body");
}

function buildMultipartBody(payload, formData, headers) {
  const upstreamFormData = new FormData();
  const fields = Array.isArray(payload.formData) ? payload.formData : [];

  for (const field of fields) {
    if (!field || !field.name) {
      continue;
    }

    if (field.type === "file") {
      const file = formData.get(field.fileField || field.name);

      if (!(file instanceof File)) {
        throw new ProxyError("Invalid body", 400, `Missing file for field ${field.name}`);
      }

      upstreamFormData.append(field.name, file, file.name);
      continue;
    }

    upstreamFormData.append(field.name, String(field.value ?? ""));
  }

  headers.delete("content-type");
  return upstreamFormData;
}
