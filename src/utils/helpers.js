let fallbackId = 0;

export const uniqueId = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  fallbackId += 1;
  return `${Date.now().toString(36)}-${fallbackId}`;
};

const LOCAL_HOST_PATTERN = /^(localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::1\]|::1)(?::\d+)?(?:\/|$)/i;

export const ensureProtocol = (url = '') => {
  const trimmed = String(url || '').trim();
  if (!trimmed) return '';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (LOCAL_HOST_PATTERN.test(trimmed)) return `http://${trimmed}`;
  return `https://${trimmed}`;
};

// Endpoints can be absolute (https://worker.workers.dev/proxy) or a
// same-origin path (/proxy). Anything else gets a scheme so the browser does
// not resolve it against the current page.
export const normalizeProxyUrl = (value = '') => {
  const trimmed = String(value || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) return trimmed;
  return ensureProtocol(trimmed);
};

export const buildUrl = (url, params = [], replaceEnvVars = (value) => value) => {
  const resolvedUrl = ensureProtocol(replaceEnvVars(String(url || '').trim()));
  if (!resolvedUrl) return '';

  const enabledParams = params.filter((param) => param.enabled && param.key);

  if (enabledParams.length === 0) {
    return resolvedUrl;
  }

  const queryString = enabledParams
    .map(
      (param) =>
        `${encodeURIComponent(param.key)}=${encodeURIComponent(replaceEnvVars(param.value))}`
    )
    .join('&');

  return `${resolvedUrl}${resolvedUrl.includes('?') ? '&' : '?'}${queryString}`;
};

export const safeJsonParse = (value, fallback = null) => {
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};

export const isJsonText = (value) => {
  if (typeof value !== 'string') return typeof value === 'object' && value !== null;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (!(trimmed.startsWith('{') || trimmed.startsWith('['))) return false;
  try {
    JSON.parse(trimmed);
    return true;
  } catch {
    return false;
  }
};

export const formatJSON = (data) => {
  try {
    if (typeof data === 'string') {
      return JSON.stringify(JSON.parse(data), null, 2);
    }
    if (data === undefined) return '';
    return JSON.stringify(data, null, 2);
  } catch {
    return String(data ?? '');
  }
};

export const formatBytes = (bytes) => {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

export const getStatusClass = (status) => {
  if (status >= 200 && status < 300) return 'status-2xx';
  if (status >= 300 && status < 400) return 'status-3xx';
  if (status >= 400 && status < 500) return 'status-4xx';
  if (status >= 500) return 'status-5xx';
  return 'status-unknown';
};

export const getMethodClass = (method = '') => `method-${String(method).toLowerCase()}`;

export const formatRelativeTime = (timestamp) => {
  if (!timestamp) return '—';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '—';

  const diffSeconds = Math.round((date.getTime() - Date.now()) / 1000);
  const units = [
    ['year', 60 * 60 * 24 * 365],
    ['month', 60 * 60 * 24 * 30],
    ['day', 60 * 60 * 24],
    ['hour', 60 * 60],
    ['minute', 60],
  ];

  for (const [unit, seconds] of units) {
    if (Math.abs(diffSeconds) >= seconds) {
      const value = Math.round(diffSeconds / seconds);
      try {
        return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(value, unit);
      } catch {
        return date.toLocaleString();
      }
    }
  }

  return 'just now';
};

export const copyText = async (text) => {
  const value = String(text ?? '');

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fall through to the legacy path.
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand('copy');
    document.body.removeChild(textarea);
    return true;
  } catch {
    return false;
  }
};

export const downloadJSON = (data, filename = 'collection.json') => {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json',
  });
  downloadBlob(blob, filename);
};

export const downloadText = (text, filename = 'response.txt', type = 'text/plain') => {
  downloadBlob(new Blob([text], { type: `${type};charset=utf-8` }), filename);
};

export const downloadBlob = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename || 'download';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

export const uploadJSON = () =>
  new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';

    input.onchange = (event) => {
      const file = event.target.files?.[0];
      if (!file) {
        reject(new Error('No file selected'));
        return;
      }

      const reader = new FileReader();
      reader.onload = (readerEvent) => {
        try {
          resolve(JSON.parse(String(readerEvent.target?.result || '')));
        } catch (error) {
          reject(error);
        }
      };
      reader.onerror = () => reject(new Error('Could not read the selected file'));
      reader.readAsText(file);
    };

    input.click();
  });

export const flattenRequests = (collections = []) => {
  const items = [];

  collections.forEach((collection) => {
    (collection.folders || []).forEach((folder) => {
      (folder.requests || []).forEach((request) => {
        items.push({
          key: `${collection.id}:${folder.id}:${request.id}`,
          request,
          collection,
          folder,
          label: request.name || 'Untitled request',
          path: `${collection.name} / ${folder.name}`,
        });
      });
    });

    (collection.requests || []).forEach((request) => {
      items.push({
        key: `${collection.id}:root:${request.id}`,
        request,
        collection,
        folder: null,
        label: request.name || 'Untitled request',
        path: collection.name,
      });
    });
  });

  return items;
};

export const matchesQuery = (value, query) =>
  String(value || '')
    .toLowerCase()
    .includes(String(query || '').trim().toLowerCase());

export const isTypingTarget = (target) => {
  if (!target) return false;
  const tag = target.tagName?.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
};

export const truncate = (value, length = 80) => {
  const text = String(value ?? '');
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
};
